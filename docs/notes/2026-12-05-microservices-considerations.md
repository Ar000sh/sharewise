# Microservices: what the slides say, and what to consider for ShareWise

**Superseded on 06.12.26** by `docs/specs/2026-12-06-microservices-architecture/design.md`: the decisions there replace the proposals here (no membership copy, our own outbox and inbox instead of Spring Modulith, names looked up by the services). Kept for the slide summary in section 1.

**Date:** 05.12.26 · **Status:** superseded; was input for P3 (15.12.26: the architecture) and the implementation for the final presentation (January 2027) · **Origin:** analysis of the lecture slides `07.Microservices` and `08.Microservices patterns` (VIS script folder), discussed with the user

**Convention:** "(slides 07/08)" = from the lecture. Everything else is our analysis or proposal. Nothing here is decided unless it says so.

Related: `2026-10-27-event-delivery-and-messaging.md` (outbox today, what messaging needs), `2026-10-28-membership-copy-decision.md` (the membership copy on branch `feature/expense-membership-copy`).

## 1. What the slides say

**07 Microservices**
- Definition (Lewis/Fowler): small services, each in its own process, built around business capabilities, independently deployable by automated deployment.
- Nine properties. The ones that matter for us: structured by business function (our bounded contexts); **decentralized data management**: "no service may directly access data from another service", cost: consistency issues across services; infrastructure automation; **design for failure**: availability multiplies across services, fallback via a Tolerant Reader.
- "Does everyone have to do this?" Prerequisites (scaling infrastructure, monitoring, automation, DevOps) and requirements (scaling, time to market, availability over consistency). "Still unsure? Start with a monolithic system, focus on modularity, evolve to microservices as needed." This is the path ShareWise took.
- CAP: in a network partition, choose between availability and consistency; Netflix chooses availability with eventual consistency.
- Summary: the monolith wins on simplicity, consistency, refactoring, synergies; microservices on independent deployment, availability, modularity, technology choice.

**08 Microservices patterns**
- Spectrum monolith / modular monolith / microservices; the choice depends on team, rate of change, scaling. Outcomes measurable with the **DORA metrics** (deployment frequency, lead time, change failure rate, time to restore).
- **Strangler fig:** migrate incrementally; a routing seam (API gateway or router) decides per endpoint, cohort or feature flag; verify by shadow traffic, parallel run or canary. Data: one authoritative system per entity at each stage, no dual writes, one-way replication or domain events.
- Interaction styles: synchronous/asynchronous × one-to-one/one-to-many. REST for the public API, RPC for internal calls, messaging for events and commands. "Asynchrony reduces temporal coupling, it does not eliminate operational or schema coupling."
- RabbitMQ: exchanges (direct, topic, fanout), bindings, queues; a queue for competing consumers, topic/pub-sub for a copy per subscriber.
- Commands (can be rejected) vs events (facts). Event styles: **event notification** (consumer calls back for details), **event-carried state transfer** (consumer keeps a local copy), **event sourcing** (events are the system of record).
- **Transactional outbox:** business table and outbox table in one transaction; a message relay reads the outbox and publishes.
- **API gateway:** one client-facing entry point; variation **Backends for frontends (BFF)**; risks: bottleneck, single point of failure, business logic in the gateway.
- **Database per service**; local ACID transactions inside a service.
- **2PC** vs **Saga**: a saga is a sequence of local transactions with compensations; step types compensatable / pivot / retriable; choreography vs orchestration; sagas are ACD, not ACID; isolation by a **semantic lock** (a PENDING flag); make or buy (hand-written + RabbitMQ + outbox, Axon/Eventuate, Temporal/Camunda).
- **Resilience:** failure modes (slow, connection failure, timeout with unknown outcome, overload, partial, cascading); timeout from the user-facing deadline, propagated; retry only on transient errors, bounded, idempotent, backoff and jitter, not at every layer; circuit breaker (closed/open/half-open); Resilience4J in-process or a service mesh.

The slides contain no exercise tasks; how much has to be built is a question for the professor.

## 2. What ShareWise already has that the slides ask for

| Slide pattern | In ShareWise today |
|---|---|
| Transactional outbox | `event_publication` is written in the same transaction as the data; only the relay to a broker is missing |
| Event-carried state transfer | events carry the data (`ExpenseRecorded` carries the shares); the membership copy on the branch is a local copy |
| Idempotent consumer | the ledger books a twice-delivered event once |
| Semantic lock | the PENDING settlement payment reserves money until it is booked (inside one service) |
| BFF as API gateway | the Next.js route handlers are already the only thing the browser talks to |
| Monolith first | the modulith with enforced module boundaries (`ModularityTests`) |

## 3. Data that one service needs from another

### The example: recording an expense

**Today (modulith, on `main`):** `ExpenseService.recordExpense` asks group through the `GroupMembership` port: is the caller a member, is the group open, who are the members. In the modulith this is a Java method call that reads group's tables in the same transaction, so the answer is always fresh. Then the expense and the `ExpenseRecorded` row are saved in one transaction; settlement and notification react after the commit.

**As services:** that port call would become an HTTP call from expense to group on every expense: if group is down, nobody can record an expense (availability coupling).

### The options from the slides

