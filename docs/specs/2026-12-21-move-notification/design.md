# Moving notification into its service

**Date:** 21.12.26 · **Status:** draft for the user's approval · **Service:** `Ar000sh/sharewise-notification`, port 8085, database `sharewise_notification` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`)

**Convention:** "(slides)" comes from the lecture; "(decided)" is the user's decision; "(my call)" is a choice Claude made that the user can overrule.

## 1. Intent

notification becomes the first service outside the modulith. It is a leaf: it only receives, and nothing asks it except the page. The most important requirement (decided): **what people see today keeps working**, while the inbox is served by another process with its own database.

**Goals**
- The inbox shows the same 13 kinds of entries, with the same sentences and recipients.
- The service never calls another module or service: everything it needs is in the message, except people's names, which the page asks account for.
- The service can already receive the messages other moves will send later (rejections, refused membership changes).

**Non-goals**
- The 202 answers, the saga and the sending of the rejections: these come with expense, settlement and group.
- The names inside invitations, balances and payments: they move with group and settlement.
- Carrying old inbox entries over: production's app data is reset after a move (deployment design, section 4).

**Anti-goals**
- A ledger booking or an inbox entry lost because two listeners share one claim.
- An inbox full of "Someone" because nobody serves the names.

## 2. What changes for a user

| What | Today | After the move |
|---|---|---|
| The 13 existing entries | as they are | the same |
| Leaving a group | no entry | "You left Mallorca 2027" (decided) |
| When an entry arrives | a moment after the commit | about a second later (the relay runs every second); the inbox asks every 30 s as today |
| account cannot be reached | the inbox fails | entries show with "Someone" |
| notification is down | not possible on its own | "Entries could not be loaded"; invitations and payments still show; entries wait in the queue |

## 3. What crosses the module border

