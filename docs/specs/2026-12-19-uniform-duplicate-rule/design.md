# One rule for duplicates, before the split

**Date:** 19.12.26 · **Status:** decided in discussion with the user on 19.12, approved 19.12, built on `refactor/uniform-duplicate-rule` 20.12 · **Branch:** `refactor/uniform-duplicate-rule` · **Builds on:** `docs/specs/2026-12-06-microservices-architecture/design.md` section 6 ("Receiving: one rule for duplicates"), which lives on `chore/microservices-considerations` and reaches `main` with that branch

**Convention:** "(slides)" marks what comes from the lecture. Everything else is our design; "(my call)" marks a choice Claude made that the user can overrule.

## 1. Intent

The microservices design gives every service one rule for a message that arrives twice: claim its message id in a `processed_messages` table, in the same transaction as the work; skip it if the id is already there (slides: idempotent receiver, at-least-once delivery). It planned to switch to that rule while each service is extracted.

We bring it forward into today's modulith, on its own branch. Then extracting a service changes only how a message arrives (in process today, RabbitMQ later), not what a receiver does with it. Every receiver already has its final shape before the split, so the split has one concern less to get right.

Today nothing is unsafe: each receiver has its own guard (section 2). The change replaces three different reasonings with one rule at message level, and keeps a second guard only where a duplicate costs money.

### Goals
- Every event carries a message id, made once when the event is made and kept when it is sent again.
- Every receiver claims the message id before it does its work, in the same transaction; a second delivery is skipped and acknowledged.
- One place for the claim, used by every receiving module.
- notification's content-based guard goes; settlement's booked-once check stays as a business rule (section 4).
- Nothing a user sees changes.

### Non-goals
- Our own outbox and relay; Spring Modulith's event publication registry keeps sending (it is replaced in a later step).
- RabbitMQ, a JSON message contract, headers.
- The read copy of the memberships, PENDING expenses, the saga.
- Idempotency of HTTP requests (a double click on "save" is two facts with two ids).

### Anti-goals (a failure even if it works)
- A booking or an inbox entry lost because the claim and the work commit separately.
- Money booked twice.
- Two generic duplicate mechanisms side by side after the branch.

## 2. Why duplicates happen, and what guards them today

A recorded expense goes through three transactions:

```
① sender                       ② receiver (listener)          ③ Spring Modulith
   save the expense               book it in the ledger          mark the delivery complete
   + "deliver to settlement"                                     in event_publication
     row in event_publication
```

① commits the change and the delivery row together, so no event is lost (the outbox idea, done by Spring Modulith). Between ② and ③ there is a gap: a crash after ② commits leaves the delivery incomplete, and `republish-outstanding-events-on-restart: true` sends the event again on restart. A listener that throws stays incomplete the same way. So delivery is **at least once**. Losing an event is worse than receiving it twice, so delivery stays like this and the processing is made safe to repeat: at-least-once delivery plus an idempotent receiver gives an effect that happens once. RabbitMQ after the split is at least once too (slides).

| Receiver | Events | Guard today | Kind |
|---|---|---|---|
| settlement `GroupLedgerListener` | ExpenseRecorded, ExpenseCorrected, ExpenseRemoved, SettlementPaymentConfirmed, DebtWaived | `GroupLedgerService.book` locks the ledger and asks `isBooked(group, referenceId)`; behind it the constraint `settlement_ledger_entry_once` (V401). The reference is the fact's own id (`expenseId`, `revisionId`, `removalId`, `paymentId`) | business key: a fact is booked once |
| notification `NotificationListener` | 13 events | `NotificationRepository.insertIfAbsent` (`ON CONFLICT DO NOTHING`) on `uq_notifications_event (recipient_id, type, reference, occurred_at)` (V501) | content key; `occurred_at` is in it only because `MEMBER_JOINED` has nothing unique to point at (V501 comment) |
| group `BalanceStatusListener` | MemberBalanceStatusChanged | newest-wins on the balance flag (`occurredAt` of the last applied change) | naturally idempotent (setting a value twice); the time guards order |

account and expense receive nothing.

## 3. Approaches

