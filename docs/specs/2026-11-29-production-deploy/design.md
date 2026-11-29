# Production deploy on Azure: two VMs, Terraform and deploy from the pipeline (design)

Date: 2026-11-29. Status: draft, waiting for the user's approval. Branch to be: `feature/production-deploy`.

## Why

ShareWise runs only on a laptop and in the CI runner. For the demos (P3 on 15.12 and the exercises before it) it must be
reachable on the internet over HTTPS, built from the same images CI tested. The CI design already ends with "images in
the registry; a deploy stage is added when the cloud setup exists (its own design)"
(`docs/specs/2026-11-10-cicd-pipeline/design.md`). This is that design.

**Course context.** The slides name eduDSCloud/Proxmox for Ex8 and mention Azure only as a later hint. Deploying to Azure
is our choice, not the professor's; whether Ex8 also needs eduDSCloud is still to be asked.

## Goals, non-goals, anti-goals

Goals
- The app at a public HTTPS address: login (Keycloak), groups, expenses, settle up, inbox, exactly as on `main`.
- A green `main` commit updates the infrastructure (Terraform) and then the running containers, with nobody logging in
  to a VM. The same model as the user's lifeMg project, minus its approval gate.
- The infrastructure is code (Terraform in this repo).

Non-goals (decided by the user, 29.11)
- Real users. Demo and own testing only: no backups, no password reset or e-mail, registration stays open.
- Monitoring, alerting, Key Vault, a private container registry (all in lifeMg, not wanted here).
- An approval step before `terraform apply`.
- Automatic shutdown or start/stop buttons. The VMs run 24/7.
- High availability, scaling, zero-downtime deploys. Vercel (see Approaches).

Anti-goals (a failure even if it works)
- Port 22 or any database port open to the internet; the backend or Postgres reachable from the internet.
- A deployed image that CI did not test (the deploy uses the SHA-tagged images the `publish` job pushed, never a rebuild).
- A merge that silently destroys the database (see "Protecting the data VM").

## Constraints (verified 29.11 on the user's subscription "Azure for Students")

| Constraint | Source | Consequence |
|---|---|---|
| Policy allows only `norwayeast`, `francecentral`, `germanywestcentral`, `spaincentral`, `polandcentral` | `az policy assignment list` | |
| `Standard_B2ls_v2` and `Standard_B2ts_v2` are `NotAvailableForSubscription` in `germanywestcentral` and `spaincentral`, available in `norwayeast` and `polandcentral` (B1ms and B2s blocked everywhere checked) | Compute SKU API, 29.11 | **Region `polandcentral`**: closer to Hannover than Oslo |
| Core quota per region: `polandcentral` 0 of 6 used (Bsv2 0 of 10); `norwayeast` 2 of 6 used by the stopped lifeMg VM | `az vm list-usage` | Poland has room for a third 2-core VM later |
| A student tenant denies Entra app registrations (`Authorization_RequestDenied`) | lifeMg `infra/cicd.tf` | GitHub logs in with a **user-assigned managed identity** with a federated credential |
| Images `ghcr.io/ar000sh/sharewise-{backend,frontend}:<sha>` are public | user, 29.11 (`docker pull` works) | The VMs pull without credentials |
| The Keycloak issuer URL must be the same for the browser, the frontend server and the backend | `docker-compose.ci.yml` header | One public hostname for app and Keycloak |
| The browser never calls the backend; the Next.js route handlers forward every call | `frontend/src/lib/backend.ts` | The backend needs no public route |

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | One VM, everything in docker compose | Cheapest; rebuilding the VM loses the data | rejected by the user |
| **B** | **Two VMs: app (stateless) + data (stateful)** | One more VM and a private network; the app VM can be rebuilt at any time without touching data | **chosen by the user, 29.11** |
| C | One VM per part (frontend, backend, Keycloak, Postgres) | 4+ VMs, private networking and ordered deploys for little gain | rejected |
| D | Azure Container Apps + managed Postgres | Real per-service scaling; more Terraform, Postgres costs even when idle | parked: candidate for the microservices step (P3 change driver) |
| E | Vercel frontend + Azure backend | Preview deploys hit production and need wildcard redirect URIs; backend must be public; Vercel builds an image CI did not test | rejected for now |

The split in B follows one rule: **what keeps data goes on the data VM, what can be thrown away goes on the app VM.**
Keycloak runs on the app VM but keeps its data in Postgres on the data VM, so users and the realm survive an app-VM
rebuild.

## The design

