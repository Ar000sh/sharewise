# The five service repositories and the move guide

**Date:** 20.12.26 · **Status:** approved by the user on 20.12 (setup, conventions in one place, public repositories) · **Builds on:** `docs/specs/2026-12-20-microservices-tooling/design.md` (the way there, section 6), `docs/specs/2026-12-20-microservices-deployment/design.md` (section 6, releasing services)

## 1. Intent

Each team member moves one module out of the modulith into its own service. Before they start, every service repository exists, is set up the same way, builds green and is protected like this one, and a guide says what to do and what to keep in mind during the move. So nobody starts with setup work, and the five services stay alike.

### Goals
- Five public repositories under `Ar000sh`: `sharewise-account`, `sharewise-group`, `sharewise-expense`, `sharewise-settlement`, `sharewise-notification`.
- Each one green from its first commit: the service template, already renamed to the service, its pipeline publishing `ghcr.io/ar000sh/sharewise-<service>`.
- Each one protected like `sharewise`: no direct push to `main`, merge commits only, a green pipeline required.
- The collaborators of `sharewise` with write access: `Pommesfreak`, `ApichanMah`, `dhiacho`, `JoiningwithMattheus`. `HansGroenniger` is added by the user (decided 20.12).
- A move guide that says the steps, the rules and the traps.

### Non-goals
- Moving any module (that is each person's work).
- Wiring the services into production (deployment design, its own plan).

## 2. Decisions

| Question | Decision | Why |
|---|---|---|
| Where the conventions live | **only in `sharewise`** (decided 20.12); every service repository's `CLAUDE.md` points to `../sharewise/docs/conventions/`, so the service repository is cloned next to `sharewise` | one source, nothing drifts; the clone is needed anyway to copy the module's code |
| Visibility | **public** (decided 20.12) | images pull without a login, Actions minutes are free |
| Ports | one fixed port per service **everywhere** (local, CI, production): account 8081, group 8082, expense 8083, settlement 8084, notification 8085; the modulith keeps 8080 (my call) | services run next to the modulith locally and in CI's host network; one number per service instead of a CI-only override (changes deployment design section 6, which said "8080 in production") |
| Local databases | `docker compose up db` creates `sharewise_<service>` with user and password `sharewise_<service>` (local only) on a fresh volume; an existing volume gets them from one command (`RUNNING.md`) (my call) | each person runs their service against its own database from day one, as in production |
| What the template keeps | the ping example until the module moves in; `consumes` empty | the repository builds green from the start; a consumed type without a handler would send every such message to the dead letters |
| Gates in a service repository | `.githooks/pre-commit` (formatter) and `pre-push` (`./mvnw verify`, Docker), enabled with `git config core.hooksPath .githooks`; required check `verify` | the same discipline as here, small enough to read in a minute |
| The image's link to its repository | `LABEL org.opencontainers.image.source` in the Dockerfile, as the backend's (also fixed in the template) | ties the package to the repository, so it shows there and inherits its visibility |

## 3. What each service repository contains

- The template's code, renamed: package `de.hsh.favs.sharewise.<service>`, `<Service>Application`, artifact `sharewise-<service>`, `application.yml` with `sharewise_<service>`, `sharewise.messaging.service: <service>`, `server.port`.
- `CLAUDE.md`: what the service owns, publishes and consumes (architecture design, section 2), where the rules are (`../sharewise/...`), the workflow (branches, pull requests, gates, never `--no-verify`), the commands.
- `docs/MOVING.md`: the checklist of the move for this service, pointing to the guide in `sharewise`.
- `.githooks/`, `.gitattributes` (LF for `mvnw` and shell scripts), `.gitignore`, `.github/workflows/ci.yml`, `README.md`.

## 4. What changes in `sharewise`

- `docs/moving/README.md`: the move guide (the steps of tooling design section 6, the rules, the traps).
- `CLAUDE.md` and `docs/conventions/README.md`: the services phase, the service repositories, the move guide.
- `docker-compose.yml`: the local service databases; `RUNNING.md`: how to create them on an existing volume.
- `service-template/`: the image label, `server.port` as a placeholder.
- Deployment design section 6: fixed ports everywhere.

## 5. Tasks

1. `sharewise` (branch `chore/service-repositories`): template label and port, local service databases, move guide, `CLAUDE.md`, conventions, `RUNNING.md`, deployment design line. Push gate green.
2. Generate the five repositories' content from the template (a script in the scratchpad, not committed: one-time use), and run `./mvnw verify` in each.
3. Create the repositories on GitHub (public), push the first commit, add the ruleset, add the four collaborators.
4. Check: each pipeline green, each image pullable without a login. A package that stays private is switched to public by the user in GitHub's package settings (GitHub has no API for it).
5. Pull request for `sharewise`, merge when green.