**Where the message id comes from** (decided 19.12):
1. **A `messageId` field on every event record** (chosen). Made where the event is made; Spring Modulith serializes the event into `event_publication` and restores it with the same id when it sends it again. Explicit, and the same id later becomes the message header on RabbitMQ. Costs: 19 event records change, plus where they are made and their tests.
2. An envelope `Message<T>(messageId, payload)` around the event. Records stay as they are, but Spring routes events by type, and a generic wrapper hides it; every listener would need extra routing code. That is the "magic delivery" the microservices design names as an anti-goal.
3. An id computed from the content (type, aggregate id, `occurredAt`). No new field, but it contradicts "made once with the fact" and breaks when two real facts share those values.

**Scope** (decided 19.12): only the duplicate rule. Considered and left for later steps: our own outbox in the modulith, and everything else that does not need a broker (PENDING expenses, approval list, read copies).

**Settlement's booked-once check** (decided 19.12, after `/design-review`): keep it behind the claim, or remove it as the first draft did. Kept, see section 4.

## 4. The design

### Two levels of idempotency
- **Message level, every receiver: the claim.** Answers "have I processed this message?". Catches a redelivery of the same message, which is what at-least-once delivery produces.
- **Fact level, only for money: settlement's booked-once check.** Answers "have I booked this fact?". Also catches the same fact arriving as a new message with a new id: after the split, a message requeued by hand from a dead-letter queue, a saga retry, a relay bug. A second inbox entry or a flag set twice harms nobody, so notification and group need no fact-level guard.

### Message id on every event
- A value object `MessageId` (a `UUID`) in `shared`, next to `GroupId` and `UserId`. (my call: `shared` is already the open module every event uses)
- All 19 events get it as their **first** component: group's 10 (`group.api`), expense's 3, settlement's 4, and `MemberBalanceStatusChanged`, `AllBalancesSettled` (`shared.events`). Events nobody receives today get it too (GroupCreated, MemberInvited, MemberLeft, SettlementPaymentRecorded, AllBalancesSettled): the read copy will receive some of them, and "every event has one" is easier to check than a list.
- Made where the event is made today (the aggregate operation, or `GroupLedgerService` for the balance events), with `MessageId.random()`, like the aggregates already make their ids with `UUID.randomUUID()`. Never null.
- At extraction the id moves from the record into the message header (microservices design section 6, "Format"); the receiver then reads it from the header. The claim itself does not change, only where the id is read from.

### The claim
- A table `processed_messages` per receiving module (settlement, notification, group), in the module's own migration folder, so each table already belongs to the database that service will own: `message_id UUID PRIMARY KEY`, `processed_at TIMESTAMPTZ NOT NULL`. In today's single schema the three tables need distinct names (module prefix, left to the builder, following `migrations.md`).
- One claim in `shared`, used by every receiver: `claim(messageId)` inserts the id with `ON CONFLICT DO NOTHING` and answers whether this call inserted it. It is the seed of the later `sharewise-messaging` library.
- Every `@ApplicationModuleListener` method: claim first; if the id was already claimed, return (the publication is completed as normal); otherwise call the service. `@ApplicationModuleListener` opens one new transaction and the services' `@Transactional` joins it, so the claim and the work commit together or not at all. **Where idempotency is enforced:** the primary key (the database refuses a second row) together with this one transaction (a failed work rolls the claim back).
- Two deliveries at the same time: the second insert waits on the first one's primary key and then finds the conflict, so the work runs once.
- An event received by two modules (ExpenseRecorded reaches settlement and notification) is claimed once in each module's table; the two claims never meet.

### What goes
- notification: `insertIfAbsent` becomes a plain save; the constraint `uq_notifications_event` goes (new migration).
- Javadoc that says "idempotent" or "a repeated event adds none" in notification is rewritten to point at the claim.

### What stays
- settlement: `isBooked` in `GroupLedgerService.book` and the constraint `settlement_ledger_entry_once`, documented as the business rule "a fact is booked once" (R14), not as duplicate handling. The ledger lock (`findForUpdate`) stays: bookings of one group must queue so their before/after balance comparison does not overlap.
- `republish-outstanding-events-on-restart`: in the modulith it is the at-least-once delivery itself, the reason the claim is needed. It goes when our own outbox replaces the publication registry.
- Newest-wins on the balance flag: it guards order, not duplicates. It goes with the flag in the saga step. The group claim is there for one uniform rule, not because group lacked a guard.

### Events waiting during the deploy
`event_publication` may hold publications that are not complete when the new version starts, serialized without a `messageId` (failed listeners stay there). Restored as they are, they carry no id, the claim fails and they stay incomplete. **Accepted (decided 19.12):** nothing in production has to be kept, so no migration rewrites old publications. Considered: a Flyway migration that gives each incomplete publication a fresh `messageId` in its JSON; dropped, because it rewrites Spring Modulith's own table for data we do not need, and (found by `/design-review`) a publication whose listener had already committed would come back under a fresh id and be handled twice.