```
Internet ──https 443 / http 80──> app VM  (public IP + DNS label, NSG: 80, 443 only)
                                   Caddy ──/realms/sharewise/*, /resources/*──> keycloak:8080
                                         └─everything else──────────> frontend:3000
                                   frontend ──http──> backend:8080        (docker network only)
                                   backend, keycloak ──5432──┐
                                                             v
                                  data VM  (no public inbound; NSG: 5432 from the subnet only)
                                   postgres:17   databases: sharewise, keycloak
```

### Bootstrap (once, from the laptop: `infra/bootstrap.sh`)

The pipeline cannot create the identity it logs in with, so one script, run once after `az login`, creates:
- resource group `rg-sharewise-tfstate` with a storage account and container `tfstate` (the Terraform state),
- resource group `rg-sharewise` (empty; Terraform fills it),
- user-assigned managed identity `id-sharewise-ci` with a federated credential for
  `repo:Ar000sh/sharewise:ref:refs/heads/main`, role **Contributor** on `rg-sharewise` and **Storage Blob Data
  Contributor** on the state storage account.

It prints the three values the pipeline needs as GitHub repository variables (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
`AZURE_SUBSCRIPTION_ID`; ids, not secrets). Keeping the identity out of Terraform means CI never manages its own
permissions, so it needs no User Access Administrator role (lifeMg needed one).

### Azure resources (Terraform, `infra/`, applied by the pipeline)

| Resource | Notes |
|---|---|
| `rg-sharewise` (read as a data source, created by the bootstrap), `polandcentral` | |
| VNet `10.20.0.0/16`, subnet `10.20.1.0/24` | Static private IPs: app `10.20.1.4`, data `10.20.1.5` |
| App VM `Standard_B2ls_v2` (2 cores, 4 GB), Ubuntu 24.04 | Static public IP with DNS label `sharewise-demo` → `sharewise-demo.polandcentral.cloudapp.azure.com` |
| Data VM `Standard_B2ts_v2` (2 cores, 1 GB), Ubuntu 24.04 | No public inbound. Needs outbound internet to pull `postgres:17` (see "Left to the builder") |
| Two NSGs | app: allow 80 + 443 from Internet; data: allow 5432 from `10.20.1.0/24`. No 22 anywhere |
| `random_password` for Postgres `sharewise`, Postgres `keycloak`, Keycloak admin | Written into each VM's `/opt/sharewise/.env` by cloud-init; they live only in the Terraform state |

### Protecting the data VM

`terraform apply` runs without a human looking at the plan, so the one resource whose loss costs data guards itself:
- `lifecycle { prevent_destroy = true }` on the data VM: a plan that would replace it fails the pipeline instead.
- `lifecycle { ignore_changes = [custom_data] }` on the data VM: editing its cloud-init does not replace it.

Rebuilding the data VM on purpose means removing the guard in a commit, which is visible in review. The app VM has no
guard: replacing it is harmless by design.

### What runs on the VMs

- **cloud-init (once, at first boot):** install Docker, write `/opt/sharewise/.env` (mode 600) with passwords and
  addresses, a 2 GB swap file on the data VM (1 GB RAM).
- **Compose files live in the repo** (`deploy/app/compose.yml` + `deploy/app/Caddyfile`, `deploy/data/compose.yml` +
  its init script). The deploy downloads them from `raw.githubusercontent.com` at the deployed SHA (the repo is public),
  so they are versioned with the code and changing one does not touch cloud-init.
- **Data VM:** `postgres:17` on the private IP, data in a named volume, an init script that creates the `keycloak`
  database and user next to `sharewise`. `restart: unless-stopped`.
- **App VM:**
  - `caddy:2`: automatic Let's Encrypt certificate for the DNS name. Routes only `/realms/sharewise/*` and
    `/resources/*` to Keycloak, everything else to the frontend; `/realms/master` and `/admin` are not routed (F2).
  - `keycloak` 26.8.1 in production mode: `start --import-realm`, `KC_DB=postgres` on the data VM,
    `KC_HOSTNAME=https://<dns>`, `KC_PROXY_HEADERS=xforwarded`, `KC_HTTP_ENABLED=true` (TLS ends at Caddy).
  - `backend`: `ghcr.io/ar000sh/sharewise-backend:<sha>` with `SPRING_DATASOURCE_URL=jdbc:postgresql://10.20.1.5:5432/sharewise`,
    user, password, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI=https://<dns>/realms/sharewise`. Flyway
    migrates on start, as locally.
  - `frontend`: `ghcr.io/ar000sh/sharewise-frontend:<sha>` with `APP_URL=https://<dns>`, `BACKEND_URL=http://backend:8080`,
    `KEYCLOAK_ISSUER=https://<dns>/realms/sharewise`, `KEYCLOAK_CLIENT_ID=sharewise-web`.
  - All `restart: unless-stopped`.
