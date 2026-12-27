# Messages between the services (version 1)

**Date:** 20.12.26 · **Status:** agreed on 21.12 (taken as drafted); a change is a pull request in `sharewise` that both sides read · **Design:** `design.md` section 7; the flows: `docs/specs/2026-12-06-microservices-architecture/design.md` sections 3 to 5

The one contract of every message between the services, for senders and receivers alike; it stays here, in `sharewise`, also after the moves. Names marked (new) did not exist in the modulith; they are in the domain diagram's note "Messages between services".

## Rules for every message
- **Headers** (`messaging/README.md`): `message-id`, `message-type` (the type in the tables below), `message-version` (1), `occurred-at`, and `correlation-id` for commands and replies. The modulith's `messageId` field becomes the header; `occurredAt` becomes `occurred-at`. Neither is repeated in the body.
- **Body** JSON, field names as below. Ids are UUID strings. Money is `{"amount": "12.50", "currency": "EUR"}` with the amount as a string, so no float ever touches it. Times are ISO-8601 strings. A share is `{"participantId": <id>, "owedShare": <money>}`.
- **Types** are `<sender>.<what-happened>` for events and `<receiver>.<what-is-asked>` for commands, in lower case with hyphens.
- **Only compatible changes**: add fields, never remove or rename one; a breaking change is version 2, and version 1 keeps being sent until every receiver has moved (architecture design, section 6).

## Events (exchange `sharewise.events`, routing key = type)

### From group
| Type | Was | Body | Receivers |
|---|---|---|---|
| `group.created` | GroupCreated | groupId, groupName (added), creator | expense, settlement (read copy) |
| `group.member-joined` | MemberJoined | groupId, groupName (added), userId, role, invitedBy | expense, settlement (read copy), notification |
| `group.member-left` | MemberLeft | groupId, groupName (added), userId | expense, settlement (read copy), notification ("you left the group") |
| `group.member-removed` | MemberRemoved | groupId, groupName (added), userId, removedBy | expense, settlement (read copy), notification |
| `group.member-promoted` | MemberPromoted | groupId, groupName (added), userId, promotedBy | notification |
| `group.member-invited` | MemberInvited | groupId, invitationId, invitee, invitedBy, role | none today (invitations are read from group) |
| `group.invitation-declined` | InvitationDeclined | groupId, groupName (added), invitationId, invitee, invitedBy | notification |
| `group.closed-for-settlement` | GroupClosedForSettlement | groupId, groupName (added), closedBy, activeMembers (added) | notification |
| `group.reopened` | GroupReopened | groupId, groupName (added), reopenedBy, activeMembers (added) | notification |
| `group.archived` | GroupArchived | groupId, groupName (added), archivedBy, activeMembers (added) | notification |
| `group.membership-change-refused` (new) | — | groupId, groupName, userId (who asked), change (`LEAVE`, `REMOVE`, `ARCHIVE`), reason (`BALANCE_NOT_ZERO`, `TRY_AGAIN`) | notification ("not possible: settle the balance first" / "try again later") |

groupName travels in the events because notification no longer asks group for names (architecture design, section 3); groups cannot be renamed, so the name never goes stale. `activeMembers` replaces notification's call `membersExcept`: it lists **all** active members at the moment of the change, including the person who acted; the receiver leaves that person out. The read copies of expense and settlement keep groupName from `group.created`, so their own events can carry it too.

