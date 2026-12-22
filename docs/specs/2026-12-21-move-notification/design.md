# Moving notification into its service

**Date:** 21.12.26 · **Status:** approved 21.12, after three independent reviews (section 13) · **Service:** `Ar000sh/sharewise-notification`, port 8085, database `sharewise_notification` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`)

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
| Names cannot be loaded | the inbox fails | entries show with "Someone" |
| notification is down | not possible on its own | "Entries could not be loaded" after at most 2 s; invitations and payments still show; entries wait in the queue |

Not visible in the app, only to a direct API caller: the service neither creates an account on the first call nor checks that the account is active. The modulith still does both, in the same inbox request.

## 3. What crosses the module border

| Today | After the move | Kind |
|---|---|---|
| 13 `@ApplicationModuleListener` methods | one `MessageHandler` per type | message |
| `NotificationProcessedMessages.claim` | the library claims in `processed_messages` | library |
| `GroupMembership.members` (who hears about close, reopen, archive) | `activeMembers` in the message | message |
| `GroupDirectory.findNames` (group name) | `groupName` in the message, stored with the entry | message |
| `UserProfiles.findProfiles` (actor's name) | the page asks `GET /users?ids=…` | gateway call |
| `CurrentUser` (the caller) | the token's subject, which is the `UserId`; a missing subject or one that is not a UUID is a 401, as today | token |

No read copy is needed.

## 4. The service

**Receives 17 types**, all version 1: the 13 of today, `group.member-left`, and three no one sends yet (`expense.rejected`, `settlement.payment-not-recorded`, `group.membership-change-refused`). The checklist in the service's `docs/MOVING.md` says 13 + 3; `messages.md` is binding and gives 17, so the checklist is corrected.

Each handler reads the body into its own record with only the fields it needs and calls `NotificationService`. `occurredAt` comes from the header `occurred-at`.

**New entry types**

| Type | From | Recipient | Reference | Sentence |
|---|---|---|---|---|
| `MEMBER_LEFT` | `group.member-left` | the person who left | that person's id | You left Mallorca 2027 |
| `EXPENSE_REJECTED` | `expense.rejected` | `actor` of the message | `expenseId` | "Dinner" was not recorded (corrected, removed) in Mallorca 2027: *reason* |
| `PAYMENT_NOT_RECORDED` | `settlement.payment-not-recorded` | `actor` of the message | `paymentId` | Your payment (waiver) in Mallorca 2027 was not recorded: *reason* |
| `MEMBERSHIP_CHANGE_REFUSED` | `group.membership-change-refused` | `userId` of the message | `groupId` | You could not leave (remove the member from, archive) Mallorca 2027: *reason* |

All four have no `actor`: the recipient acted themselves. `PAYMENT_NOT_RECORDED` is not `PAYMENT_REJECTED`, which means the creditor said no. `MEMBER_LEFT` is the first entry about one's own action: it counts as unread and shows "New" like any other. No end-to-end run can prove the last three before their senders exist; until then only the service's own tests do.

**Two rules to keep:** the creator's own `group.member-joined` has no `invitedBy` and creates no entry; `activeMembers` includes the person who acted, and the service leaves them out.

**`Notification` gains** `groupName` (always), `expenseTitle`, `change` and `reason` (only for the new types). Its rule "ids only, never names" changes: a group cannot be renamed, and a rejected title is what the person typed at that moment, so neither goes stale. People's names are still never stored, because they can change. `change` and `reason` are stored as text: a new reason from a sender must not send the message to the dead-letter queue.

**Database.** V1 stays (the relay runs in every service, so the outbox table is needed even when nothing is sent). V501 and V502 are copied unchanged. V503 keeps its number and only drops the old unique constraint; its claim table is replaced by the library's. V504 adds the four columns.

**What the service needs besides the module** (the template lacks it):
- the dependencies `spring-boot-starter-validation` (`limit` 1 to 50) and `spring-boot-starter-webmvc-test`;
- a `Clock` bean;
- copies of `UserId`, `GroupId`, `DomainException` and an `ErrorCode` with only the codes the service answers;
- the error answers of `ProblemExceptionHandler`, so 400 and 404 keep their `code`. The copy is called **`ProblemAdvice`** and lies in `web`, because `LayerRulesTest` puts every `*Handler` into `application`.

All of it lies below `de.hsh.favs.sharewise.notification`; outside that package Spring would not find it. The other four moves meet the same two traps, so the move guide gets a line.

**Kept from the template** (my call): `OutboxInTheJpaTransactionTest`. Only the ping example is deleted.

## 5. The modulith side

### Sending
Three listeners, each in the module that publishes the event, so each is deleted with its module: `GroupOutboxListener` (8 types), `ExpenseOutboxListener` (3), `SettlementOutboxListener` (3). They send only what notification receives today plus `group.member-left`; the read copies' `group.created` comes with expense or settlement.

**They are plain `@EventListener` methods** (decided). They run inside the transaction that publishes the event, so the data, the outbox row and `activeMembers` belong to the same moment (slides: transactional outbox).

| Approach | Why (not) |
|---|---|
| **`@EventListener` in the same transaction (chosen)** | what `Outbox` is made for; no second delivery, so no claim needed |
| `@ApplicationModuleListener`, like the other listeners | runs after the commit and must claim. In settlement, `GroupLedgerListener` claims the same `SettlementPaymentConfirmed` and `DebtWaived` in the same table: whichever comes second skips, so a booking or an entry is lost. expense has no claim table |
| Call `Outbox` directly in the services | also correct, but changes three services and their tests for code that is deleted soon |

The bodies are records of their own, not the event records: those would write ids as `{"value": …}` and amounts as numbers, while `messages.md` wants plain strings.

A listener that fails now undoes the user's action, because both share the transaction. That is the price of the outbox: data and message are saved together or not at all. A group without a name is broken data and fails too.

### Names: `GET /users?ids=…`
The architecture gives this endpoint to account (section 7), but nobody has built it. It is added to the modulith's **account module** now (decided) and moves out with account. It answers `UserSummary` for each known id, leaves unknown ids out and takes 1 to 50 ids. Any signed-in person may ask; ids are random UUIDs, and the inbox shows the same names today.

### Deleted
The whole module with its tests and migrations (no shell, because nothing listens to it), its Flyway location, `NOTIFICATION_NOT_FOUND` in the modulith's `ErrorCode`, and its parts of `ConventionTests` (listeners 19 → 6), `ModularityTests` and `ProcessedMessagesTest`. `GroupDirectory` stays: the outbox listeners of expense and settlement use it.

## 6. HTTP contract (own commit, first)

Paths and status codes of `/notifications` stay. Changes:
- `Notification.actor` (id and names) becomes **`actorId`** (id or null).
- `Notification.group` is never null any more; `reference` stays required and its description names the new types.
- `Notification` gains `expenseTitle`, `change` and `reason` (each text or null).
- `NotificationType` gains the four types of section 4.
- New: `GET /users?ids=…`, tag account.

Renaming `actor` breaks the contract. It is safe because the only client is our frontend, which is released in the same pull request.

**Contract first, in two steps (decided: more in the contract breaks nothing, only removing does).**
1. Merged before the service is built: everything new, only added. The new fields are optional and say that the notification service sends them; `actor` stays and is marked as deprecated. The regenerated types and the four new sentences come along, otherwise the next person who regenerates the types gets a type error in the inbox.
2. With the switch: `actor` goes, the new fields become required, `group` is never null.

## 7. Frontend

- **Route:** `/notifications`, with or without a query string, and everything below it → `NOTIFICATION_URL`. The table is matched against the path *with* its query, so a pattern that ends at the path would send the inbox's `/notifications?limit=10` to the modulith. Tested with exactly that path.
- **One slow service must not hold up the others.** The gateway has no time limit today, and `/api/inbox` waits for all three answers; the top bar and the Settle up tab read the same answer. The notification part and `/api/users` get the 2 s limit of the architecture (section 8); after it the part is null.
- **A 401 from notification alone does not sign anybody out:** `/api/inbox` treats it as a failed part. A 401 from the modulith still leads to the sign-in page.
- **Names:** new route handler `/api/users` and a hook `useUserNames(ids)`:
  - each id once; no request when there are none;
  - the entries wait for the names only on the first load, so "Someone" does not flash up; later the known names stay while new ones load;
  - no retry (it would hide the entries for about 7 s), and "Inbox is empty" depends on the entries received, not on the names;
  - names are at most 30 s old, like the inbox itself.
- `GROUP_ARCHIVED` chooses its sentence by **`actorId`**, not by the name: otherwise a failed name request would turn "Alice archived Trip" into "Trip was archived: everybody is settled".
- Sentences for the four new types. `reason` uses the texts of `lib/errors.ts`, plus `CHECK_TIMED_OUT` and `TRY_AGAIN`; an unknown reason reads "please try again".
- `MEMBER_LEFT` has no "Open group" link, like `MEMBER_REMOVED`.

## 8. How we know nothing broke

1. **Both sides test against the same JSON.** Per type, the modulith test compares the outbox row with the body of `messages.md`, and the service test sends that body through a real RabbitMQ and checks the entries.
2. **Every rule of today's tests gets a new home:**
   - in the service: recipients per type, the creator's own join, an archive without an actor, the same content under two message ids gives two entries, unread filter and count, `limit` 0, 51 and "abc" are 400 with `code`, a malformed id is 400, another person's entry is 404, no token is 401, reading twice keeps the first time;
   - in the frontend: an unknown name reads "Someone";
   - new, untested today: a correction that changes the payer or drops a participant tells the old and the new people.
3. **A test for the claim trap:** confirming a payment both books it in the ledger and writes the outbox row.
4. **The e2e run** covers "Bob joined" and "Alice confirmed your payment" with names, through both processes. Its wait step also waits for `http://localhost:8085/actuator/health`.

