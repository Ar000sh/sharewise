# Production wiring for the services Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Production can run the moved services: a bigger app VM with RabbitMQ, one database and user per service created on every deploy, releases through `deploy/app/services.env`, a gateway that routes a path to a service once it exists, and a reset workflow for the app data.

**Architecture:** Terraform makes the passwords and the bigger app VM; the app VM's cloud-init carries them in `.env`. `deploy.sh` fetches one more script and `services.env`; the app compose gets RabbitMQ and a one-shot `db-init` that runs the existing `docker/postgres/create-service-databases.sh` against the data VM. The frontend's `proxyToBackend` picks the base URL from a routing table that is empty until the first move. `production-reset` empties the app databases through SSM.

**Tech Stack:** Terraform 1.15 (AWS), Docker Compose, POSIX sh / bash, GitHub Actions, Next.js 16 (TypeScript, Vitest).

**Spec:** `docs/specs/2026-12-20-microservices-deployment/design.md`

**Branch:** `feature/production-services` (from `main` at `68b3154`).

## Global Constraints
- Region eu-north-1; the data VM is never replaced (`prevent_destroy`, `ignore_changes = [user_data]`): no change may need a new data VM.
- App VM `t3.medium`; data VM stays `t3.micro`.
- Databases and users `sharewise_<service>` for account, group, expense, settlement, notification; `keycloak` is never touched by a reset.
- Ports: account 8081, group 8082, expense 8083, settlement 8084, notification 8085, modulith 8080.
- Pools: `SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE=5` for the modulith and every service, `KC_DB_POOL_MAX_SIZE=10` for Keycloak.
- RabbitMQ `rabbitmq:4.1-management` on the app VM, no host port, user `sharewise`, password from Terraform.
- Passwords alphanumeric, 32 characters (as `infra/secrets.tf`); `.env` mode 600, never echoed.
- Never `--no-verify`; keep line endings (`deploy/**/*.sh`, `docker/**/*.sh` are LF); no regexes through heredocs.

## Review Focus
1. A deploy on the existing data VM, whose Postgres volume predates the service databases → `db-init` creates them, a second deploy changes nothing (Task 2 runs the script twice against a volume that already has data).
2. A password changed in Terraform → the next `db-init` sets it (`ALTER ROLE ... PASSWORD` every run); Task 2 checks a changed password logs in.
3. The routing table empty (today) → every path still goes to `BACKEND_URL`, nothing changes for users (Task 4 test).
4. `production-reset` while the app is running → force-drops the app databases, never `keycloak`; services come back with empty tables (Task 5 checks the SQL against the local Postgres).
5. The first apply replaces the app VM → the Elastic IP is associated with the new one and the certificate is fetched once (existing `aws_eip_association`; checked after the merge, Task 7).

---

### Task 1: Terraform: bigger app VM and the new passwords

**Files:**
- Modify: `infra/variables.tf` (app_instance_type default and description), `infra/secrets.tf`, `infra/vms.tf` (templatefile arguments), `infra/cloud-init-app.yaml.tftpl`

**Interfaces:**
- Produces in the app VM's `/opt/sharewise/.env`: `SHAREWISE_ACCOUNT_DB_PASSWORD`, `SHAREWISE_GROUP_DB_PASSWORD`, `SHAREWISE_EXPENSE_DB_PASSWORD`, `SHAREWISE_SETTLEMENT_DB_PASSWORD`, `SHAREWISE_NOTIFICATION_DB_PASSWORD`, `RABBITMQ_PASSWORD`. `DB_PASSWORD` (the `sharewise` user, which is Postgres's admin on the data VM) already exists and is what `db-init` logs in with.

