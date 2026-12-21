# Move notification into its service: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The inbox is served by `sharewise-notification` with its own database, and nobody notices except for "You left …" entries and about a second of delay.

**Architecture:** The modulith writes 14 message types to its outbox inside the publishing transaction. The service receives 17 types with one handler each and stores the group name with the entry. The page looks up people's names at account.

**Tech Stack:** Spring Boot 4.1.2, Java 21, PostgreSQL 17, RabbitMQ 4.1, `com.github.Ar000sh:sharewise:messaging-v0.1.0`, Next.js 16, TanStack Query 5.

**Spec:** `design.md` next to this file. Message bodies: `docs/specs/2026-12-20-microservices-tooling/messages.md` including #36.

## Pull requests, in this order

| PR | Repository, branch | Tasks | Merge when |
|---|---|---|---|
| #36 | `sharewise`, `chore/expense-rejected-title` | done | expense's and group's owners said yes |
| A | `sharewise`, `feature/notification-contract` (cut from `feature/move-notification`, so design and plan reach `main` with it) | 1, 2 | green, user's yes |
| B | `sharewise-notification`, `feature/move-notification` | 3 to 7 | green, #36 and A merged, user's yes |
| C | `sharewise`, `feature/move-notification` (rebased on `main` after A) | 8 to 13 | e2e green, user's yes |
| – | production | 14 | user starts the reset |

## Global Constraints
- Messages exactly as in `messages.md`: ids as plain UUID strings, money as `{"amount": "12.50", "currency": "EUR"}` with the amount as a **string**, no `messageId` or `occurredAt` in the body.
- `activeMembers` includes the person who acted; the service leaves them out.
- `openapi.yaml` changes only in a commit of its own.
- Everything in the service lies below `de.hsh.favs.sharewise.notification`. Only `MessageHandler`s end in `Handler`.
- V501 and V502 are byte-for-byte copies. Never edit a migration that is on `main`.
- Tests first. Never `--no-verify`. Edit with the edit tools (line endings).
- Commits `<type>(<scope>): <subject>` with the trailer `Co-Authored-By: Claude <model> <noreply@anthropic.com>`.
- Never merge without asking the user.

## Review Focus
1. **The three types nobody sends yet arrive for the first time weeks from now** → a reason nobody knows yet is stored and shown as "please try again", never dead-lettered (Tasks 2, 6).
2. **notification hangs instead of refusing** → the inbox answers within about 2 s with the other two parts (Task 11).
3. **A poll brings an entry by a new person** → the list stays on screen (Task 12).
4. **A sender adds a field later** → the handler ignores it (Task 5).
5. **A type is configured but has no handler, or the other way round** → a test fails, not production (Task 6).

---

## Pull request A: contract and diagram

### Task 1: Contract, additions only, and the diagram
**Files:** `docs/api/openapi.yaml`; `docs/domain/ShareWise_Domain_Model.drawio`, `docs/diagram-deltas.md`

**Produces:** the names every later task uses: `actorId`, `expenseTitle`, `change`, `reason`; `MEMBER_LEFT`, `EXPENSE_REJECTED`, `PAYMENT_NOT_RECORDED`, `MEMBERSHIP_CHANGE_REFUSED`.

- [ ] **Step 1: `openapi.yaml`**
  - `GET /users`, tag account, `operationId: listUsers`, query parameter `ids` (required, array of uuid, `style: form`, `explode: false`, `minItems: 1`, `maxItems: 50`). 200: array of `UserSummary`, unknown ids left out, no fixed order. 400, 401. With an example.
  - `Notification`: `actorId`, `expenseTitle`, `change`, `reason`, each `[string, "null"]`, **not** in `required`, description "sent by the notification service". `actor` gets `deprecated: true` and stays required.
  - `NotificationType`: the four new values; the description names recipient and reference of each as in design section 4.
- [ ] **Step 2:** `npx @redocly/cli lint docs/api/openapi.yaml` → valid. Commit alone: `contract(notification): names endpoint and new entry fields`.
- [ ] **Step 3: Diagram:** the four fields on `Notification`, all 17 values in `NotificationType` (drop "(later: MEMBER_REMOVED)"). New row in `diagram-deltas.md` only if code and diagram still differ. Commit `docs(domain): …`.

