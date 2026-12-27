# Move settlement into its service: Implementation Plan

**Goal:** Balances, the settlement plan and settlement payments are served by `sharewise-settlement` (`:8084`) with its own database (`sharewise_settlement`), fed by messages; the modulith keeps only a shell and answers the group's part until group moves.

**Architecture:** settlement books expenses from `expense.*` events, keeps a read copy of the memberships from `group.member-*`, asks the group with `group.check-payment` before a payment or waiver counts (202, `CHECKING`) and sends the transitional `settlement.member-balance-status-changed` for R11. The modulith's group module answers the check (`CheckPaymentHandler`, `GroupCommandsConfig`); the settlement shell hands the balance message to group (`MemberBalanceStatusChangedHandler`). The gateway routes the settlement paths to `SETTLEMENT_URL`.

**Spec:** `design.md` next to this file.

## Pull requests

| PR | Repository, branch | Summary |
|---|---|---|
| – | `sharewise`, `chore/messages-balance-status-transitional` | the transitional message in `messages.md`; needs the yes of whoever moves group |
| – | `sharewise-settlement`, `feature/move-settlement` | the service: module copied, CHECKING flow, read copy, handlers, 167 tests |
| – | `sharewise`, `feature/move-settlement` | contract (202, `CHECKING`), design and plan, group's check answer, settlement shell, gateway route, UI texts, compose/CI/`services.env`, docs |

## Tasks

- [x] **Contract first** (own commit): record payment and waive debt answer 202 with `CHECKING`; `schema.d.ts` regenerated.
- [x] **Service** (`sharewise-settlement`):
  - [x] module, `shared` types and migrations `V401`–`V403` copied; `V404` replaced by the library's `processed_messages`; `V405` (`change`, `CHECKING`), `V406` (membership read copy);
  - [x] `record` and `waive` save `CHECKING` and send `group.check-payment`; `settlement.group-facts` accepts or deletes with `settlement.payment-not-recorded`; 60 s deadline (`CHECK_TIMED_OUT`);
  - [x] handlers for `expense.recorded`, `-corrected`, `-removed` and `group.member-joined`, `-left`, `-removed`; newest `occurred-at` wins;
  - [x] confirm and waiver booked in the same transaction (D4); every zero-state flip sends the transitional message (D1);
  - [x] ping example removed; `SecurityTest`; `./mvnw verify` green.
- [x] **Modulith** (`sharewise/backend`):
  - [x] `CheckPaymentHandler` and `GroupCommandsConfig` in group, tested through the broker;
  - [x] settlement module deleted except its migrations; shell with `MemberBalanceStatusChangedHandler`, `consumes` entry;
  - [x] `MallorcaSliceTest`, `GroupBalanceStatusTest`, `ProcessedMessagesTest`, `ExpenseControllerTest` no longer read balances; `ConventionTests` counts adjusted.
- [x] **Frontend:** `SETTLEMENT_URL` route with tests; `CHECKING` shown as "Being checked"; waiver texts say it counts once the group has checked it; `.env.example`, `playwright.config.ts`.
- [x] **Deploy and CI:** `deploy/services/compose.yml`, `docker-compose.ci.yml`, `deploy/app/compose.yml`.
- [ ] **`SETTLEMENT_TAG`** in `deploy/services/services.env`: the merge commit of the service pull request (its image exists only after that merge); then the e2e run here.
- [x] **Docs:** `RUNNING.md`, conventions 01, `docs/moving/README.md` (what group's move takes over), `docs/diagram-deltas.md` row 27, the service's `CLAUDE.md` and `docs/MOVING.md`.
- [ ] **After the merge:** Actions → `production-reset` → type `reset`.