- [ ] **Step 1:** `random_password "service_db"` with `for_each = toset(["account", "group", "expense", "settlement", "notification"])` and `random_password "rabbitmq"`, both `length = 32`, `special = false`. Comment why the list is fixed (design section 4: all five at once, no move touches `infra/`).
- [ ] **Step 2:** pass them to `cloud-init-app.yaml.tftpl` (a map `service_db_passwords` and `rabbitmq_password`) and write the six lines into `.env`; `app_instance_type` default `t3.medium`, description updated (Caddy, Next.js, Keycloak, RabbitMQ, the modulith and the services; design 2026-12-20).
- [ ] **Step 3: Verify:** `terraform fmt -check -recursive infra && terraform -chdir=infra init -backend=false -input=false && terraform -chdir=infra validate` — Expected: `Success! The configuration is valid.`
- [ ] **Step 4: Commit** `feat(infra): t3.medium app VM and the service and broker passwords`.

### Task 2: One database script for local, CI and production

**Files:**
- Modify: `docker/postgres/create-service-databases.sh`
- Test: by hand against the local Postgres (no test framework for shell here; the commands below are the test)

**Interfaces:**
- Produces: the script reads, for each service, `SHAREWISE_<SERVICE>_DB_PASSWORD` (default `sharewise_<service>`, local only) and connects with the standard `PG*` variables when `PGHOST` is set, otherwise as `POSTGRES_USER` to `POSTGRES_DB` (the initdb case). On every run: create the role if missing, **`ALTER ROLE ... PASSWORD`** always, create the database if missing with `REVOKE CONNECT ... FROM PUBLIC`.

- [ ] **Step 1: Write the check first** (it fails today because the password is not set again):
  ```sh
  export MSYS_NO_PATHCONV=1
  docker compose exec -T db psql -U sharewise -d sharewise -c "ALTER ROLE sharewise_expense PASSWORD 'stale'"
  docker compose exec -T db sh /docker-entrypoint-initdb.d/create-service-databases.sh
  docker compose exec -T -e PGPASSWORD=sharewise_expense db psql -h localhost -U sharewise_expense -d sharewise_expense -tAc "select 'login ok'"
  ```
  Expected now: `password authentication failed`.
- [ ] **Step 2: Implement** the variables and the unconditional `ALTER ROLE`; keep `set -eu`, quote the password as a literal (passwords are alphanumeric).
- [ ] **Step 3: Run the check again** — Expected: `login ok`. Then run the script a second time — Expected: no `CREATE DATABASE` in its output. And with `PGHOST` set, from a throwaway container on the compose network:
  `docker run --rm --network sharewise_default -e PGHOST=db -e PGUSER=sharewise -e PGPASSWORD=sharewise -e PGDATABASE=sharewise -e SHAREWISE_GROUP_DB_PASSWORD=Changed123 -v "$PWD/docker/postgres:/s:ro" postgres:17 sh /s/create-service-databases.sh` then log in as `sharewise_group` with `Changed123` — Expected: works; reset it to the local default afterwards by running the script once more.
- [ ] **Step 4: Commit** `feat(infra): the service database script sets passwords and runs remotely`.

### Task 3: App VM compose, deploy.sh and services.env

**Files:**
- Modify: `deploy/app/compose.yml`, `deploy/deploy.sh`, `deploy/README.md`
- Create: `deploy/app/services.env`

**Interfaces:**
- Consumes: Task 1's `.env` keys, Task 2's script.
- Produces: compose services `rabbitmq` and `db-init`; `deploy.sh` fetches `docker/postgres/create-service-databases.sh` to `/opt/sharewise/app/create-service-databases.sh` and `deploy/app/services.env` to `/opt/sharewise/app/services.env`, and runs compose with `--env-file /opt/sharewise/.env --env-file /opt/sharewise/app/services.env`. `services.env` holds one commented line per service (`# EXPENSE_TAG=<commit of sharewise-expense>`) and no active line until the first move.

