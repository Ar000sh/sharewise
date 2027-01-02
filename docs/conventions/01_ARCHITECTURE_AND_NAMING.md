# 01 Architecture and naming

## 1. Modules

One module per bounded context, plus `shared`. Root package `de.hsh.favs.sharewise`.

| Module | Context | Subdomain | Aggregates |
|---|---|---|---|
| (moved) | Account | generic | `Account`, in the service `sharewise-account` since 23.12 (3.4) |
| (moved) | Group | supporting | `Group` (with entities `Membership`, `Invitation`), in the service `sharewise-group` since 02.01.27 (3.1) |
| (moved) | Expense | core | `Expense`, in the service `sharewise-expense` since 02.01.27 (3.2) |
| (moved) | Settlement | core | `GroupLedger` (with entity `LedgerEntry`), `SettlementPayment`, in the service `sharewise-settlement` since 27.12 (3.3) |
| (moved) | Notification | generic | `Notification`, in the service `sharewise-notification` since 22.12 (3.6) |
| `shared` | none | none | value objects used by several contexts (see 2.4), and `ModuleEventHandler`, the base of the handlers in a moved module's shell (see 5) |

**Since 02.01.27 no module is left in the modulith.** The layout, naming and layer rules below hold inside every service, where `LayerRulesTest` checks them; `ConventionTests`, which checked them here, went with the last module. What is said about modules calling or listening to each other describes how the modulith worked; between services only messages are used (section 5).

A module's allowed dependencies are declared once, in its `package-info.java` (`@ApplicationModule(allowedDependencies = ...)`), and checked by `ModularityTests`. Security (`SecurityConfig`, `JwtCallerConverter`) lives at the root package `de.hsh.favs.sharewise` since `account` moved out and reads only the JWT `sub` claim as `UserId` without querying a database. `messaging` is the library `messaging/` (its package lies under the root package, so Spring Modulith sees it as a module): every module may use it to send to and receive from the services moved out of the modulith (decided 21.12). Adding a dependency is a design decision: change the line, say why in the commit.

## 2. One layout for every module (no exceptions)

```
<module>/
  api/           the module's public surface, the only package other modules may import
  domain/        aggregates, entities, value objects, enumerations, domain services
  application/   use cases (services), commands, event listeners, implementations of the api ports
  persistence/   Spring Data repositories
  web/           controllers, request and response records
  package-info.java
```

### 2.1 What goes where

| Package | Contains | Must not contain |
|---|---|---|
| `api` | domain events this module publishes (the one exception: 5.1); ports (interfaces) other modules call; read-model records those ports return; enumerations that appear in them | entities, repositories, services, Spring beans |
| `domain` | the model exactly as in the diagram; business rules; `@Entity`/JPA annotations are allowed on aggregates, entities and embeddables (our one pragmatic deviation from textbook hexagonal) | `org.springframework.*`, `jakarta.servlet.*`, Spring Data, other modules' types except `shared` and other modules' `api` value types, I/O, `Instant.now()` (take the time as a parameter) |
| `application` | `<Aggregate>Service` (transactions, loading, saving, publishing events), command records, `<Aggregate>Listener` classes that hand events to a service, `<Port>Impl` classes that implement this module's `api` ports | HTTP types, JSON, entities returned to other modules |
| `persistence` | `<Aggregate>Repository extends JpaRepository`, custom queries | business rules |
| `web` | `<Aggregate>Controller`, `<Operation>Request`, `<Thing>Response` records, mapping to and from application types | business rules, repositories, direct use of entities in JSON |

Dependency direction inside a module: `web → application → domain` and `application → persistence → domain`. `domain` depends on nothing else in the module. Nothing outside `<module>` may import `<module>.domain`, `.application`, `.persistence` or `.web`. All of this is checked by `ConventionTests`.

### 2.2 Visibility
- Types in `domain`, `application`, `persistence` and `web` are package-private unless a *neighbouring package of the same module* must use them (then `public`). Controllers, listeners and `Impl` classes are package-private.
- Types in `api` are public.