- **Realm file:** `docker/keycloak/sharewise-realm.json` gets `https://<dns>/*` as redirect URI and web origin next to
  the localhost ones. One realm file for every environment. Keycloak imports it only while the realm does not exist
  yet (same as locally): a later change to the realm file reaches production only by hand or by dropping the
  `keycloak` database.

### The pipeline (`ci.yml`)

```
pull request:  backend, frontend, repo (now also terraform fmt -check + validate) → images → e2e
main:          ... → e2e → publish → infra → deploy
```

| Job | What it does |
|---|---|
| `repo` (existing) | adds `terraform fmt -check` and `terraform validate` (through `.githooks/gate.mjs`, so the push gate runs them too) |
| `infra` (new, main only, after `publish`) | log in with `id-sharewise-ci` (OIDC), `terraform init` + `terraform apply -auto-approve -lock-timeout=10m`. No changes → no-op in about a minute |
| `deploy` (new, main only, after `infra`) | skip when `github.sha` is no longer the head of `main` (F4); `az vm run-command invoke` on the data VM (`cloud-init status --wait` (F3), fetch its compose file at the SHA, `pull`, `up -d`), then on the app VM (same, with `IMAGE_TAG=<sha>`), then wait until `https://<dns>/login` answers |

`infra` and `deploy` share the concurrency group `production` with `cancel-in-progress: false`: one rollout at a time,
and GitHub drops an older run that is still waiting when a newer one arrives (F4).

`ci-passed` (the required check) stays as it is and does **not** wait for `infra` or `deploy`: a failing deploy must not
block merging, and the PR is already merged when they run anyway. (call)

## Cost (rough, not checked against today's prices)

Both VMs 24/7, disks and the static public IP: about **$45–55/month**, paid from the Azure for Students credit (about
two months of the $100). `az vm deallocate` by hand stops the VM cost when needed.

## Later

- **Microservices (Ex9–11):** an extracted service is one more container on the app VM, its own database on the data
  VM, RabbitMQ on the data VM. Poland's quota leaves room for a third 2-core VM if a service should run apart; moving
  to D (Container Apps) is the other option and the P3 change-driver story.
- Vercel (E), backups, monitoring, shutdown schedule: only if the purpose or the budget changes.

## Failure modes (`/edge-case-probe` plan mode, 29.11)

Ranked by impact × likelihood. Only cases that can really happen through the pipeline or a visitor.