- [ ] **Step 1:** `rabbitmq`: `rabbitmq:4.1-management`, `RABBITMQ_DEFAULT_USER: sharewise`, `RABBITMQ_DEFAULT_PASS: ${RABBITMQ_PASSWORD:?missing in .env}`, volume `rabbitmq-data`, no `ports`, restart and logging as the others.
- [ ] **Step 2:** `db-init`: image `postgres:17`, `command: sh /scripts/create-service-databases.sh`, mount `./create-service-databases.sh:/scripts/create-service-databases.sh:ro`, env `PGHOST: ${DB_HOST}`, `PGUSER: sharewise`, `PGPASSWORD: ${DB_PASSWORD}`, `PGDATABASE: sharewise` and the five `SHAREWISE_*_DB_PASSWORD`, `restart: "no"`.
- [ ] **Step 3:** `backend` gets (no `depends_on` on `db-init`: the modulith does not use the service databases, and a failing `db-init` must not stop it) `SPRING_DATASOURCE_HIKARI_MAXIMUMPOOLSIZE: "5"` and `SPRING_RABBITMQ_HOST: rabbitmq`, `SPRING_RABBITMQ_USERNAME: sharewise`, `SPRING_RABBITMQ_PASSWORD: ${RABBITMQ_PASSWORD}` (unused until the first move, design section 5); `keycloak` gets `KC_DB_POOL_MAX_SIZE: "10"`.
- [ ] **Step 4:** a commented example block at the end of `services:` for one moved service (expense): image `ghcr.io/ar000sh/sharewise-expense:${EXPENSE_TAG:?set in services.env}`, its `SPRING_DATASOURCE_*` for `sharewise_expense`, the RabbitMQ and pool variables, the issuer, `extra_hosts`, `depends_on` db-init and rabbitmq, `mem_limit: 384m`, `JAVA_TOOL_OPTIONS: -XX:MaxRAMPercentage=75`. A move copies it.
- [ ] **Step 5:** `deploy.sh`: fetch the two new files for the app role, the second `--env-file`.
- [ ] **Step 6: Verify:** in `deploy/app/`, with a scratch env file holding dummy values for every key: `docker compose --env-file <scratch> --env-file services.env -f compose.yml config -q` — Expected: no output, exit 0. `bash -n deploy/deploy.sh` — Expected: no output.
- [ ] **Step 7: Commit** `feat(infra): RabbitMQ, db-init and services.env on the app VM`.

### Task 4: Gateway routing table

**Files:**
- Modify: `frontend/src/lib/backend.ts`, `frontend/src/app/api/auth/callback/route.ts`
- Test: `frontend/src/lib/backend.test.ts`

**Interfaces:**
- Produces: `export function backendBase(path: string, routes?: readonly ServiceRoute[], env?: Record<string, string | undefined>): string` and `export type ServiceRoute = { readonly pattern: RegExp; readonly envVar: string }`, `export const SERVICE_ROUTES: readonly ServiceRoute[] = []` (empty until the first move; a move adds a line and a test). Returns the env value of the first route whose pattern matches and whose variable is set, else `BACKEND_URL`, else `http://localhost:8080`. `proxyToBackend` and the callback use it.

- [ ] **Step 1: Write the failing tests** in `backend.test.ts`:
  - `withNoRoutesEveryPathGoesToTheModulith`: `backendBase("/groups/g1/expenses", [], { BACKEND_URL: "http://backend:8080" })` is `"http://backend:8080"`.
  - `aMatchingRouteWithItsUrlSetGoesToTheService`: with route `{ pattern: /^\/groups\/[^/]+\/expenses/, envVar: "EXPENSE_URL" }` and `EXPENSE_URL=http://expense:8083`, the same path gives `"http://expense:8083"`, and `"/groups/g1"` gives the backend.
  - `aRouteWhoseUrlIsNotSetStillGoesToTheModulith`: the same route without `EXPENSE_URL` gives the backend.
- [ ] **Step 2: Run** `npm test -- src/lib/backend.test.ts` — Expected: FAIL, `backendBase` is not exported.
- [ ] **Step 3: Implement** and use it in `proxyToBackend` (`backendBase(backendPath)`) and in the callback (`backendBase("/me")`). Write the regex in the test file with the editor tools, never through a heredoc.
- [ ] **Step 4: Run** `npm run lint && npm run typecheck && npm test` in `frontend/` — Expected: all green.
- [ ] **Step 5: Commit** `feat(frontend): route a path to its service once it has moved`.

### Task 5: The reset workflow

**Files:**
- Create: `deploy/reset.sh`, `.github/workflows/production-reset.yml`

