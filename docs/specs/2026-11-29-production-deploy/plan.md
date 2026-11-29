# Production deploy: implementation plan

> **Revised 29.11 for AWS** (the Azure credit ran out; design "History"). Tasks 1 and 3 stand as built. The section
> "AWS revision" at the end replaces Tasks 2 (realm part), 4, 5 and 6; the Azure text below is kept as the record.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ShareWise reachable at `https://sharewise-demo.polandcentral.cloudapp.azure.com`, on two Azure VMs, with
Terraform and the container deploy both run by the CI pipeline on every green `main`.

**Architecture:** App VM (Caddy, frontend, backend, Keycloak) and data VM (Postgres) in one VNet. Terraform in `infra/`
builds them; cloud-init installs Docker and writes `/opt/sharewise/.env`. The pipeline runs `terraform apply`, then
`az vm run-command` executes `deploy/deploy.sh <role> <sha>` on each VM, which fetches that role's compose files at the
SHA and starts the SHA-tagged images.

**Tech Stack:** Terraform 1.15 (azurerm 4.x, random, tls), Ubuntu 24.04, Docker Compose, Caddy 2, Keycloak 26.8.1,
Postgres 17, GitHub Actions with OIDC to a user-assigned managed identity.

**Spec:** `docs/specs/2026-11-29-production-deploy/design.md` (read it first; decisions P1-P13, failure modes F1-F10).

## Global Constraints

- Region `polandcentral`. App VM `Standard_B2ls_v2`, data VM `Standard_B2ts_v2`, image Canonical `ubuntu-24_04-lts` / `server`.
- Resource groups `rg-sharewise` (app) and `rg-sharewise-tfstate` (state, identity); identity `id-sharewise-ci`.
- VNet `10.20.0.0/16`, subnet `10.20.1.0/24`, app `10.20.1.4`, data `10.20.1.5`. DNS label `sharewise-demo`.
- Public inbound: 80 and 443 on the app VM only. No port 22 rule anywhere.
- Images `ghcr.io/ar000sh/sharewise-backend:<sha>` and `ghcr.io/ar000sh/sharewise-frontend:<sha>`, never `latest`.
- Keycloak `quay.io/keycloak/keycloak:26.8.1`, `postgres:17`, `caddy:2`.
- No secret in the repo or in GitHub: passwords come from `random_password` in Terraform only.
- Comments and docs follow `docs/conventions/03` (explain why); commits `<type>(<scope>): <subject>` with the
  `Co-Authored-By` trailer; never `--no-verify`; keep line endings (edit tools, not `sed -i`).

## Review Focus

1. A visitor opening `http://` first: must be redirected and the session cookie must never travel over plain HTTP (F1, Task 1 test + Caddy HSTS in Task 3).
2. `/realms/master/...` and `/admin/...` from the internet: must answer 404 (F2, Task 7 check).
3. First deploy onto a VM whose cloud-init is still running: must wait, not fail (F3, `cloud-init status --wait` in Task 3, observed in Task 7).
4. Two merges close together: one rollout at a time, newest SHA wins (F4, Task 6).
5. A Terraform change touching the data VM: the plan must fail instead of replacing it (F5, Task 4 check with a throwaway edit).

---

### Task 1: Secure session cookies (F1)

**Files:**
- Modify: `frontend/src/lib/session.ts:36,41,57,62`
- Test: `frontend/src/lib/session.test.ts`

- [ ] **Step 1: Write the failing test** in `session.test.ts`, next to `isHttpOnlyAndSameSiteLaxAndReadsBackFromARequest`:
  `isSecureSoTheTokensNeverTravelOverPlainHttp`: each of `sessionCookie(tokens)`, `clearedSessionCookie()`, the login-flow
  cookie and its cleared form contains `"; Secure"`.
- [ ] **Step 2:** `cd frontend && npx vitest run src/lib/session.test.ts` → FAIL on the new test.
- [ ] **Step 3:** add `; Secure` to the four Set-Cookie strings. Comment above `sessionCookie` gets one line why (F1:
  browsers treat `http://localhost` as secure, so development and e2e still work).