### Task 2: Sentences for the new entry types
**Files:** `frontend/src/api/schema.d.ts` (generated), `frontend/src/components/Inbox.tsx`, `Inbox.test.tsx`, `frontend/src/lib/errors.ts`, `errors.test.ts`

**Produces:** `textForCode(code: string | null | undefined): string` in `lib/errors.ts`: the text of a known code, else `"Please try again."`. New codes: `CHECK_TIMED_OUT` "It could not be checked in time. Please try again.", `TRY_AGAIN` "Something else in the group is still being checked. Please try again later."

- [ ] **Step 1:** `npm run gen:api`; `npm run typecheck` fails in `describe` (four cases missing).
- [ ] **Step 2: Failing tests**, one `it.each` in `Inbox.test.tsx`, group "Mallorca 2027":

| type | change, title, reason | sentence |
|---|---|---|
| `MEMBER_LEFT` | – | You left Mallorca 2027 |
| `EXPENSE_REJECTED` | `RECORD`, Dinner, `GROUP_NOT_OPEN` | "Dinner" was not recorded in Mallorca 2027: This group is closed for settlement or archived, so this is not possible right now. |
| `EXPENSE_REJECTED` | `CORRECT`, Dinner, `CHECK_TIMED_OUT` | "Dinner" was not corrected in Mallorca 2027: It could not be checked in time. Please try again. |
| `EXPENSE_REJECTED` | `REMOVE`, Dinner, `SOMETHING_NEW` | "Dinner" was not removed in Mallorca 2027: Please try again. |
| `PAYMENT_NOT_RECORDED` | `PAYMENT`, `NOT_A_MEMBER` | Your payment in Mallorca 2027 was not recorded: You are not a member of this group. |
| `PAYMENT_NOT_RECORDED` | `WAIVER`, `CHECK_TIMED_OUT` | Your waiver in Mallorca 2027 was not recorded: It could not be checked in time. Please try again. |
| `MEMBERSHIP_CHANGE_REFUSED` | `LEAVE`, `BALANCE_NOT_ZERO` | You could not leave Mallorca 2027: The balance must be 0 first. Settle up, then try again. |
| `MEMBERSHIP_CHANGE_REFUSED` | `REMOVE`, `TRY_AGAIN` | You could not remove the member from Mallorca 2027: Something else in the group is still being checked. Please try again later. |
| `MEMBERSHIP_CHANGE_REFUSED` | `ARCHIVE`, `BALANCE_NOT_ZERO` | You could not archive Mallorca 2027: The balance must be 0 first. Settle up, then try again. |

  Plus `aGroupILeftHasNoOpenGroupLink`.
- [ ] **Step 3:** Implement, run `npm run lint`, `npm run typecheck`, `npm test` → green. Commit `feat(frontend): sentences for the new inbox entries`.
- [ ] **Step 4:** `/review-branch`, push, open PR A, **ask the user before merging**.

---

## Pull request B: the service

### Task 3: Building blocks
**Files (below `src/main/java/de/hsh/favs/sharewise/notification/`):** `pom.xml`; `ClockConfig.java`; `domain/{UserId,GroupId,NotificationId,DomainException,ErrorCode}.java`; `web/ProblemAdvice.java`; `application/JwtCallerConverter.java`; `SecurityConfig.java`. **Tests:** `TestTokens.java`, `MutableClock.java` with its test configuration (copy from the hub), `web/SecurityTest.java`

**Produces:**
- `ErrorCode { BAD_REQUEST(400), UNAUTHENTICATED(401), NOTIFICATION_NOT_FOUND(404) }`
- `JwtCallerConverter implements Converter<Jwt, AbstractAuthenticationToken>`: the principal is a `UserId`; a missing or non-UUID subject throws `InvalidBearerTokenException`. Wired in `SecurityConfig` as the `jwtAuthenticationConverter`.
- `TestTokens`: a test configuration with a `JwtDecoder` on a generated RSA key, and `static String bearer(UserId user)`, `static String bearerWithSubject(String subject)`.

- [ ] **Step 1:** Dependencies: `spring-boot-starter-validation`; test `spring-boot-starter-webmvc-test`.
- [ ] **Step 2: Failing tests** in `SecurityTest`, against a path that does not exist (`/nothing`), so they need no controller: `withoutATokenIs401`, `aTokenSignedWithAnotherKeyIs401`, `aSubjectThatIsNotAUuidIs401` (each with `$.code` = `UNAUTHENTICATED`), `aValidTokenPassesTheSecurityChain` (404), `healthNeedsNoToken` (200).
- [ ] **Step 3:** Implement; `ProblemAdvice` is the hub's `ProblemExceptionHandler` under its new name.
- [ ] **Step 4:** `./mvnw verify` → green. Commit `feat(notification): error answers, caller and clock`.

