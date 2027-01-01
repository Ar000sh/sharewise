# Moving group into its service

**Date:** 01.01.27 · **Status:** approved 01.01; corrected after an independent review the same day (section 13) · **Service:** `Ar000sh/sharewise-group`, port 8082, database `sharewise_group` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`), settlement's move (`docs/specs/2026-12-27-move-settlement/design.md`, on the branch `feature/move-settlement`)

**Convention:** "(slides)" comes from the lecture; "(agreed)" is in the architecture design or messages.md; "(decided)" is the user's decision for this move; "(my call)" is a choice made in this design and can be overruled.

## 1. Intent

group is the last module to leave the modulith and the one every other service asks. It moves in two stages (decided 01.01):

- **Stage 1, the move.** The module runs in its own service. Nobody sees a difference.
- **Stage 2, the saga.** Leaving, removing and archiving ask settlement whether the balance is really 0, instead of trusting a flag that may be out of date.

**Why two stages:** stage 2 needs new code in settlement, stage 1 does not. A fault is easier to place when the move and the new behaviour do not arrive together. After stage 1 there is a complete, working state for the presentation. The cost: more pull requests, and the flag's known gap (architecture design, section 5) stays open until stage 2.

**Goals**
- Groups, memberships and invitations work as today, from their own process and database.
- group answers `group.check-expense` and `group.check-payment` with facts and decides nothing for the others (agreed).
- After stage 2, nobody leaves, is removed or archives while an approved expense or an open payment could still change the balance (R11, L4, L5).

**Non-goals**
- Carrying data over: production's app data is reset after the move.
- Deleting the modulith. After stage 1 it holds no business module; taking it out is its own pull request.
- `group.member-invited`: not sent while nobody receives it (agreed).

**Anti-goals**
- A copy of the memberships that decides a write.
- A command to `group` that lands in two queues, or in one nobody reads.
- A leave that can never succeed.

## 2. Decisions

| # | Question | Decision | Why | Cost if wrong |
|---|---|---|---|---|
| D1 | One step or two | **Two stages** (decided) | section 1 | the flag lives a little longer |
| D2 | When group goes live | **After expense and settlement.** The service can be built and merged earlier; only the `sharewise` pull request waits (decided) | In the modulith both still call `GroupMembership` directly, expense for its writes. Moving group first would need a copy of the memberships that decides writes, which the architecture forbids | waiting for two other moves |
| D3 | The balance flag in stage 1 | **Keep it**, fed by the transitional `settlement.member-balance-status-changed` (decided) | leave, remove and archive stay synchronous and the HTTP contract does not change | removed in stage 2 |
| D4 | What a LEAVING member may do | **Read, but not act**, and they do not count as an admin for R12 (decided) | Otherwise two admins leaving at the same time could leave a group without one | a last admin may have to wait up to 30 s |
| D5 | Error code while a change is running | **`MEMBERSHIP_CHANGE_PENDING`**, 409 (decided) | the architecture asks for a 409 "try again" and leaves the name open | a rename in the contract |
| D6 | The module's shell in the modulith | **None** | with expense and settlement gone, nobody in the modulith listens to group's events | none known |
| D7 | Old bindings in RabbitMQ | **`reset.sh` deletes the modulith's two queues** before it restarts the modulith (my call) | section 6 | a few stale messages |

## 3. What changes for a user

| What | Stage 1 | Stage 2 |
|---|---|---|
| Groups, members, invitations, close, reopen | nothing | nothing |
| Leave a group, remove a member | nothing | **202**; the page shows "being checked" for a few seconds. Then the person is out, or the inbox says why not |
| Archive a group | nothing | the same; the group stays closed until the check is done |
| Balance not 0 | 409 at once | inbox entry "settle up first" for the person who asked |
| settlement is down | the last known flag decides | after 30 s: inbox entry "try again later" |
| group is down | groups cannot be opened; expenses and balances still load; new expenses and payments are "not recorded" after 60 s | the same |

## 4. What crosses the module border

| Today (in the modulith) | After the move | Kind | Stage |
|---|---|---|---|
| `GroupMembership.view` for recording, correcting and removing expenses | `group.check-expense` → `expense.group-facts` | command and reply | 1 |
| `GroupMembership` before a payment or waiver | `group.check-payment` → `settlement.group-facts` | command and reply | 1 |
| `GroupMembership.requireMember` for reads | the read copies in expense and settlement, fed by our events | read copy (theirs) | 1 |
| `GroupDirectory` (group names) | `groupName` in our events | read copy (theirs) | 1 |
| `GroupOutboxListener`, 8 events | the service sends the same 8 through its outbox, plus `group.created` | event | 1 |
| `MemberBalanceStatusChanged` → `BalanceStatusListener` | handler for `settlement.member-balance-status-changed` | event, transitional | 1, removed in 2 |
| (new) | `settlement.confirm-zero-balance` → `group.zero-balance-confirmed`, `group.balance-not-zero`, `group.not-yet` | saga | 2 |
| (new) | `expense.rejected`, cleans the approval list | event | 2 |
| (new) | `group.membership-change-refused` to notification, which already handles it | event | 2 |
| display names, finding a person to invite | done with account's move: the page asks account | gateway call | – |

**messages.md:** stage 1 needs one change that is already proposed, the transitional message on the branch `chore/messages-balance-status-transitional`. Our side says yes, with one correction: group receives it *until the saga ships*, not "while group is in the modulith". Stage 2 uses the saga messages exactly as agreed and then removes the transitional one.

## 5. Stage 1: the service (`sharewise-group`)

**Copied:** `api`, `domain`, `application`, `persistence`, `web` and their tests; from `shared` the ids, `DomainException`, the error codes group uses, and `ProblemExceptionHandler` as `ProblemAdvice`.

**Migrations:** `V201` to `V206` unchanged. `V208` (`group_processed_messages`) is not copied: the library's `processed_messages` from `V1` replaces it, as settlement did with `V404`.

**Changed**
- **Sending.** The service writes each event to the `Outbox` in the transaction of the change, with the bodies of messages.md. `group.created` is added; expense's read copy listens for it.
- **`CheckExpenseHandler`, `CheckPaymentHandler`.** Both report the group's status (or `NOT_FOUND`), which of the asked people are active members, and whether the actor is an admin. The correlation id goes back as it came. The asked people are the actor, the payer and the participants, or the actor and both sides of the payment. `CheckPaymentHandler` exists on settlement's branch and is taken over.
- **`MemberBalanceStatusChangedHandler`** replaces `BalanceStatusListener`. The claim is the library's; "the newest wins" stays and uses the `occurred-at` header.
- **The caller** is the token's subject, converted to a `UserId` without a database, as in the other services.
- **Gone:** the ping example, `GroupDirectory`, the `GroupMembership` port for other modules, `GroupCommandsConfig`.

**HTTP:** no change to `openapi.yaml` in stage 1.

## 6. Stage 1: the other side (`sharewise`)

- **Modulith:** the group module and its tests are deleted, without a shell (D6). `V2xx` and its line in `application.yml` stay. The settlement shell with its transitional handler goes, and the modulith consumes nothing any more. `ConventionTests`, `ModularityTests`, `EventSerializationTest` and `MallorcaSliceTest` are adjusted.
- **Gateway:** `GROUP_URL` for `/groups`, `/groups/{id}`, its `/invitations`, `/members/…`, `/leave`, `/close`, `/reopen`, `/archive`, and `/invitations/…`. The paths `/groups/{id}/expenses`, `/balances`, `/settlement-plan`, `/settlement-payments` and `/debt-waivers` must **not** match; the routing test covers both lists.
- **Deploy:** `GROUP_TAG`, the service block in `deploy/services/compose.yml` and `docker-compose.ci.yml`, `GROUP_URL` in `deploy/app/compose.yml`, `.env.example`, `playwright.config.ts`.
- **Docs:** `RUNNING.md`, conventions 01, the move guide, `docs/diagram-deltas.md`.

**Old bindings (D7).** Settlement's move binds the routing key `group` to the modulith's command queue (`GroupCommandsConfig`), and its design says the binding goes when the class is deleted. It does not: Spring declares bindings and never removes them, and production's RabbitMQ keeps its data on a volume, also through `production-reset`. Every command to group would also be copied to `modulith.commands` and end in its dead-letter queue, or pile up once the modulith is gone. `modulith.events` has the same problem with the transitional message.

So `reset.sh app` deletes `modulith.commands` and `modulith.events` before it restarts the modulith, which declares them again with its current bindings only. Their messages are about data the reset has just deleted. Approach considered: unbinding in Java at start-up, rejected because it is code for one single run. `RUNNING.md` gets the same two commands for local brokers.

## 7. Stage 2: the saga

### Statuses and data
- `MembershipStatus` gains **`LEAVING`** (agreed). The member still appears in the group and can read it; every check reports them as not active. So "active" splits into two questions, each with its own method: **belongs to the group** (ACTIVE or LEAVING: reading, the group list, the member list, `activeMembers` in our events) and **may act** (ACTIVE only: the checks, every command, counting admins).
- **`membership_changes`**: the running saga, with id, group, change (`LEAVE`, `REMOVE`, `ARCHIVE`), member (empty for archive), who asked, and when it started. The row is deleted when the saga ends, so a late or repeated answer finds nothing and is ignored. A unique constraint on group and member refuses a second saga for the same person.
- **`expense_approvals`** with the people involved: the approval list (agreed), one row per `check-expense` answered for a group that exists, keyed by booking reference. The people involved are the payer and the participants.
- **`rejected_bookings`**: references rejected before their check arrived. They are kept for good (my call): a check moved back from the dead-letter queue days later would otherwise write an approval nobody ever books, and leaving would be blocked for ever.
- The group's status does not change while an archive is checked. It stays `CLOSED_FOR_SETTLEMENT`, and the running saga is the lock (my call; messages.md has no fourth status).

### The flow
1. **Start**, with the group row locked. group's own rules run first and answer at once as today (`NOT_A_MEMBER`, `NOT_AN_ADMIN`, `LAST_ADMIN`, `CANNOT_REMOVE_ADMIN`, `GROUP_ARCHIVED`, `GROUP_NOT_CLOSED`, …). Then, in one transaction: membership to LEAVING (not for archive), save the saga, send `settlement.confirm-zero-balance` with the open approvals of the people involved (all of the group for archive). Answer 202.
2. **The answer** arrives with the saga id as correlation id:

| Answer | What group does |
|---|---|
| `group.zero-balance-confirmed` | R12 is checked once more: somebody may have joined since the start. If others remain without an admin, as `TRY_AGAIN` below. Otherwise the member leaves, is removed, or the group is archived; the event is sent as today |
| `group.balance-not-zero` | LEAVING back to ACTIVE; `group.membership-change-refused` with `BALANCE_NOT_ZERO` |
| `group.not-yet`, or no answer within 30 s | the same with `TRY_AGAIN` |

3. **Cleaning the list.** `zero-balance-confirmed` and `balance-not-zero` mean that every reference sent is booked; `not-yet` names every one that is not. The booked rows are deleted. `expense.rejected` deletes its row too.

### Rules
- **`check-expense` locks the group row.** Without the lock an approval could be written just after a leave has collected its list, and the member would leave with an expense still on its way.
- **Lock the group first, then load the saga.** An answer and the 30 s deadline can arrive at the same moment. Whoever gets the lock second must find the saga gone, so the saga is read only under the lock; the deadline job reads ids only, then does the same.
- **`check-payment` needs no lock:** settlement saves a payment as CHECKING before it asks, so it sees the payment itself when it answers the saga.
- **One change at a time:** one saga per member, and an archive only when no other saga runs in the group, and the other way round (agreed). Otherwise 409 `MEMBERSHIP_CHANGE_PENDING`.
- While a member is LEAVING: no promoting or removing them, and everything they try themselves answers `MEMBERSHIP_CHANGE_PENDING`. Inviting them answers `ALREADY_MEMBER`.
- While an archive runs: no reopening, otherwise an expense could be recorded in a group that is about to be archived. Closing during a leave is allowed (agreed).
- **R12 with LEAVING:** admins are counted among ACTIVE members only; "others remain" counts LEAVING members too, because their saga may still fail.
- `activeMembers` in close, reopen and archive includes LEAVING members: they still belong to the group and should hear about it (my call).

### HTTP contract (first, in its own commit)
- `POST /groups/{groupId}/leave`, `DELETE /groups/{groupId}/members/{userId}` and `POST /groups/{groupId}/archive` answer **202** without a body. `BALANCE_NOT_ZERO` disappears from them.
- `MEMBERSHIP_CHANGE_PENDING` (409) is added to leave, remove, promote, invite, close, reopen and archive.
- `Member` gains `status` (`ACTIVE`, `LEAVING`), and the group's details gain `archiving` (true while an archive is checked), so the page can still show a running change after a reload (my call).

### Frontend
- After the 202 the page says the change is being checked and looks again until it is done. The look-again window grows from 4 s to about 10 s (architecture design, section 4). After that it says the check is taking longer and the inbox will tell the result; the saga ends after 30 s at the latest.
- Leaving no longer jumps to the group list at once: it does so when the group answers 403. A refusal appears in the inbox, whose texts exist already.
- The member list marks a LEAVING member; their buttons are off.

### What settlement has to build (to be agreed before we start)
1. **The handler for `settlement.confirm-zero-balance`** and its three answers. "At 0" means: balance 0, every listed reference booked, no payment of the member CHECKING or PENDING (agreed). Two conditions follow: it checks **under the ledger lock** (`findForUpdate`), otherwise a payment confirmed between reading the balance and reading the open payments is missed; and it answers "confirmed" or "not zero" **only when every listed reference is booked**, otherwise `group.not-yet` with **all** that are missing.
2. **Waiting must not block.** The library works through both queues on one thread. A handler that sleeps until an expense is booked would hold up the very message it waits for. Recommended: answer `group.not-yet` at once; whoever leaves seconds after an expense tries again. Storing the question and answering after the booking also works, but needs a second waiting state. (Architecture design, section 5, says settlement waits; that sentence changes with stage 2.)
3. **Corrections that change no money must count as booked.** `GroupLedger.appendCorrectionReversal` writes no entry when only the title or the date changes, and `isBooked` looks for entries. Such a reference would never count as booked, and every later leave of the people involved, and every archive, would end in "try again". settlement has to remember processed references as well.

## 8. Names for the domain diagram

With stage 2: `MembershipStatus.LEAVING`; the running membership change; the approval list; the error code `MEMBERSHIP_CHANGE_PENDING`. `Group.updateBalanceStatus`, `Membership.hasZeroBalance` and `balanceStatusAt` go.

## 9. Failure modes

| Case | Who, how often | What happens | Mark |
|---|---|---|---|
| A member leaves just before a new expense reaches their balance | rare, stage 1 only | leaves owing money, as today. The window is about a second, and as long as the outage while settlement is down. An archive in it is final (L6) | accepted until stage 2 |
| Commands for group are also copied to the modulith's queue | every check after the move | D7 removes the binding | handled, checked by hand after the reset |
| A check is sent while the deploy switches over | only during the deploy | no answer, "not recorded" after 60 s | accepted, the reset follows |
| An expense is approved at the moment somebody leaves | rare | the lock orders the two: it is in the list, or the member counts as not active | needs a test, one call after the other |
| `expense.rejected` arrives before its check | after group was down for over 60 s | the reference is remembered, no row is written | needs a test |
| The answer comes after the 30 s | settlement was down | no saga is found, ignored | needs a test |
| Two admins leave at the same time | rare | the second gets `LAST_ADMIN` | needs a test |
| A title-only correction | ordinary use | leave and archive blocked for good | settlement, item 3; stage 2 does not start without it |
| An answer and the deadline at the same moment | settlement is slow | the lock orders them, the second finds no saga | needs a test |
| Somebody joins while the last admin leaves | rare | R12 is checked again at the end, `TRY_AGAIN` | needs a test |
| An expense involving a LEAVING person | ordinary use, up to 30 s | rejected as "not a member", even if the leave then fails | accepted (agreed) |
| Expenses approved just before stage 2 goes live | once | not in the new approval list; a leave in those seconds does not see them | accepted |
| Stage 2 has to be rolled back | a fault after the release | group and settlement go back together; the flag's columns are dropped only in a later release | handled |
| An approved expense is stuck in a dead-letter queue | a bug elsewhere | `TRY_AGAIN` until it is requeued | accepted (agreed) |
| The admin who removes somebody or archives gets no success entry | always, stage 2 | the page shows the result itself | accepted |

## 10. How we know nothing broke

1. **Service:** the copied tests are green. New tests come first: every event body against messages.md, both checks (unknown group, former member, admin), the flag out of order, and a round trip through the real broker.
2. **Gateway:** a routing test for group's paths and for the ones that stay with expense and settlement.
3. **e2e in CI** with all five services: invite, join, expense, pay, close, reopen, archive.
4. **Stage 2:** the saga's three answers and the deadline, every rule of section 7, and in the e2e run a refused and a successful leave.

## 11. Order of work

| # | Repository | What | Merge when |
|---|---|---|---|
| 1 | `sharewise` | settlement's pull request for the transitional message | our yes with the corrected wording |
| 2 | `sharewise-group` | stage 1, the service | green and the user's yes; no need to wait for the others |
| 3 | `sharewise` | stage 1, the modulith side, gateway, deploy | expense and settlement are live, e2e green, the user's yes |
| – | production | `production-reset` | right after 3; the user starts it |
| 4 | `sharewise-settlement` | the answer to `confirm-zero-balance`, processed references | agreed with settlement; may go live early, nobody asks yet |
| 5 | `sharewise-group` | stage 2, the saga; the flag goes | green, the user's yes |
| 6 | `sharewise-settlement` | stops sending the transitional message | together with 5 |
| 7 | `sharewise` | stage 2: contract commit first, then the frontend, both new tags and messages.md | e2e green, the user's yes |

Both tags change in the same pull request (7), so no service sends the transitional message while group no longer handles it. The old binding on `group.events` stays but carries nothing.

## 12. Open

- **Who builds settlement's part (4 and 6):** suggested is the person who moved settlement. Not asked yet.
- **The date of the final presentation.** It decides whether stage 2 is ready for it.
- **The other branches.** This design describes expense and settlement as they were pushed on 01.01. Neither is merged, and expense's side in `sharewise` is not pushed yet, so sections 4 and 6 are checked again before pull request 3.

expense's side in `sharewise` has one more condition: **nothing on a pushed branch answers `group.check-expense` in the modulith.** Without that, every expense ends in `CHECK_TIMED_OUT` as soon as expense goes live. expense's pull request here must bring a `CheckExpenseHandler` and `group.created` into the modulith's group module, and share the `GroupCommandsConfig` settlement's branch already adds.

## 13. Independent review (01.01)

A second agent read the design against the code, without running anything. It confirmed the two stages and D7. Taken over: R12 checked again at the end, the lock order, the two meanings of "active", the payer among the people involved, unknown groups, rejected references without expiry, the strict contract for settlement's answers, `archiving`, the extended failure table. Nothing was rejected. None of it changes stage 1.