- [ ] **Step 4:** `npx vitest run src/lib/session.test.ts` → PASS; `npm run lint && npm run typecheck` green.
- [ ] **Step 5:** commit `fix(frontend): session cookies are Secure (F1)`.

### Task 2: Realm allows the production address; infra pushes skip the backend tests

**Files:**
- Modify: `docker/keycloak/sharewise-realm.json` (client `sharewise-web`: `redirectUris`, `webOrigins`, and the
  `post.logout.redirect.uris` attribute if present)
- Modify: `.githooks/gate-groups.mjs`, `.githooks/gate.mjs` (`CHECKS.repo`)
- Test: `.githooks/gate-groups.test.mjs`

- [ ] **Step 1:** add `https://sharewise-demo.polandcentral.cloudapp.azure.com/*` to `redirectUris` and
  `https://sharewise-demo.polandcentral.cloudapp.azure.com` to `webOrigins` (and to the post-logout attribute in the
  same format as the localhost entries). Keep the file's line endings.
- [ ] **Step 2: Write the failing test** `anInfraOnlyPushSkipsTheBackendTests`:
  `groupsToRun(['infra/vms.tf', 'deploy/app/compose.yml'])` deep-equals `['repo']`.
- [ ] **Step 3:** `node --test .githooks/gate-groups.test.mjs` → FAIL.
- [ ] **Step 4:** in `groupsToRun`, files under `infra/` and `deploy/` do not trigger `backend` (they are not used by
  any backend test). Update the comment of `aChangeOutsideBothAppsRunsTheBackendToBeSafe` only if it now lies.
- [ ] **Step 5:** `node --test .githooks/gate-groups.test.mjs` → PASS. Commit
  `chore(keycloak): realm allows the production address` (realm only) and
  `chore(gate): infra and deploy pushes skip the backend tests`.

### Task 3: Compose files, Caddyfile and the deploy script

**Files:**
- Create: `deploy/deploy.sh`, `deploy/app/compose.yml`, `deploy/app/Caddyfile`, `deploy/data/compose.yml`,
  `deploy/data/init-keycloak-db.sh`, `deploy/README.md` (one paragraph: what runs where, link to the design)
- Mark `deploy/deploy.sh` and `init-keycloak-db.sh` executable in git (`git update-index --chmod=+x`), LF endings
  (add `*.sh text eol=lf` to `.gitattributes` if the repo has one, else create it with that line).

**Interfaces:**
- Produces (Task 4 writes it, these files read it): `/opt/sharewise/.env` with
  - data VM: `POSTGRES_PASSWORD`, `KEYCLOAK_DB_PASSWORD`
  - app VM: `PUBLIC_HOST`, `DB_HOST=10.20.1.5`, `DB_PASSWORD`, `KEYCLOAK_DB_PASSWORD`, `KC_ADMIN_PASSWORD`
- Produces (Task 6 calls it): `deploy.sh <app|data> <sha>`, run as root on the VM.

- [ ] **Step 1: `deploy/deploy.sh <role> <sha>`** (bash, `set -euo pipefail`): `cloud-init status --wait` (F3);
  download into `/opt/sharewise/<role>/` the files of `deploy/<role>/` from
  `https://raw.githubusercontent.com/Ar000sh/sharewise/<sha>/` (the app role also `docker/keycloak/sharewise-realm.json`
  into `/opt/sharewise/app/keycloak/`); then
  `IMAGE_TAG=<sha> docker compose --env-file /opt/sharewise/.env -f /opt/sharewise/<role>/compose.yml up -d --pull always --remove-orphans`.
- [ ] **Step 2: `deploy/data/compose.yml`**: service `postgres` (`postgres:17`), `POSTGRES_DB=sharewise`,
  `POSTGRES_USER=sharewise`, `POSTGRES_PASSWORD`, port `5432:5432`, named volume, `init-keycloak-db.sh` mounted into
  `/docker-entrypoint-initdb.d/` (creates role `keycloak` with `KEYCLOAK_DB_PASSWORD` and database `keycloak`),
  `restart: unless-stopped`, log rotation `max-size 10m`, `max-file 3`.
