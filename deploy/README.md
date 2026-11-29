# deploy/

What runs on the two production VMs (design: `docs/specs/2026-11-29-production-deploy/design.md`).

| File | Runs on | What it is |
|---|---|---|
| `deploy.sh` | both | `deploy.sh <app\|data> <sha>`: fetches this folder's files for the role at `<sha>` and starts the containers. Sent by the pipeline through `az vm run-command` |
| `app/compose.yml`, `app/Caddyfile` | app VM | Caddy (HTTPS, the only public ports), frontend, backend, Keycloak |
| `data/compose.yml`, `data/init-keycloak-db.sh` | data VM | Postgres with the databases `sharewise` and `keycloak` |

The VMs themselves and `/opt/sharewise/.env` (passwords, addresses) come from Terraform in `infra/`.