### 2.3 Aggregate rules (from DDD slide 67)
1. Only the **aggregate root** has a repository. Entities inside an aggregate (`Membership`, `Invitation`, `LedgerEntry`) have none.
2. Every state change and every business rule is a method on the root. A service or controller never constructs or mutates a child.
3. A root method is named after the **operation in the diagram** (`acceptInvitation`, `record`, `closeForSettlement`) and **returns the domain event it produces** (or a small result record when it produces several). An operation that reacts to another context's event and produces no event of its own returns nothing (`Group.updateBalanceStatus` is `void`; the diagram draws no event for it). It never publishes; it never calls another module.
4. Other aggregates and other modules are referenced **by id** (`GroupId`, `UserId`) only.
5. The application service is thin and always has this shape: load the root (lock it where a race matters) → call one root method → save → publish the returned event(s) → return a result.
6. Time comes in as a parameter (`Instant now` from the injected `Clock`), never from `Instant.now()` inside the domain.

### 2.4 Value objects and where they live
Value objects wrap every id and every concept the diagram draws as a value object. No raw `UUID`, `String` or `long` in a domain signature where a value object exists.

| Lives in | Types |
|---|---|
| `shared` (used by 2+ modules) | `UserId`, `GroupId`, `Money`, `MessageId` (`Currency` is `java.util.Currency`) |
| `<module>.api` (appears in an event or a port) | `InvitationId`, `ExpenseId`, `ExpenseShare`, `SettlementPaymentId` |
| `<module>.domain` (stays inside) | `GroupName`, `ExpenseTitle`, `EntryId`, `DirectedDebt` |

**Rule:** a value object that appears in an event or in an `api` port lives in `api`, because `api` may not import its own module's `domain`. Everything else stays in `domain`.

- Ids are records with one field `value` of type `UUID`: `record GroupId(UUID value)`.
- **There is exactly one identity type for a person: `UserId`.** There is no `MemberId`. A person's role in a group is the `Membership` entity, which holds a `UserId`.
- `Money` is `record Money(BigDecimal amount, Currency currency)`. The amount always has the currency's number of fraction digits (EUR: 2) and is never rounded implicitly; where a rule says so it is rounded down to cents and the leftover cents are distributed by largest dropped fraction, ties by the order given (R4; the equal split is the case where all fractions are equal, so the first participants get them and shares always add up exactly). The type offers `plus`, `minus`, `isPositive`, `isZero`, `negate`. Never `double`/`float`, never `new BigDecimal(double)`.
- Value objects validate in their constructor and throw `DomainException` with a stable `ErrorCode`.
- **Every event starts with `MessageId messageId` and ends with `Instant occurredAt`**, and carries ids and value objects only, never entities or names. The message id is made with `MessageId.random()` where the event is made (checked by `ConventionTests.everyEventStartsWithItsMessageId`).
- An `api` read model exposes shared value objects and plain text; a module's own domain value objects never leave it (`GroupMembershipView` exposes plain ids and enums, never internal entities).

## 3. The vocabulary: names come from the diagram

Use these names verbatim, in code, tests, JSON, SQL and docs. English, `UpperCamelCase` for types, `lowerCamelCase` for fields and methods, `UPPER_SNAKE_CASE` for enumeration constants, `snake_case` for SQL.

### 3.1 Group context
Moved into its own service `Ar000sh/sharewise-group` (since 02.01.27; design `docs/specs/2027-01-01-move-group/design.md`), without a shell in the modulith. It answers `group.check-expense` and `group.check-payment` with facts. Its migrations (`V201`–`V208`) stay in the modulith until it is deleted.
- Aggregate root `Group`: fields `id: GroupId`, `name: GroupName`, `currency: Currency`, `status: GroupStatus`; entities `Membership` (`userId`, `role: GroupRole`, `status: MembershipStatus`, `hasZeroBalance`, `joinedAt`; plus `balanceStatusAt`, not in the diagram, see 5.1) and `Invitation` (`id: InvitationId`, `invitee: UserId`, `role: GroupRole`, `status: InvitationStatus`, `expiresAt`). An invitation belongs to one existing account and only that account can answer it; `EXPIRED` is both derived immediately from `expiresAt` (`Invitation.statusAt(now)`) and persisted periodically by `InvitationExpiryScheduler` via `Group.expirePendingInvitations(now)`. Only an **admin** invites (`NOT_AN_ADMIN` otherwise) and chooses the `role` the invitee gets on accepting (`MEMBER` unless stated). `promoteToAdmin` is admin-only and one way: there is no demotion (design 2026-11-09).
- Operations (each returns its event, except `updateBalanceStatus`, which reacts to `MemberBalanceStatusChanged` and returns nothing, see 2.3): `createGroup`, `inviteMember`, `acceptInvitation`, `declineInvitation`, `promoteToAdmin`, `removeMember`, `leaveGroup`, `closeForSettlement`, `reopenGroup`, `archiveGroup`, `updateBalanceStatus`.
- Enumerations `GroupStatus {OPEN, CLOSED_FOR_SETTLEMENT, ARCHIVED}`, `GroupRole {ADMIN, MEMBER}`, `MembershipStatus {ACTIVE, FORMER_MEMBER}`, `InvitationStatus {PENDING, ACCEPTED, DECLINED, EXPIRED}`.
- Events (`MemberInvited` carries `role`, `MemberPromoted` is `groupId, userId, promotedBy, occurredAt`): `GroupCreated`, `MemberInvited`, `MemberJoined`, `MemberLeft`, `MemberRemoved`, `MemberPromoted`, `InvitationDeclined`, `GroupClosedForSettlement`, `GroupReopened`, `GroupArchived`.

