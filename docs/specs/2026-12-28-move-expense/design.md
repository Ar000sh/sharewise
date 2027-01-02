# Moving expense into its service

**Date:** 28.12.26 · **Status:** approved 28.12 · **Service:** `Ar000sh/sharewise-expense`, port 8083, database `sharewise_expense` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`)

**Convention:** "(slides)" comes from the lecture; "(agreed)" is in the architecture design or `messages.md`; "(decided)" is confirmed with the user; "(my call)" is an implementation choice.

## 1. Intent

`expense` becomes an independently deployable microservice (`sharewise-expense`, `:8083`) with its own database (`sharewise_expense`). Unlike the leaf services (`notification`, `account`), `expense` both **reads** group membership (via a local read copy fed by group events) and **coordinates writes** with `group` via asynchronous command + reply (`group.check-expense` → `expense.group-facts`), publishing confirmed changes (`expense.recorded`, `expense.corrected`, `expense.removed`) or rejections (`expense.rejected`) through its transactional outbox.

**Goals**
- Recording, correcting, removing and listing expenses (with EQUAL, EXACT and PERCENTAGE splits, revisions R7 and soft removals R8) keep working against `sharewise-expense` (`:8083`) and `sharewise_expense`.
- Zero direct HTTP calls between services and zero cross-database queries: reads use `expense`'s local read copy, writes use command + reply to `group` (agreed, architecture design §3–§4).
- All business rules (R1–R10, R18, L2–L3) stay strictly inside the `Expense` aggregate; `group` reports facts only and carries no expense logic.
- Every outgoing message carries the exact `bookingReference` (`expenseId`, `revisionId`, `removalId`) required by `group`'s future saga and `settlement`'s ledger.

**Non-goals**
- Building `group`'s leave/remove/archive saga or approval-list table (belongs to `group`'s move).
- Carrying existing `expenses` rows over from the modulith database: production app data is reset after a move (deployment design §4).

**Anti-goals**
- Letting a removed member or closed group slip an expense through via a stale read copy (writes never use the read copy).
- Losing a user's expense input or silently overwriting a concurrent pending change.
- Deleting `V301`–`V304` from the modulith (Flyway would refuse to start on production's database).

## 2. Decisions

| # | Question | Decision | Why | Cost if wrong |
|---|---|---|---|---|
| D1 | Order relative to `feature/move-settlement` | Build `sharewise-expense` independently first; in the `sharewise` PR, if `settlement` is still in the modulith leave the 3-handler shell (`ExpenseRecordedHandler`, `ExpenseCorrectedHandler`, `ExpenseRemovedHandler`) + `GroupCommandsConfig` (identical class/bean to `move-settlement`); if `settlement` merged first, delete `expense/` completely (except migrations) | Zero blocking on teammates, clean rebase/merge with `move-settlement` | Small transitional shell deleted once `settlement` leaves |
| D2 | HTTP 409 error code for concurrent pending change | **`CHANGE_PENDING`** (decided) | Matches architecture design §4 example verbatim; short and consistent with `PAYMENT_NOT_PENDING` | Contract rename if changed later |
| D3 | HTTP 202 response body for `POST`, `PUT`, `DELETE` | **`AcceptedExpense { id }`** (decided) | Matches architecture design §4 (`202 + id`); keeps `PENDING` and `REJECTED` strictly internal and invisible in `GET /expenses` | Frontend would otherwise expect a full `Expense` that isn't confirmed yet |
| D4 | Temporary `CheckExpenseHandler` in modulith `group` | Reports pure facts only (`groupStatus`, `activeMembers`, `actorIsAdmin`), no approval-list table yet (decided); `expense` already sends `bookingReference` everywhere per `messages.md` | Avoids duplicating `group`'s saga work; `group`'s mover copies `CheckExpenseHandler` straight into `sharewise-group` and adds the approval list with the saga | None — `expense` needs zero changes when `group`'s saga ships |

Smaller calls (my call):
- **Read copy populates `expense_known_groups` on both `group.created` and `group.member-joined`:** `Group.createGroup` emits both events with `groupName`; updating on both makes `sharewise-expense` resilient even if `group.created` arrives late or out of order, while `GroupOutboxListener` in the modulith also starts publishing `group.created` per `messages.md`.
- **`PendingExpenseChange` is a child entity of `Expense`:** enforces Aggregate Rule 1 (one repository `ExpenseRepository`), locks both expense and pending change atomically with `PESSIMISTIC_WRITE`, and adds a DB `UNIQUE (expense_id)` constraint as a hard guard for `CHANGE_PENDING`.
- **Queue-order race for `groupName`:** `expense.commands` can occasionally deliver `expense.group-facts` before `expense.events` delivers `group.created`/`group.member-joined`. Because `sharewise-messaging` runs both queues on a single `SimpleMessageListenerContainer` consumer thread with synchronous retry pauses (`1s, 5s, 30s`), throwing in `GroupFactsHandler` to wait for `group.created` would starve `expense.events` and self-deadlock into the DLQ. Instead, `ExpenseService` reads `groupName` from `expense_known_groups` when present and falls back to `"Unknown group"` rather than failing a valid confirmation or rejection.

## 3. What changes for a user

| What | Before | After |
|---|---|---|
| Record, correct, remove an expense | `201`/`200`/`204` immediately, or `403`/`404`/`422` for group rules | **`202 Accepted { id }`** after instant local checks (`422` for bad split/R18, `409` for `EXPENSE_REMOVED`/`CHANGE_PENDING`); confirmed expense appears ~1–2 s later via look-again (`"Updating…"`); group-level refusals arrive in Inbox as `EXPENSE_REJECTED` |
| Open Expenses tab | modulith | `sharewise-expense` (`:8083`), from its own DB + local membership read copy |
| `group` down | whole backend down | `GET /expenses` still loads from the read copy; writes return `202` and become `EXPENSE_REJECTED` (`CHECK_TIMED_OUT`) after 60 s |
| `expense` down | whole backend down | Groups, balances, settle up and inbox keep working; expenses fail at the gateway |

## 4. What crosses the module border

| Today (in the modulith) | After the move | Kind |
|---|---|---|
| `GroupMembership.requireMember` on `GET /expenses` | Local read copy (`expense_known_groups`, `expense_known_members`) fed by `group.created`, `group.member-joined`, `group.member-left`, `group.member-removed` (newest `occurred-at` wins) | read copy |
| `GroupMembership.requireMember` + `.view` on `POST`/`PUT`/`DELETE` | `group.check-expense` → `expense.group-facts` (correlation id = `bookingReference`); `Expense` applies its own rules to the facts | command + reply |
| `GroupDirectory.requireName` in `ExpenseOutboxListener` | `groupName` from `expense_known_groups` (fallback `"Unknown group"` if `expense.commands` beats `expense.events` or on `NOT_FOUND`, avoiding single-thread consumer deadlock) | read copy |
| `ExpenseOutboxListener` sends `expense.recorded`, `.corrected`, `.removed` | `sharewise-expense` writes them to its `outbox` in the confirmation transaction | event |
| (new) | `expense.rejected` on rule failure or 60 s timeout (`CHECK_TIMED_OUT`); `sharewise-notification` already consumes it | event |

## 5. The service (`sharewise-expense`)

- **Copied & adapted:** `api` (`ExpenseId`, `ExpenseShare`), `domain` (`Expense`, `ExpenseRevision`, `ExpenseStatus`, `ExpenseTitle`, `EqualSplit`, `ExactSplit`, `PercentageSplit`, `SplitEntry`, `SplitStrategy`, `StoredShare`), `persistence`, `web`, and `shared` value types (`GroupId`, `UserId`, `Money`, `MoneyBody`, `DomainException`, `ErrorCode`) under `de.hsh.favs.sharewise.expense.shared`.
- **Migrations:** keep `V1`; copy `V301`, `V302`, `V304`; add `V305__pending_expense_changes.sql` (`pending_expense_changes` with `UNIQUE (expense_id)` + `pending_expense_change_shares` + pending timeout index) and `V306__membership_read_copy.sql` (`expense_known_groups` + `expense_known_members`).
- **Two-phase write model:**
  - `POST`: validates local rules → saves `Expense` as `PENDING` → `outbox.command("group", "group.check-expense", 1, ..., expenseId)`.
  - `PUT`: locks confirmed `Expense` → checks not `REMOVED` and no `pendingChange` → validates local rules (including R18 against original `recordedBy`) → attaches `PendingExpenseChange` (`id = revisionId`) → sends `group.check-expense` with `participants = union(oldPaidBy, oldParticipants, newParticipants)` so `group` checks BOTH `FORMER_MEMBER_INVOLVED` and new participants.
  - `DELETE`: locks confirmed `Expense` → checks not `REMOVED` and no `pendingChange` → attaches `PendingExpenseChange` (`id = removalId`) → sends `group.check-expense` with current `paidBy` and participants.
- **Resolution & 60 s deadline:** `GroupFactsHandler` (`expense.group-facts`) and `ExpenseCheckTimeoutScheduler` both acquire `PESSIMISTIC_WRITE` on the `expenses` row and re-check pending state so a late reply and a timeout can never both win.
- **Security & errors:** `JwtCallerConverter` wired in `SecurityConfig`; `ProblemAdvice` in `web/` (not `*Handler`, per `LayerRulesTest`); `TestTokens` RSA signer in tests.

## 6. The modulith side (`sharewise`)

- **Migrations kept:** `backend/src/main/resources/db/migration/expense/V301`–`V304` and `- classpath:db/migration/expense` stay in `application.yml`.
- **`group` temporary wiring:** `CheckExpenseHandler` (`group.check-expense` → `expense.group-facts`), `GroupCommandsConfig` (binding `modulith.commands` to `"group"`), and `GroupOutboxListener.on(GroupCreated)` (`group.created`).
- **`expense` shell (while `settlement` is in modulith):** keeps `expense/api/` + `ExpenseRecordedHandler`, `ExpenseCorrectedHandler`, `ExpenseRemovedHandler` extending `ModuleEventHandler`, plus `consumes` entries in `application.yml`. (Deleted entirely once `settlement` moves.)
- **Compose / CI / Deploy:** `expense` block in `deploy/services/compose.yml` & `docker-compose.ci.yml`, `EXPENSE_URL` in `deploy/app/compose.yml`, `EXPENSE_TAG` in `deploy/services/services.env`, `http://localhost:8083/actuator/health` in `.github/workflows/ci.yml`.

