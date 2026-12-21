# ShareWise as microservices: the architecture

**Date:** 06.12.26 · **Status:** decided in discussion with the user on 06.12; the way there, the messages, the HTTP contract and the hosting were decided on 20. and 21.12 (section 0) · **For:** P3 on 15.12.26 (the architecture), built for the final presentation in January 2027 · **Page for the team:** artifact "ShareWise microservices target"

**Convention:** "(slides)" marks what comes from the lecture (`07 Microservices`, `08 Microservices patterns`). Everything else is our design. "(new)" marks a name the domain diagram does not have yet; it goes into the diagram before code uses it.

Supersedes the proposals in `docs/notes/2026-12-05-microservices-considerations.md` where they differ (a membership copy for writes, Spring Modulith externalization, gateway adding names). A membership copy for reads only came back on 07.12 (section 3).

## 0. Where things stand (21.12.26): the base for the team

This design is the main reference for everybody who moves a module. It is completed by:

| What | Where | Status |
|---|---|---|
| Every message between the services, with fields and routing keys | `docs/specs/2026-12-20-microservices-tooling/messages.md` | **agreed 21.12** (taken as drafted); changed only by pull request in `sharewise` |
| The HTTP interface | `docs/api/openapi.yaml` in `sharewise`: **the gateway's contract for all services** (decided 21.12) | a service's paths change there, contract first, as today |
| How a move works, the rules, the traps | `docs/moving/README.md` | for everybody who moves a module |
| The shared tools (messaging library, service template, the way there) | `docs/specs/2026-12-20-microservices-tooling/design.md` | built |
| Production: the app VM, the services VM, the data VM, ports, releases, the reset after a move | `docs/specs/2026-12-20-microservices-deployment/design.md` | built |
| The names | `docs/domain/ShareWise_Domain_Model.drawio` (note "Messages between services") | decided 21.12 |

Where this document and those disagree, the later decision wins. Changed on 21.12 in this document too: section 6 (one `messages.md` instead of a message contract per repository), section 9 (one gateway `openapi.yaml` instead of one per service), section 12 (hosting).

## 1. Intent

The semester ends with microservices and messaging. ShareWise is today a Spring Modulith with five modules whose boundaries are enforced by tests. This design says how those five modules become five services: who owns what, how they talk, how the rules that span services stay correct, and what happens when something fails. It is written so that a builder can plan the split without going back to the discussion.

### Goals
- Five independently deployable services, each the only owner of its data (slides: decentralized data management, database per service).
- Every business rule of `ShareWise_Requirements.md` (R1 to R18, L1 to L6) still holds, including the ones that span services.
- No lost writes: data and outgoing messages are saved together (slides: transactional outbox).
- A service that is down never corrupts data; at worst the user waits or retries (slides: design for failure).
- One way of doing each thing in every service (same messaging library, same duplicate rule, same token rule).

### Non-goals
- Scaling under load, several instances of a service, a service registry.
- Event sourcing (slides: one of the event styles; it answers a different question).
- A generic saga framework (slides: make or buy; we make a small one).
- Changing what users can do. The features stay those of `main`.

### Anti-goals (a failure even if it works)
- A rule that silently stops holding, e.g. a member leaving with an open balance.
- A user who loses input without being told.
- Mechanisms we cannot explain in the presentation (a library used outside its purpose, "magic" delivery).
- Shared databases or a service reading another service's tables.

### Constraints
- Domain diagram, then `openapi.yaml`, then the conventions decide names, interface and everything else (`CLAUDE.md`).
- Spring Boot 4.1, Java 21, PostgreSQL, Keycloak, Next.js 16 as today.
- The professor's slides are the reference for the patterns; our choices are marked as ours.

## 2. Services and ownership