### 3.2 Expense context
Moved into its own service `Ar000sh/sharewise-expense` (design `docs/specs/2026-12-28-move-expense/design.md`), with no shell in the modulith once settlement moved out. Writes (`record`, `correct`, `remove`) answer `202 Accepted` and wait for `group.check-expense` → `expense.group-facts`; reads authorize against a local membership read copy fed by `group.created` and `group.member-*`. Its migrations (`V301`–`V304`) stay in `backend/src/main/resources/db/migration/expense/` until the modulith is deleted.
- Aggregate root `Expense`: `id: ExpenseId`, `groupId`, `paidBy: UserId`, `recordedBy: UserId`, `title: ExpenseTitle`, `totalAmount: Money`, `splitStrategy: SplitStrategy`, `status: ExpenseStatus`, `shares: List<ExpenseShare>`, `revisions: List<ExpenseRevision>`, optional `PendingExpenseChange`.
- `ExpenseShare(participantId: UserId, owedShare: Money)`.
- Operations: `stageNew`, `applyGroupFactsForRecord`, `stageCorrection`, `stageRemoval`, `applyGroupFactsForPendingChange`, `expirePendingRecord`, `expirePendingChange`. Enumerations `SplitStrategy {EQUAL, EXACT, PERCENTAGE}`, `ExpenseStatus {PENDING, ACTIVE, CORRECTED, REMOVED, REJECTED}` (`PENDING` and `REJECTED` stay internal).
- Events: `ExpenseRecorded`, `ExpenseCorrected`, `ExpenseRemoved`, `expense.rejected`.
- Rule R18: the person who records an expense (`recordedBy`) is always one of its participants (`RECORDER_NOT_PARTICIPANT`, 422). It overrides R3's "the payer may or may not be a participant" for the recorder only: Alice cannot record "I paid for Bob and Carol" for herself; Bob records it with Alice as `paidBy`.