### Task 4: Entry, database and HTTP
**Files:** `src/main/resources/db/migration/V501__notifications.sql`, `V502__notification_without_actor.sql` (copies), `V503__duplicates_by_message_id.sql`, `V504__notification_carries_its_texts.sql`; `domain/{Notification,NotificationType}.java`; `persistence/NotificationRepository.java`; `application/NotificationService.java`; `web/{NotificationController,NotificationListResponse,NotificationResponse,GroupRefResponse}.java`. **Tests:** `domain/NotificationTest.java`, `web/NotificationControllerTest.java`

**Produces:**
```java
// domain/Notification: actor may be null in the first factory (an archive nobody did, MEMBER_LEFT)
static Notification notify(UserId recipient, NotificationType type, GroupId groupId, String groupName,
        UserId actor, UUID reference, Instant occurredAt)
static Notification notDone(UserId recipient, NotificationType type, GroupId groupId, String groupName,
        String expenseTitle, String change, String reason, UUID reference, Instant occurredAt)
// application/NotificationService
void record(Notification notification)
NotificationList list(UserId caller, boolean unreadOnly, int limit)   // record NotificationList(long unreadCount, List<Notification> items)
void markRead(NotificationId id, UserId caller)
void markAllRead(UserId caller)
```
- V503: `ALTER TABLE notifications DROP CONSTRAINT uq_notifications_event;`, with a comment why its claim table is not here.
- V504: `group_name TEXT NOT NULL`, `expense_title TEXT`, `change TEXT`, `reason TEXT`. `TEXT` so that a long value from a sender never ends in the dead-letter queue.
- `NotificationResponse(UUID id, NotificationType type, Instant occurredAt, Instant readAt, UUID actorId, GroupRefResponse group, UUID reference, String expenseTitle, String change, String reason)`; null fields are written as `null`.
- The controller takes the caller as `@AuthenticationPrincipal UserId caller`; paths, `limit` 1 to 50 (default 10) and 204s as in the hub.

- [ ] **Step 1: Failing tests.** `NotificationTest`: the hub's three, plus `anEntryCanHaveNoActor`. `NotificationControllerTest` (entries written with `NotificationService.record`):
  - `anEntryHasExactlyTheFieldsOfTheContract`: field names of `items[0]` are exactly the ten above
  - `newestFirst`, `theUnreadFilterListsOnlyUnreadEntries`, `theLimitCapsTheListButNotTheUnreadCount`
  - `readingOneLowersTheCount`, `readAllMarksOnlyTheCallersEntries`
  - `anotherPersonsEntryIs404NotificationNotFound`, and it stays unread
  - `aLimitOutsideOneToFiftyIs400` for `0`, `51`, `-1`, `abc`; `aMalformedIdIs400`; both `$.code` = `BAD_REQUEST`
  - `everyEndpointWithoutATokenIs401`
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `./mvnw verify` → green.
- [ ] **Step 5:** Commit `feat(notification): the inbox with its own database`.

### Task 5: Handlers for the 14 types that are sent now
**Files:** `application/<Event>Handler.java` for `MemberJoined`, `MemberLeft`, `MemberRemoved`, `MemberPromoted`, `InvitationDeclined`, `GroupClosedForSettlement`, `GroupReopened`, `GroupArchived`, `ExpenseRecorded`, `ExpenseCorrected`, `ExpenseRemoved`, `SettlementPaymentConfirmed`, `SettlementPaymentRejected`, `DebtWaived`; `application/InvolvedPeople.java`; `application.yml` (`consumes`). **Tests:** `Messages.java`, `application/GroupMessagesTest.java`, `ExpenseMessagesTest.java`, `SettlementMessagesTest.java`

**Interfaces:**
- Each handler has a private record `Body` with only the fields it needs and calls `NotificationService.record` once per recipient. `occurredAt` = `message.occurredAt()`.
- `InvolvedPeople.without(UUID actor, List<UUID> payers, List<Share> shares): Set<UserId>`, `record Share(UUID participantId)`.
- Test helper `Messages.send(String type, String json): UUID` publishes to `sharewise.events` with the four headers of `messages.md` and returns the message id; `Messages.resend(UUID id, …)` sends the same id again.