| Option (slides 07/08) | Applied to the membership check | Fresh | Works when group is down |
|---|---|---|---|
| Synchronous request/response (REST, gRPC) | expense calls group on every expense | yes | no |
| … with timeout, retry, circuit breaker | fails fast instead of hanging | yes | no |
| Event notification | group says "membership changed", expense calls back for details | yes, after the call | partly |
| Event-carried state transfer (local copy) | expense keeps its own membership table, fed by group's events | a moment behind | yes |
| Event sourcing | rebuild state from the event log; a different way to store state, not an answer here | – | – |
| Saga with a semantic lock | expense saves the expense PENDING, asks group by command, then confirms or cancels | yes, after the answer | yes (stays pending) |
| Saga compensation after the fact | record with the copy, undo the expense if group later reports the group was closed | corrected later | yes |
| 2PC | atomic, but blocking, locks across the network, coordinator failure (slides 08 list these drawbacks) | yes | no |
| Aggregation in the gateway | only for reading screens, not for a check before writing | – | – |

### Our assessment

- Proposal: **the local copy** (event-carried state transfer). It removes the synchronous coupling, follows CAP as the slides put it (availability, eventual consistency), and is already built and green on `feature/expense-membership-copy` (for `GroupCreated` and `MemberJoined`; the target extends it to leave, remove, close, reopen and archive).
- **The price is eventual consistency.** The copy is a moment behind group:
  - someone who just joined is not in the copy yet: the branch waits briefly (about 0.5 s) before refusing;
  - right after a group was closed or a member removed, the copy may still accept one expense.
- **Open decision (user):** for that stale case, accept the expense and show it, or remove it again as a compensating step with a notice. It changes what a user can see.
- The PENDING-expense saga is the cleanest but adds a visible status to every expense for a case that almost never happens. The saga is better spent where correctness matters (section 5).
- The modulith already lives with eventual consistency: balances and the `hasZeroBalance` flag are updated by events after the commit.

## 4. Authentication

**Today:** Keycloak does the login and issues the tokens; the Next.js server keeps them in the session cookie. In the backend, Spring Security checks every token (`account/SecurityConfig`), then `JwtCallerConverter` calls `AccountService.resolveOrCreate` on every request: it finds the account by the token's subject, creates it on the very first request, and refuses an account that is not ACTIVE. Every module gets the caller from `CurrentUser`, which only reads the security context. No operation ever sets an account to anything but ACTIVE.

**As services (proposal):**
- Every service checks the token itself against Keycloak's cached signing keys; the caller is the token's subject (already our `UserId`). No call to account per request.
- The account service still creates the account just in time: the Next.js server calls account's `GET /me` once after login.
- Blocking a user, if ever needed, happens in Keycloak (no new tokens); the other services need no account status.
- Display names come from account, added by the gateway (the token's name claim is not enough, the display name can be changed in ShareWise).
- The remaining synchronous call group → account (invite lookup) passes the user's token on. Messages carry ids, no tokens.
- Consequence, as today: a person can be invited only after their first login.

## 5. The one place that needs a saga: a member leaves only at balance zero

Group checks its own `hasZeroBalance` flag, which the ledger updates only after it has booked an expense. So right after an expense with Bob commits, there is a short window in which Bob can still leave owing money. In the modulith it is milliseconds; with a broker it grows. (Our reading of the code, not covered by a test.)

Proposal: an **orchestrated saga** run by group, also used for remove member and archive group.
1. T1 group: membership LEAVING (semantic lock; compensatable).
2. T2 expense: freeze the member, no new expenses with them; reply with the last expense number (compensatable).
3. T3 settlement: confirm balance 0 and nothing pending, after booking up to that number (pivot).
4. T4 group: complete, `MemberLeft` (retriable).
On "balance not zero" or a timeout: unfreeze, membership back to ACTIVE, the member is told why.

The new names (LEAVING, FreezeMember, ConfirmZeroBalance, MemberFrozen, ZeroBalanceConfirmed, BalanceNotZero) go into the domain diagram first. The "last expense number" handshake needs a design review.

## 6. Further things to consider

| Topic | Proposal or question | Decided |
|---|---|---|
| Which services | one per bounded context: account, group, expense, settlement, notification | no |
| Gateway | Next.js BFF as the API gateway (slides 08: BFF is a variation); routing table is the strangler seam | no |
| Messaging | RabbitMQ, one topic exchange, one queue per consuming service, dead-letter queue after a few retries with backoff and jitter | no |
| Message contract | JSON with type, version and message id in headers, never a Java class name; its own contract file next to `openapi.yaml` | no |
| Outbox relay | Spring Modulith's AMQP externalization or our own relay polling `event_publication` (not yet checked against the current Modulith version) | no |
| Duplicates and order | processed-message table per consumer; copies keep the time of the last applied event | no |
| Stale membership copy | accept or compensate (section 3) | no, user |
| Member exit saga | build it, or present it as a design | no, user |
| Resilience | deadline-based timeouts, retries only on reads and transient errors, circuit breaker (Resilience4J) on group → account and per service in the gateway | no |
| Shared code | small library for Money, ids and message contracts, or a copy per service | no |
| Hosting | the app VM has 2 GB; five services, Keycloak, RabbitMQ and Next.js need roughly 3 to 3.5 GB (estimate, to be measured): bigger VM, JVM limits, or the full set only locally | no |
| Measuring | DORA metrics from GitHub Actions, before and after the split | no |
| Migration order | strangler: broker and relay, then notification, settlement, expense, group with the saga, account | no |
| For the professor | is the Next.js BFF the intended gateway? what must be built by the final presentation? | open |
