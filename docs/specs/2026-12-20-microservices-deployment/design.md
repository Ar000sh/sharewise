# Microservices in production: an app VM, a services VM and the data VM

**Date:** 20.12.26 · **Status:** approved by the user on 20.12, built on `feature/production-services` (`plan.md`); changed on 21.12 to a separate services VM (section 2), built on `feature/services-vm` (`plan-services-vm.md`) · **Builds on:** `docs/specs/2026-11-29-production-deploy/design.md` (today's two VMs), `docs/specs/2026-12-06-microservices-architecture/design.md` (the services, section 12 "Deployment and hosting"), `docs/specs/2026-12-20-microservices-tooling/design.md` (the way there, section 6) · **Reviewed:** builder check, `/edge-case-probe` plan mode (section 8), `/design-review` (section 10)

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

## 2. Approaches (decided 20.12: A; changed 21.12 to C, two small VMs)

| | Setup | Cost per month (total, eu-north-1 list prices) | Why (not) |
|---|---|---|---|
| A | one app VM with 4 GB for Caddy, Next.js, Keycloak, RabbitMQ and all services; the data VM with Postgres | t3.medium: ~$51; **refused**: the account's AWS Free Plan launches only free-tier-eligible types, and t3.medium is not one (found when the first apply deleted the old app VM, 20.12; production was down ~40 min). The eligible 4 GB type c7i-flex.large: ~$85 | the simplest layout, but on this plan the most expensive |
| **C** | **the app VM (t3.small) for Caddy, Next.js, Keycloak, RabbitMQ and the modulith; a services VM (t3.small) for the five services; the data VM (t3.micro) with Postgres** | **~$56** | **chosen 21.12**: the cheapest way to 4 GB on the Free Plan, the credit lasts until about mid-March, and services and infrastructure run on separate machines |
| D | one VM per service (5 × t3.micro) next to the app and data VMs | ~$97 | each VM brings its own disk and public address, so it is the most expensive; five more deploy targets and firewall rules |
| E | ECS Fargate, RDS, Amazon MQ | well over $100 | the credit does not allow it |

Prices: EC2 list prices from the AWS pricing API (t3.small $15.8, t3.micro $7.9, c7i-flex.large $66.3 a month) plus about $19 for the data VM's share, disks and public IPv4 addresses. Free-tier-eligible types of this account (21.12): t3.micro, t4g.micro, t3.small, t4g.small, c7i-flex.large, m7i-flex.large.

## 3. What runs where

```
internet ──443──► app VM (t3.small, 10.20.1.4)              services VM (t3.small, 10.20.1.6)
                   Caddy ──► Next.js (gateway) ── 8081-8085 ──► account, group, expense,
                         └─► Keycloak ◄──── 443 (issuer) ────── settlement, notification
                   RabbitMQ ◄──────────── 5672 ───────────────── db-init (one-shot)
                   the modulith (until it is empty)
                        │ 5432                                        │ 5432
                        ▼                                             ▼
                  data VM (t3.micro, 10.20.1.5, unchanged)
                   Postgres: keycloak, sharewise (modulith), sharewise_account, sharewise_group,
                             sharewise_expense, sharewise_settlement, sharewise_notification
```

- **Only Caddy is public** (80, 443), as today. Every other connection runs inside the private network and is allowed by a security group for exactly that pair and port: services VM → app VM on 5672 (RabbitMQ) and 443 (Caddy, for the token issuer); app VM → services VM on 8081 to 8085 (the gateway); services VM → data VM on 5432. The rules between app and services VM name the fixed private address, not the other group, so the two groups do not refer to each other (Terraform cannot create a cycle).
- **Next.js reaches a service by the services VM's private address** (`EXPENSE_URL=http://10.20.1.6:8083`, ...), the architecture design's "fixed private address per service" (section 7). Each service publishes its fixed port on the services VM.
- **The issuer:** each service maps `PUBLIC_HOST` to the app VM's private address (`extra_hosts`), so token checks reach Caddy inside the network, like the modulith's do today on its own VM.
- **Memory:** app VM (2 GB + 2 GB swap): Caddy ~30 MB, Next.js ~150 MB, Keycloak ~500 MB, RabbitMQ ~150 MB, the modulith ~500 MB, about 1.3 GB (measured 20.12: 640 MB free). Services VM (2 GB + 2 GB swap): five services at about 300 MB each (`JAVA_TOOL_OPTIONS=-XX:MaxRAMPercentage=75`, container limit 384 MB), about 1.5 GB. Measured after the first move.
- **No VM is replaced for this change.** The app VM keeps its cloud-init (its `.env` already holds the service passwords from 20.12, now unused there; they leave with its next rebuild). The services VM is new; the data VM gets one more security group rule.

## 4. Databases, passwords and data

- **One Postgres server, one database and one user per service**, named `sharewise_<service>` (`group` alone is an SQL keyword). Each user owns its database and has no rights on the others (`REVOKE CONNECT ... FROM PUBLIC`). The modulith keeps `sharewise` until it is empty; Keycloak keeps `keycloak`.
- **All five are created at once, not one per move** (design review): the list of services is fixed, an empty database costs nothing, and so no move has to add a line anywhere for its database.
- **Passwords: made once, delivered to the VM that uses them.** Terraform makes one `random_password` per service and one for RabbitMQ (`for_each` over the fixed list). The services VM's cloud-init writes the service passwords, the RabbitMQ password and the Postgres administrator's (for `db-init`) into its `.env`; the app VM has the RabbitMQ password (for RabbitMQ and the modulith). Approaches considered: SSM Parameter Store (no VM replacement, but IAM changes, the AWS CLI on the VMs and two writers of `.env`), and rebuilding the data VM with a new cloud-init (simplest, but loses Keycloak's accounts and removes `prevent_destroy` for a moment).
- **`db-init`, a one-shot container on the services VM** (`postgres:17`, runs `psql` and exits), runs before the services on every deploy of the services VM: it creates each missing user and database and sets each user's password from `.env` (`ALTER ROLE ... PASSWORD`), so a changed password is repaired by the next deploy. It logs in as the Postgres administrator, so the services VM's `.env` holds that password too (accepted: same private network, demo setup). The services wait for it (`depends_on: condition: service_completed_successfully`).
- **One script for production, CI and local development:** `docker/postgres/create-service-databases.sh`. Postgres runs it on a fresh volume (locally and in CI), `db-init` runs it against the data VM (`deploy.sh` fetches it), so CI has the same databases and users as production.
- **Data at a move: reset** (decided 20.12). When a module moves out, its data is still in the modulith's `sharewise` database, and a new read copy (expense, settlement) has no rows for the groups that exist, because the joins were announced before the service existed. Carrying data over would need a one-off copy and a first fill per move; instead, after a move is deployed, the app data is reset: the manual workflow `production-reset` drops and recreates the `sharewise*` databases on the data VM, `db-init` makes the service databases again on the services VM, and the services and the modulith restart. **`keycloak` is not touched**, so everybody keeps their login; the app VM's volumes are not touched, so the HTTPS certificate stays (Let's Encrypt issues only five a week). Demo data is entered after the last move.

## 5. RabbitMQ

- **On the app VM**, `rabbitmq:4.1-management`, a durable volume, a fixed `hostname` (it keeps its data under that node name), restart unless stopped. It publishes 5672 on the app VM; the security group lets only the services VM reach it, never the internet.
- The management page (15672) is not published; it is reached only through an SSM port forward, also to look at and requeue dead-lettered messages.
- One user `sharewise` on the default vhost `/` with full permissions, so the library can declare exchanges and queues (the default `guest` works only from localhost). One user for all services: per-service users would be a second access model next to the database one, for no gain in a demo.
- **The services** set `SPRING_RABBITMQ_HOST=10.20.1.4` (the app VM), **the modulith** `rabbitmq` (same VM), both with `_USERNAME` and `_PASSWORD`. The modulith needs them from the first move on, because it then sends to and receives from the moved service (tooling design, section 6, step 2). The library declares exchanges and queues itself when a service starts.

## 6. Releasing services from other repositories

- **Every service repository lives under `Ar000sh`** (decided 20.12), with the team as collaborators, and its image `ghcr.io/ar000sh/sharewise-<service>` is public like today's images. A repository under a teammate's own account would push to their namespace, and a new package is private by default, so production could not pull it.
- **`deploy/services/services.env`** lists one image tag per service: `ACCOUNT_TAG=<sha>`, ... A service is released by a pull request here that changes its line. The CI e2e run of that pull request starts exactly these images with the modulith and the frontend, so the app is tested as it will run. On merge, `deploy` starts the same tags on the services VM. Why a file and not "always the newest image": the newest image would reach production without the e2e run of the whole app; with the file one place says what runs, a release is reviewed, going back is a revert.
- **The deploy has three roles,** in this order: `data` (Postgres), `app` (Caddy, Next.js, Keycloak, RabbitMQ, the modulith), `services` (`db-init`, then the services). The services VM's compose lives in `deploy/services/compose.yml`.
- **A move adds, in one pull request here:** the service's line in `deploy/services/services.env`, its entry in `deploy/services/compose.yml` (production) and `docker-compose.ci.yml` (CI), its URL for Next.js (`<SERVICE>_URL=http://10.20.1.6:<port>` in `deploy/app/compose.yml`), its paths in the gateway's routing table, and the modulith side of the move. A service not moved yet has none of them.
- **One fixed port per service, everywhere** (local, CI, production): account 8081, group 8082, expense 8083, settlement 8084, notification 8085; the modulith keeps 8080. CI runs the images with host networking (`docker-compose.ci.yml`), where every service on 8080 would collide; one number per service everywhere is simpler than a CI-only override (`docs/specs/2026-12-20-service-repositories/design.md`).
- **The gateway during the move:** Next.js keeps `BACKEND_URL` (the modulith) and routes a path to a service only when that service's URL variable is set; everything else still goes to the modulith.
- **Deploy per service:** `docker compose up -d` already leaves the other containers running when one fails; the deploy job reports it.

## 7. Cost: production stays up (decided 20.12)

- **Production is never switched off during the move**: the team integrates against it all the time, and a stopped production would only add failure cases (a merge that cannot deploy, a forgotten start before a demo). Approach considered: a start/stop workflow (stopped VMs cost about $8 a month), dropped for that reason.
- About $56 a month with the services VM. The **$157** of 20.12 last until about **mid-March 2027**, well after the presentation. Before the credit ends the team decides what happens to the account (AWS closes it when the credit is gone).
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
| 7 | **A VM short of memory** | as services are added during the move | swap slows it down; the container limits keep one service from taking the others with it; next step one more t3.small or the eligible c7i-flex.large. Measured after the first move | accepted |
| 10 | **The services VM cannot reach RabbitMQ, Keycloak or Postgres** | a wrong or missing security group rule, at the first move | the service fails to start or rejects every token; found by the check after the first deploy (Task 7 of the plan), not by CI, whose e2e run uses one machine | handled by the post-deploy check |
| 11 | **The services VM is down** | AWS maintenance, a failed rebuild | every path a service took over answers 502 through the gateway; the modulith's paths keep working; the services restart with the VM | accepted |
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
| The first apply (20.12): AWS refused t3.medium on the Free Plan, after deleting the old app VM | back to t3.small the same night (#31); on 21.12 the user chose two small app-side VMs (section 2, C) | the cheapest 4 GB on the Free Plan; a separate services VM; nobody had checked the plan's eligible types, now part of every VM type change |