- [ ] **Step 3: `deploy/app/compose.yml`**: services `caddy` (ports 80, 443, volume for `/data`), `keycloak`
  (`start --import-realm`, env as in the design section "What runs on the VMs", realm mounted read-only into
  `/opt/keycloak/data/import`), `backend` and `frontend` (`ghcr.io/ar000sh/sharewise-<app>:${IMAGE_TAG}`, env as in
  the design; `SPRING_DATASOURCE_URL=jdbc:postgresql://${DB_HOST}:5432/sharewise`). Backend, frontend and keycloak get
  `extra_hosts: ["${PUBLIC_HOST}:host-gateway"]`, so their calls to the public issuer go straight to Caddy on the same
  VM instead of out through the public IP (resolves the hairpin question of the design; call). All
  `restart: unless-stopped`, same log rotation.
- [ ] **Step 4: `deploy/app/Caddyfile`**: site `{$PUBLIC_HOST}`; `header Strict-Transport-Security "max-age=31536000"`;
  `/realms/sharewise/*` and `/resources/*` → `keycloak:8080`; `/realms/*` and `/admin*` → `respond 404` (F2);
  everything else → `frontend:3000`. Comment why the master realm is closed.
- [ ] **Step 5: Verify** with a throwaway env file in the scratchpad:
  `docker compose --env-file <tmp.env> -f deploy/app/compose.yml config -q` and the same for `deploy/data/compose.yml`
  → exit 0; `docker run --rm -v "$PWD/deploy/app:/etc/caddy" -e PUBLIC_HOST=example.org caddy:2 caddy validate --config /etc/caddy/Caddyfile`
  → `Valid configuration`; `bash -n deploy/deploy.sh` → no output.
- [ ] **Step 6:** commit `feat(deploy): compose files, Caddyfile and deploy script for the two VMs`.

### Task 4: Terraform and the bootstrap script

**Files:**
- Create: `infra/bootstrap.sh`, `infra/providers.tf`, `infra/backend.tf`, `infra/variables.tf`, `infra/network.tf`,
  `infra/vms.tf`, `infra/secrets.tf`, `infra/cloud-init-app.yaml.tftpl`, `infra/cloud-init-data.yaml.tftpl`,
  `infra/outputs.tf`
- Modify: `.gitignore` (`infra/.terraform/`, `*.tfstate*`, `*.tfvars`; keep `.terraform.lock.hcl` committed)

**Interfaces:**
- Consumes: the `.env` keys of Task 3.
- Produces (Task 6): outputs `app_vm_name`, `data_vm_name`, `resource_group`, `public_url`; backend config needs
  `-backend-config=storage_account_name=<TFSTATE_ACCOUNT>`; variable `subscription_id`.