**Tokens in the service's tests (decided).** The modulith's tests sign up real people in a Keycloak container (conventions 02, section 3). The service's repository has neither the realm file nor a sign-up. Its tests sign tokens with a key of their own, which the service accepts only in tests. The whole security chain still runs, including 401 for a wrong or missing token. Alternatives: a Keycloak container per service (slow, and a copy of the realm file to keep in step), or Spring's `jwt()` helper (shorter, but it skips the check of the token). Conventions 02 gets the rule for all services. The e2e run still uses real Keycloak tokens.

## 9. Order of the work

1. Pull request in `sharewise`: `title` in `expense.rejected` and the exact meaning of `activeMembers` (`messages.md`, #36). Merged 22.12.
2. Pull request in `sharewise`: step 1 of the contract (section 6), the domain diagram, this design and the plan. Nothing a user sees changes.
3. Pull request in `sharewise-notification`: the service. After the merge its image exists, but nothing uses it yet.
4. Pull request in `sharewise`, **the switch**: step 2 of the contract as the first commit, then the names endpoint, the outbox listeners, the frontend, deleting the module, the compose entries, `NOTIFICATION_URL`, `NOTIFICATION_TAG`, `RUNNING.md` and the conventions. The e2e run must be green.
5. **Check production before the reset.** The deploy only looks at `/login`, so it stays green when the service cannot start. Check: the service's health is UP, the queue `notification.events` has its 17 bindings and a consumer, the inbox opens without "Entries could not be loaded".
6. The `production-reset` workflow. Then one real event: invite somebody, accept, and see the entry.

Every merge waits for the user.

**Commits that belong together:** the regenerated `schema.d.ts` with the inbox change (the type check fails otherwise); deleting the module with `ConventionTests`, `ModularityTests`, `ProcessedMessagesTest` and `application.yml`.

**Going back** is a revert of step 4: the modulith has its inbox again, before or after the reset. Afterwards the queue `notification.events` must be deleted by hand, because it stays bound and would fill up. **This works only until the next module moves:** once settlement is out, for example, the modulith no longer publishes its payments, and a restored inbox would miss them.

## 10. Failure modes

| Case | Who, how often | What happens | Mark |
|---|---|---|---|
| The modulith starts on a database that already ran V501 to V503 | every deploy and every local database, once | starts normally: tried on 21.12 with Flyway and Postgres 17. It works **only** because V5xx are the highest numbers | handled; see below |
| Events between the app VM's deploy and the first start of the service | the first deploy, some minutes | no queue exists yet, RabbitMQ drops them | accepted: the reset follows |
| An unfinished delivery to the deleted listener is left in `event_publication` | at most a few, first deploy | Spring Modulith logs an error at start and goes on (read in its source) | accepted: the reset clears it |
| expense or settlement moves, but its outbox listener stays in the modulith | the person moving it | the shell republishes the event and it is sent a second time, under a new id: two entries | handled: the listener sits in the module that is deleted; noted in the move guide |
| group moves before expense or settlement | the person moving group | their outbox listeners lose `GroupDirectory`; the build fails, nothing breaks silently | noted in the move guide: take the name from the read copy |
| The service runs, but its database is away for more than about 36 s | rare | the message goes to the dead-letter queue and must be moved back by hand; today it is delivered again at the next restart | accepted: the library's rule for every service |
| Messages wait in the queue during the reset | only if the service was down before it | entries about deleted groups | accepted; empty the queue in that case |
| `NOTIFICATION_URL` is missing locally | every teammate, once | "Entries could not be loaded", the rest works | handled: `.env.example`, `RUNNING.md` |
| A tab that was open during the deploy still runs the old page | first deploy | its entries read "Someone …" until the page is reloaded | accepted |
| The service keeps crashing after a deploy | rare | the page works without it, so nothing else would notice | handled: `deploy.sh` waits for its health and fails the deploy |
| A message arrives twice | rare | the claim skips it | handled by the library |

**For the other moves:** the same Flyway trial with **expense's** migrations deleted fails ("Detected applied migration not resolved locally: 301"). The modulith would not start in production, and the reset only comes after the deploy. account, group and settlement have lower numbers too, so they are expected to fail the same way. The move guide needs a rule for this, e.g. keep the migration files until the modulith is gone. It does not block this move and gets its own small change.

## 11. Names for the domain diagram (before code)
`Notification`: `groupName`, `expenseTitle`, `change`, `reason`. `NotificationType`: the four new types, and the ones the code has but the diagram does not draw yet (`MEMBER_REMOVED`, `GROUP_CLOSED`, `GROUP_REOPENED`, `GROUP_ARCHIVED`, `EXPENSE_CORRECTED`, `EXPENSE_REMOVED`).

## 12. Files that are easy to forget
**Hub**
- `RUNNING.md`: starting the service, the `docker run` example of the frontend, "as in CI" (now needs `--env-file deploy/services/services.env`), the local e2e run.
- `frontend/playwright.config.ts`: `NOTIFICATION_URL` next to `BACKEND_URL`.
- `ConventionTests`: `CHECKED` and `nothingDependsOnTheNotificationModule`, not only the count.
- Conventions 01 (sections 1, 3.6, 4, 5, 6: also the new `<Module>OutboxListener` and that messages between services may carry a group name), 02 (tokens), `.claude/rules/migrations.md`, `docs/diagram-deltas.md`, `docs/notes/2026-11-04-money-flow.md`.
- Test data in the frontend that still has `actor`, the description of `NotificationType` in the contract, Javadoc that names the module.

**Service**
- `CLAUDE.md` and `docs/MOVING.md`: 17 types, and `deploy/services/services.env` instead of `deploy/app/services.env`.
- `NOTIFICATION_TAG` is the full commit id of the merge on the service's `main`; the image exists only when that run has finished.

**No change:** `infra/`, `deploy.sh`, `reset.sh`. Ports, passwords and the database exist already, and the image can be pulled without a login.

## 13. What the reviews changed (21.12)
Three independent read-only reviews (architecture, existing behaviour, rollout) found no blocker. The architecture and behaviour reviews confirmed that all 13 events are covered and that the claim trap is real. Added because of them: `reference` for the new types, the error answers and dependencies, the 2 s limit, the 401 rule, the query string in the route, the name rules, `actorId` for the archive sentence, tokens in tests, the check before the reset, the limit of going back, section 12.

Left out on purpose: retries and a circuit breaker in the gateway, cleaning up the outbox table. Considered and kept: receiving the three types nobody sends yet, because the contract is agreed and the service then does not change with every other move.

## 14. Left to the builder
Nothing that changes behaviour; names and signatures are in `plan.md`.
