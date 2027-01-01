# Move group into its service: Implementation Plan

**Goal:** Groups, memberships and invitations are served by `sharewise-group` (`:8082`) with its own database; after stage 2, nobody leaves, is removed or archives while money is still on its way.

**Spec:** `design.md` next to this file.

## Pull requests

| # | Repository, branch | Summary | Waits for | Status |
|---|---|---|---|---|
| 1 | `sharewise`, `chore/messages-balance-status-transitional` | the transitional message (settlement's) | wording "until the saga ships" | no pull request yet |
| 2 | `sharewise-group`, `feature/move-group` | stage 1, the service | – | open |
| 3 | `sharewise`, `feature/move-group` | stage 1, the modulith side, gateway, deploy | 2 merged (its image tag); expense and settlement live | to do |
| 4 | `sharewise-settlement` | the answer to `confirm-zero-balance`, processed references | agreed with settlement | not agreed yet |
| 5 | `sharewise-group` | stage 2, the saga | 3 live, 4 merged | to do |
| 6 | `sharewise-settlement` | stops sending the transitional message | with 5 | to do |
| 7 | `sharewise` | stage 2: contract commit, frontend, both tags, messages.md | 5 and 6 merged | to do |

## Stage 1, the service (pull request 2)

- [x] `api`, `domain`, `application`, `persistence`, `web` and tests copied; `V201` to `V206`.
- [x] `GroupOutbox`: the 8 events and `group.created`, every body tested against messages.md.
- [x] `CheckExpenseHandler`, `CheckPaymentHandler`: tested through the real broker (open, closed, unknown group, former member, stranger, admin).
- [x] `MemberBalanceStatusChangedHandler`: tested through the real broker, also out of order.
- [x] The ping example removed; README and `docs/MOVING.md`.

## Stage 1, the other side (pull request 3)

- [ ] Check sections 4 and 6 of the design against what expense and settlement merged.
- [ ] Gateway: routing test first (group's paths, and those that stay with expense and settlement), then `GROUP_URL` in `SERVICE_ROUTES`.
- [ ] Modulith: delete the group module without a shell, the settlement shell and `GroupCommandsConfig`; keep `V2xx`; adjust `ConventionTests`, `ModularityTests`, `EventSerializationTest`, `MallorcaSliceTest`.
- [ ] Deploy: `GROUP_TAG`, `deploy/services/compose.yml`, `docker-compose.ci.yml`, `deploy/app/compose.yml`, `.env.example`, `playwright.config.ts`, the health wait in CI.
- [ ] `reset.sh app`: stop the modulith, delete `modulith.commands` and `modulith.events` (a missing queue is not an error), start it. The same commands for local brokers in `RUNNING.md`.
- [ ] Docs: `RUNNING.md`, conventions 01, the move guide, `docs/diagram-deltas.md`.
- [ ] e2e green, the user's yes, merge, then `production-reset`.

## Stage 2

- [ ] Contract commit: 202 for leave, remove and archive; `MEMBERSHIP_CHANGE_PENDING`; `Member.status`; `archiving`.
- [ ] Service, tests first: `LEAVING` and the two meanings of "active"; the approval list under the group lock; the saga with its three answers and the deadline; `expense.rejected`; `group.membership-change-refused`.
- [ ] The concurrent cases of design section 9, each with a test.
- [ ] The flag and its handler removed; its columns dropped one release later.
- [ ] Frontend: the change being checked, the longer window, the mark on a LEAVING member.
- [ ] e2e: a refused and a successful leave.