- [ ] **Step 1: `infra/bootstrap.sh`** (run once by the user after `az login`; idempotent with `az ... create`):
  creates `rg-sharewise-tfstate` and `rg-sharewise` in `polandcentral`, storage account `stsharewisetf<5 random
  lowercase>` (`--allow-blob-public-access false --min-tls-version TLS1_2`), container `tfstate`, identity
  `id-sharewise-ci` with federated credential `github-main` (issuer `https://token.actions.githubusercontent.com`,
  subject `repo:Ar000sh/sharewise:ref:refs/heads/main`, audience `api://AzureADTokenExchange`), roles Contributor on
  `rg-sharewise` and Storage Blob Data Contributor on the storage account, and the user's own Storage Blob Data
  Contributor on it (for local `terraform plan`). Prints `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
  `AZURE_SUBSCRIPTION_ID`, `TFSTATE_ACCOUNT`. Header comment: why the identity lives outside Terraform (P8).
- [ ] **Step 2: providers and backend:** azurerm `~> 4.0` with `features {}`, `subscription_id = var.subscription_id`,
  `resource_provider_registrations = "none"` (the CI identity has no subscription rights); random, tls. Backend
  `azurerm` with `resource_group_name = "rg-sharewise-tfstate"`, `container_name = "tfstate"`,
  `key = "sharewise.tfstate"`, `use_azuread_auth = true`; the account name comes from `-backend-config`.
- [ ] **Step 3: network:** data source `rg-sharewise`; VNet and subnet from the constraints with
  `default_outbound_access_enabled = true` (F7); app NSG allowing 80 and 443 from `Internet`; data NSG allowing 5432
  from `10.20.1.0/24`; static Standard public IP with `domain_name_label = "sharewise-demo"`; two NICs with the static
  private IPs.
- [ ] **Step 4: secrets and VMs:** `random_password` (32, `special = false`) for `postgres`, `keycloak_db`,
  `keycloak_admin`; `tls_private_key` (RSA 4096) only because Azure requires a key for a Linux VM (never used, no
  port 22; say so in a comment). Two `azurerm_linux_virtual_machine` with `custom_data` from the templates. The data
  VM has `lifecycle { prevent_destroy = true, ignore_changes = [custom_data] }` (F5, P9).
- [ ] **Step 5: cloud-init templates:** install Docker (`get.docker.com`), write `/opt/sharewise/.env` (mode 600) with
  the keys of Task 3; data VM also a 2 GB swap file.
- [ ] **Step 6: Gate:** add to `CHECKS.repo` in `.githooks/gate.mjs`:
  `['terraform fmt', 'terraform fmt -check -recursive infra']` and
  `['terraform validate', 'terraform -chdir=infra init -backend=false -input=false && terraform -chdir=infra validate']`.
  Run both → green.
- [ ] **Step 7: Prove the guard (Review Focus 5):** after Task 5's first apply, change the data VM size locally to
  `Standard_B2ls_v2`, `terraform plan` → error `Instance cannot be destroyed`; revert. (Record the output in the PR.)
- [ ] **Step 8:** commit `feat(infra): Terraform for the app and data VM, bootstrap script` (the gate change in the
  same commit, since the checks need `infra/` to exist).

### Task 5: Bootstrap and first apply (needs the user)

- [ ] **Step 1 (user):** `! bash infra/bootstrap.sh` after `az login`; note the printed values.
- [ ] **Step 2:** `gh variable set` for `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `TFSTATE_ACCOUNT`.
- [ ] **Step 3:** from the laptop: `terraform -chdir=infra init -backend-config=storage_account_name=<account>` and
  `terraform -chdir=infra apply -var subscription_id=<id>`; show the plan to the user before `yes`. Expected: both
  VMs created, output `public_url`.
- [ ] **Step 4:** run Task 4 Step 7. Then trigger a first deploy by hand with the current `main` SHA:
  `az vm run-command invoke -g rg-sharewise -n <vm> --command-id RunShellScript --scripts "curl -fsSL https://raw.githubusercontent.com/Ar000sh/sharewise/<branch-sha>/deploy/deploy.sh | bash -s -- <role> <main-sha>"`
  (data first, then app; the branch SHA because `deploy/` is not on `main` yet, the image SHA from `main`).
  Expected: `https://sharewise-demo.polandcentral.cloudapp.azure.com/login` answers 200.

### Task 6: Pipeline jobs `infra` and `deploy`

**Files:**
- Modify: `.github/workflows/ci.yml` (header diagram, `repo` job, two new jobs)

- [ ] **Step 1:** `repo` job gets `hashicorp/setup-terraform@v3` (`terraform_wrapper: false`) before the gate step.
- [ ] **Step 2:** job `infra`: `needs: publish`, same `if` as `publish`, `concurrency: { group: production,
  cancel-in-progress: false }`, `permissions: { id-token: write, contents: read }`; env `ARM_USE_OIDC=true`,
  `ARM_USE_AZUREAD=true`, `ARM_CLIENT_ID/TENANT_ID/SUBSCRIPTION_ID` from `vars`, `TF_VAR_subscription_id`; runs
  `terraform init -input=false -backend-config=storage_account_name=${{ vars.TFSTATE_ACCOUNT }}` and
  `terraform apply -auto-approve -input=false -lock-timeout=10m`.