| Today | After the move | Kind |
|---|---|---|
| 13 `@ApplicationModuleListener` methods | one `MessageHandler` per type | message |
| `NotificationProcessedMessages.claim` | the library claims in `processed_messages` | library |
| `GroupMembership.members` (who hears about close, reopen, archive) | `activeMembers` in the message | message |
| `GroupDirectory.findNames` (group name) | `groupName` in the message, stored with the entry | message |
| `UserProfiles.findProfiles` (actor's name) | the page asks `GET /users?ids=…` | gateway call |
| `CurrentUser` (the caller) | the token's subject, which is the `UserId` | token |

No read copy is needed.

## 4. The service

**Receives 17 types**, all version 1: the 13 of today, `group.member-left`, and three no one sends yet (`expense.rejected`, `settlement.payment-not-recorded`, `group.membership-change-refused`). The checklist in the service's `docs/MOVING.md` says 13 + 3; `messages.md` is binding and gives 17, so the checklist is corrected.

Each handler reads the body into its own record with only the fields it needs and calls `NotificationService`. `occurredAt` comes from the header `occurred-at`.

**New entry types**

| Type | From | Recipient | Sentence |
|---|---|---|---|
| `MEMBER_LEFT` | `group.member-left` | the person who left | You left Mallorca 2027 |
| `EXPENSE_REJECTED` | `expense.rejected` | `actor` of the message | "Dinner" was not recorded (corrected, removed) in Mallorca 2027: *reason* |
| `PAYMENT_NOT_RECORDED` | `settlement.payment-not-recorded` | `actor` of the message | Your payment (waiver) in Mallorca 2027 was not recorded: *reason* |
| `MEMBERSHIP_CHANGE_REFUSED` | `group.membership-change-refused` | `userId` of the message | You could not leave (remove the member from, archive) Mallorca 2027: *reason* |

All four have no `actor`: the recipient acted themselves. `PAYMENT_NOT_RECORDED` is not `PAYMENT_REJECTED`, which means the creditor said no.

**`Notification` gains** `groupName` (always), `expenseTitle`, `change` and `reason` (only for the new types). Its rule "ids only, never names" changes: a group cannot be renamed, and a rejected title is what the person typed at that moment, so neither goes stale. People's names are still never stored, because they can change. `change` and `reason` are stored as text: a new reason from a sender must not send the message to the dead-letter queue.

**Database.** V1 stays (the relay runs in every service, so the outbox table is needed even when nothing is sent). V501 and V502 are copied unchanged. V503 keeps its number and only drops the old unique constraint; its claim table is replaced by the library's. V504 adds the four columns.

**Kept from the template** (my call): `OutboxInTheJpaTransactionTest`. Only the ping example is deleted.

## 5. The modulith side

### Sending
Three listeners, each in the module that publishes the event, so each is deleted with its module: `GroupOutboxListener` (8 types), `ExpenseOutboxListener` (3), `SettlementOutboxListener` (3). They send only what notification receives today plus `group.member-left`; the read copies' `group.created` comes with expense or settlement.

**They are plain `@EventListener` methods** (my call, please confirm). They run inside the transaction that publishes the event, so the data, the outbox row and `activeMembers` belong to the same moment (slides: transactional outbox).

| Approach | Why (not) |
|---|---|
| **`@EventListener` in the same transaction (chosen)** | what `Outbox` is made for; no second delivery, so no claim needed |
| `@ApplicationModuleListener`, like the other listeners | runs after the commit and must claim. In settlement, `GroupLedgerListener` claims the same `SettlementPaymentConfirmed` and `DebtWaived` in the same table: whichever comes second skips, so a booking or an entry is lost. expense has no claim table |
| Call `Outbox` directly in the services | also correct, but changes three services and their tests for code that is deleted soon |

The bodies are records of their own, not the event records: those would write ids as `{"value": …}` and amounts as numbers, while `messages.md` wants plain strings.

### Names: `GET /users?ids=…`
The architecture gives this endpoint to account (section 7), but nobody has built it. It is added to the modulith's **account module** now (decided) and moves out with account. It answers `UserSummary` for each known id, leaves unknown ids out and takes 1 to 50 ids. Any signed-in person may ask; ids are random UUIDs, and the inbox shows the same names today.

### Deleted
The whole module with its tests and migrations (no shell, because nothing listens to it), its Flyway location, `NOTIFICATION_NOT_FOUND` in the modulith's `ErrorCode`, and its parts of `ConventionTests` (listeners 19 → 6), `ModularityTests` and `ProcessedMessagesTest`. `GroupDirectory` stays: the outbox listeners of expense and settlement use it.

## 6. HTTP contract (own commit, first)

Paths and status codes of `/notifications` stay. Changes:
- `Notification.actor` (id and names) becomes **`actorId`** (id or null).
- `Notification.group` is never null any more.
- `Notification` gains `expenseTitle`, `change` and `reason` (each text or null).
- `NotificationType` gains the four types of section 4.
- New: `GET /users?ids=…`, tag account.

Renaming `actor` breaks the contract. It is safe because the only client is our frontend, which is released in the same pull request.

## 7. Frontend

- `SERVICE_ROUTES`: `/notifications` and everything below it → `NOTIFICATION_URL`. `/api/inbox` keeps merging three answers; only the source of one changes.
- New route handler `/api/users`, and a hook `useUserNames(ids)` that caches the names. The inbox shows its entries once the names have arrived or failed, so "Someone" does not flash up.
- Sentences for the four new types. `reason` uses the texts of `lib/errors.ts`, plus `CHECK_TIMED_OUT` and `TRY_AGAIN`; an unknown reason reads "please try again".
- `MEMBER_LEFT` has no "Open group" link, like `MEMBER_REMOVED`.

## 8. How we know nothing broke

1. **Both sides test against the same JSON.** Per type, the modulith test compares the outbox row with the body of `messages.md`, and the service test sends that body through a real RabbitMQ and checks the entries.
2. **The rules of today's tests move along:** who gets an entry, who does not, unread count, limit, mark read, another person's entry is 404, no token is 401.
3. **A test for the claim trap:** confirming a payment both books it in the ledger and writes the outbox row.
4. **The e2e run** covers "Bob joined" and "Alice confirmed your payment" with names, through both processes. Its wait step also waits for port 8085.

## 9. Order of the work

1. Pull request in `sharewise`: `title` in `expense.rejected` (`messages.md`). Waits for the yes of expense's and group's owners.
2. Pull request in `sharewise-notification`: the service. After the merge its image exists, but nothing uses it yet.
3. Pull request in `sharewise`: the contract commit first, then the names endpoint, the outbox listeners, the frontend, deleting the module, the compose entries, `NOTIFICATION_URL`, `NOTIFICATION_TAG`, `RUNNING.md`, the conventions and the diagram. The e2e run must be green.
4. After its deploy: the `production-reset` workflow.

The contract commit is written before the service is built, on the branch of step 3. Every merge waits for the user. **Going back** is a revert of step 3: the modulith has its inbox again and the service is no longer used.

## 10. Failure modes

| Case | Who, how often | What happens | Mark |
|---|---|---|---|
| The modulith starts on a database that already ran V501 to V503 | every deploy and every local database, once | starts normally: tried on 21.12 with Flyway and Postgres 17. It works **only** because V5xx are the highest numbers | handled; see below |
| Events between the app VM's deploy and the first start of the service | the first deploy, some minutes | no queue exists yet, RabbitMQ drops them | accepted: the reset follows |
| An unfinished delivery to the deleted listener is left in `event_publication` | at most a few, first deploy | Spring Modulith logs an error at start and goes on (read in its source) | accepted: the reset clears it |
| expense or settlement moves, but its outbox listener stays in the modulith | the person moving it | the shell republishes the event and it is sent a second time, under a new id: two entries | handled: the listener sits in the module that is deleted; noted in the move guide |
| `NOTIFICATION_URL` is missing locally | every teammate, once | "Entries could not be loaded", the rest works | handled: `.env.example`, `RUNNING.md` |
| A message arrives twice | rare | the claim skips it | handled by the library |

**For the other moves:** the same Flyway trial with **expense's** migrations deleted fails ("Detected applied migration not resolved locally: 301"). The modulith would not start in production, and the reset only comes after the deploy. account, group and settlement have lower numbers too, so they are expected to fail the same way. The move guide needs a rule for this, e.g. keep the migration files until the modulith is gone. It does not block this move and gets its own small change.

## 11. Names for the domain diagram (before code)
`Notification`: `groupName`, `expenseTitle`, `change`, `reason`. `NotificationType`: the four new types, and the ones the code has but the diagram does not draw yet (`MEMBER_REMOVED`, `GROUP_CLOSED`, `GROUP_REOPENED`, `GROUP_ARCHIVED`, `EXPENSE_CORRECTED`, `EXPENSE_REMOVED`).

## 12. Left to the builder
Names of the handler and body records, the column lengths, how long the page caches names.