## 7. Frontend

- `SERVICE_ROUTES` adds `{ pattern: /^\/groups\/[^/]+\/expenses(?=[/?]|$)/, envVar: "EXPENSE_URL" }`.
- `LOOK_AGAIN_AFTER_MS` extended to `[500, 1000, 2000, 4000, 7000, 10000]`.
- `GroupDetail` runs `useLookAgain(lastChangedAt, reloadExpenses)` on the Expenses tab, shows `"Updating…"` while catching up, and retries transient `403`/`404` right after group creation/join when `group` already confirms the caller is an active member.
- `errors.ts` adds `CHANGE_PENDING`; `ExpenseForm` copy reflects async group check; `.env.example` and `playwright.config.ts` add `EXPENSE_URL`.

## 8. Failure modes

| Case | Outcome | Mark |
|---|---|---|
| Deleting `V301`–`V304` from modulith | Flyway refuses to start on production DB | handled: kept until modulith is removed |
| `CORRECT` check omits former payer/participant | `FORMER_MEMBER_INVOLVED` missed | handled: `CheckExpense` sends union of old + new people |
| Two concurrent `PUT`/`DELETE` on same expense | Second rejected immediately with `409 CHANGE_PENDING` | handled: `FOR UPDATE` + `UNIQUE (expense_id)` |
| `group` down > 60 s | Pending expense/change expires → `expense.rejected` (`CHECK_TIMED_OUT`) | handled: `ExpenseCheckTimeoutScheduler` |
| Late `expense.group-facts` after 60 s timeout | Ignored cleanly (row lock + pending re-check) | handled |
| `expense.group-facts` arrives before `group.created` | Falls back to `"Unknown group"` instead of throwing on the shared consumer thread (prevents 36 s head-of-line self-deadlock); ledger booking proceeds immediately | handled |
| Out-of-order group membership events | Older `occurred-at` ignored (`changed_at` guard) | handled |
| Read copy lags briefly after invite accept | `GroupDetail` retries via `useLookAgain` while `group` confirms membership | handled |
| Duplicate RabbitMQ delivery | Library claims `message-id` in `processed_messages` in same TX | handled by library |