- [ ] **Step 3:** job `deploy`: `needs: infra`, same concurrency group and permissions; step 1 exits 0 with a notice
  when `gh api repos/${{ github.repository }}/commits/main --jq .sha` is not `${{ github.sha }}` (F4,
  `GH_TOKEN: ${{ github.token }}`); `azure/login@v2` with the three ids; `az vm run-command invoke` data VM, then app
  VM, with the script of Task 5 Step 4 at `${{ github.sha }}` for both script and images; fail the job when the
  run-command output's stderr ends with an error (`--query "value[].message" -o tsv` and check the exit code the
  script prints); finally poll `https://<public_url>/login` up to 3 min.
- [ ] **Step 4:** `ci-passed` stays unchanged (P13). Update the header comment diagram.
- [ ] **Step 5:** `npx --yes @action-validator/cli .github/workflows/ci.yml` or `actionlint` if available → no errors.
  Commit `ci: terraform apply and deploy to Azure after publish on main`.

### Task 7: Docs, then first rollout through the pipeline

**Files:**
- Modify: `RUNNING.md` (section "Production": URL, how a merge deploys, bootstrap once, `az vm deallocate` to stop
  paying, F8 realm limit, how to read logs with `az vm run-command ... docker compose logs`),
  `docs/specs/2026-11-10-cicd-pipeline/design.md` (one line: the deploy stage now exists, link), `docs/conventions/README.md`
  (enforcement table: terraform checks in the push gate; CI row mentions infra and deploy),
  `docs/01_Requirements_from_Prof.md` (note: Azure for Ex8 is our choice).

- [ ] **Step 1:** write the docs; grep for "no cloud target" and "deploy stage is added" and fix what now lies.
  Commit `docs: production deploy in RUNNING.md, conventions and the CI design`.
- [ ] **Step 2:** `/review-branch`, then `/review-doc`, then `gh pr create`. After the user merges: watch the `main`
  run until `deploy` is green.
- [ ] **Step 3: Checks against production** (paste results in the PR):
  `curl -sI http://<host>/` → 308 to https; `curl -s -o /dev/null -w "%{http_code}" https://<host>/realms/master/.well-known/openid-configuration` → 404;
  same for `/admin/` → 404; register, log in, create a group, record an expense in the browser; the session cookie
  shows `Secure` in the browser's dev tools.

---

## AWS revision (replaces Tasks 2 realm part, 4, 5, 6)

Global constraints for AWS: region `eu-central-1`; app VM `t3.small`, data VM `t3.micro` (variables); Ubuntu 24.04
Canonical AMI (owner `099720109477`, name `ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*`); VPC
`10.20.0.0/16`, subnet `10.20.1.0/24`, app `10.20.1.4`, data `10.20.1.5`; tags `Name=sharewise-app` / `sharewise-data`;
public name `PUBLIC_HOST=<elastic ip with dashes>.sslip.io`; no port 22.

### Task A1: Remove the Azure infrastructure

- [ ] Delete the Azure files in `infra/` (all `.tf`, both templates, `bootstrap.sh`, `.terraform.lock.hcl`), keep the
  gate checks and `.gitignore` entries. Remove the Azure `infra` and `deploy` jobs from `ci.yml` (the `repo` job keeps
  setup-terraform). Revert the Azure host in the realm file. Commit `refactor(build): drop the Azure infrastructure`.

### Task A2: Bootstrap script (`infra/bootstrap.sh`)

**Produces:** bucket `sharewise-tfstate-<account>`, Elastic IP tagged `Name=sharewise-app`, OIDC provider, role
`sharewise-ci`, role + instance profile `sharewise-vm`; prints `AWS_ROLE_ARN`, `AWS_REGION`, `TFSTATE_BUCKET`, `PUBLIC_HOST`.