**Interfaces:**
- Produces: `deploy/reset.sh <data|app>`. `data`: on the data VM, in the Postgres container, `DROP DATABASE IF EXISTS <db> WITH (FORCE)` for `sharewise` and the five `sharewise_<service>`, then `CREATE DATABASE sharewise OWNER sharewise`; never touches `keycloak`. `app`: `docker compose ... run --rm db-init`, then `docker compose ... restart` of every running service except `caddy`, `keycloak` and `rabbitmq` (so Flyway creates the tables again).
- The workflow: `workflow_dispatch` with a required input `confirm` that must equal `reset`; runs only on `main`; the same OIDC role, region and SSM pattern as the `deploy` job (data VM first, then app VM), downloading `deploy/reset.sh` at the workflow's commit; `concurrency: group: production`.

- [ ] **Step 1: Check the data-side SQL against the local Postgres first** (the test): with a table in `sharewise_expense`, run the data part's SQL through `docker compose exec -T db psql -U sharewise -d postgres` — Expected: the six databases dropped while the `sharewise` connection of a second `psql` session is open (FORCE), `sharewise` recreated, `keycloak` (create a local stand-in `keycloak_check` and assert it survives) untouched. Then run `create-service-databases.sh` and see the five back, empty.
- [ ] **Step 2: Implement** `reset.sh` (bash, `set -euo pipefail`, same role check as `deploy.sh`) and the workflow; the failing `confirm` stops the job before any AWS step.
- [ ] **Step 3: Verify:** `bash -n deploy/reset.sh`; the workflow file parses (`node -e` is not allowed for YAML with regexes; use `npx --yes yaml-lint .github/workflows/production-reset.yml` or `python -c "import yaml,sys;yaml.safe_load(open(sys.argv[1]))" <file>`) — Expected: no error.
- [ ] **Step 4: Commit** `feat(infra): production-reset workflow for the app data`.

### Task 6: CI e2e with services.env, docs

**Files:**
- Modify: `.github/workflows/ci.yml` (e2e start step), `docker-compose.ci.yml` (header comment), `RUNNING.md` (Production), `deploy/README.md`, `docs/moving/README.md` (step 7 and 8 now concrete), `docs/specs/2026-12-20-microservices-deployment/design.md` (status: built)

- [ ] **Step 1:** the e2e start step: `docker compose --env-file deploy/app/services.env -f docker-compose.yml -f docker-compose.ci.yml up -d` (the image variables still come from the job's `env`); the header of `docker-compose.ci.yml` says a moved service's CI entry goes here with its port and `services.env` tag.
- [ ] **Step 2:** docs: RUNNING.md "Production" gets RabbitMQ (management page through an SSM port forward, the command), the service databases, `services.env`, `production-reset` (when, what it keeps); the move guide's steps 7 and 8 point to the compose example block, `services.env` and the workflow.
- [ ] **Step 3: Verify:** `docker compose --env-file deploy/app/services.env -f docker-compose.yml -f docker-compose.ci.yml config -q` with `BACKEND_IMAGE=x FRONTEND_IMAGE=y` — Expected: exit 0. Then the push gate on the branch: `node .githooks/gate.mjs pre-push` with the branch's refs — Expected: all groups green.
- [ ] **Step 4: Commit** `docs(shared): running production with services` (docs) and `chore(ci): e2e reads services.env` (CI) separately.

### Task 7: Pull request, merge, check production (needs the user's go to merge)

- [ ] **Step 1:** `/review-branch`, `/review-doc`, pull request, CI green.
- [ ] **Step 2 (stop: the user decides the merge):** after the merge, watch the `main` pipeline: `infra` replaces the app VM (expected: one `aws_instance.app` replaced, **no change to `aws_instance.data`** — read the apply log), `deploy` green, `https://sharewisefavs.duckdns.org/login` answers.
- [ ] **Step 3: Check production** through SSM on the app VM: `docker compose ps` shows `rabbitmq` running and `db-init` exited 0; on the data VM `psql -tAc "select datname from pg_database"` lists the five `sharewise_<service>`; sign in and open a group in the browser.
