# Review: one rule for duplicates

Branch `refactor/uniform-duplicate-rule`. Before: each receiver had its own duplicate guard (ledger: booked-once check; inbox: a content key; balance flag: newest-wins). Now: every event carries a `messageId` and every listener claims it first, the same way in every module, so the receivers already have their final shape for the microservices split. New: `MessageId`, `ProcessedMessages` (in `shared`), one `<module>_processed_messages` table each in settlement, notification and group. Nothing a user sees changes; no contract change.

## Features and where to start

There is no controller in this branch: the entry points are the **listeners**. Follow **listener → claim → service → domain**, then the test. Backend paths are under `backend/src/main/java/de/hsh/favs/sharewise/`.

| Feature | Start at (backend) | Frontend | Test to read |
|---|---|---|---|
| **The claim itself** | `shared/ProcessedMessages.claim` (INSERT … ON CONFLICT DO NOTHING, joins the caller's transaction) → `settlement/persistence/SettlementProcessedMessages` and its two siblings | – | `ProcessedMessagesTest` (the rollback test first) |
| **An expense or payment is booked once** | listener `settlement/application/GroupLedgerListener.on(...)` → `GroupLedgerService.bookExpense` → `book` (lock, `isBooked`, append) | – | `GroupLedgerListenerTest`, `SettlementBookingTest.redeliveringTheConfirmedEventBooksOnce` |
| **An inbox entry is written once** | listener `notification/application/NotificationListener.on(...)` → `NotificationService.record*` → `record` (plain `save`) | – | `NotificationListenerTest`, `NotificationEventsTest.theSameContentUnderTwoMessageIdsCreatesTwoEntries` |
| **The balance flag is set once** | listener `group/application/BalanceStatusListener.on` → `GroupService.updateBalanceStatus` → `Membership.updateBalanceStatus` (newest-wins) | – | `BalanceStatusListenerTest` |
| **Every event has an id** (touches all 19 events) | e.g. `group/domain/Group.java`: `new MemberJoined(MessageId.random(), …)` | – | `ConventionTests.everyEventStartsWithItsMessageId`, `everyListenerMethodClaimsTheMessageFirst`, `EventSerializationTest` |

```mermaid
sequenceDiagram
  participant S as sender service
  participant R as event_publication
  participant L as listener (new tx)
  participant P as <module>_processed_messages
  S->>R: save change + event (messageId inside), one commit
  R->>L: deliver after commit (again after a restart if not marked complete)
  L->>P: claim(messageId)
  alt new id
    L->>L: do the work; claim and work commit together
  else already there
    L-->>R: skip, mark complete
  end
```

## Know these before you read

- **Delivery stays at least once.** The restart re-send (`republish-outstanding-events-on-restart`) is what makes nothing get lost; the claim makes the repeat harmless.
- **`ProcessedMessages` has no `@Transactional` on purpose.** The claim must roll back with failed work, or the next delivery would skip it.
- **settlement keeps `isBooked` and `settlement_ledger_entry_once`.** That is the fact-level rule (R14): it also stops the same fact arriving as a new message (a requeued dead letter, a saga retry). The claim works at message level.
- **One table per module, not one shared table.** Each table already belongs to the database that service will own after the split.
- **Events waiting in production during the deploy are given up** (user decision 19.12): they have no `messageId`, fail on every restart and must be deleted by hand.
- Full reasons, approaches and failure modes: `docs/specs/2026-12-19-uniform-duplicate-rule/design.md`.

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D origin/main...HEAD -- backend/src/main/java/de/hsh/favs/sharewise/shared        # MessageId and the claim: a good first read
$D origin/main...HEAD -- backend/src/main/java/de/hsh/favs/sharewise/*/application # the three listeners
$D origin/main...HEAD -- backend/src/main/resources/db/migration                   # V208, V404, V503
git show 1dda805 --stat                                       # the mechanical messageId commit, 39 files
cd backend && ./mvnw -q verify      # Docker must run
```

## Open

- Three frontend bugs found by `/code-review` came from PR #25, not this branch (`Dialog.tsx` closes on a drag, `SettleUpTab.tsx` misses summed overpayments, `currentUser.tsx` refetches `/me` per page): for a `fix/` branch.
- `origin/feature/lifecycle` (not merged) has listeners and uses V207: if it is merged, its listeners need the claim (`ConventionTests` will flag them).
- The microservices design this builds on, and its update to say the rule is built, are on `chore/microservices-considerations` (no pull request yet).
- `frontend/vitest.config.mts`: test timeout 15 s, because the push gate runs frontend and backend tests at the same time (commit "longer test timeout").