- [ ] Idempotent `aws` CLI script (reuse what exists: `head-bucket`, `describe-addresses --filters tag:Name`,
  `get-role`, `list-open-id-connect-providers`). Bucket: versioning on, public access block. Role `sharewise-ci`: trust
  `token.actions.githubusercontent.com` with `aud = sts.amazonaws.com` and `sub = repo:Ar000sh/sharewise:ref:refs/heads/main`;
  inline policy: `ec2:*` in `eu-central-1`, `ssm:SendCommand`, `ssm:GetCommandInvocation`, `ssm:ListCommandInvocations`,
  `ssm:DescribeInstanceInformation`, S3 on the state bucket, `iam:PassRole` on `sharewise-vm` only. Role `sharewise-vm`:
  trust `ec2.amazonaws.com`, managed policy `AmazonSSMManagedInstanceCore`, instance profile of the same name.
- [ ] Verify: `bash -n infra/bootstrap.sh`. Commit with A3.

### Task A3: Terraform for AWS

**Files:** `infra/providers.tf` (aws `~> 6.0`, random, `default_tags { Project = "sharewise" }`), `backend.tf` (s3,
`key = "sharewise.tfstate"`, `region = "eu-central-1"`, `use_lockfile = true`, bucket via `-backend-config`),
`variables.tf`, `network.tf` (VPC, subnet with `map_public_ip_on_launch`, IGW, route table, two security groups),
`vms.tf` (AMI data source, two `aws_instance` with fixed `private_ip`, `iam_instance_profile = "sharewise-vm"`,
`user_data` from the templates, 20 GB gp3; data VM `prevent_destroy` + `ignore_changes = [user_data, ami]`;
`aws_eip_association` of the bootstrap's Elastic IP, found with `data "aws_eip"` by tag), `secrets.tf` (three
`random_password`), both cloud-init templates (as the Azure ones, swap on both VMs), `outputs.tf` (`public_url`).

- [ ] `terraform fmt -check -recursive infra` and the gate's validate → green; provider lock for `linux_amd64` and
  `windows_amd64`.
- [ ] Commit `feat(build): Terraform for the app and data VM on AWS, bootstrap script`.

### Task A4: Bootstrap and first apply (needs the user)

- [ ] User: `aws login`, then `! bash infra/bootstrap.sh`. Check the Free Plan allows `t3.small` / `t3.micro`
  (`aws ec2 run-instances --dry-run`); adjust the variables if not.
- [ ] Put `PUBLIC_HOST` into the realm file (redirect URI, web origin, post-logout), commit
  `chore(keycloak): realm allows the production address`.
- [ ] `gh variable set` for the four values. `terraform init -backend-config=bucket=<bucket>`, `terraform plan`, show it
  to the user, then apply.
- [ ] Prove F5: change the data VM's instance type locally, `terraform plan` → `Instance cannot be destroyed`, revert.
- [ ] First deploy by hand: `aws ssm send-command --document-name AWS-RunShellScript` with
  `curl -fsSL https://raw.githubusercontent.com/Ar000sh/sharewise/<branch-sha>/deploy/deploy.sh | bash -s -- <role> <main-sha>`,
  data then app. Expected: `https://<PUBLIC_HOST>/login` answers 200.

### Task A5: Pipeline jobs `infra` and `deploy` for AWS

- [ ] `infra`: as the Azure job, with `aws-actions/configure-aws-credentials@v4` (`role-to-assume: vars.AWS_ROLE_ARN`,
  `aws-region: vars.AWS_REGION`) and `terraform init -backend-config=bucket=${{ vars.TFSTATE_BUCKET }}`.
- [ ] `deploy`: newest-SHA check as before; instance ids by tag (`aws ec2 describe-instances --filters
  Name=tag:Name,Values=sharewise-<role> Name=instance-state-name,Values=running`); wait until SSM lists the instance;
  `aws ssm send-command` with the `deploy.sh` line; `aws ssm wait command-executed`, then `get-command-invocation`
  prints the output and fails the job unless `Status` is `Success`; data first, then app; then poll
  `https://${{ vars.PUBLIC_HOST }}/login` for up to 3 minutes.
- [ ] actionlint clean. Commit `feat(build): terraform apply and deploy to AWS after publish on main`.

Task 7 (docs, review, PR, checks against production) stays as written, with AWS in place of Azure.