| Service | Owns (authoritative) | Publishes | Consumes |
|---|---|---|---|
| account | Account, display name, username | nothing | nothing; answers the page through the gateway only (`/me`, names, user lookup) |
| group | Group, Membership, Invitation, approval list (section 5) | 10 group events; replies with facts; saga commands | check commands; saga replies; ExpenseRejected and payment rejections (to clean the approval list) |
| expense | Expense, revisions; read copy of the memberships (section 3) | ExpenseRecorded, ExpenseCorrected, ExpenseRemoved, ExpenseRejected (new) | facts from group; group's membership events (read copy) |
| settlement | GroupLedger, SettlementPayment; read copy of the memberships (section 3) | SettlementPaymentConfirmed, SettlementPaymentRejected, DebtWaived, payment rejection (new); saga replies. `SettlementPaymentRecorded` and `AllBalancesSettled` have no consumer today and are not sent to the broker (my call) | expense events; facts from group; group's membership events (read copy); saga command |
| notification | Notification (the inbox) | nothing | 13 events as today, plus ExpenseRejected and the payment rejection |

Each service keeps the modulith's package layout (`api`, `domain`, `application`, `persistence`, `web`), so a module moves out with few changes. Approaches considered: four services with expense and settlement merged (keeps the hottest path in one transaction, but undoes a boundary of our own diagram), and fewer services with account dissolved into Keycloak (display names and first-login accounts need a home anyway). **Chosen: five, one per module**, because the cut already exists and is defended by the diagram.

## 3. How services talk

One rule: **a write that depends on another service's facts asks by command; what has happened is told by event; a read answers from the service's own data, including a copy fed by events.** No service calls another one directly: display names and the invite lookup are asked by the page, through the gateway (decided 08.12).

| From → to | What | How |
|---|---|---|
| every service | who is calling | reads the token itself (section 7) |
| expense → group | may this expense be recorded, corrected, removed | command + reply (section 4) |
| settlement → group | may this payment be reported, this debt waived | command + reply (section 4) |
| group → settlement | is this member at 0 (leave, remove, archive) | saga (section 5) |
| expense, settlement → group | reading: is the caller a member, who are the members | **read copy** (decided 07.12): each keeps its own table of the memberships per group, fed by group's events (GroupCreated, MemberJoined, MemberLeft, MemberRemoved). Used for reads only, never for a write |
| ~~group, settlement, notification → account~~ | display names, find a person to invite | **moved to the page** (decided 08.12): the tables already hold ids only, and today the names are added only when a response is built (`GroupController`, `BalanceController`, `SettlementResponseMapper`, `NotificationService`). Tomorrow the responses carry ids; the page asks account `GET /api/users?ids=…` through the gateway and caches the names; the invite form first asks `GET /api/users/lookup?q=…` and sends the userId to group. account down: names show "unknown" and inviting fails, no service is affected |
| group → notification | who gets an entry, the group name | carried in group's events: GroupClosedForSettlement, GroupReopened, GroupArchived carry the active member list; the group name travels in the events and is stored with the entry (groups cannot be renamed). A change: today notification asks group for members when writing (`membersExcept`) and for group names when reading (`GroupDirectory.findNames`); tomorrow it never calls group |
| expense → settlement, notification | expense recorded, corrected, removed | event; only confirmed changes are published |
| group, settlement → notification | what happened | event, as today |
| settlement → group | ~~MemberBalanceStatusChanged~~ | **dropped** with the balance flag (section 5) |

Approaches considered for the writes that need group: a direct call (fresh, but group down means nobody can write), a copy of the members fed by events (independent, but a moment behind, so one expense can slip through right after a close or a removal), and a copy with a correction afterwards. **Chosen: command + reply**, so the check uses group's current data and a write never depends on group being up at that moment.

