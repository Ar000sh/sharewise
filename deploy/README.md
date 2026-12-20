# deploy/

What runs on the three production VMs (design: `docs/specs/2026-11-29-production-deploy/design.md`).

| File | Runs on | What it is |
|---|---|---|
| `deploy.sh` | all three | `deploy.sh <data\|app\|services> <sha> [image-tag]`: fetches this folder's files for the role at `<sha>` and starts the containers (images `<sha>`, or `[image-tag]` for a deploy by hand). Sent by the pipeline through SSM Run Command |
| `app/compose.yml`, `app/Caddyfile` | app VM | Caddy (HTTPS, the only public ports), frontend (the gateway), backend (the modulith), Keycloak, RabbitMQ (5672 for the services VM only) |
| `services/compose.yml` | services VM | the one-shot `db-init` and every service moved out of the modulith (design 2026-12-20-microservices-deployment) |
| `services/services.env` | services VM, CI e2e | the image tag of every moved service: what runs |
| `reset.sh` | all three | `reset.sh <data\|services\|app>`, run by the workflow `production-reset` after a module moved: empties the app's databases (never `keycloak`) and restarts the services and the modulith |
| `../docker/postgres/create-service-databases.sh` | services VM (`db-init`), also local and CI | creates each service's database and user on the data VM and sets their passwords |
| `data/compose.yml`, `data/init-keycloak-db.sh` | data VM | Postgres with the databases `sharewise`, `keycloak` and one `sharewise_<service>` per service (made by `db-init`) |

The VMs themselves and `/opt/sharewise/.env` (passwords, addresses) come from Terraform in `infra/`.
