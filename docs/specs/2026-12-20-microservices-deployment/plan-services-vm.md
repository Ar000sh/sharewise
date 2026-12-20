# A separate services VM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five services run on their own VM (t3.small, 10.20.1.6) next to the app VM and the data VM, because the AWS Free Plan refuses t3.medium (design section 2, C, decided 21.12).

**Architecture:** Terraform adds the services VM, its security group and three rules; `db-init` and `services.env` move to `deploy/services/`; `deploy.sh`, `reset.sh` and both workflows get the third role `services`. No existing VM is replaced.

**Tech Stack:** Terraform 1.15 (AWS), Docker Compose, bash, GitHub Actions.

**Spec:** `docs/specs/2026-12-20-microservices-deployment/design.md` (sections 2 to 6, as changed on 21.12)

**Branch:** `feature/services-vm`

## Global Constraints
- **No change may replace `aws_instance.app` or `aws_instance.data`**: the app VM's cloud-init stays as it is, no security group gets a new `description` (a new description replaces the group), the data VM keeps `prevent_destroy`.
- Services VM: `t3.small` (free-tier eligible), private IP `10.20.1.6`, profile `sharewise-vm`, 2 GB swap, Docker, like the app VM.
- Rules: services VM → app VM 5672 and 443 (by CIDR `10.20.1.6/32`); app VM → services VM 8081-8085 (by CIDR `10.20.1.4/32`); services VM → data VM 5432 (by the services group). App and services groups never refer to each other (a cycle).
- Deploy order: data, app, services. Reset order: data, services, app.

## Review Focus
1. The plan of the first apply → only additions and in-place updates; `terraform plan` must show no `must be replaced` for app or data (checked by reading the plan in CI's apply log, Task 4).
2. RabbitMQ published on the app VM → reachable from the services VM only, never from the internet (the app group allows 5672 only from `10.20.1.6/32`).
3. A deploy before any service moved → the services VM runs only `db-init`, which exits 0.

---

### Task 1: Terraform: the services VM and its rules
- [ ] `infra/network.tf`: group `services` (ingress 8081-8085 tcp from `10.20.1.4/32`, egress all); app group gets inline ingress 5672 from `10.20.1.6/32` (443 is already open to everyone for Caddy); data group gets inline ingress 5432 from `aws_security_group.services.id`. Descriptions unchanged.
- [ ] `infra/cloud-init-services.yaml.tftpl` (new): swap, Docker, `/opt/sharewise/.env` with `PUBLIC_HOST`, `APP_HOST=10.20.1.4`, `DB_HOST`, `DB_PASSWORD` (the Postgres administrator, for `db-init`), `RABBITMQ_PASSWORD`, the five `SHAREWISE_<SERVICE>_DB_PASSWORD`.
- [ ] `infra/vms.tf`: `aws_instance.services` (as the app VM: `user_data_replace_on_change`, `ignore_changes = [ami]`, no data on it); `infra/variables.tf`: `services_instance_type` default `t3.small`; `infra/outputs.tf`: `services_instance_id`.
- [ ] Verify: `terraform fmt -check -recursive infra && terraform validate`; render the new template with `terraform console` and sample values. Commit `feat(infra): a services VM next to the app VM`.

### Task 2: Compose, deploy.sh and reset.sh with the role services
- [ ] `deploy/services/compose.yml` (new): `db-init` (moved from the app VM, `PGHOST: ${DB_HOST}`) and the commented example block of a service (moved, with `SPRING_RABBITMQ_HOST: ${APP_HOST}`, `extra_hosts: "${PUBLIC_HOST}:${APP_HOST}"`, `ports: "8083:8083"`). `deploy/services/services.env` (moved from `deploy/app/`).
- [ ] `deploy/app/compose.yml`: without `db-init` and the example; RabbitMQ `ports: "5672:5672"` with the comment that only the services VM may reach it; a commented `EXPENSE_URL: http://10.20.1.6:8083` line at the frontend for a move to copy.
- [ ] `deploy/deploy.sh`: role `services` fetches its compose, `services.env` and the database script; `app` no longer fetches them.
- [ ] `deploy/reset.sh`: roles `data` (unchanged), `services` (run `db-init`, restart running services, `--no-deps`), `app` (restart the modulith only). The image tag for the compose interpolation is not needed on the services VM (its images come from `services.env`).
- [ ] Verify: `compose config -q` for both files with dummy env files; `bash -n` both scripts. Commit `feat(infra): db-init and the services on the services VM`.

### Task 3: Workflows and docs
- [ ] `.github/workflows/ci.yml`: deploy loop `data app services`; e2e `--env-file deploy/services/services.env` (start and failure-log steps).
- [ ] `.github/workflows/production-reset.yml`: loop `data services app`.
- [ ] Docs: `RUNNING.md` (VM table, services VM), `deploy/README.md`, `docs/moving/README.md` step 7 (paths), `docker-compose.ci.yml` header (path). Grep for `deploy/app/services.env`.
- [ ] Verify: both workflows parse; push gate. Commits `chore(ci): deploy and reset the services VM`, `docs(shared): the services VM`.

### Task 4: Pull request, merge (user's go), check production
- [ ] Reviews (whole branch), pull request, CI green; merge only with the user's go.
- [ ] After the merge: the `infra` log shows `aws_instance.services` created and **no** `must be replaced` for app or data; `deploy` green for all three roles; on the services VM `db-init` exited 0; from the services VM `nc -z 10.20.1.4 5672`, `nc -z 10.20.1.4 443`, `nc -z 10.20.1.5 5432` succeed; the site answers.
