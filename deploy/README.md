# deploy/

What runs on the two production VMs (design: `docs/specs/2026-11-29-production-deploy/design.md`).

| File | Runs on | What it is |
|---|---|---|
| `deploy.sh` | both | `deploy.sh <app\|data> <sha> [image-tag]`: fetches this folder's files for the role at `<sha>` and starts the containers (images `<sha>`, or `[image-tag]` for a deploy by hand). Sent by the pipeline through SSM Run Command |
| `app/compose.yml`, `app/Caddyfile` | app VM | Caddy (HTTPS, the only public ports), frontend, backend (the modulith), Keycloak, RabbitMQ, the one-shot `db-init`, and every moved service |
| `app/services.env` | app VM | the image tag of every service moved out of the modulith: what runs (design 2026-12-20-microservices-deployment) |
| `reset.sh` | both | `reset.sh <data\|app>`, run by the workflow `production-reset` after a module moved: empties the app's databases (never `keycloak`) and restarts the app containers |
| `../docker/postgres/create-service-databases.sh` | app VM (`db-init`), also local and CI | creates each service's database and user on the data VM and sets their passwords |
| `data/compose.yml`, `data/init-keycloak-db.sh` | data VM | Postgres with the databases `sharewise`, `keycloak` and one `sharewise_<service>` per service (made by `db-init`) |

The VMs themselves and `/opt/sharewise/.env` (passwords, addresses) come from Terraform in `infra/`.
