# Production deploy on AWS: two VMs, Terraform and deploy from the pipeline (design)

Date: 2026-11-29. Status: approved for Azure on 29.11, moved to AWS the same day after the Azure for Students credit ran
out (see "History"). Branch `feature/production-deploy`.

## Why

ShareWise runs only on a laptop and in the CI runner. For the demos (P3 on 15.12 and the exercises before it) it must be
reachable on the internet over HTTPS, built from the same images CI tested. The CI design already ends with "images in
the registry; a deploy stage is added when the cloud setup exists (its own design)"
(`docs/specs/2026-11-10-cicd-pipeline/design.md`). This is that design.

**Course context.** The slides name eduDSCloud/Proxmox for Ex8 and mention Azure only as a later hint. Deploying to a
public cloud (now AWS) is our choice, not the professor's; whether Ex8 also needs eduDSCloud is still to be asked.

## Goals, non-goals, anti-goals

Goals
- The app at a public HTTPS address: login (Keycloak), groups, expenses, settle up, inbox, exactly as on `main`.
- A green `main` commit updates the infrastructure (Terraform) and then the running containers, with nobody logging in
  to a VM. No approval step.
- The infrastructure is code (Terraform in this repo).

Non-goals (decided by the user, 29.11)
- Real users. Demo and own testing only: no backups, no password reset or e-mail, registration stays open.
- Monitoring, alerting, a secrets service, a private container registry.
- An approval step before `terraform apply`; automatic shutdown or start/stop buttons (the VMs run 24/7).
- High availability, scaling, zero-downtime deploys. Vercel (see Approaches).

Anti-goals (a failure even if it works)
- Port 22 or any database port open to the internet; the backend or Postgres reachable from the internet.
- A deployed image that CI did not test (the deploy uses the SHA-tagged images the `publish` job pushed, never a rebuild).
- A merge that silently destroys the database (see "Protecting the data VM").

## Constraints

