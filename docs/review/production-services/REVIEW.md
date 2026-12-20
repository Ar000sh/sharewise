# Review: production wiring for the services

Branch `feature/production-services`. Before: production had no RabbitMQ, no service databases and no way to run a service from another repository. Now: production can run every service moved out of the modulith, each with its own database, behind the same gateway. New: RabbitMQ and the one-shot `db-init` on the app VM (t3.medium), `deploy/app/services.env`, the gateway's routing table, the `production-reset` workflow.

## Features and where to start

No user-facing feature: the app behaves exactly as before until the first module moves. Start with the design (`docs/specs/2026-12-20-microservices-deployment/design.md`), then:

| What it does | Start at | Checked by |
|---|---|---|
| **Make the passwords and the bigger VM** | `infra/secrets.tf` (`service_db`, `rabbitmq`) → `infra/vms.tf` → `infra/cloud-init-app.yaml.tftpl` | `terraform validate`; template rendered with sample values |
| **Create the service databases on every deploy** | `deploy/app/compose.yml` (`db-init`) → `docker/postgres/create-service-databases.sh` | run against local Postgres: password repaired, remote run, fresh volume, isolation |
| **Run RabbitMQ** | `deploy/app/compose.yml` (`rabbitmq`, `hostname`) | `compose config`; checked on the VM after the merge |
| **Release a service** | `deploy/app/services.env` → `deploy/deploy.sh` (fetch, second `--env-file`) → the commented `expense` block in `deploy/app/compose.yml` | `compose config`; the e2e start step in `.github/workflows/ci.yml` |
| **Route a path to its service** | `frontend/src/lib/backend.ts` (`backendBase`, `SERVICE_ROUTES`) | `backend.test.ts` (3 cases) |
| **Reset the app data after a move** | `.github/workflows/production-reset.yml` → `deploy/reset.sh` | the SQL against a throwaway Postgres; the app part only on the VM |

```mermaid
sequenceDiagram
  participant CI as main pipeline
  participant T as Terraform
  participant A as app VM (new, t3.medium)
  participant D as data VM (unchanged)
  CI->>T: apply: replace app VM, .env with the new passwords
  CI->>D: deploy.sh data (Postgres as before)
  CI->>A: deploy.sh app: fetch compose, services.env, db script
  A->>D: db-init: create sharewise_<service>, set passwords
  A->>A: RabbitMQ, Keycloak, modulith, frontend (+ every service in services.env)
```

## Know these before you read

- **The app VM is replaced once by the first apply** (new size, new cloud-init); it holds no data, the Elastic IP moves with it, the data VM must show no change in the apply log.
- **All five databases are made at once** and passwords live only in the app VM's `.env`, so no move touches `infra/`.
- **`db-init` runs on every deploy and sets every password again**; nothing waits for it until a service does.
- **RabbitMQ has a fixed `hostname`**, otherwise a recreated container starts with an empty broker.
- **The reset's `confirm` input reaches the shell only as an environment variable** (no injection with the AWS role).
- Full reasons: the design; open review notes: "Deferred" below.

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D origin/main...HEAD -- infra deploy docker/postgres       # what production gets
$D origin/main...HEAD -- .github frontend/src/lib           # pipeline, reset, gateway
cd frontend && npx vitest run src/lib/backend.test.ts
```

## Open

- After the merge: read the `infra` log (only `aws_instance.app` replaced), then on the app VM `docker compose ps` (rabbitmq up, db-init exited 0) and on the data VM the list of databases.
- `reset.sh app` runs for real only at the first reset after the first move.
- Deferred minors: `restart --no-deps` in `reset.sh`; a reset can cancel a waiting deploy (same concurrency group); the e2e failure-log step needs `--env-file`; the service list is written in four places.