## 5. Docs that change with it
- `docs/specs/2026-12-06-microservices-architecture/design.md` section 6 (changed on `chore/microservices-considerations`, not in this branch): the duplicate rule exists already (this design); settlement's booked-once check and the "is this expense booked" query stay; the cleanup list shrinks to notification (done here), `republish-outstanding-events-on-restart` (with the outbox) and newest-wins (with the saga). Section 13 drops `processed_messages` from the table layouts left to the builder.
- Domain diagram: a note that every event carries a `messageId` (a technical field, not a domain concept), instead of adding it to all 19 event boxes (my call).
- Conventions `01`: line 14 (`shared` holds value objects only) gains the claim, as `shared.web` already breaks that line; line 69 ("every event ends with `occurredAt`") gains "and starts with `messageId`"; a rule "every listener claims first; one listener per event type per module" (from failure mode #4).
- Javadoc of the listeners, `GroupLedgerService` (booked-once as R14), `NotificationService`, `NotificationRepository`.

## 6. Failure modes
Probed 19.12 (`/edge-case-probe` plan mode), revised after `/design-review`. Ranked by impact × likelihood.

| # | What happens | Who, how often | What stops it | Mark |
|---|---|---|---|---|
| 1 | The same fact arrives as a new message with a new id | not in the modulith; after the split (a message requeued by hand, a saga retry) | settlement's booked-once check (money); harmless for notification and group | handled by design |
| 2 | The listener fails after the claim (database error, a bug in a notification branch) | rare; any receiver | claim and work are in one transaction, so the claim rolls back with the work; the publication stays incomplete and comes back on restart | needs a test |
| 3 | A delivery that went through is sent again on restart (listener committed, completion mark did not) | rare; settlement, notification, group | the claim finds the id and skips | needs a test (one per receiving module) |
| 4 | Two listeners in one module receive the same event: the second finds the id claimed by the first and skips its work | cannot happen today; could come with the read copy if a module listens to one event twice | rule in the conventions: one listener per event type per module (the same as one handler per message type on a service's queue later) | handled by design (rule) |
| 5 | A publication left incomplete before the deploy has no `messageId`; it is never delivered after the deploy | the first deploy, only if production has incomplete publications | nothing; production data need not be kept (section 4) | accepted (19.12) |
| 6 | A balance event arrives before an older one | ordinary async delivery | newest-wins on the flag stays | handled by design |
| 7 | Two events with the same content are taken as one | ordinary use (e.g. a person leaves and joins again) | different message ids; notification's content key is gone | needs a test |
| 8 | `processed_messages` grows by a row per delivered event and module | always, slowly (a few rows per user action) | nothing now; the publication registry grows the same way | parked: trigger is the outbox step, which needs cleanup for both |

Known limit: a sender that publishes two events for one fact is a bug in the sender; only settlement's booked-once check would catch it, as before.

## 7. Tests (level per `docs/conventions/02`)
- Each receiving module: an event handled twice with the same message id does its work once (one set of ledger entries, one set of inbox entries, one flag change).
- notification: two events with the same content and different message ids give two entries (the content key is gone).
- A failure after the claim rolls the claim back: the next delivery does the work.
- settlement: the existing booked-once test stays (a fact under a second message id books nothing).
- `ConventionTests` (ArchUnit): every event record (in an `api` package or `shared.events`, ending with `occurredAt`) starts with `messageId` (my call, so the rule is checked, not only written).

## 8. Decisions after the design review (19.12)
An independent reviewer (`/design-review`) read the draft without our reasoning. Verified against the code and taken:
- Keep settlement's booked-once check: it is keyed by the fact id, a business rule, and the saga needs it later (user decided).
- No rewrite of `event_publication` at the deploy (user decided; it would also have handled a committed delivery twice).
- State that the id moves to the header at the split, and that the group claim is for uniformity only.
- Update conventions `01` for a bean in `shared` and for the event shape.

## 9. Left to the builder
- Exact table names and migration versions (check the other open branches, `migrations.md`).
- How the claim class gets its table name per module (constructor argument, one bean per module).
- How old `processed_messages` rows are cleaned up, if at all now (the publication registry has the same question today).