### 3.3 Settlement context
Moved into its own service `Ar000sh/sharewise-settlement` (since 27.12; design `docs/specs/2026-12-27-move-settlement/design.md`). A payment or waiver is first `CHECKING` (202) until the group answers `group.check-payment`. The names below stay those of the service.
- Aggregate root `GroupLedger` (`groupId`, entries) with append-only entity `LedgerEntry` (`id: EntryId`, `userId`, `deltaAmount: Money`, `type: LedgerEntryType`, `referenceId`, `occurredAt`); operations `appendExpenseEntry`, `appendCorrectionReversal`, `appendRemovalReversal`, `appendSettlementPayment`, `appendDebtWaiver`, `projectBalances`, `projectSimplifiedPlan`.
- Aggregate root `SettlementPayment` (`record`, `confirm`, `reject`, `waive`; `record` and `waive` are factories that create the payment, `waive` already as WAIVED, see `docs/diagram-deltas.md` S1), enumeration `PaymentStatus`.
- Read models `MemberBalance(userId, netBalance)`, `SettlementPlan(simplifiedDebts)`, value object `DirectedDebt(fromDebtor, toCreditor, amount)`.
- Events (in the service's `api`): `SettlementPaymentConfirmed`, `SettlementPaymentRejected`, `DebtWaived`; `SettlementPaymentRecorded` is gone with the move (a payment is announced once the group has checked it, or `settlement.payment-not-recorded`). `MemberBalanceStatusChanged` is sent to group as the transitional message `settlement.member-balance-status-changed` (see 5.1).

### 3.4 Account context
Moved into its own service `Ar000sh/sharewise-account` (since 23.12; design `docs/specs/2026-12-23-move-account/design.md`), with no messaging/RabbitMQ dependency:
- Aggregate root `Account`: `id: UserId` (the Keycloak subject), `email`, `username: Username` (lower case, 3 to 30 characters of `a-z 0-9 . _ -`, never an `@`; chosen at sign-up at Keycloak, copied on first login), `displayName: DisplayName`, `status: AccountStatus`, `registeredAt`; operations `registerFromIdentityProvider`, `changeDisplayName`, … Passwords, sign-in, lock-out and tokens belong to the identity provider (Keycloak); ShareWise has none of them.
- Endpoints served directly by `sharewise-account`: `GET /me` (creates the account on first login), `PATCH /me`, `GET /users?ids=` (batch display names), `GET /users/lookup?q=` (exact username or email lookup for invitations). All other services carry only `UserId` values; the frontend resolves display names and invite lookups through the gateway.
- Events: none; `sharewise-account` has no shell in the modulith. Its migrations (`V101`–`V106`) stay in `backend/src/main/resources/db/migration/account/` until the modulith is deleted so Flyway validates existing databases.

### 3.5 Words we do not use
`User` for the aggregate (it is `Account`; `UserId` and `UserProfile` are fine), `Member` for a person (it is the `UserId` of an active `Membership`), `Share` alone (it is `ExpenseShare`), `Role` alone (`GroupRole`), `payer`/`payerId` (it is `paidBy`), `amountCents`/`Cents` (money is `Money`), `Dto`, `Manager`, `Helper`, `Util`, `Data`, `Info`, `Impl` for anything except an `api` port implementation.

### 3.6 Notification context
Moved into its own service `Ar000sh/sharewise-notification` (design `docs/specs/2026-12-21-move-notification/design.md`), the first of the five. What every reader of this repository needs to know:
- Aggregate root `Notification` (the inbox: things that happened to a person), enumeration `NotificationType` (17 types; `docs/api/openapi.yaml` says for each who gets it and what the reference is). It receives 17 message types (`messages.md`) and sends none.
- An entry holds the group's name as it was, because the name travels in the message, and the **id** of the person who acted. The page asks account for the names (`GET /users?ids=`).
- A received invitation is not an entry: it is state, asked from the group context (`GET /invitations`). A payment waiting for the recipient's answer is not an entry either (`GET /me/settlement-payments`).

## 4. Class naming by role (checked by `LayerRulesTest` in each service)

| Role | Name | Package | Example |
|---|---|---|---|
| Aggregate root, entity | the diagram name | `domain` | `Group`, `Membership` |
| Value object, enumeration | the diagram name | `domain` or `shared` | `GroupName`, `GroupRole` |
| Domain event | past tense, diagram name, a `record` | `api` of the publisher (only exception: `shared.events`, 5.1) | `ExpenseRecorded` |
| Use-case service | `<Aggregate>Service`, one per aggregate | `application` | `ExpenseService` |
| Command | `<Operation>Command`, a `record` | `application` | `RecordExpenseCommand` |
| Listener for events | `<Aggregate>Listener`, one per module and aggregate, one `on(<Event>)` method per event | `application` | `GroupLedgerListener` |
| Sender of a module's events to the services | `<Module>OutboxListener`, one plain `@EventListener` method per event | `application` | `GroupOutboxListener` |
| Message handler (in a service, after a module moved out) | `<Thing>Handler`, implements `MessageHandler` of `messaging/`, one per message type and version | `application` | `PingHandler` (service template) |
| Port other modules call | a noun or noun phrase, an `interface` | `api` | `GroupMembership`, `Balances`, `GroupDirectory` |
| Port implementation | `<Port>Impl` | `application` | `BalancesImpl` |
| Read model | the diagram name, a `record` | `api` (if returned across modules) else `domain` | `MemberBalance` |
| Repository | `<Aggregate>Repository` | `persistence` | `GroupRepository` |
| Controller | `<Aggregate>Controller` | `web` | `GroupController` |
| HTTP request / response | `<Operation>Request`, `<Thing>Response`, `record`s | `web` | `RecordExpenseRequest`, `ExpenseResponse` |
| Configuration | `<Module>Config` (or `<What>Config` for a cross-cutting concern such as security) | module root or app root, package-private | `GroupConfig`, `SecurityConfig` |
| Servlet filter, Spring Security converter | `<What>Filter`, `<What>Converter` | `application` or app root | `JwtCallerConverter` |

Method names on services are the operation names (`recordExpense`, `acceptInvitation`); queries are `find…`/`list…`/`get…` (`get` throws when absent, `find` returns `Optional`, `list` returns a list). Boolean methods read as a question (`isMember`, `hasZeroBalance`).

## 5. Communication between modules

- **Synchronous question** ("is this user in the group?"): call an `api` port. Ports are read-only, answer with plain values (never entities), and work without an open transaction.
- **Event** ("an expense was recorded"): the publishing module's `application` service publishes the event with `ApplicationEventPublisher` inside its transaction; the consuming module reacts in a `<Aggregate>Listener` with one `@ApplicationModuleListener` method per event (asynchronous, after commit, each method with its own entry in the event publication registry). Consumers are idempotent (a repeated event changes nothing): delivery is at least once, so **every listener method first claims the event's `messageId`** in its module's `ProcessedMessages` (`<Module>ProcessedMessages` in `persistence`, table `<module>_processed_messages`) and does its work only when the claim is new; the claim joins the listener's transaction, so it commits or rolls back with the work (checked by `ConventionTests.everyListenerMethodClaimsTheMessageFirst`). **One listener per event type per module** (the `<Module>OutboxListener` below does not count, it claims nothing): a second one in the same module would find the message claimed and skip (checked by review; nothing produces that case today). A guard keyed by a business id stays where a duplicate fact would be harmful: the ledger books a fact once (R14). Design: `docs/specs/2026-12-19-uniform-duplicate-rule/design.md`.
- Events carry **ids and value objects, never names or entities**. Display names are resolved at read time by the page at `sharewise-account` (`GET /users?ids=`). The one exception: a **message between services** also carries the group's name (`groupName`), so that a receiver needs no copy of the groups (`messages.md`).
- Balances are therefore eventually consistent with expenses; the frontend and tests are written for that (document 02 and 04).
- How events are delivered today, why a scheduled redelivery was skipped on purpose, and what to keep in mind for the move to a message broker: `docs/notes/2026-10-27-event-delivery-and-messaging.md`.
- **A moved module leaves a shell in the modulith** (decided 21.12): the package `<module>` keeps only its `api` with the event records and value types the modules still in the modulith listen to, and an `application` with one `ModuleEventHandler` subclass per received message type (`<Event>Handler`, e.g. `ExpenseRecordedHandler`), which hands the message to them as that event. The listening modules do not change; their `allowedDependencies` keep `<module>::api`. One handler per type even when several modules listen (the library refuses two). The shell is deleted when no module in the modulith listens to its events any more; `ConventionTests` counts the events and listeners of `main`, so each move adjusts those numbers.
- **Sending a module's events to the services:** a `<Module>OutboxListener` with one plain `@EventListener` method per event writes the message with `Outbox.event`. Plain on purpose: it runs inside the transaction of the change, so change and message are saved together or not at all; an `@ApplicationModuleListener` would run after the commit. It claims no `messageId`: the claim belongs to the module's real listener, and taking it would stop, for example, the ledger from booking the payment. It does nothing but write the message. Only these classes use `@EventListener` (checked by `ConventionTests.plainEventListenersAreOnlyOutboxListeners`).
- **Between services** (after a module has moved out): messages go through RabbitMQ with the library `messaging/` and nothing else: send with `Outbox` in the transaction of the data, receive with one `MessageHandler` per message type in `application` (checked in the service template by `LayerRulesTest`); the library claims the message id before the handler runs, the same rule as above. Message types, fields and the compatibility rule: `docs/specs/2026-12-20-microservices-tooling/messages.md`. While some modules are still in the modulith, the modulith receives a message once and republishes it as the module event, so the listeners above keep their claims (`docs/specs/2026-12-20-microservices-tooling/design.md`, section 3).

### 5.1 The one exception: `shared.events` (D12)

Events live in the `api` of the module that publishes them, **except** `MemberBalanceStatusChanged` and `AllBalancesSettled`, which live in `de.hsh.favs.sharewise.shared.events`. Settlement published them after every ledger booking (expense, confirmed payment, waiver) when a zero-state flipped; since its move (27.12) the service sends the transitional message `settlement.member-balance-status-changed`, which group's `MemberBalanceStatusChangedHandler` receives, and nobody sends `AllBalancesSettled` any more. **Both classes went with the group module (02.01.27); the message now goes from service to service.** Group consumes `MemberBalanceStatusChanged` to keep `Membership.hasZeroBalance` (R11) up to date, `AllBalancesSettled` has no consumer since 02.12.26 (it archived a closed group automatically; L5 now leaves the archive to an admin).

- **Why:** the module graph stays one-way, `group ← expense ← settlement`. Settlement already depends on `group::api`; a group listener for an event in `settlement.api` would make group depend on settlement, a cycle `ModularityTests` refuses. A survey of all diagram events found these two as the only ones that flow upstream.
- **Alternatives rejected:** allow `group → settlement` (a cycle, and it blocks the P3 service split); a `canLeave` port in settlement (group would call settlement, the same cycle); settlement keeping its own copy of group data (the biggest change for the least gain).
- **Order:** the events are asynchronous and may arrive out of order, so a `Membership` stores when its flag was last set (`balance_status_at`) and ignores an older event.
- **Change driver (P2):** if more events need to flow upstream, the split between group and settlement is probably wrong; revisit the boundaries instead of growing this package.

## 6. Persistence and database

- One Flyway folder per module: `db/migration/<module>/V<n>__<what>.sql`. Version ranges: shared `V0xx`, group `V2xx`, expense `V3xx`, settlement `V4xx`; `V1xx` (account), `V2xx` (group), `V3xx` (expense), and `V4xx` (settlement) now live in their own services and stay in the modulith untouched until the modulith is deleted, and `V5xx` belonged to notification and stays unused, because existing databases have run them. **Never edit a migration that is on `main`; add a new one.** Check the open branches for a version you are about to use (two branches with the same version make Flyway refuse to start after the merge).
- Because every module numbers its own migrations, Flyway runs with `out-of-order: true` (`application.yml`). Without it a new `V104` is refused by any database that already has `V401`. Found when the first refactoring ran on a real database; fresh test databases hide it.
- Tables `snake_case`, plural (`accounts`, `groups`, `memberships`, `expenses`, `expense_shares`, `settlement_ledgers`); columns `snake_case`; ids `UUID`; money `NUMERIC(19,2)` named `<name>` (not `_cents`); instants `TIMESTAMPTZ` named `<what>_at`; enumerations stored as `VARCHAR` of the constant name.
- Every migration starts with a `--` comment saying why it exists; every non-obvious column, index and constraint gets a one-line `--` why.
- `spring.jpa.hibernate.ddl-auto=validate`: the schema comes from migrations only.
- No foreign keys between modules. A column that references another module holds the id as a plain `UUID`.
- Lazy collections are never read outside a transaction; ports that other modules call use queries (see document 02, pitfalls).

## 7. HTTP API

Defined first in `docs/api/openapi.yaml`; the Java records in `web` and the TypeScript types are generated from or checked against it.
- JSON field names equal the diagram names (`paidBy`, `totalAmount`, `splitStrategy`, `userId`, `participantId`, `owedShare`, `netBalance`).
- Money in JSON is a **decimal string with exactly two fraction digits**, e.g. `"900.00"` (JSON numbers would turn into binary floats in JavaScript). (call)
- Ids are UUID strings; instants are ISO-8601 UTC; dates are `YYYY-MM-DD`.
- Errors are `application/problem+json` with a stable `code` from the `ErrorCode` enumeration; the contract lists every code an endpoint can return.
- Status codes: `201` create, `200` read/update, `204` no content, `400` malformed or invalid input, `401` not signed in, `403` signed in but not allowed, `404` unknown, `409` conflict, `410` expired, `422` a business rule refused it.
