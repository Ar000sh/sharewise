# Microservices in production: one bigger app VM, one data VM

**Date:** 20.12.26 · **Status:** approved by the user on 20.12, built on `feature/production-services` (`plan.md`) · **Builds on:** `docs/specs/2026-11-29-production-deploy/design.md` (today's two VMs), `docs/specs/2026-12-06-microservices-architecture/design.md` (the services, section 12 "Deployment and hosting"), `docs/specs/2026-12-20-microservices-tooling/design.md` (the way there, section 6) · **Reviewed:** builder check, `/edge-case-probe` plan mode (section 8), `/design-review` (section 10)

## 1. Intent

The team moves the five modules out of the modulith at the same time, and every merge to `main` deploys. So production must run the moved services next to the shrinking modulith from the first move on, and the five services with Keycloak, the gateway and RabbitMQ at the end. This design says where each part runs, how each service gets its own database and its passwords, where RabbitMQ runs, how services from other repositories are released, what happens to the data at a move, and what it costs.

### Goals
- Production works during the whole move and for the final presentation in January 2027.
- Database per service as the architecture design defines it: each service has its own database and its own user, with no rights on another's.
- RabbitMQ in production, reachable only by the services.
- The deploy stays what it is today: a green `main` here updates infrastructure and containers, nobody logs in to a VM.
- No move needs a change in `infra/`: five people moving in parallel would otherwise all edit the same files.
- The credit lasts until after the presentation.

### Non-goals
- Keeping the app's data through a move (decided 20.12, section 4). Keycloak accounts are kept.
- Switching production off (decided 20.12, section 7).
- Managed services (ECS, RDS, Amazon MQ), more than one instance of a service, high availability, monitoring (as in the deploy design of 29.11).

### Anti-goals
- A merge that leaves production unable to start because a database, user or password does not exist.
- The credit running out before the presentation.
- A service or RabbitMQ reachable from the internet.

### Constraints
- AWS account limited to eu-north-1 (organization rule); credit **$157 on 20.12** (seen by the user).
- Terraform in `infra/`, deploy through SSM from `.github/workflows/ci.yml`, `deploy/<role>/compose.yml` per VM, as today. The data VM ignores a changed cloud-init and must not be replaced (`infra/vms.tf`: `ignore_changes = [user_data]`, `prevent_destroy`).

## 2. Approaches (decided 20.12: A)

| | Setup | Approx. cost running | Why (not) |
|---|---|---|---|
| **A** | one app VM t3.medium (4 GB) with Caddy, Next.js, Keycloak, RabbitMQ and all services; the data VM t3.micro with Postgres (one database per service) | about $55 a month | same layout and deploy as today with one size changed |
| B | two app VMs (2 × t3.small) splitting the services, the same data VM | about $55 a month | more "distribution", but twice the deploy work and nothing gained in a demo |
| C | ECS Fargate, RDS, Amazon MQ | well over $100 a month | the credit does not allow it |

Prices are estimates for eu-north-1 including disks and public IPs (the design review counted t3.medium ~$31, t3.micro ~$8, disks ~$4, two IPv4 ~$7).

## 3. What runs where

```
internet ──443──► app VM (t3.medium, 4 GB + 2 GB swap)
                   Caddy ──► Next.js (gateway) ──► account, group, expense, settlement, notification
                         └─► Keycloak                 (and the modulith while modules are still in it)
                   RabbitMQ (no host port)            db-init (one-shot, before the services)
                                   │ 5432 (private network only, as today)
                                   ▼
                  data VM (t3.micro, 1 GB + 2 GB swap, unchanged)
                   Postgres: keycloak, sharewise (modulith), sharewise_account, sharewise_group,
                             sharewise_expense, sharewise_settlement, sharewise_notification
```

- **Only Caddy is public** (80, 443), as today. Next.js reaches each service by its compose name (`ACCOUNT_URL=http://account:8081`, ...), as the architecture design asks (section 7). Services and RabbitMQ expose no port on the host. Each service gets the same `extra_hosts: "${PUBLIC_HOST}:host-gateway"` as the backend today, so the token issuer is reached on the VM.
- **Memory on the app VM:** Caddy ~30 MB, Next.js ~150 MB, Keycloak ~500 MB, RabbitMQ ~150 MB, each Java service limited to about 300 MB (`JAVA_TOOL_OPTIONS=-XX:MaxRAMPercentage=75` with a container limit of 384 MB), the modulith while it exists ~500 MB. Together about 3.2 GB at the busiest point of the move; swap covers spikes. Measured after the first move, not assumed.
- **The app VM is replaced once** when it grows to t3.medium and gets the new passwords (section 4). It holds no data (Keycloak's is on the data VM), so this is the same few minutes as any cloud-init change today. The data VM is not touched.

## 4. Databases, passwords and data

- **One Postgres server, one database and one user per service**, named `sharewise_<service>` (`group` alone is an SQL keyword). Each user owns its database and has no rights on the others (`REVOKE CONNECT ... FROM PUBLIC`). The modulith keeps `sharewise` until it is empty; Keycloak keeps `keycloak`.
- **All five are created at once, not one per move** (design review): the list of services is fixed, an empty database costs nothing, and so no move has to add a line anywhere for its database.
- **Passwords: made once, delivered to the app VM only** (decided 20.12). Terraform makes one `random_password` per service and one for RabbitMQ (`for_each` over the fixed list) and writes them into the app VM's `.env` through its cloud-init, as today's passwords are. Approaches considered: SSM Parameter Store (no VM replacement, but IAM changes, the AWS CLI on the VMs and two writers of `.env`), and rebuilding the data VM with a new cloud-init (simplest, but loses Keycloak's accounts and removes `prevent_destroy` for a moment).
- **`db-init`, a one-shot container on the app VM** (`postgres:17`, runs `psql` and exits), runs before the services on every deploy: it creates each missing user and database and sets each user's password from `.env` (`ALTER ROLE ... PASSWORD`), so a changed password is repaired by the next deploy. It logs in as the Postgres admin, so the app VM's `.env` also gets the admin password, which today only the data VM has (accepted: same private network, demo setup). The services wait for it (`depends_on: condition: service_completed_successfully`).
- **One script for production, CI and local development:** `docker/postgres/create-service-databases.sh`. Postgres runs it on a fresh volume (locally and in CI), `db-init` runs it against the data VM on every deploy (`deploy.sh` fetches it), so CI has the same databases and users as production.
- **Data at a move: reset** (decided 20.12). When a module moves out, its data is still in the modulith's `sharewise` database, and a new read copy (expense, settlement) has no rows for the groups that exist, because the joins were announced before the service existed. Carrying data over would need a one-off copy and a first fill per move; instead, after a move is deployed, the app data is reset: a manual workflow `production-reset` drops and recreates the `sharewise*` databases on the data VM and restarts the app's containers. **`keycloak` is not touched**, so everybody keeps their login; the app VM's volumes are not touched, so the HTTPS certificate stays (Let's Encrypt issues only five a week). Demo data is entered after the last move.

## 5. RabbitMQ

- **On the app VM** (decided 20.12), `rabbitmq:4.1-management`, a durable volume, restart unless stopped, no host port: only the containers on the app VM reach it. Why there and not next to Postgres: its password then arrives like the others (section 4), it needs no firewall rule, and it does not compete with Postgres for the data VM's 1 GB.
- The management page (15672) is reached only through an SSM port forward (`aws ssm start-session --document-name AWS-StartPortForwardingSession`), also to look at and requeue dead-lettered messages.
- One user `sharewise` on the default vhost `/` with full permissions, so the library can declare exchanges and queues (the default `guest` works only from localhost). One user for all services: per-service users would be a second access model next to the database one, for no gain in a demo.
- **The services and the modulith** set `SPRING_RABBITMQ_HOST=rabbitmq`, `_USERNAME`, `_PASSWORD`. The modulith needs them from the first move on, because it then sends to and receives from the moved service (tooling design, section 6, step 2). The library declares exchanges and queues itself when a service starts.

## 6. Releasing services from other repositories

- **Every service repository lives under `Ar000sh`** (decided 20.12), with the team as collaborators, and its image `ghcr.io/ar000sh/sharewise-<service>` is public like today's images. A repository under a teammate's own account would push to their namespace, and a new package is private by default, so production could not pull it.
- **`deploy/app/services.env`** lists one image tag per service: `ACCOUNT_TAG=<sha>`, ... A service is released by a pull request here that changes its line. The CI e2e run of that pull request starts exactly these images with the modulith and the frontend, so the app is tested as it will run. On merge, `deploy` starts the same tags. Why a file and not "always the newest image": the newest image would reach production without the e2e run of the whole app; with the file one place says what runs, a release is reviewed, going back is a revert.
- **A move adds, in one pull request here:** the service's line in `services.env`, its compose entry (production and CI), its gateway route and the modulith side of the move. A service not moved yet has none of them. `deploy.sh` fetches every file it uses, so the new files are added to its list.
- **One fixed port per service, everywhere** (local, CI, production): account 8081, group 8082, expense 8083, settlement 8084, notification 8085; the modulith keeps 8080. CI runs the images with host networking (`docker-compose.ci.yml`), where every service on 8080 would collide; one number per service everywhere is simpler than a CI-only override (`docs/specs/2026-12-20-service-repositories/design.md`). The frontend's `*_URL` point at them.
- **The gateway during the move:** Next.js keeps `BACKEND_URL` (the modulith) and routes a path to a service only when that service's URL variable is set; everything else still goes to the modulith.
- **Deploy per service:** `docker compose up -d` already leaves the other containers running when one fails; the deploy job reports it.

## 7. Cost: production stays up (decided 20.12)

- **Production is never switched off during the move**: the team integrates against it all the time, and a stopped production would only add failure cases (a merge that cannot deploy, a forgotten start before a demo). Approach considered: a start/stop workflow (stopped VMs cost about $8 a month), dropped for that reason.
- About $55 a month. The **$157** of 20.12 last until about **mid-March 2027**, well after the presentation (about $80 until then). Before the credit ends the team decides what happens to the account (AWS closes it when the credit is gone).
- An **AWS Budget** with an e-mail alert at $20 and $40 of monthly spend, created **by the user in the console**: it needs the user's e-mail address, which does not belong in the repository, and rights the CI role does not have.

## 8. Failure modes (edge-case probe, plan mode, 20.12)

| # | Case | Who, how often | What happens and what stops it | Mark |
|---|---|---|---|---|
| 1 | **A service image cannot be pulled** | the first release of every service | stopped by the rule of section 6: repositories under `Ar000sh`, public packages; the e2e run of the release pull request fails first otherwise | handled by design |
| 2 | **Too many database connections** | every start once several services run: each pool opens up to 10, Keycloak's default pool is far larger, Postgres allows 100 | the next start fails with "too many clients". `spring.datasource.hikari.maximum-pool-size=5` in the template and the modulith, `KC_DB_POOL_MAX_SIZE=10` for Keycloak | **needs a line in the plan** |
| 3 | **Services start before the data VM is reachable** | every restart of the data VM (AWS maintenance, a resize) | the Spring Boot process exits; `restart: unless-stopped` starts it again until Postgres answers | handled by design |
| 4 | **A password in `.env` and in Postgres differ** | after Terraform recreates a password, rare | `db-init` sets every password on every deploy | handled by design |
| 5 | **RabbitMQ restarts** | every app VM restart or deploy of RabbitMQ | durable queues, persistent messages (Spring AMQP's default); services reconnect; relays keep rows unsent meanwhile | handled by design |
| 6 | **A reset is forgotten after a move** | the person moving a module | the moved service sees no members for existing groups ("not a member"); the move's checklist ends with the reset | handled by the checklist |
| 7 | **App VM short of memory** | as services are added during the move | swap slows it down; container limits keep one service from taking the others with it; next step t3.large (+ ~$30 a month). Measured after the first move | accepted |
| 8 | **Passwords visible** | every deploy | `.env` mode 600, never echoed; cloud-init as today | handled by design |
| 9 | **Credit runs out** | if production runs unwatched for months | the budget alert comes long before | handled by design |

Already handled by the existing pipeline: two merges in a row (concurrency group and `newest-on-main.sh`), an incompatible message (version check and dead letter, tooling design), a broken gateway route (the e2e run).

## 9. Left to the builder
The exact container memory limits after measuring; the compose healthchecks and start order; the Caddy and Next.js routing details; whether t3 instances run with `cpu_credits = "standard"` (check `CPUCreditBalance` after the first move).

## 10. Decisions after the reviews (20.12)

| Finding | Decision | Why |
|---|---|---|
| Builder check: how do new passwords reach the data VM? | they never need to: passwords live on the app VM, `db-init` creates the databases from there | no move touches `infra/`, no new AWS service, the data VM stays as it is |
| Design review A1: the modulith needs RabbitMQ from the first move | added (section 5) | otherwise the first move's modulith never relays |
| Design review A2: CI host networking, every service on 8080 | fixed ports 8081 to 8085 in CI (section 6) | the first release pull request would fail for a reason unrelated to the service |
| Design review A3, A4: a reset is needed at every move; `down -v` on the app VM would delete the certificate | reset as a workflow, only the `sharewise*` databases (section 4) | read copies and stranded tables; Let's Encrypt's limit; logins survive |
| Design review A5: databases per move | all five at once (section 4) | no per-move line, no five-way conflict |
| Design review A6: Parameter Store is accidental | dropped; passwords through the app VM's cloud-init | the reviewer's rebuild of the data VM would lose the Keycloak accounts; the app VM can be replaced without loss |
| Design review A7: Keycloak's pool | capped at 10 (failure mode 2) | its default alone exceeds Postgres's limit |
| Design review C: start/stop workflow over-built | dropped (section 7) | the user decided production stays up |
