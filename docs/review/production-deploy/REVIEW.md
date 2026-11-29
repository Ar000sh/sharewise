# Review: production-deploy

Branch `feature/production-deploy`. Before: the pipeline ended with images on ghcr.io and nothing ran outside a laptop. Now: every green merge into `main` updates two AWS VMs and the app answers at `https://56-228-147-69.sslip.io`. New: `infra/` (Terraform, bootstrap, IAM policies), `deploy/` (what runs on the VMs), two pipeline jobs, the `Secure` cookie.

## Features and where to start

There are no controllers here: the entry points are the pipeline jobs, the files on the VMs and one frontend function.

| Feature | Start at | Then | Test or proof to read |
|---|---|---|---|
| **A merge reaches production** | `.github/workflows/ci.yml` jobs `infra` → `deploy` | `.github/scripts/newest-on-main.sh` → SSM → `deploy/deploy.sh` → `deploy/<app\|data>/compose.yml` | first deploy by hand, 29.11 (`deploy/deploy.sh` output "deployed app at …") |
| **A visitor opens the site** | `deploy/app/Caddyfile` (only `/realms/sharewise/*`, `/resources/*` to Keycloak; `/realms/*`, `/admin` → 404) | `deploy/app/compose.yml` (Keycloak, backend, frontend) | `curl` checks in the PR description |
| **Tokens never over plain HTTP** | `frontend/src/lib/session.ts` `sessionCookie`, `loginFlowCookie` | – | `session.test.ts` `isSecureSoTheTokensNeverTravelOverPlainHttp` |
| **The servers exist** | `infra/vms.tf` (`aws_instance.app`, `aws_instance.data`) | `infra/network.tf` (security groups), `infra/cloud-init-*.yaml.tftpl` | `terraform plan` output in the PR description |
| **Who may change what** (once, by hand) | `infra/bootstrap.sh` | `infra/iam/ci-trust.json`, `ci-permissions.json`, `vm-trust.json` | – |
| **The database survives** | `infra/vms.tf` `lifecycle` of `aws_instance.data` | `deploy/data/compose.yml`, `init-keycloak-db.sh` | `terraform plan -replace=aws_instance.data` → "Instance cannot be destroyed" |

```mermaid
sequenceDiagram
  participant GH as GitHub Actions (main)
  participant AWS as AWS (Terraform, SSM)
  participant VM as app / data VM
  GH->>GH: checks, images, e2e, publish :sha
  GH->>AWS: infra: assume sharewise-ci (OIDC), terraform apply
  GH->>AWS: deploy: ssm send-command (data, then app)
  AWS->>VM: deploy.sh role sha
  VM->>VM: fetch compose files at sha, pull images :sha, up -d
  GH->>VM: wait until https://host/login answers
```

## Know these before you read

- **No SSH, no port 22.** Deploys go through SSM Run Command; only 80 and 443 are open on the app VM.
- **Every IAM object lives in `bootstrap.sh`, not in Terraform.** The pipeline never manages permissions, so it cannot widen its own; the role trusts only `main` of this repository.
- **The data VM guards itself** (`prevent_destroy`, `ignore_changes`): Terraform applies without a human reading the plan.
- **The address comes from an Elastic IP made by the bootstrap**, so `<ip>.sslip.io` (and the realm file entry) never changes when Terraform replaces the app VM.
- **`ci-passed` does not wait for `infra`/`deploy`**; an older `main` run skips both when a newer commit is on `main`.
- **Terraform checks run in CI only**, not in the push gate (decision P15). Full reasons: `docs/specs/2026-11-29-production-deploy/design.md` (decisions P1–P15, failure modes F1–F12).

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D origin/main...HEAD -- .github/workflows/ci.yml     # the two new jobs: a good first read
$D origin/main...HEAD -- infra deploy                 # what is built and what runs on it
git show 656f83a                                      # the review fixes (download first, newest check, stopped VM)
cd frontend && npx vitest run src/lib/session.test.ts
```

## Open

- `infra` and `deploy` have run only by hand so far; the first pipeline run happens on the merge of this branch.
- The name `sharewisefavs.duckdns.org` replaces sslip.io in a follow-up branch (realm, `PUBLIC_HOST`, a Terraform variable, one `kcadm` change).
- Removing the pre-push gate: its own branch `chore/drop-pre-push-gate`.
- The AWS credit ($100) lasts about 2.5 months; the account closes when it ends (F11).
