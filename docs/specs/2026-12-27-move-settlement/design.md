# Moving settlement into its service

**Date:** 27.12.26 · **Status:** approved 27.12 (the user chose: do the whole move, test locally, then push) · **Service:** `Ar000sh/sharewise-settlement`, port 8084, database `sharewise_settlement` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`)

**Convention:** "(slides)" comes from the lecture; "(agreed)" is in the architecture design or messages.md; "(my call)" is a choice made in this design and can be overruled.

## 1. Intent

`settlement` becomes the third service outside the modulith, after `notification` and `account`. Unlike them it is not a leaf: it receives expense events and group events and asks group before it records a payment. It is also the **first connected service to leave while group and expense are still in the modulith**, which shapes most of this design.

**Goals**
- Balances, settlement plan, reporting, confirming and rejecting payments, waiving debts and the inbox's payment list keep working against a separate process with its own database.
- settlement never reads another database and never calls another service: reads use its own read copy of the memberships, writes ask group by command and reply (agreed, section 3).
- A confirmed payment and a waiver are booked exactly once, without Spring Modulith (R14, agreed section 6).

**Non-goals**
- The leave, remove and archive saga (group's part, built when group moves; section 5 of the architecture).
- The approval list and CheckExpense (expense's move).
- Carrying existing data over: production app data is reset after the move.

**Anti-goals**
- A member leaving, being removed or a group being archived while someone still owes money because group's balance flag stopped being updated.
- A command sent to `group` that no queue receives.
- Deleting `V4xx` from the modulith (Flyway would refuse to start).

## 2. The four decisions

| # | Question | Decision | Why | Cost if wrong |
|---|---|---|---|---|
| D1 | group's balance flag after settlement leaves | **Transitional message** `settlement.member-balance-status-changed` (groupId, userId, hasZeroBalance), received by the modulith's group, **removed when group's saga ships** | The agreed saga lives in group, which has not moved. Without the flag, R11/L4/L5 break. Building the whole saga now (LEAVING, approvals, three 202 answers, new inbox types) is group's move and three times this one. Waiting blocks the move. A temporary seam is the strangler pattern's "transitional architecture" (Fowler) | One small message to delete later. It keeps today's known gap (section 5 of the architecture), a little wider: relay ~1 s instead of milliseconds |
| D2 | Who answers `group.check-payment` while group is in the modulith | **This move**, in the modulith's group module, as agreed in messages.md; the group mover takes it along. `group.created` is **not needed**: the creator also gets `group.member-joined`, which carries the group name, so the read copy is complete without it | It is settlement's dependency and the message is already agreed; no contract change | Little: code in group's module that its owner must know about |
| D3 | How a command to `group` reaches the modulith | **The modulith binds its command queue to the routing key `group` as well**: one `Binding` bean in the group module (`GroupCommandsConfig`), declared by RabbitMQ's admin next to the library's topology. No library change: the modulith takes the library from JitPack (`messaging-v0.1.0`), and a transitional need does not justify a release | Senders name the real owner (`group`) and never learn where it runs today; when group moves, the bean is deleted with the group module and nothing in settlement changes (location transparency) | A key left on the modulith after group moves would deliver commands twice (direct exchange). Deleting the bean does not remove a binding RabbitMQ already holds: group's move deletes the modulith's queues before the modulith restarts (`reset.sh`, group's move design, section 6), which then declares only its current bindings; the move guide says so |
| D4 | Booking a confirmed payment or a waiver | **In the same transaction** as the confirmation or waiver (no event round trip inside the service) | Nothing can be lost between the two; simplest way to satisfy architecture section 6. The booked-once constraint (R14) stays as the guard | None known |

D1 is a change to messages.md: a separate pull request in `sharewise`, needing a yes from the group mover (the receiver) before it merges. Everything else uses messages exactly as written.

Smaller calls (my call):
- The payment's state while its check runs is named **`CHECKING`** (diagram delta, section 9). It holds the money (architecture section 4), like PENDING.
- `settlement.confirm-zero-balance` and its three replies are **not built now**: nothing sends them until group's saga exists (conventions 03, section 7). They are built together with the saga.
- The template's Ping example is removed.
- A payment that group refuses (or whose check times out) is **deleted**, not kept with a new status: it never existed for the group, and the inbox entry tells the person why. A reported payment and a waiver are told apart by `change` (`PAYMENT`, `WAIVER`), the name messages.md uses.

## 3. What changes for a user

| What | Before | After |
|---|---|---|
| Report a payment, waive a debt | 201 with the payment, or 403/404/409 at once | **202** with the payment in status CHECKING; it shows "being checked" for about a second, then PENDING; if group refuses, it disappears and the inbox says "not recorded" with the reason |
| Confirm, reject | checks membership, then the creditor | checks only the creditor (`NOT_THE_CREDITOR`); no group check (agreed, section 4) |
| Balances, plan, payment lists | modulith | settlement, from its own ledger and read copy |
| group down | — | balances and payments still load; reports and waivers stay CHECKING and are "not recorded" after 60 s |
| settlement down | — | expenses are still recorded (booked later from the queue); balances, plan and payments fail; leave/remove/archive use the last known flag |

## 4. What crosses the module border

| Today (in the modulith) | After the move | Kind |
|---|---|---|
| `GroupMembership.requireMember` / `isMember` for reads (`SettlementPlanService:51`, balances, `loadForAnswer`) | read copy `settlement_membership` (groupId, userId, groupName, active, changedAt), fed by `group.member-joined`, `member-left`, `member-removed` (the creator gets `member-joined` too); newest change wins | read copy |
| `GroupMembership` exists / ARCHIVED / isMember before report and waive (`SettlementPaymentService:132-162`) | `group.check-payment` → `settlement.group-facts`; the same rules applied to the facts | command and reply |
| `GroupDirectory.requireName` in `SettlementOutboxListener` | groupName from the read copy | read copy |
| `ExpenseRecorded`, `ExpenseCorrected`, `ExpenseRemoved` listeners in `GroupLedgerListener` | one `MessageHandler` each for `expense.recorded`, `.corrected`, `.removed`; the modulith already sends them | event |
| `SettlementOutboxListener` sends payment-confirmed, payment-rejected, debt-waived | the service writes them to its outbox in the transaction of the change | event |
| `MemberBalanceStatusChanged` to group's `BalanceStatusListener` | `settlement.member-balance-status-changed`, transitional (D1) | event |
| (new) | `settlement.payment-not-recorded` when group refuses or 60 s pass; notification already receives it | event |

## 5. The service (`sharewise-settlement`)

**Copied** (move guide): the module's `api`, `application`, `domain`, `persistence`, `web` packages and tests; the migrations after V1 with their numbers (`V4xx`); `ProblemExceptionHandler` (as `ProblemAdvice`), `Money`, `MoneyBody`, ids and `ErrorCode` from `shared`, as far as used. Package strings in `LayerRulesTest` updated.

**New**
- **Read copy** (`MembershipCopy`, persistence + one handler per group event). Each row keeps `changedAt` from the message header; an older message never overwrites a newer row (messages can arrive out of order).
- **Report and waive (CHECKING)**: the request is validated alone (amount, note, not to oneself, open debt with CHECKING and PENDING money reserved), the payment is saved as `CHECKING`, `group.check-payment` goes to the outbox with correlation id = paymentId, answer 202. On `settlement.group-facts`: the same rules as today (group exists, not ARCHIVED, actor and other party active) → PENDING (payment) or booked waiver, or `settlement.payment-not-recorded` with the error code name. A reply for a payment that is no longer CHECKING is ignored.
- **Deadline**: a scheduled job turns CHECKING payments older than 60 s into not recorded (`CHECK_TIMED_OUT`). Only CHECKING can change, so job and late reply cannot both win (the status rule, one row update with `where status = CHECKING`).
- **Booking** confirmed payments and waivers in the same transaction (D4).
- **Outgoing events**: payment-confirmed, payment-rejected, debt-waived, payment-not-recorded, member-balance-status-changed (D1), all through `Outbox.event` in the transaction of the data.
- **Receiving**: one `MessageHandler` per type and version; the library claims the message id; the ledger keeps `settlement_ledger_entry_once` for R14.

## 6. The modulith side (`sharewise`)

- **Shell**: `settlement` keeps only its migrations `V4xx` and the line in `spring.flyway.locations`. Its Java code and tests are deleted; `ConventionTests` and `ModularityTests` drop `settlement`.
- **group answers `group.check-payment`** (D2): a `MessageHandler` in group's `application` that reads the group and replies `settlement.group-facts` with `Outbox.command("settlement", …)`. It reports facts only.
- **group receives the balance flag** (D1): a `ModuleEventHandler` for `settlement.member-balance-status-changed` that publishes `shared.events.MemberBalanceStatusChanged`; `BalanceStatusListener` stays unchanged.
- **`application.yml`**: `consumes: [settlement.member-balance-status-changed]`.
- **`GroupCommandsConfig`** (D3): binds `modulith.commands` to the key `group` on `sharewise.commands`.
- **Compose/CI/deploy**: settlement block in `deploy/services/compose.yml` and `docker-compose.ci.yml`, `SETTLEMENT_URL=http://10.20.1.6:8084` in `deploy/app/compose.yml`, `SETTLEMENT_TAG` in `deploy/services/services.env`, CI e2e with the settlement image.