| Constraint | Source | Consequence |
|---|---|---|
| AWS account `671980843528` on the **Free Plan** (`aws freetier get-account-plan-state`, 29.11: $100 left, plan ends 29.05.2027 at the latest): $100 credit (up to $200 with the console's getting-started tasks); ends after 6 months or when the credit is used up; then AWS **closes** the account (a reported 90 days to upgrade before deletion) | AWS Free Tier terms and FAQ, 29.11 (the FAQ also says 12 months; check the console) | Cost per month decides the VM sizes; the end date is a known limit (F11) |
| The Free Plan may allow only some instance types | AWS docs; to check with the CLI before the first apply | Sizes are variables; fallback in "Left to the builder" |
| No free DNS name on AWS; Let's Encrypt refuses `*.amazonaws.com` names | Let's Encrypt policy | Public name `<elastic-ip-with-dashes>.sslip.io` (sslip.io resolves it to the IP; free; Let's Encrypt issues for it) |
| A subnet without NAT gives no internet to a VM without a public IP; a NAT gateway costs ~$35/month | AWS pricing | The data VM gets a public IP with **no inbound rule from the internet** (its one rule admits Postgres from the app VM; the IP serves outbound traffic: Docker, the Postgres image, SSM) |
| Images `ghcr.io/ar000sh/sharewise-{backend,frontend}:<sha>` are public | user, 29.11 (`docker pull` works) | The VMs pull without credentials |
| The Keycloak issuer URL must be the same for the browser, the frontend server and the backend | `docker-compose.ci.yml` header | One public hostname for app and Keycloak |
| The browser never calls the backend; the Next.js route handlers forward every call | `frontend/src/lib/backend.ts` | The backend needs no public route |

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | One VM, everything in docker compose | Cheapest; rebuilding the VM loses the data | rejected by the user |
| **B** | **Two VMs: app (stateless) + data (stateful)** | One more VM; the app VM can be rebuilt at any time without touching data | **chosen by the user, 29.11** |
| C | One VM per part | 4+ VMs, ordered deploys, little gain | rejected |
| D | Managed containers + managed Postgres (ECS/Fargate + RDS, or Azure Container Apps) | Real per-service scaling; more Terraform, Postgres costs even when idle | parked: candidate for the microservices step (P3 change driver) |
| E | Vercel frontend + cloud backend | Preview deploys hit production; backend must be public; Vercel builds an image CI did not test | rejected for now |

Provider, after the Azure credit ran out (29.11):

| Provider | per month (rough) | Fit | Verdict |
|---|---|---|---|
| Azure pay-as-you-go | ~$45–55 | no code change | rejected: most expensive, paid by the user |
| DigitalOcean | ~$36 | no run-command equivalent, so SSH deploy | rejected: the student credit is not on the user's account |
| Hetzner | ~€8–10 | SSH deploy | kept as the fallback when the AWS credit ends |
| **AWS (Free Plan credit)** | ~$37–55, from the credit | **SSM Run Command keeps "no SSH"; GitHub OIDC to an IAM role is standard** | **chosen by the user, 29.11** |

The split in B follows one rule: **what keeps data goes on the data VM, what can be thrown away goes on the app VM.**
Keycloak runs on the app VM but keeps its data in Postgres on the data VM, so users and the realm survive an app-VM
rebuild.

## The design

```
Internet ──https 443 / http 80──> app VM  (Elastic IP, name <ip>.sslip.io; security group: 80, 443 only)
                                   Caddy ──/realms/sharewise/*, /resources/*──> keycloak:8080
                                         └─everything else──────────────────> frontend:3000
                                   frontend ──http──> backend:8080        (docker network only)
                                   backend, keycloak ──5432──┐
                                                             v
                                  data VM  (public IP for outbound only; security group: 5432 from the app VM's
                                            security group, nothing else)
                                   postgres:17   databases: sharewise, keycloak
```

### Bootstrap (once, from the laptop: `infra/bootstrap.sh`)

What must exist before Terraform can run, or must never change, is made once by a script after `aws login`:
- S3 bucket `sharewise-tfstate-<account id>` (versioned, all public access blocked) for the Terraform state; Terraform
  locks with a lock file in the bucket (`use_lockfile`), so no DynamoDB table.
- **The Elastic IP** of the app VM, tagged `sharewise-app`. Made here, not in Terraform, so its address and with it the
  public name `<ip>.sslip.io` never change, even when Terraform replaces the app VM. The realm file needs that name.
- The GitHub OIDC provider (`token.actions.githubusercontent.com`) and the IAM role `sharewise-ci`, assumable only by
  `repo:Ar000sh@127250252/sharewise@1433608528:ref:refs/heads/main` (*changed 30.11:* the repository sends GitHub's
  immutable subject with owner and repository ids, so the name alone was refused; the ids also keep a later owner of
  the same name out), with: EC2 (create and change VMs, network, security groups), SSM send
  command and read its result, read/write on the state bucket, and `iam:PassRole` for the instance role below only.
- The IAM role and instance profile `sharewise-vm` with `AmazonSSMManagedInstanceCore`, so SSM can reach the VMs.

It prints the values the pipeline needs as GitHub repository variables (`AWS_ROLE_ARN`, `AWS_REGION`,
`TFSTATE_BUCKET`, `PUBLIC_HOST`; ids and names, not secrets). Keeping every IAM object out of Terraform means the
pipeline never manages permissions, so it cannot give itself more.

### AWS resources (Terraform, `infra/`, applied by the pipeline)

| Resource | Notes |
|---|---|
| Region `eu-north-1` (Stockholm) | The account belongs to an AWS Organization whose policy denies every other region (an explicit deny in a service control policy for `eu-central-1`, checked 29.11) |
| VPC `10.20.0.0/16`, one public subnet `10.20.1.0/24`, internet gateway, route table | |
| App VM, `t3.small` (2 vCPU, 2 GB, plus 2 GB swap) by default, Ubuntu 24.04 (Canonical AMI, includes the SSM agent) | Elastic IP from the bootstrap attached by Terraform; private IP `10.20.1.4` |
| Data VM, `t3.micro` (2 vCPU, 1 GB, plus 2 GB swap), Ubuntu 24.04 | Public IP for outbound only; private IP `10.20.1.5` |
| Two security groups | app: 80 + 443 from anywhere; data: 5432 from the app security group. No 22 anywhere |
| `random_password` for Postgres `sharewise`, Postgres `keycloak`, Keycloak admin | Written into each VM's `/opt/sharewise/.env` by cloud-init (user data); they live only in the state |

`t3.small` instead of `t3.medium` for the app VM: it halves the biggest cost and Keycloak, Spring Boot and Next.js fit
in 2 GB plus swap for a demo. One variable changes it. (call)

### Protecting the data VM

`terraform apply` runs without a human looking at the plan, so the one resource whose loss costs data guards itself:
- `lifecycle { prevent_destroy = true }` on the data VM: a plan that would replace it fails the pipeline instead.
- `lifecycle { ignore_changes = [user_data, ami] }` on the data VM: editing its cloud-init or a newer Ubuntu image does
  not replace it.

Rebuilding the data VM on purpose means removing the guard in a commit, which is visible in review. The app VM has no
guard: replacing it is harmless by design.

### What runs on the VMs

- **cloud-init (once, at first boot):** install Docker, write `/opt/sharewise/.env` (mode 600) with passwords and
  addresses, a 2 GB swap file.
- **Compose files live in the repo** (`deploy/app/compose.yml` + `deploy/app/Caddyfile`, `deploy/data/compose.yml` +
  its init script). The deploy downloads them from `raw.githubusercontent.com` at the deployed SHA (the repo is public),
  so they are versioned with the code and changing one does not touch cloud-init.
- **Data VM:** `postgres:17`, data in a named volume, an init script that creates the `keycloak` database and user
  next to `sharewise`. `restart: unless-stopped`.
- **App VM:**
  - `caddy:2`: automatic Let's Encrypt certificate for the sslip.io name. Routes only `/realms/sharewise/*` and
    `/resources/*` to Keycloak, everything else to the frontend; `/realms/master` and `/admin` are not routed (F2).
  - `keycloak` 26.8.1 in production mode: `start --import-realm`, `KC_DB=postgres` on the data VM,
    `KC_HOSTNAME=https://<host>`, `KC_PROXY_HEADERS=xforwarded`, `KC_HTTP_ENABLED=true` (TLS ends at Caddy).
  - `backend`: `ghcr.io/ar000sh/sharewise-backend:<sha>` with `SPRING_DATASOURCE_URL=jdbc:postgresql://10.20.1.5:5432/sharewise`,
    user, password, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI=https://<host>/realms/sharewise`.
  - `frontend`: `ghcr.io/ar000sh/sharewise-frontend:<sha>` with `APP_URL=https://<host>`, `BACKEND_URL=http://backend:8080`,
    `KEYCLOAK_ISSUER=https://<host>/realms/sharewise`, `KEYCLOAK_CLIENT_ID=sharewise-web`.
  - Backend and frontend resolve `<host>` to the VM itself (`extra_hosts: host-gateway`), so their calls to the issuer
    stay on the VM. All `restart: unless-stopped`.
- **Realm file:** `docker/keycloak/sharewise-realm.json` gets `https://<host>/*` as redirect URI and web origin next to
  the localhost ones, once the bootstrap has printed the name. Keycloak imports it only while the realm does not exist
  yet (F8).

### The pipeline (`ci.yml`)

```
pull request:  backend, frontend, repo (now also terraform fmt -check + validate) → images → e2e
main:          ... → e2e → publish → infra → deploy
```

| Job | What it does |
|---|---|
| `repo` (existing) | adds `terraform fmt -check` and `terraform validate` as its own steps, in CI only (P15) |
| `infra` (new, main only, after `publish`) | assume `sharewise-ci` through OIDC (`aws-actions/configure-aws-credentials`), `terraform init` + `terraform apply -auto-approve -lock-timeout=10m` |
| `deploy` (new, main only, after `infra`) | skip when `github.sha` is no longer the head of `main` (F4); `aws ssm send-command` (`AWS-RunShellScript`) on the data VM, then the app VM: `deploy.sh <role> <sha>`; wait for the command and fail on its exit code; then wait until `https://<host>/login` answers |

`infra` and `deploy` share the concurrency group `production` with `cancel-in-progress: false`: one rollout at a time,
and GitHub drops an older run that is still waiting when a newer one arrives (F4). `ci-passed` (the required check)
does **not** wait for `infra` or `deploy` (P13).

## Cost (rough list prices, not checked today; Stockholm is about the same as Frankfurt)

| Item | per month |
|---|---|
| App VM `t3.small` | ~$17 |
| Data VM `t3.micro` | ~$9 |
| Two public IPv4 addresses (Elastic IP and the data VM's) | ~$7 |
| Two 20 GB gp3 disks | ~$4 |
| **Total** | **~$37**, from the credit: $100 lasts about 2.5 months, $200 about 5 |

With `t3.medium` for the app VM it is about $55.

## Later

- **Microservices (Ex9–11):** an extracted service is one more container on the app VM, its own database on the data
  VM, RabbitMQ on the data VM. A bigger app VM is one variable; ECS/Fargate (D) is the P3 change-driver story.
- **When the credit or the Free Plan ends:** upgrade the account (pay) or move to Hetzner: `deploy/` stays, `infra/`
  and the deploy job change (SSH instead of SSM).

## Failure modes (`/edge-case-probe` plan mode, 29.11; revised for AWS)

Ranked by impact × likelihood. Only cases that can really happen through the pipeline or a visitor.

| # | Case | Who hits it, how often | What happens | What stops it | Mark |
|---|---|---|---|---|---|
| F1 | **The session cookie has no `Secure` flag** (`sessionCookie` in `frontend/src/lib/session.ts`) | Anyone who types the address without `https://` on a shared network: the first request goes to port 80 with the cookie in clear text before Caddy redirects | Tokens readable on the network; someone else can act as that user for a week | `Secure` on the session cookie and the login-flow cookie, always (browsers accept it on `http://localhost`) | **needs a test** (done) |
| F2 | **Keycloak's `master` realm is public** if Caddy routes all of `/realms/*` | Any bot scanning the internet, daily | Full control over users and the realm if the admin password falls | Caddy routes only `/realms/sharewise/*` and `/resources/*`; `/realms/*` else and `/admin` get a 404. The admin password is random (32 characters) | **handled by design** (checked with `curl` after the first deploy) |
| F3 | **Deploy reaches a brand-new VM while cloud-init is still installing Docker** | The first deploy, and every time Terraform replaces the app VM | `docker: command not found`, deploy red | `deploy.sh` starts with `cloud-init status --wait` | **handled by design** |
| F4 | **Two merges close together deploy out of order** | The user merges two PRs within ~15 min | State lock conflict; or the older SHA deployed last | One concurrency group `production`; the deploy skips when its SHA is no longer the head of `main`; `-lock-timeout=10m` | **handled by design** |
| F5 | **A Terraform change would replace the data VM** | Editing the data VM in a PR; it applies on merge without review of the plan | Database gone | `prevent_destroy`; `ignore_changes = [user_data, ami]` | **handled by design** (proved once with a throwaway plan) |
| F11 | **The credit or the Free Plan runs out** | Certain, after about 2.5 months ($100) or 6 months at the latest | AWS closes the account; the app is gone; a reported 90 days to upgrade before deletion | Known in advance: the end date is in the console (Billing → Credits) and in `RUNNING.md`; fallback in "Later" | **accepted** |
| F6 | **A failing Flyway migration on the production database** | A migration that passes on the empty Testcontainers database but fails on grown data | Backend crash-loops until a fix is merged | Demo only: fix forward | **accepted** |
| F12 | **sslip.io is down** | Rare; a free third-party DNS service | The name does not resolve; the app is unreachable by name | Demo only; a own domain later if it matters | **accepted** |
| F8 | **Realm changes do not reach production** | Whoever edits `sharewise-realm.json` later | Keycloak imports the file only while the realm does not exist | Known limit in `RUNNING.md`: change by hand, or drop the `keycloak` database | **accepted** |
| F9 | **Open registration on the public internet** | Bots that find the login page | Junk users; they see nothing of other groups | Demo only; switch `registrationAllowed` off by hand if it happens | **accepted** |
| F10 | **Let's Encrypt rate limit** | Replacing the app VM many times a week | No certificate for up to a week | Rebuilds are rare; Caddy falls back to ZeroSSL | **accepted** |

Also considered and not a risk here: the backend and actuator are not routed, so not public; the passwords never pass
through SSM (only the SHA does); the data VM's public IP accepts no inbound connection at all (no rule in its security
group); the backend starting before Keycloak is fine because the keys are fetched on the first token (F13).

## Left to the builder

- Check which instance types the Free Plan allows (`aws ec2 describe-instance-types` / a dry-run launch). If `t3.small`
  or `t3.micro` is refused, take the allowed size closest to it and note the cost.
- The SSM agent registers a minute or two after boot; the deploy waits for it (`aws ssm describe-instance-information`
  shows the VM) before sending the command.

## Docs that change with it

`RUNNING.md` (a "Production" section: bootstrap, the URL, how a deploy happens, the credit end date, how to read logs
through SSM), the CI design and the header of `ci.yml`, the conventions README enforcement table,
`docs/01_Requirements_from_Prof.md` (note: the cloud for Ex8 is our choice).

## History

- 29.11: designed and approved for Azure (Poland Central, two B-series VMs, `az vm run-command`, managed identity).
  Tasks 1-4 and 6 were built for it. The bootstrap then failed: the Azure for Students credit was used up and the
  subscription read-only. The user chose AWS with its Free Plan credit; the Azure Terraform and pipeline jobs are
  replaced, everything in `deploy/` and the cookie fix stay.

## Decisions

| # | Decision | Who |
|---|---|---|
| P1 | A public cloud, not Vercel, for now | user, 29.11 |
| P2 | Two VMs: app (stateless) and data (stateful) | user, 29.11 |
| P3 | Demo only: no backups, password reset or monitoring | user, 29.11 |
| P4 | No SSH; deploy by SSM Run Command; only 80 and 443 public | user, 29.11 (Azure: run-command; AWS keeps it) |
| P5 | AWS `eu-north-1` (the only region the organization allows); app `t3.small`, data `t3.micro` | user chose AWS, 29.11; sizes: call |
| P6 | Terraform and deploy both run in the pipeline on `main`, no approval step | user, 29.11 |
| P7 | No automatic shutdown; VMs run 24/7 | user, 29.11 |
| P8 | Bootstrap script makes the state bucket, the Elastic IP and every IAM object once; Terraform never manages permissions | call |
| P9 | Data VM guarded by `prevent_destroy` and `ignore_changes` | call |
| P10 | Passwords generated by Terraform, written by cloud-init; no GitHub secrets | call |
| P11 | Compose files in the repo, fetched at the deployed SHA | call |
| P12 | Public name `<elastic ip>.sslip.io`, the Elastic IP made by the bootstrap so the name never changes | call |
| P13 | `ci-passed` does not depend on `infra` or `deploy` | call |
| P14 | Data VM gets a public IP with no inbound rule from the internet instead of a NAT gateway (~$35/month) | call |
| P15 | Terraform checks run in CI only, not in the local push gate (a push must not need Terraform installed) | user, 30.11 (after the review) |
