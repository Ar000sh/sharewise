# Move expense into its service: Implementation Plan

**Goal:** Recording, correcting, removing and listing expenses are served by `sharewise-expense` (`:8083`) with its own database (`sharewise_expense`), using a local membership read copy for reads and asynchronous command + reply (`group.check-expense` → `expense.group-facts`) for writes.

**Spec:** `design.md` next to this file.

## Pull requests

| PR | Repository, branch | Summary |
|---|---|---|
| 1 | `sharewise-expense`, `feature/move-expense` | Standalone expense service: module copied, 202 PENDING/PendingExpenseChange flow, membership read copy, 5 message handlers, 60 s timeout scheduler, full Postgres + RabbitMQ tests |
| 2 | `sharewise`, `feature/move-expense` | Contract (`202 AcceptedExpense`, `CHANGE_PENDING`), design/plan, modulith `CheckExpenseHandler` + `GroupCommandsConfig` + `group.created` + `expense` shell (migrations kept), frontend gateway & look-again, compose/CI/`services.env`, docs |

## Tasks

- [ ] **Contract first** (own commit in `sharewise`): `POST`/`PUT`/`DELETE /groups/{groupId}/expenses*` answer `202` with `AcceptedExpense { id }`, add `CHANGE_PENDING` (409), lint with Redocly, regenerate `frontend/src/api/schema.d.ts`.
- [ ] **Service** (`sharewise-expense`):
  - [ ] `pom.xml` (`spring-boot-starter-validation`, `spring-boot-starter-webmvc-test`), `application.yml` (`consumes`, Hikari pool size 5, timeout settings), `SecurityConfig` + `JwtCallerConverter`, `ExpenseConfig`, `ProblemAdvice`;
  - [ ] migrations `V301`, `V302`, `V304` copied; `V305__pending_expense_changes.sql` and `V306__membership_read_copy.sql` added;
  - [ ] `Expense` aggregate (2-phase stage + `GroupFacts` apply, `PendingExpenseChange`, pre-generated `bookingReference`), splits, `ExpenseRepository`, `MembershipCopyRepository`;
  - [ ] `ExpenseService`, `GroupFactsHandler`, `GroupCreatedHandler`, `MemberJoinedHandler`, `MemberLeftHandler`, `MemberRemovedHandler`, `ExpenseCheckTimeoutScheduler`, `ExpenseController`;
  - [ ] ping example removed; full unit, security, read-copy, RabbitMQ round-trip, timeout-race and layer-rule tests; `./mvnw verify` green.
- [ ] **Modulith** (`sharewise/backend`):
  - [ ] `CheckExpenseHandler`, `GroupCommandsConfig`, `GroupOutboxListener.on(GroupCreated)` + tests;
  - [ ] `expense` module replaced by shell (`api` + 3 `ModuleEventHandler`s + `consumes` in `application.yml`) while keeping `db/migration/expense/V301`–`V304` untouched (or deleted cleanly if `settlement` merges first);
  - [ ] `ConventionTests`, `ExpenseRecordedFixture`, `SettlementPlanControllerTest`, `MallorcaSliceTest` updated; backend CI gate green.
- [ ] **Frontend:** `EXPENSE_URL` route + tests, `LOOK_AGAIN_AFTER_MS` extended to 10 s, `GroupDetail` look-again on Expenses + read-copy lag resilience, `CHANGE_PENDING` in `errors.ts`, updated `ExpenseForm` copy, `.env.example`, `playwright.config.ts`; frontend CI gate green.
- [ ] **Deploy & CI:** `deploy/services/compose.yml`, `deploy/app/compose.yml`, `docker-compose.ci.yml`, `.github/workflows/ci.yml` (`:8083/actuator/health`), `deploy/services/services.env` (`EXPENSE_TAG` after service merge).
- [ ] **Docs:** `RUNNING.md`, `docs/moving/README.md`, `docs/conventions/01_ARCHITECTURE_AND_NAMING.md`, `docs/diagram-deltas.md`, `sharewise-expense/docs/MOVING.md`.
- [ ] **After merge & deploy:** Actions → `production-reset` → type `reset`.