For the reads that need group (opening the expense list, the balances, the plan, the payments of a group), the first version of this design had a direct call: always fresh, but expense and settlement could not answer while group is down, a synchronous coupling. **Chosen instead (07.12): a read copy** of the memberships in expense and settlement, fed by group's events (slides: event-carried state transfer). Reads then never wait for another service. The price, accepted: the copy is a moment behind. Someone who joined a second ago may get "not a member" until MemberJoined arrives (the page looks again); someone removed a second ago may still read the group for that moment. No write can use the copy, so it never lets a wrong expense or payment through: writes still ask group by command. Events can arrive out of order, so each copied membership keeps the time of the last change applied and ignores an older one.

## 4. Writes that need group: command and reply

### The flow (record an expense; the other four writes follow the same shape)
1. expense validates what it can alone: amounts, split, percentages, recorder is a participant (R1, R4, R18). A failure is answered at once with 422, as today. The order of errors changes: today group errors (404, 403, GROUP_NOT_OPEN, payer) come before the split rules (`ExpenseService`, `Expense.record`); tomorrow the local errors come first and the group errors arrive later as a rejection. The tests on error precedence change with it.
2. In one transaction: save the expense as **PENDING** (new) and put the command **CheckExpense** (new) in the outbox. Answer **202 Accepted** with the expense id.
3. group receives CheckExpense and, in one transaction: reads its facts (group status; which of recorder, payer and participants are active members; whether the recorder is an admin), writes an approval row (section 5), and puts the reply **GroupFacts** (new) in its outbox. group does not decide; it reports.
4. expense receives GroupFacts and applies its rules as today (`Expense.record` with the facts in place of today's `GroupMembershipView`): R2, R3, R5, R6, R10, L2, L3.
   - Pass: CONFIRMED, publish ExpenseRecorded.
   - Fail: REJECTED (new), publish ExpenseRejected (new). notification writes the entry "Dinner was not recorded: <reason>" (new type) for the recorder.
5. Deadline: a PENDING expense without a reply after **60 s** becomes REJECTED with the entry "not recorded, please try again". A late reply is ignored: only a PENDING expense can be confirmed or rejected.

Approach considered: group decides and answers OK or refused. Chosen instead: **group reports facts, expense decides**, so the rules stay in the expense aggregate unchanged and group needs no expense logic.

### Visibility
PENDING and REJECTED are internal. Lists and `GET` show only confirmed expenses; nobody sees "being checked". The frontend has to show the expense once it is confirmed: today the look-again (`useLookAgain`, 0.5 to 4 s) runs only on the Balances and Settle up tabs and the hero, and the expense list renders from the 201 body. So the look-again is extended to the expense list, and its window is lengthened to cover a confirmation plus a booking (two to three relay hops; first value 10 s, to be measured). (my call)

### The five writes

| Write | Today | Tomorrow |
|---|---|---|
| Record expense `POST /groups/{groupId}/expenses` | 201 + expense | 202 + id |
| Correct expense `PUT /groups/{groupId}/expenses/{expenseId}` | 200 + expense | 202 + id |
| Remove expense `DELETE /groups/{groupId}/expenses/{expenseId}` | 204 | 202 + id |
| Report payment `POST /groups/{groupId}/settlement-payments` | 201 + payment | 202 + id |
| Waive debt `POST /groups/{groupId}/debt-waivers` | 201 | 202 + id |

Approaches considered: keep 201/200/204 (claims a result that is not there yet), and wait up to about 2 s for the reply inside the request (best experience, but brings waiting back into the request and two kinds of answers). **Chosen: 202 for all five.** The contract changes first, in its own commit (`/contract-change`).

**No membership check before the 202 (decided).** The five writes do not ask group whether the caller is a member before answering; that, too, is part of the facts the command brings back. A stranger posting to any group id gets 202 and a rejection afterwards; 404 GROUP_NOT_FOUND and 403 NOT_A_MEMBER disappear from these five operations. Approach considered: a direct call first (keeps 403/404, but a write then fails when group is down, which the command was chosen to avoid).

**One pending change per expense (decided).** A correction or removal while another change of the same expense is still being checked is refused at once with 409 and a new error code (name to be fixed in the contract, e.g. CHANGE_PENDING): "a change to this expense is being checked, try again shortly". Approach considered: the newer change replaces the pending one (no error, but the first change disappears silently).

### Correct and remove (my call)
A correction or removal waits as a **pending change** next to the expense; until it is confirmed, the current version stays visible and keeps counting in the balances. Confirmed: the change is applied and ExpenseCorrected or ExpenseRemoved is published. Rejected: the pending change is dropped and the author gets the inbox entry. So a rejected correction never leaves the expense half-changed.

### Payments and waivers
The same flow with **CheckPayment** (new). While a payment waits for the reply it already **reserves its money** like a PENDING payment today (D3, R17), so two quick reports cannot exceed the debt. Confirmed by the facts: the payment becomes PENDING as today and waits for the creditor (R16). Rejected: dropped, the reservation ends, the debtor gets the inbox entry. A waiver is checked the same way before it is booked. Confirm and reject by the creditor need no check from group: today `loadForAnswer` also asks `groups.isMember`; tomorrow only the creditor named in the payment may answer (NOT_THE_CREDITOR, as today), and a member with a pending payment cannot leave (section 5), so the membership check adds nothing. (my call, a change)

### Closing a group
An expense that group approved before a close is confirmed even if the close happens before the confirmation (decided). It was made while the group was open; the order is the same as if Anna had saved a moment earlier.

## 5. Leave, remove, archive: the saga

### Why
R11 and L4/L5 need a firm "the balance is 0", which only settlement can give. Today group checks its own `hasZeroBalance` flag, fed by `MemberBalanceStatusChanged`. That has a gap: between an expense's commit and the flag update a member can leave owing money (milliseconds in the modulith; our reading of the code, not tested). With a broker the gap grows, so the flag is replaced by asking settlement directly. **The flag and `MemberBalanceStatusChanged` to group are dropped.**

### The approval list (in group)
The gap only exists for **expense** changes: settlement learns of them only after expense confirms them. Payments and waivers are saved in settlement itself before group is asked, so settlement already knows them when the saga asks. The list therefore holds expense approvals only. (my call, answers the review)

Every time group answers a CheckExpense, it writes a row in the same transaction as the reply:

| booking reference | group | people involved | approved at |
|---|---|---|---|

The **booking reference** is the id the ledger books under, so settlement can check it with its existing "is this booked" query: the expense id for a new expense, the revision id for a correction, the removal id for a removal (as `GroupLedgerService` does today). CheckExpense carries it. A row is removed when settlement reports it booked (in its saga reply) or when ExpenseRejected arrives. Because a rejection can overtake its own check after a deadline, group keeps the ids of rejected items for a while and writes no row for them.

### What settlement counts as "at 0"
The member's ledger balance is 0, every listed booking reference is booked, and no payment involving the member is waiting for its check or for the creditor. The last part is **our rule, new**: L4 and L5 do not mention pending payments, and today `Group.archiveGroup` checks only the zero flags. It matters only in a rare case (a payment still pending after the balances reached 0 another way), where leaving or archiving would otherwise leave the payment dangling.

### LEAVING while the saga runs (my calls)
- The member is still shown as a member and can still read the group; group reports them as not active in every check, so no new expense or payment can involve them.
- Not allowed while LEAVING: promoting or removing that member, a second leave, archiving the group. These answer 409 "try again" at once (group's own check). Closing the group is allowed: it needs no zero balance.
- One saga per member at a time; an archive saga is not started while a leave or remove saga runs in the group, and the other way round.

### The saga (orchestrated by group, slides: orchestration, semantic lock, step types)
| Step | Who | Type |
|---|---|---|
| T1 membership → **LEAVING** (new). From now on group reports the member as not active in every check | group | compensatable (semantic lock) |
| T2 **ConfirmZeroBalance** (new) to settlement, with the ids of the approvals involving the member: "book these first". settlement waits until they are booked, then answers from the ledger: **ZeroBalanceConfirmed**, **BalanceNotZero** or **NotYet** (new) | settlement | pivot |
| T3 the member leaves, `MemberLeft` | group | retriable |
| Compensation: membership back to ACTIVE; the member reads "settle your balance first" or "try again later" | group | |

Deadline 30 s for the whole saga; no answer counts as NotYet.

**The HTTP answer (decided):** leave, remove member and archive answer **202 Accepted** once T1 is done, like the five writes. The checks that are group's own (LAST_ADMIN, not an admin, a saga already running, wrong status) still answer at once with their error. The result arrives in the inbox (new types): "you left the group", "you were removed", "the group was archived", or "not possible: settle the balance first" / "try again later" for the person who started it. Today leave and remove answer 204 and archive 200, with BALANCE_NOT_ZERO directly; these responses change in the contract. Approach considered: hold the request until the saga ends (up to 30 s, beyond the 2 s limit of section 8). Remove member uses the same saga. Archive uses it for all members of the group, with all open approvals of the group (L4, L5, and the pending-payment rule above). The saga state lives in group's database. Hand-written state machine on top of the messaging library, no saga framework.

## 6. Messages

### Broker
RabbitMQ (slides). One topic exchange `sharewise.events` for events; one durable queue per receiving service bound to the routing keys it needs (e.g. `expense.recorded`); one command queue per service (`group.commands`, `settlement.commands`); replies go to the asking service's queue with the id of the expense, payment or saga as correlation. Every queue has a dead-letter queue.

### Sending: our own outbox and relay
Each service has an `outbox` table. The business data and the outgoing message are written in one transaction (slides: transactional outbox). A relay in the service reads open rows about once a second, sends them to RabbitMQ and marks them sent. Approach considered: Spring Modulith's AMQP externalization (less code, but a modulith library in services that are no longer moduliths, and the only part of messaging we would not have written). **Chosen: our own**, in one small shared library `sharewise-messaging`, used by all five services. Several relay instances must not send the same row at once (e.g. `FOR UPDATE SKIP LOCKED`); left to the builder.

### Receiving: one rule for duplicates
RabbitMQ delivers at least once. Every service has a `processed_messages` table (message id as primary key). Every receiver, in one transaction: claim the message id; if it is already there, skip and acknowledge; otherwise do the work and commit both. The message id is made once with the event and stored with its outbox row, so a resend by the relay or a redelivery by RabbitMQ carries the same id. Two different facts (Anna saves twice) are two rows and two ids, not a duplicate.

**Built already in the modulith** (`docs/specs/2026-12-19-uniform-duplicate-rule/design.md`): every event carries a `messageId`, and every listener claims it in its module's `<module>_processed_messages` table through `ProcessedMessages` in `shared`; notification's content key is gone. At extraction the id moves from the event record into the message header, and the receiver reads it from there; the claim stays as it is. settlement keeps its booked-once check and `settlement_ledger_entry_once` as the rule that a fact is booked once (R14), which also catches a fact re-sent under a new id (a message requeued from a dead-letter queue, a saga retry); the query "is this expense booked" serves the saga too. Cleanup still to come: `republish-outstanding-events-on-restart` goes with our own outbox, newest-wins on the balance flag with the saga. The status rule "only PENDING can be confirmed or rejected" stays; it is a rule, not duplicate protection.

### Format and contract
JSON. Type, version and message id in the headers, never a Java class name. The contract of every message is `docs/specs/2026-12-20-microservices-tooling/messages.md` in `sharewise`, one file for all senders and receivers (decided 21.12). **Only compatible changes:** add fields, never remove or rename them; a breaking change is a new version, and the old one keeps being sent until every receiver has moved (slides: asynchrony does not remove schema coupling).

### Inside settlement
Today a confirmed payment and a waiver are booked by settlement listening to its own events, in a second transaction. Without Spring Modulith this must still never lose a booking: either book in the same transaction or route the event through settlement's own outbox. Left to the builder.

## 7. Gateway and sign-in

- **Next.js is the gateway** (slides: backends for frontends). A routing table sends each path to its service; each service has one fixed private address, passed as an environment variable (`ACCOUNT_URL`, `GROUP_URL`, ...). No extra gateway product, no service registry. `/api/inbox` keeps merging its three answers; its parts now come from group (invitations), notification (entries) and settlement (payments waiting for the caller). No business logic in the gateway (the slides' named risk).
- **Every service checks the token itself**: the same Spring Security resource-server setup in each, Keycloak's signing keys cached; the caller is the token's subject.
- **account creates the account on the first `GET /me`**, which the Next.js server calls once after login (callback). If that call fails, nothing is lost: every page asks `/api/me` when it opens (`CurrentUserProvider`), so the account exists before the person can do anything. The ACTIVE check goes (nothing sets another status; blocking would happen in Keycloak). As today, a person can be invited only after their first login.
- **No calls between services (08.12).** With reads from the copy and names on the page, services talk only through RabbitMQ. So the earlier plan for `/internal` endpoints and a Keycloak client with its own token per service (client credentials) is dropped: messages carry no tokens, and every HTTP request that reaches a service comes from the gateway with the user's token.
- **Contract changes for names:** responses carry userIds instead of display names; account gets `GET /users?ids=…` (names for ids) and `GET /users/lookup?q=…` (exact username or e-mail, as `findByIdentifier` today); `POST /groups/{groupId}/invitations` takes the userId. An invitation to an id that has no account is harmless: only the person with that id can accept it. Contract first (`/contract-change`).

## 8. Design for failure

One rule: **a timeout where someone is blocked, none where nothing is** (slides: timeout from the user-facing deadline, retry with backoff and jitter, circuit breaker).

| Where | Who waits | Limit | Then |
|---|---|---|---|
| Gateway to a service (pages, names, user lookup) | a user, right now | 2 s; retry reads only, at most 2 more times with backoff and jitter; circuit breaker per target in the gateway | names: "unknown"; a page: an error with "try again" |
| Approvals (expense, payment) | nobody; the user already has 202 | 60 s | REJECTED and an inbox entry "not recorded, please try again" |
| Saga | the member, locked in LEAVING | 30 s | compensation, "try again later" |
| Processing a message | the queue behind it | 3 tries (about 1 s, 5 s, 30 s) | dead-letter queue; we look and requeue by hand |
| RabbitMQ down | nobody | none | outboxes fill, nothing is lost; relays send when it is back |

The numbers are first values, to be measured. Approach considered for approvals: no deadline at all (nothing lost, but a user would wait hours). Dropped as well: showing "still being checked" and an "Enter again" button (decided: not needed).

## 9. Repositories and data

| Repository | Contents | Pipeline |
|---|---|---|
| `sharewise-account`, `-group`, `-expense`, `-settlement`, `-notification` | one service; its HTTP paths and messages are specified in `sharewise` (`docs/api/openapi.yaml`, `messages.md`) | test, build, publish its image |
| `sharewise` (this repository, decided 20.12) | Next.js (the gateway), Terraform, compose files, deploy, the library `messaging/` (outbox, relay, inbox, message envelope), the service template; until the end of the move also the shrinking modulith | as today; the library is released by tag through JitPack; the e2e run covers the modulith plus every service moved out |

Approach considered: one repository with all services (one pull request for sender and receiver). **Chosen: separate repositories for the services**, so each service is built and released on its own; the price is the compatibility rule for contracts. What stays common to all (frontend, infrastructure, library, template) stays here, where the team already integrates (`docs/specs/2026-12-20-microservices-tooling/design.md`). The frontend generates its types from the one `docs/api/openapi.yaml`, the gateway's contract for all services (decided 21.12: approach considered, one `openapi.yaml` per service repository, which needs tooling to merge five files and lets them drift apart). The e2e run of this repository, against the current images of all services, replaces today's single-pipeline e2e.

Data: one database per service with its own user, no rights on the others (slides: database per service). Little shared code: only `sharewise-messaging`; `Money` and the ids are copied into the services that need them.

## 10. Failure modes (from the discussion; `/edge-case-probe` plan mode still to run)

| Case | Outcome |
|---|---|
| Bob joined a second ago and is a participant | group's facts are current: confirmed |
| The group was closed a moment before the check | REJECTED, inbox entry with the reason |
| The group is closed after group's OK, before confirmation | confirmed (decided) |
| group down for more than 60 s | REJECTED after the deadline, inbox entry "please try again" |
| group answers after the deadline | ignored; the approval row is removed by ExpenseRejected |
| ExpenseRejected reaches group before CheckExpense | group remembers the rejected id and writes no row |
| Bob leaves while an approved expense with him is not booked | the saga sends its id; settlement books it first, then answers: not 0, Bob stays |
| An approved expense never arrives at settlement | NotYet after 30 s; Bob can try again; the message is visible in a dead-letter queue |
| A message is delivered twice | the inbox claim skips it |
| account down | the page shows names as "unknown"; the invite form cannot look up a person; no other service notices |
| group down | expense list, balances, plan and payments still load from the read copies; writes wait for the check and are rejected after 60 s |
| Bob joined a second ago and opens the expense list | the read copy may not know him yet: "not a member" for a moment, the page looks again |
| Bob was removed a second ago | he can still read the group for that moment; he cannot write, because writes ask group |
| settlement down | expenses are still checked and confirmed; bookings wait in its queue; balances, plan, payments and leaving are unavailable |
| notification down | entries wait in its queue |

## 11. New names for the domain diagram (before code)
Expense status PENDING and REJECTED; the pending change of a correction or removal; the payment's state while waiting for the check; membership status LEAVING; commands CheckExpense, CheckPayment, ConfirmZeroBalance; replies GroupFacts, ZeroBalanceConfirmed, BalanceNotZero, NotYet; events ExpenseRejected and the payment rejection; the approval list; the read copy of the memberships in expense and settlement; notification types for "not recorded" and for the saga results (left, removed, archived, not possible); the error code for "a change is being checked" (409). The message names are decided (21.12, `messages.md`, the diagram's note); the statuses (PENDING, REJECTED, LEAVING) and the error code go into the diagram with the move that builds them.

## 12. Open
- ~~Deployment and hosting~~ **decided 20. and 21.12**: an app VM (gateway, Keycloak, RabbitMQ, the modulith), a services VM (the five services) and the data VM (one Postgres, one database per service); see `docs/specs/2026-12-20-microservices-deployment/design.md`.
- ~~The way there~~ **decided 20.12**: shared tooling first, then everyone moves their module out at the same time while the modulith shrinks (parallel strangler); see `docs/specs/2026-12-20-microservices-tooling/design.md`. Still open: the date of the final presentation.
- ~~Where the cross-service e2e run lives~~ **decided 20.12**: in this repository's CI.
- **Review**: `/design-review` (statuses, events, service split) before the plan.

## 13. Left to the builder
- Table layouts of outbox, approval list, saga state and the read copy (the inbox, `<module>_processed_messages`, exists already); indexes; how long rejected ids are kept.
- How a read copy is filled the first time (all current memberships of group) and rebuilt if it is lost.
- Relay interval and locking; RabbitMQ topology details (names of queues, prefetch).
- Exact retry pauses and circuit breaker settings within the limits of section 8.
- Error message texts of the new inbox entries.
- How settlement books its own confirmed payments and waivers without losing one (section 6).