| # | Case | Who hits it, how often | What happens | What stops it | Mark |
|---|---|---|---|---|---|
| F1 | **The session cookie has no `Secure` flag** (`frontend/src/lib/session.ts:36`) | Anyone who types the address without `https://` on a shared network (demo room Wi-Fi): the first request goes to port 80 with the cookie in clear text before Caddy redirects | Access and refresh token readable on the network; someone else can act as that user for a week | Add `Secure` to the session cookie and the login-flow cookie, always (browsers accept `Secure` cookies on `http://localhost`, so local development and the e2e test keep working) | **needs a test** (`session.test.ts`: the Set-Cookie value contains `Secure`) |
| F2 | **Keycloak's `master` realm is public** if Caddy routes all of `/realms/*` | Any bot scanning the internet, daily: `/realms/master/protocol/openid-connect/token` with `admin-cli` accepts password guesses for the Keycloak admin | Full control over users and the realm if the password falls | Caddy routes only `/realms/sharewise/*` and `/resources/*`; `/realms/master`, `/admin` get a 404. The admin password is also random (32 characters) | **handled by design** (Caddyfile; checked once with `curl` after the first deploy) |
| F3 | **Deploy reaches a brand-new app VM while cloud-init is still installing Docker** | The first deploy, and every time Terraform replaces the app VM (a size or image change): `infra` returns as soon as the VM exists, cloud-init needs a few minutes more | `docker: command not found`, deploy red, app down until the next merge | The deploy script starts with `cloud-init status --wait` on each VM | **handled by design** (one line) |
| F4 | **Two merges close together deploy out of order** | The user merges two PRs within ~15 min (a stack of branches, the usual end of an exercise). Each `main` commit has its own workflow run (`ci.yml` concurrency per SHA) | Second `terraform apply` fails on the state lock; or the older run deploys after the newer one, so production runs the older SHA | `infra` and `deploy` share one concurrency group `production` (`cancel-in-progress: false`), so they run one at a time and a waiting older run is dropped by GitHub; the deploy skips when `github.sha` is no longer the head of `main`; `terraform apply -lock-timeout=10m` | **handled by design** |
| F5 | **A Terraform change would replace the data VM** | Editing the data VM (size, image, disk) in a PR; with no approval step it applies on merge | Database and all demo data gone | `prevent_destroy` makes the plan fail instead; `ignore_changes = [custom_data]` (section "Protecting the data VM") | **handled by design** |
| F6 | **A failing Flyway migration on the production database** | A migration that passes on the fresh Testcontainers database but fails on data that has grown (e.g. a NOT NULL column on rows that exist) | Backend crash-loops (`restart: unless-stopped`), app shows errors until a fix is merged | Demo only: fix forward with the next commit. The CI e2e runs on an empty database and cannot catch it | **accepted** |
| F7 | **The data VM has no outbound internet** | First apply, if Azure has already switched off default outbound access for new subnets | cloud-init cannot install Docker; Postgres never runs; deploy on the data VM fails visibly | `default_outbound_access_enabled = true` on the subnet (builder checks, see "Left to the builder") | **handled by design** |
| F8 | **Realm changes do not reach production** | Whoever edits `sharewise-realm.json` later (a new client setting, a redirect URI) | Keycloak imports the file only while the realm does not exist yet; production keeps the old settings without a warning | Known limit, written in `RUNNING.md`: change it in production by hand, or drop the `keycloak` database | **accepted** |
| F9 | **Open registration on the public internet** | Bots that find the login page create accounts, weeks after the first deploy | Junk users in Keycloak; they see nothing of other groups (membership checks) | Demo only (P3). Switch `registrationAllowed` off in production by hand if it happens | **accepted** |
| F10 | **Let's Encrypt rate limit** | Replacing the app VM more than about five times in a week (the certificate lives on the VM) | No certificate, browser warning for up to a week | Rebuilds are rare; Caddy falls back to a second CA (ZeroSSL) on its own | **accepted** |

Also considered and not a risk here: the backend and actuator are not routed, so not public; the passwords never pass
through `run-command` (only the SHA does), and cloud-init data cannot be read back through the Azure API; the backend
starting before Keycloak is fine because the keys are fetched on the first token (F13); the state holds the passwords
but sits in a storage account reachable only with Azure AD roles; Docker Hub pull limits do not bite at a few pulls a
day.

## Left to the builder

- Whether a new subnet still has default outbound internet access (Azure retires it for new VNets). If not, set
  `default_outbound_access_enabled = true` on the subnet; a NAT gateway (~$30/month) is not wanted.
- How the backend fetches the Keycloak keys: through the public URL (hairpin via the app VM's own public IP) is
  simplest; if that fails, set `jwk-set-uri` to the internal `http://keycloak:8080/...` and keep `issuer-uri` public.
  The frontend's token exchange takes the same path.

## Docs that change with it

`RUNNING.md` (a "Production" section: bootstrap, the URL, how a deploy happens, `az vm deallocate`), the CI design and
the header of `ci.yml` (the infra and deploy stages now exist), the conventions README enforcement table (terraform
checks, infra and deploy jobs), `docs/01_Requirements_from_Prof.md` note that Azure is our choice for Ex8.

## Decisions

| # | Decision | Who |
|---|---|---|
| P1 | Azure, not Vercel, for now | user, 29.11 |
| P2 | Two VMs: app (stateless) and data (stateful) | user, 29.11 |
| P3 | Demo only: no backups, password reset or monitoring | user, 29.11 |
| P4 | No SSH; deploy by `az vm run-command`; only 80 and 443 public | user, 29.11 |
| P5 | Region `polandcentral`; `B2ls_v2` app, `B2ts_v2` data | user asked why Norway; Poland from the SKU check, 29.11 |
| P6 | Terraform and deploy both run in the pipeline on `main`, no approval step | user, 29.11 |
| P7 | No automatic shutdown; VMs run 24/7 | user, 29.11 |
| P8 | Bootstrap script creates state, resource group and CI identity once; Terraform never manages the identity | call |
| P9 | Data VM guarded by `prevent_destroy` and `ignore_changes = [custom_data]` | call |
| P10 | Passwords generated by Terraform, written by cloud-init; no GitHub secrets, no Key Vault | call |
| P11 | Compose files in the repo, fetched at the deployed SHA | call |
| P12 | Own Terraform state account, separate from lifeMg | call |
| P13 | `ci-passed` does not depend on `infra` or `deploy` | call |