### From expense
| Type | Was | Body | Receivers |
|---|---|---|---|
| `expense.recorded` | ExpenseRecorded | expenseId, groupId, groupName (added), paidBy, recordedBy, totalAmount, shares | settlement (book), notification |
| `expense.corrected` | ExpenseCorrected | expenseId, groupId, groupName (added), revisionId, correctedBy, previousPaidBy, previousTotalAmount, previousShares, paidBy, totalAmount, shares | settlement, notification |
| `expense.removed` | ExpenseRemoved | expenseId, groupId, groupName (added), removalId, removedBy, paidBy, totalAmount, shares | settlement, notification |
| `expense.rejected` (new) | — | expenseId, groupId, groupName, title (as the actor entered it; for `REMOVE` the expense's title), bookingReference, change (`RECORD`, `CORRECT`, `REMOVE`), actor, reason (an ErrorCode name, or `CHECK_TIMED_OUT`) | group (clean the approval list), notification ("Dinner was not recorded: <reason>") |

Only confirmed changes are published as recorded, corrected or removed (architecture design, section 4).

### From settlement
| Type | Was | Body | Receivers |
|---|---|---|---|
| `settlement.payment-confirmed` | SettlementPaymentConfirmed | paymentId, groupId, groupName (added), fromDebtor, toCreditor, amount | notification (settlement books it itself, architecture design section 6) |
| `settlement.payment-rejected` | SettlementPaymentRejected | paymentId, groupId, groupName (added), fromDebtor, toCreditor, amount | notification |
| `settlement.debt-waived` | DebtWaived | paymentId, groupId, groupName (added), fromDebtor, toCreditor, amount | notification |
| `settlement.payment-not-recorded` (new) | — | paymentId, groupId, groupName, change (`PAYMENT`, `WAIVER`), actor, reason (an ErrorCode name, or `CHECK_TIMED_OUT`) | notification |
| `settlement.member-balance-status-changed` (**transitional**, 27.12) | MemberBalanceStatusChanged | groupId, userId, hasZeroBalance | group (its balance flag, while group is in the modulith) |

Not sent: `SettlementPaymentRecorded` and `AllBalancesSettled` (no receiver).

**Transitional message (27.12).** settlement moves out before group has built the saga of the architecture design (section 5), and group still decides leave, remove and archive with its balance flag. So settlement keeps telling group when a member's balance becomes or stops being zero, as `MemberBalanceStatusChanged` did in the modulith; group keeps the newest per member (by `occurred-at`). The message is **removed together with the balance flag** when group's saga ships: then settlement stops sending it and group stops receiving it, in the same change. Until then the known gap of the flag stays (architecture design, section 5), a little wider because of the relay (about a second). Design: `docs/specs/2026-12-27-move-settlement/design.md`, decision D1.

## Commands and replies (exchange `sharewise.commands`, routing key = receiving service)

| Type | From → to | correlation-id | Body | Answered by |
|---|---|---|---|---|
| `group.check-expense` (new, CheckExpense) | expense → group | the bookingReference | groupId, bookingReference, change (`RECORD`, `CORRECT`, `REMOVE`), actor, paidBy, participants | `expense.group-facts` |
| `expense.group-facts` (new, GroupFacts) | group → expense | as asked | groupId, groupStatus (`OPEN`, `CLOSED_FOR_SETTLEMENT`, `ARCHIVED`, or `NOT_FOUND`), activeMembers (the asked people who are active members), actorIsAdmin | — |
| `group.check-payment` (new, CheckPayment) | settlement → group | the paymentId | groupId, change (`PAYMENT`, `WAIVER`), actor, fromDebtor, toCreditor | `settlement.group-facts` |
| `settlement.group-facts` (new, GroupFacts) | group → settlement | as asked | as `expense.group-facts` | — |
| `settlement.confirm-zero-balance` (new, ConfirmZeroBalance) | group → settlement | the saga id | groupId, members (one for leave and remove, all for archive), bookingReferences (approved, maybe not yet booked) | one of the three below |
| `group.zero-balance-confirmed` (new) | settlement → group | as asked | groupId | — |
| `group.balance-not-zero` (new) | settlement → group | as asked | groupId, members (those not at 0) | — |
| `group.not-yet` (new) | settlement → group | as asked | groupId, waitingFor (bookingReferences not booked yet, payments still pending) | — |

group reports facts and does not decide; expense and settlement apply their rules to the facts as today (architecture design, section 4). A reply that arrives after its deadline is ignored by the asker.

## Decided on 21.12
- The names marked (new) as written here.
- `group.member-invited` is not sent while nobody receives it; adding it later is a compatible change.