Recipient, actor and reference per type are those of the hub's `NotificationService`; `MEMBER_LEFT`: recipient and reference `userId`, no actor.

- [ ] **Step 1: Failing tests.** Every test sends the **complete** body of `messages.md` as JSON text through RabbitMQ and waits for the rows.
  - Group: `aJoinTellsTheInviter`, `theCreatorsOwnJoinTellsNobody` (`"invitedBy": null`), `leavingTellsThePersonWhoLeft`, `aRemovalTellsTheRemovedPerson`, `aPromotionTellsThePromotedPerson`, `aDeclineTellsTheInviterAndPointsAtTheInvitation`, `closingTellsEveryActiveMemberButTheAdmin` (the admin **is** in `activeMembers`), the same for reopening and archiving, `anArchiveNobodyDidTellsEverybodyWithoutAnActor`
  - Expense: `aRecordedExpenseTellsEverybodyButTheRecorder`, `aPayerWhoDoesNotShareIsTold`, `aCorrectionTellsTheOldAndTheNewPeople` (payer Bob → Carol, David dropped, corrected by Alice: Bob, Carol and David each get one), `aRemovalTellsEverybodyButTheRemover`
  - Settlement: confirmed, rejected, waived: one entry for `fromDebtor`, actor `toCreditor`, reference `paymentId`
  - General: `theSameMessageTwiceCreatesOneEntry`, `theSameContentUnderTwoIdsCreatesTwoEntries`, `anUnknownFieldIsIgnored`, `theGroupNameIsStoredWithTheEntry`
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `./mvnw verify` → green.
- [ ] **Step 5:** Commit `feat(notification): entries from the messages of group, expense and settlement`.

### Task 6: The three types nobody sends yet, and the ping example goes
**Files:** `application/{ExpenseRejected,SettlementPaymentNotRecorded,MembershipChangeRefused}Handler.java`; `application.yml`. **Delete:** `PingService`, `PingHandler`, `PingRoundTripTest`. **Tests:** `application/RefusalMessagesTest.java`, `application/ConsumedTypesTest.java`

- [ ] **Step 1: Failing tests**
  - `aRejectedExpenseTellsTheActorWithTitleChangeAndReason`, `anUnrecordedPaymentTellsTheActor`, `aRefusedMembershipChangeTellsWhoAsked` (references: `expenseId`, `paymentId`, `groupId`; no actor)
  - `aReasonNobodyKnowsYetIsStored` (`"reason": "SOMETHING_NEW"`)
  - `ConsumedTypesTest.everyConsumedTypeHasOneHandlerAndTheOtherWayRound`: the types of all `MessageHandler` beans equal `MessagingProperties.consumes()`, and there are 17
- [ ] **Step 2:** Run → fail. **Step 3:** Implement and delete the ping example. **Step 4:** `./mvnw verify` → green.
- [ ] **Step 5:** Commit `feat(notification): entries for refused changes`.

### Task 7: Documents and pull request
**Files:** `CLAUDE.md`, `docs/MOVING.md`, `README.md`, the `package-info.java` files, Javadoc of `NotificationApplication`

- [ ] **Step 1:** 17 types instead of 13 + 3; `deploy/services/services.env` instead of `deploy/app/services.env`; no text calls the service a template any more.
- [ ] **Step 2:** `docker build -t sharewise-notification .`, then `./mvnw spring-boot:run` against the local compose stack: `http://localhost:8085/actuator/health` is UP, and `notification.events` shows 17 bindings to `sharewise.events` in the RabbitMQ page.
- [ ] **Step 3:** Commit, review the branch, push, open PR B, **ask the user before merging**. After the merge, wait for the `image` job and note the full commit id.

---

## Pull request C: the switch

### Task 8: Contract, step 2
- [ ] `openapi.yaml`: remove `actor`; `actorId`, `expenseTitle`, `change`, `reason` required (nullable); `group` is a plain `GroupRef`; examples adjusted. Lint. Commit alone: `contract(notification): actorId replaces actor`.

### Task 9: Names endpoint in account
**Files:** `account/web/{AccountController,UserSummaryResponse}.java`, `AccountControllerTest.java`

