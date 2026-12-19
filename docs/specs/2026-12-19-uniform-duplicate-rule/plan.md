# One rule for duplicates: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every event carries a `messageId`; every listener claims it in its module's processed-messages table, in the same transaction as the work, and skips a message it has already processed.

**Architecture:** `MessageId` (value object) and `ProcessedMessages` (the claim: `INSERT … ON CONFLICT DO NOTHING`) live in `shared`. Each receiving module (settlement, notification, group) gets its own table and a small `@Component` subclass in its `persistence` package that names the table, so injection is by concrete type and the table belongs to the module. Listeners claim first and call the service only on a fresh claim; `@ApplicationModuleListener`'s transaction holds both.

**Tech Stack:** Java 21, Spring Boot 4.1, Spring Modulith 2.1.1, Spring JDBC (`JdbcTemplate`), Flyway, PostgreSQL (Testcontainers), JUnit 5, AssertJ, Mockito, ArchUnit.

**Spec:** `docs/specs/2026-12-19-uniform-duplicate-rule/design.md`

## Global Constraints
- Every event's **first** component is `MessageId messageId`; every event still **ends** with `Instant occurredAt` (conventions 01 line 69).
- `MessageId.random()` is called where the event is made today; never null; no other id source.
- One listener per event type per module (design failure mode #4).
- settlement keeps `isBooked` and `settlement_ledger_entry_once` (fact-level rule, R14); only its Javadoc changes.
- notification drops `insertIfAbsent` and `uq_notifications_event`.
- `republish-outstanding-events-on-restart` and newest-wins on the balance flag stay unchanged.
- No migration touches `event_publication` (decided 19.12: waiting publications without an id are accepted as lost).
- Migration versions: group `V208`, settlement `V404`, notification `V503` (`V207` is used on `origin/feature/lifecycle`; never reuse it). Tables plural `snake_case`, instants `TIMESTAMPTZ` named `<what>_at`, a one-line SQL comment per non-obvious column or constraint (`.claude/rules/migrations.md`).
- Test style per `docs/conventions/02`: sentence names, `// given / // when / // then`, one rule tested once at the lowest level that shows it, no thread-based tests.
- Gates: `./mvnw spring-javaformat:apply` before each commit; never `--no-verify`; keep line endings (edit tools, check `git diff --stat`).
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. **A listener that forgets to claim.** One listener method calls the service without the claim; nothing fails at runtime. Covered by the listener unit tests in Tasks 2-4 (one per listener class, at least one event each) plus the conventions rule in Task 5. A reviewer should read every `on(...)` method.
2. **Claim and work in different transactions.** If a listener or `ProcessedMessages` opened its own transaction (`REQUIRES_NEW`, a separate `TransactionTemplate`), a failed booking would leave the claim behind and the work would never run. Pinned by `aClaimRolledBackWithItsWorkCanBeClaimedAgain` (Task 2); a reviewer checks that `ProcessedMessages` carries no `@Transactional`.
3. **The same event content twice in notification.** A person who leaves and joins again in the same second must give two entries now that the content key is gone. Pinned by `theSameContentUnderTwoMessageIdsCreatesTwoEntries` (Task 3).
4. **Equality assertions on events in domain tests.** With a random `messageId`, `isEqualTo(new SomeEvent(...))` breaks; such assertions compare with `usingRecursiveComparison().ignoringFields("messageId")` (Task 1). A test that started ignoring more than `messageId` is a red flag.
5. **A fact re-sent under a new id reaches the ledger.** The existing `anExpenseThatIsAlreadyBookedIsNotBookedAgain` and `redeliveringTheConfirmedEventBooksOnce` must stay and stay green (Task 2); they are now the fact-level guard, not dead tests.

---

### Task 1: `messageId` on every event

**Files:**
- Create: `backend/src/main/java/de/hsh/favs/sharewise/shared/MessageId.java`
- Modify (add `MessageId messageId` as first component, Javadoc line "@param messageId made once when the event is made; a redelivery carries the same one"): the 10 records in `group/api/` (`GroupCreated`, `MemberInvited`, `MemberJoined`, `MemberLeft`, `MemberRemoved`, `MemberPromoted`, `InvitationDeclined`, `GroupClosedForSettlement`, `GroupReopened`, `GroupArchived`), the 3 in `expense/api/` (`ExpenseRecorded`, `ExpenseCorrected`, `ExpenseRemoved`), the 4 in `settlement/api/` (`SettlementPaymentRecorded`, `SettlementPaymentConfirmed`, `SettlementPaymentRejected`, `DebtWaived`), the 2 in `shared/events/` (`MemberBalanceStatusChanged`, `AllBalancesSettled`)
- Modify (pass `MessageId.random()`): `group/domain/Group.java` (11 sites), `expense/domain/Expense.java` (3), `settlement/domain/SettlementPayment.java` (4), `settlement/application/GroupLedgerService.java` (2, `publishZeroStateFlips`)
- Modify tests that construct events (pass `MessageId.random()`): `expense/domain/ExpenseTest.java`, `ExpenseCorrectionTest.java`, `group/application/BalanceStatusListenerTest.java`, `GroupServiceTest.java`, `group/domain/GroupTest.java`, `notification/application/NotificationEventsTest.java`, `notification/web/NotificationControllerTest.java`, `settlement/ExpenseRecordedFixture.java`, `settlement/SettlementBookingTest.java`, `settlement/application/GroupLedgerListenerTest.java`, `GroupLedgerServiceTest.java`, `SettlementPaymentServiceTest.java`, `settlement/domain/GroupLedgerTest.java`, `SettlementPaymentTest.java` (all under `backend/src/test/java/de/hsh/favs/sharewise/`)
- Test: `backend/src/test/java/de/hsh/favs/sharewise/ConventionTests.java`

**Interfaces:**
- Produces: `public record MessageId(UUID value)` in `de.hsh.favs.sharewise.shared` with `public static MessageId random()`; every event has accessor `messageId()`.

- [ ] **Step 1: Write the failing ArchUnit test** in `ConventionTests`:

```java
/** Every event starts with its message id and ends with its time (document 01, section 2.5). */
@Test
void everyEventStartsWithItsMessageId() {
	List<JavaClass> events = MAIN.stream()
		.filter(JavaClass::isRecord)
		.filter(c -> c.getPackageName().endsWith(".api") || c.getPackageName().equals(ROOT + ".shared.events"))
		.filter(c -> c.getRecordComponents().stream().anyMatch(rc -> rc.getName().equals("occurredAt")))
		.toList();

	assertThat(events).hasSize(19);
	assertThat(events).allSatisfy(c -> assertThat(c.getRecordComponents().get(0).getName())
		.as(c.getSimpleName()).isEqualTo("messageId"));
}
```

If ArchUnit's `JavaClass` lacks record-component access in the pinned version, read the components with `c.reflect().getRecordComponents()`; keep the assertions.

- [ ] **Step 2: Run it, expect FAIL** (`messageId` missing on 19 records)

Run: `cd backend && ./mvnw test -Dtest=ConventionTests`
Expected: FAIL naming e.g. `GroupCreated` with actual `groupId`.

- [ ] **Step 3: Create `MessageId`** with Javadoc: identifies one message, made once with the event and kept when Spring Modulith sends it again; receivers claim it (design 2026-12-19). `random()` returns `new MessageId(UUID.randomUUID())`.

- [ ] **Step 4: Add the component to the 19 records and pass `MessageId.random()` at the 20 production sites** listed above. Existing Javadoc of each record stays; add the `@param` line.

- [ ] **Step 5: Fix the tests that construct events.** Pass `MessageId.random()`. Where a test compares a whole event with `isEqualTo(new X(...))`, change to `usingRecursiveComparison().ignoringFields("messageId").isEqualTo(...)`; ignore nothing else.

- [ ] **Step 6: Run the whole backend build, expect PASS**

Run: `cd backend && ./mvnw spring-javaformat:apply && ./mvnw verify`
Expected: BUILD SUCCESS (Docker running).

- [ ] **Step 7: Commit**

```bash
git add backend/src
git commit -m "refactor(events): every event carries a messageId"
```

---

### Task 2: the claim in `shared`, used by settlement

**Files:**
- Create: `backend/src/main/java/de/hsh/favs/sharewise/shared/ProcessedMessages.java`
- Create: `backend/src/main/java/de/hsh/favs/sharewise/settlement/persistence/SettlementProcessedMessages.java`
- Create: `backend/src/main/resources/db/migration/settlement/V404__settlement_processed_messages.sql`
- Modify: `backend/src/main/java/de/hsh/favs/sharewise/settlement/application/GroupLedgerListener.java`
- Modify: `backend/src/main/java/de/hsh/favs/sharewise/settlement/application/GroupLedgerService.java` (Javadoc of `bookExpense` … `bookDebtWaiver` and `book`: "a fact is booked once (R14)", keyed by the fact's id, not by delivery)
- Test: `backend/src/test/java/de/hsh/favs/sharewise/ProcessedMessagesTest.java` (create), `backend/src/test/java/de/hsh/favs/sharewise/settlement/application/GroupLedgerListenerTest.java`

**Interfaces:**
- Consumes: `MessageId` (Task 1).
- Produces: `public class ProcessedMessages` with constructor `protected ProcessedMessages(JdbcTemplate jdbc, Clock clock, String table)` and `public boolean claim(MessageId messageId)` (true when this call inserted the id). `@Component public class SettlementProcessedMessages extends ProcessedMessages` (constructor `(JdbcTemplate, Clock)`, table `settlement_processed_messages`). `GroupLedgerListener(GroupLedgerService ledgers, SettlementProcessedMessages messages)`.

- [ ] **Step 1: Write the failing tests.** `ProcessedMessagesTest` (`@ModuleIntegrationTest`, autowires `SettlementProcessedMessages settlement` and `TransactionTemplate tx`):

```java
@Test
void aMessageIdIsClaimedOnceAndThenRefused() {
	// given
	var id = MessageId.random();

	// when / then
	assertThat(tx.execute(s -> settlement.claim(id))).isTrue();
	assertThat(tx.execute(s -> settlement.claim(id))).isFalse();
}

@Test
void aClaimRolledBackWithItsWorkCanBeClaimedAgain() {
	// given a claim whose work fails in the same transaction
	var id = MessageId.random();
	assertThatThrownBy(() -> tx.executeWithoutResult(s -> {
		settlement.claim(id);
		throw new IllegalStateException("the booking failed");
	})).isInstanceOf(IllegalStateException.class);

	// when the message is delivered again
	boolean claimed = tx.execute(s -> settlement.claim(id));

	// then the work runs this time
	assertThat(claimed).isTrue();
}
```

In `GroupLedgerListenerTest` add `@Mock SettlementProcessedMessages messages`, construct `new GroupLedgerListener(ledgers, messages)`, stub `when(messages.claim(event.messageId())).thenReturn(true)` in the two existing tests, and add:

```java
@Test
void anAlreadyProcessedMessageIsNotHandedToTheLedgerService() {
	// given
	var event = /* a SettlementPaymentConfirmed as in aConfirmedPaymentIsHandedToTheLedgerService */;
	when(messages.claim(event.messageId())).thenReturn(false);

	// when
	new GroupLedgerListener(ledgers, messages).on(event);

	// then
	verifyNoInteractions(ledgers);
}
```

- [ ] **Step 2: Run them, expect FAIL** (classes missing; compilation error)

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,GroupLedgerListenerTest'`

- [ ] **Step 3: Write `V404__settlement_processed_messages.sql`**: table `settlement_processed_messages (message_id UUID PRIMARY KEY, processed_at TIMESTAMPTZ NOT NULL)`, comment: "-- one row per message this module has processed; the primary key refuses a second delivery (design 2026-12-19)".

- [ ] **Step 4: Implement `ProcessedMessages`.** Not a Spring bean, no `@Transactional` (it must join the caller's transaction). `claim` runs `INSERT INTO <table> (message_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING` with `clock.instant()` and returns `update == 1`. The table name is a constructor constant of the subclass, never input. Javadoc: the idempotent receiver, why the claim must share the work's transaction, that it is the seed of `sharewise-messaging`.

- [ ] **Step 5: Implement `SettlementProcessedMessages`** (`@Component`, Javadoc one line) **and the listener:** each `on(...)` method first `if (!messages.claim(event.messageId())) { return; }`, then the existing call. Class Javadoc: "claims each message first, in the listener's transaction (design 2026-12-19); the ledger's booked-once check stays as the fact-level rule (R14)". Update `GroupLedgerService` Javadoc as listed in Files.

- [ ] **Step 6: Run, expect PASS**

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,GroupLedgerListenerTest,GroupLedgerServiceTest,SettlementBookingTest'`
Expected: all green; `anExpenseThatIsAlreadyBookedIsNotBookedAgain` and `redeliveringTheConfirmedEventBooksOnce` unchanged and green.

- [ ] **Step 7: Commit**

```bash
./mvnw spring-javaformat:apply
git add backend/src
git commit -m "feat(settlement): claim each message before booking it"
```

---

### Task 3: notification claims; the content key goes

**Files:**
- Create: `backend/src/main/java/de/hsh/favs/sharewise/notification/persistence/NotificationProcessedMessages.java`
- Create: `backend/src/main/resources/db/migration/notification/V503__notification_processed_messages.sql`
- Modify: `notification/application/NotificationListener.java`, `notification/application/NotificationService.java` (`record`), `notification/persistence/NotificationRepository.java` (remove `insertIfAbsent`, both overloads)
- Test: `ProcessedMessagesTest.java`, `notification/application/NotificationEventsTest.java`, `notification/application/NotificationListenerTest.java` (create)

**Interfaces:**
- Consumes: `ProcessedMessages`, `MessageId`.
- Produces: `@Component public class NotificationProcessedMessages extends ProcessedMessages` (table `notification_processed_messages`); `NotificationListener(NotificationService notifications, NotificationProcessedMessages messages)`; `NotificationService.record(Notification)` returns `void`.

- [ ] **Step 1: Write the failing tests.**
  - `ProcessedMessagesTest`: autowire `NotificationProcessedMessages notification`; add `notificationClaimsInItsOwnTable`: claim an id in settlement, then the same id in notification returns true (the two modules' claims never meet).
  - `NotificationListenerTest` (Mockito, like `GroupLedgerListenerTest`): `aClaimedMemberJoinedIsHandedToTheService` (claim true → `verify(notifications).recordMemberJoined(event)`) and `anAlreadyProcessedMessageIsNotHandedToTheService` (claim false → `verifyNoInteractions(notifications)`).
  - `NotificationEventsTest`: delete `theSameEventTwiceCreatesOneEntry` (the rule moved to the listener). Replace `aPersonJoiningTwiceAtDifferentTimesCreatesTwoEntries` by:

```java
@Test
void theSameContentUnderTwoMessageIdsCreatesTwoEntries() {
	// when a person joins, leaves and joins again within the same instant
	notifications.recordMemberJoined(new MemberJoined(MessageId.random(), group, joiner, GroupRole.MEMBER, inviter, NOW));
	notifications.recordMemberJoined(new MemberJoined(MessageId.random(), group, joiner, GroupRole.MEMBER, inviter, NOW));

	// then two facts, two entries
	assertThat(count("recipient_id", inviter)).isEqualTo(2);
}
```

- [ ] **Step 2: Run, expect FAIL** (`theSameContentUnderTwoMessageIdsCreatesTwoEntries` finds 1 entry; new classes missing)

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,NotificationListenerTest,NotificationEventsTest'`

- [ ] **Step 3: Write `V503__notification_processed_messages.sql`**: create `notification_processed_messages` as in V404 (same comment); `ALTER TABLE notifications DROP CONSTRAINT uq_notifications_event;` with comment "-- duplicates are refused by message id now; two facts with the same content are two entries (design 2026-12-19)".

- [ ] **Step 4: Implement.** `NotificationProcessedMessages` as in Task 2. Every one of the 13 `on(...)` methods in `NotificationListener` claims first. `NotificationService.record` becomes `notifications.save(notification)`, returns `void`, Javadoc "stores the entry". Remove "a repeated event adds none" from `notifyInvolved` / `recordExpenseRecorded` Javadoc. Remove `insertIfAbsent` from `NotificationRepository`. Fix `NotificationControllerTest` if it used the boolean.

- [ ] **Step 5: Run, expect PASS**

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,NotificationListenerTest,NotificationEventsTest,NotificationControllerTest'`

- [ ] **Step 6: Commit**

```bash
./mvnw spring-javaformat:apply
git add backend/src
git commit -m "feat(notification): claim each message; drop the content key"
```

---

### Task 4: group claims

**Files:**
- Create: `backend/src/main/java/de/hsh/favs/sharewise/group/persistence/GroupProcessedMessages.java`
- Create: `backend/src/main/resources/db/migration/group/V208__group_processed_messages.sql`
- Modify: `group/application/BalanceStatusListener.java`
- Test: `ProcessedMessagesTest.java`, `group/application/BalanceStatusListenerTest.java`

**Interfaces:**
- Produces: `@Component public class GroupProcessedMessages extends ProcessedMessages` (table `group_processed_messages`); `BalanceStatusListener(GroupService groups, GroupProcessedMessages messages)`.

- [ ] **Step 1: Write the failing tests.** `ProcessedMessagesTest`: `groupClaimsInItsOwnTable` (same shape as Task 3). `BalanceStatusListenerTest`: stub claim true in the existing test; add `anAlreadyProcessedMessageIsNotHandedToTheGroupService` (claim false → `verifyNoInteractions(groups)`).

- [ ] **Step 2: Run, expect FAIL**

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,BalanceStatusListenerTest'`

- [ ] **Step 3: Implement** the migration (as V404, own table name), `GroupProcessedMessages`, and the claim in `BalanceStatusListener.on`. Javadoc of the listener: newest-wins in `Membership.updateBalanceStatus` stays for order; the claim is the uniform duplicate rule.

- [ ] **Step 4: Run, expect PASS**

Run: `cd backend && ./mvnw test -Dtest='ProcessedMessagesTest,BalanceStatusListenerTest,GroupBalanceStatusTest'`

- [ ] **Step 5: Commit**

```bash
./mvnw spring-javaformat:apply
git add backend/src
git commit -m "feat(group): claim each balance message"
```

---

### Task 5: docs follow the code

**Files:**
- Modify: `docs/conventions/01_ARCHITECTURE_AND_NAMING.md` (line 14: `shared` also holds `MessageId` and the claim `ProcessedMessages`; line 69: "Every event starts with `MessageId messageId` and ends with `Instant occurredAt`"; a new bullet next to it: "Every listener claims the event's `messageId` in its module's `ProcessedMessages` first, in the listener's transaction; one listener per event type per module.")
- Modify: `docs/specs/2026-12-06-microservices-architecture/design.md` section 6 "Receiving" (the rule exists since this branch; settlement's booked-once check and "is this expense booked" stay; remaining cleanup: `republish-outstanding-events-on-restart` with the outbox, newest-wins with the saga) and section 13 (drop "inbox" from the table layouts left to the builder)
- Modify: `docs/domain/ShareWise_Domain_Model.drawio`: one note near the events, "Every event carries a messageId (technical, for duplicate detection)"
- Modify: `docs/specs/2026-12-19-uniform-duplicate-rule/design.md` status line: "built on `refactor/uniform-duplicate-rule`"

- [ ] **Step 1: Make the edits** (edit tools only; the drawio file: add one `mxCell` note, check it opens as XML).
- [ ] **Step 2: Grep for stale terms.** Run: `git grep -n "insertIfAbsent\|uq_notifications_event\|a repeated event adds none" -- backend docs/conventions docs/specs/2026-12-06-microservices-architecture`. Expected: hits only in old migrations (V501) and in dated older specs/notes (left as history).
- [ ] **Step 3: Full gate.** Run: `cd backend && ./mvnw verify`, then `git diff --stat` (no line-ending flips). Expected: BUILD SUCCESS.
- [ ] **Step 4: Commit**

```bash
git add docs
git commit -m "docs: the duplicate rule in conventions, diagram and microservices design"
```

---

After Task 5: `/review-branch`, then `/review-doc`; the pull request waits until the user asks (the microservices branch is not merged yet).