## 7. HTTP contract (contract-first, own commit)

In `docs/api/openapi.yaml`, before any code:
- `POST /groups/{groupId}/settlement-payments` and `POST /groups/{groupId}/debt-waivers` answer **202** with the `SettlementPayment` in status `CHECKING` (same schema as before); their 403/404 and the group-status 409 go (they become "not recorded" in the inbox). 422 for invalid input stays.
- `SettlementPayment.status` gains `CHECKING`.
- `POST .../settlement-payments/{id}/confirm|reject`: the membership 403 goes; `NOT_THE_CREDITOR` and the status 409 stay.

## 8. Frontend

- `SERVICE_ROUTES` gets one entry to `SETTLEMENT_URL`: `/groups/{id}/balances`, `/settlement-plan`, `/settlement-payments` (and `/{id}/confirm|reject`), `/debt-waivers`, and `/me/settlement-payments`. Test: these go to settlement, `/groups/{id}` and `/groups/{id}/expenses` do not, `/me` still goes to account.
- Settle up: after 202 the list is loaded again; a CHECKING payment shows "being checked". The inbox's `settlement.payment-not-recorded` entry already exists in notification.

## 9. Diagram and docs

Diagram deltas: `PaymentStatus.CHECKING`; `SettlementPayment.applyGroupFacts(...)` (name to be fixed with the code); `MemberBalanceStatusChanged` marked "transitional, until group's saga". Update `docs/moving/README.md` (group's move deletes `GroupCommandsConfig` with the module and the binding with `reset.sh`), `RUNNING.md` (`SETTLEMENT_URL`), `sharewise-settlement/docs/MOVING.md`.

## 10. How we know nothing broke

1. `sharewise-settlement`: copied tests green; new tests first for the read copy (out of order), CHECKING → PENDING / not recorded, deadline vs late reply, booked once, outbox in the transaction.
2. `sharewise` backend: group's check-payment handler, the balance-flag handler, `GroupCommandsConfig`; all modulith tests green.
3. Frontend: routing test, Settle up after 202.
4. e2e in CI with the settlement image: the Mallorca journey (expenses → balances → pay → confirm → leave at 0; leave refused while owing).

## 11. Order of work

1. `sharewise` PR: messages.md adds `settlement.member-balance-status-changed` (transitional). **Needs the group mover's yes.**
2. `sharewise` commit: openapi.yaml (section 7), types regenerated.
3. `sharewise-settlement` PR: the service, tests first.
4. `sharewise` PR: `GroupCommandsConfig`, group's check-payment answer, balance-flag handler, settlement shell, frontend, compose/CI/services.env, docs.
5. Ask before each merge. After the `sharewise` merge: Actions → production-reset → type `reset`.

## 12. Failure modes

| Case | What happens | Mark |
|---|---|---|
| Command sent to `group` with no queue bound | lost | handled: `GroupCommandsConfig` in the modulith (D3) |
| group's service starts while the modulith still binds `group` | each command handled twice | handled by group's move: `reset.sh` deletes the modulith's queues, so the binding goes with them (deleting the bean alone would leave it in RabbitMQ) |
| Member leaves between an expense and the flag update | leaves owing money | accepted, as today (architecture section 5), until the saga |
| Group events arrive out of order (left before joined) | read copy wrong | handled: newest `changedAt` wins |
| A group event sent before settlement's queue existed | missing in the read copy | accepted: production app data is reset after the move, and the durable queue keeps everything sent later |
| group down > 60 s | CHECKING → not recorded, inbox entry | handled: deadline |
| Late group-facts after the deadline | ignored | handled: only CHECKING changes |
| Same expense event delivered twice | booked once | handled: inbox claim + `settlement_ledger_entry_once` |
| settlement down | balances/payments fail at the gateway after 2 s; expense events wait in the queue | accepted |