- [ ] **Step 1: Failing tests:** `usersReturnsTheNamesOfTheGivenIds` (two people, exactly `userId`, `displayName`, `username`), `anUnknownIdIsLeftOut`, `noIdsMoreThanFiftyOrAMalformedIdIs400`, `usersWithoutATokenIs401`.
- [ ] **Step 2:** Implement `@GetMapping("/users") List<UserSummaryResponse> users(@RequestParam @Size(min = 1, max = 50) Set<UUID> ids)` with `UserProfiles.findProfiles`.
- [ ] **Step 3:** `./mvnw -q verify -Dtest='AccountControllerTest' -Dsurefire.failIfNoSpecifiedTests=false` → green. Commit `feat(account): names for ids`.

### Task 10: The modulith sends
**Files:** `shared/MoneyBody.java`; `group/application/GroupOutboxListener.java`, `expense/application/ExpenseOutboxListener.java`, `settlement/application/SettlementOutboxListener.java`; a `*OutboxListenerTest` next to each; `ConventionTests.java`

**Produces:** `record MoneyBody(String amount, String currency)` with `static MoneyBody of(Money money)` (`toPlainString()`). Each listener is a package-private `@Component` with one `@EventListener void on(<Event>)` per type, private body records, and `outbox.event(type, 1, body)`. The name comes from `GroupDirectory.findNames`; a group without a name throws `IllegalStateException`.

- [ ] **Step 1: Failing tests** (`@ModuleIntegrationTest`, real HTTP calls through `GroupRequests`, `ExpenseRequests`, `SettlementRequests`; read the row from `outbox`):
  - per type: the payload has **exactly** the field names of `messages.md` and the expected values; `groupName` is the group's name
  - `idsAreStringsAndAmountsAreStrings`: `totalAmount` is `{"amount":"40.00","currency":"EUR"}`, `shares[0]` has `participantId` and `owedShare`
  - `theCreatorsJoinHasNoInviter`: `invitedBy` is `null`
  - `closingListsEveryActiveMemberIncludingTheAdmin`; a member who left before is not listed
  - `aRefusedCloseSendsNothing`: a non-admin closes → 403, no row
  - `aConfirmedPaymentIsBookedAndSent` and the same for a waiver: the balances change **and** the outbox has one row
- [ ] **Step 2:** Run → fail. **Step 3:** Implement.
- [ ] **Step 4:** `ConventionTests.plainEventListenersAreOnlyOutboxListeners`: a method with `@EventListener` that is not an `@ApplicationModuleListener` lies in a class whose name ends in `OutboxListener`.
- [ ] **Step 5:** `./mvnw -q verify` → green. Commit `feat(shared): the modulith sends its events to the services`.

### Task 11: Gateway
**Files:** `frontend/src/lib/backend.ts`, `src/app/api/inbox/route.ts`, `src/app/api/users/route.ts`, their tests, `.env.example`, `playwright.config.ts`

**Produces:** `proxyToBackend(req: Request, backendPath: string, options?: { timeoutMs?: number })`: after the limit the answer is the existing 502 `BACKEND_UNREACHABLE`. `SERVICE_TIMEOUT_MS = 2000`. `SERVICE_ROUTES` has `{ pattern: /^\/notifications(?=[/?]|$)/, envVar: "NOTIFICATION_URL" }`.

- [ ] **Step 1: Failing tests**
  - `backendBase` with `NOTIFICATION_URL` set: `/notifications?limit=10`, `/notifications`, `/notifications/read-all`, `/notifications/n1/read` → the service; `/notificationsx` and `/invitations` → the modulith. Without the variable → the modulith.
  - `aBackendThatDoesNotAnswerInTimeIs502`
  - inbox route: `aHangingNotificationServiceLeavesTheOtherPartsIntact`, `a401FromNotificationAloneIsAFailedPart` (200, `notifications: null`), `a401FromTheModulithIsPassedOn`
  - users route: `/api/users?ids=a,b` calls `http://localhost:8080/users?ids=a,b` once, not with a doubled query
- [ ] **Step 2:** Implement: the limit applies to the notification part and to `/users`. `NOTIFICATION_URL=http://localhost:8085` in `.env.example` and `playwright.config.ts`.
- [ ] **Step 3:** `npm run lint`, `npm run typecheck`, `npm test` → green. Commit `feat(frontend): the gateway knows the notification service`.

### Task 12: Names on the page
**Files:** `frontend/src/lib/useUserNames.ts` and test, `src/components/Inbox.tsx` and test, `src/api/schema.d.ts`

**Produces:** `useUserNames(ids: string[]): { names: ReadonlyMap<string, string>; settled: boolean }`. Ids sorted and unique; no request without ids; `retry: false`; asks again every `INBOX_POLL_MS`; `placeholderData: keepPreviousData`. `settled` becomes true once the first answer or failure is there and stays true while the page is open.

- [ ] **Step 1: Failing tests**
  - Hook: `asksOncePerPerson`, `doesNotAskWithoutIds`, `aFailureSettlesWithoutNames`, `aNewPersonKeepsTheKnownNames`
  - Inbox: `anEntryShowsTheNameOfItsActor`, `anUnknownNameReadsSomeone`, `entriesWaitForTheNamesInsteadOfShowingSomeone`, `whileNamesLoadTheInboxDoesNotSayEmpty`, `aNewEntryDoesNotHideTheList`, `anArchiveWhoseNameFailedStillSaysSomeoneArchivedIt`, `anArchiveWithoutActorSaysEverybodyIsSettled`
- [ ] **Step 2:** `npm run gen:api`, implement, change the test data from `actor` to `actorId`.
- [ ] **Step 3:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` → green. Commit types and page together: `feat(frontend): the inbox asks account for names`.

### Task 13: Delete the module, deployment, documents, e2e
**Files:** as in design sections 5 ("Deleted") and 12

- [ ] **Step 1: Delete in one commit** (`refactor(notification): the module moved into its service`): the module, its tests and migrations (`git rm`); its Flyway location in `application.yml`; `NOTIFICATION_NOT_FOUND` in the backend's `ErrorCode` (the frontend keeps its text); in `ConventionTests` the entry in `CHECKED`, `nothingDependsOnTheNotificationModule` and listeners 19 → 6 (events stay 19); `ModularityTests`; the notification part of `ProcessedMessagesTest`; Javadoc that names the module. `./mvnw -q verify` → green.
- [ ] **Step 2: Existing database:** start `main`'s backend once against an empty local database, then this branch's backend against the same one → it starts. (Use a separate compose project, so nobody's local data is touched.)
- [ ] **Step 3: Deployment** (`chore(infra): …`):
  - `deploy/services/services.env`: `NOTIFICATION_TAG=<full commit id of PR B's merge>`
  - `deploy/services/compose.yml`: the commented block with `notification`, `NOTIFICATION`, 8085
  - `deploy/app/compose.yml`, frontend: `NOTIFICATION_URL: http://10.20.1.6:8085`
  - `docker-compose.ci.yml`: service `notification` (image from `NOTIFICATION_TAG`, `network_mode: host`, waits for `db` healthy, `restart: on-failure`); frontend `NOTIFICATION_URL: http://localhost:8085`; the `db` health check asks `-h localhost`, because without it Postgres counts as ready before the service databases exist
  - `.github/workflows/ci.yml`: the wait step also asks `http://localhost:8085/actuator/health`
- [ ] **Step 4: Documents:** the list in design section 12; the move guide gets the outbox listener rule, the two copy traps (`ProblemAdvice`, package) and "whoever moves group gives the outbox listeners of expense and settlement the name from the read copy".
- [ ] **Step 5: Try it:** backend, service and frontend locally, then `npm run e2e` → green. By hand: leave a group → "You left …"; stop the service → the inbox still shows invitations; start it again → the waiting entry appears.
- [ ] **Step 6:** `/edge-case-probe` attack mode, `/review-branch`, `/review-doc`; push, open PR C, CI green, **ask the user before merging**.

---

### Task 14: Production
- [ ] **Step 1:** After the deploy, before the reset: the container on the services VM is healthy; `notification.events` has its 17 bindings and one consumer; the inbox opens without "Entries could not be loaded". If one fails: stop, no reset, revert PR C.
- [ ] **Step 2:** Empty `notification.events` and `notification.events.dlq` if messages wait there.
- [ ] **Step 3:** **Remind the user** to run `production-reset` on `main` with `reset`.
- [ ] **Step 4:** Invite somebody, accept, see "… joined …" with the name.
- [ ] **Step 5:** Tick `docs/MOVING.md`. Tell the team that notification has moved, and about the Flyway trap of design section 10.
