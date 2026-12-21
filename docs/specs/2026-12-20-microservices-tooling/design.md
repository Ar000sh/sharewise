# Microservices tooling and the way there

**Date:** 20.12.26 · **Status:** draft for the user's approval · **Builds on:** `docs/specs/2026-12-06-microservices-architecture/design.md` (the target), `docs/specs/2026-12-19-uniform-duplicate-rule/design.md` (the claim, already in the modulith)

## 1. Intent

Each team member takes one of the five services and moves it out of the modulith, all at the same time. The app keeps working at every step: the modulith shrinks while the services take over (slides: strangler). This repository stays the place where everything comes together; at the end it holds the frontend, the infrastructure and the shared parts, and the five services live in their own repositories.

Before the split, the tools every service needs are built once and proven, so nobody builds a second outbox, a second relay or a second way of reading a message.

### Goals
- One messaging library, used by every service and by the remaining modulith, public, pulled without a login.
- One service template that a module is copied into.
- The message contracts between services agreed before anyone builds against them.
- The app works after every merged pull request, locally, in CI and in production.

### Non-goals
- Preparing the modulith beyond what a move needs: RabbitMQ enters the modulith only where a module has left (section 6).
- The saga, the read copies, the 202 changes: these belong to the person moving the service (architecture design, sections 3 to 5).

### Anti-goals
- A library that hides how delivery works: every part must be explainable in the presentation (outbox, relay, claim, dead letter).
- A merged pull request after which a journey of the app no longer works.

## 2. What is built before the split

| # | Part | Where | Contents |
|---|---|---|---|
| 1 | **`sharewise-messaging`** | Maven module `messaging/` in this repository, released by tag through JitPack | envelope, outbox, relay, receiver with claim, retry and dead letter, topology (section 3) |
| 2 | **Proof** | tests in `messaging/` | Testcontainers RabbitMQ and Postgres (section 5) |
| 3 | **Service template** | `service-template/` in this repository | an empty service a module is copied into (section 4) |
| 4 | **Message contracts** | `messages.md` next to this design | every message between services with its fields (section 7) |
| 5 | **RabbitMQ in the stack** | `docker-compose.yml` (the CI e2e run starts it from there too) | RabbitMQ with its management page, locally and in the CI e2e run; a health check in `docker-compose.ci.yml` comes with the first service that waits for it |

### Distribution: public, no login (decided: public; JitPack is my call)
| Approach | Pull without login | Cost |
|---|---|---|
| GitHub Packages | no: its Maven registry needs a token even for public packages | every teammate and every pipeline needs a token |
| Maven Central | yes | namespace verification, GPG signing, a slow first release |
| **JitPack (chosen)** | yes | builds the module from a tag of this public repository on first request; if jitpack.io is down, a build without a cached copy fails (pipelines cache `~/.m2`) |

A service pulls it as `com.github.Ar000sh:sharewise:<tag>` (JitPack names it after the repository, checked with the first release on 20.12), tags named `messaging-v<version>`. A change that breaks a receiver is a new major version (architecture design, section 6).

## 3. The library

| Part | Behaviour |
|---|---|
| Envelope | Body JSON. Headers: `message-id` (UUID, made once with the message), `message-type` (e.g. `expense.recorded`), `message-version` (integer), `occurred-at`, and `correlation-id` for commands and replies (the expense, payment or saga id). Never a Java class name. |
| Outbox | `outbox` table in the service's own database. `Outbox.add(type, version, payload)` (correlation id optional) writes a row and requires a running transaction: called without one it fails, so data and message are always saved together (slides: transactional outbox). |
| Relay | Every second: reads unsent rows with `FOR UPDATE SKIP LOCKED`, sends them with publisher confirms, marks them sent. A crash after sending and before marking sends the row again with the same message id; the receiver's claim skips it. |
| Receiver | The service registers one handler per message type. For each message, in one transaction: claim the message id in `processed_messages`; if already claimed, acknowledge and skip; otherwise run the handler and commit both, then acknowledge. Same rule as `ProcessedMessages` in the modulith. |
| Retry and dead letter | A handler that throws is retried 3 times (about 1 s, 5 s, 30 s), then the message goes to the dead-letter queue. A message that cannot be read (bad JSON, unknown type or version) goes there at once. Requeueing is done by hand from the RabbitMQ management page. |
| Topology | Declared by the library from the service's configuration (its name, the event types it consumes). Topic exchange `sharewise.events`; queue `<service>.events` bound to the consumed types; direct exchange `sharewise.commands` with queue `<service>.commands`, which also receives the replies to that service's commands; a dead-letter queue for each queue. |
| Migrations | The library ships the SQL for `outbox` and `processed_messages`; a service copies it into its Flyway folder. |

The modulith uses the same library as one more service named `modulith`, with its own `outbox` and `processed_messages` tables (section 6). One message can be meant for several modules still in the modulith (`expense.recorded` for settlement and notification), so the modulith's handler does not do the work itself: in the same transaction it publishes the message as the module event it was (the event record with the message's id), and the modules' listeners take it from there with their existing claims in `<module>_processed_messages`. Spring Modulith's registry saves that event in the same transaction, so nothing is lost between the two. Built on 21.12 as `shared/ModuleEventHandler` (`plan-modulith-base.md`). The event records of a moved module stay in the modulith in a shell (its `api` and one handler per received type), so the listening modules do not change; the shell goes when no module there listens any more (decided 21.12, conventions 01, section 5).

## 4. The service template

An empty Spring Boot 4.1 / Java 21 service in `service-template/`, copied into a new repository by the person moving a module:
- package layout `api`, `domain`, `application`, `persistence`, `web`, as in the modulith, so a module is copied in with few changes;
- resource-server security against Keycloak, the caller is the token's subject (architecture design, section 7);
- Flyway on the service's own database, with the library's tables;
- `sharewise-messaging` wired, with one example handler and one example message, removed when a module moves in;
- ArchUnit convention tests (the parts of `ConventionTests` that apply to one service) and the Java formatter check;
- Dockerfile and a GitHub Actions workflow: verify, build the image, push to ghcr.io.

The template is built in CI here, so it cannot rot while it waits to be copied.

## 5. Proof

Tests in `messaging/`, against real RabbitMQ and Postgres containers:
1. Save with outbox, relay sends, receiver runs the handler and claims the id.
2. The same message delivered twice: the handler runs once.
3. A row sent but not marked (relay crash) is sent again and skipped by the claim.
4. A handler that always fails ends in the dead-letter queue after its first try and 3 retries; nothing of its work is committed.
5. `Outbox.add` without a transaction fails.
6. RabbitMQ down: rows stay unsent; when it is back they are sent.

The template's CI build with the example handler is the proof that a service can use it.

## 6. The way there: parallel strangler (decided 20.12)

Everyone moves their module out at the same time. After every merged pull request the app works as a whole, because the CI e2e run of this repository runs against the modulith plus every service already moved out. Approach considered: build all services apart and switch at the end (no modulith changes, but the parts meet for the first time in January).

**What a move contains.** The person moving module X:
1. creates the service from the template in a new repository, copies the module in, gives it its own database and pipeline;
2. **connects the modulith side**: where the remaining modulith called X or listened to X's events, it now sends or receives the matching message through the library; where X listened to the modulith's events, the modulith now publishes them through its outbox. Example: expense moves first while group is still in the modulith; the expense person adds the modulith's answer to CheckExpense and makes settlement and notification in the modulith receive the expense events from RabbitMQ. When group moves later, that code goes with it;
3. deletes module X from the modulith;
4. adds the service's image to `docker-compose.yml` and `docker-compose.ci.yml` and the gateway route in the frontend;
5. keeps the journeys of X green in the e2e run (record an expense, settle up, ...).

**Who touches what.** Each person changes their own module, the connection points it needs in the modulith, and the compose and gateway lines of their service. Five people change the modulith at once, so conflicts are likely where modules meet (listeners, event records): small pull requests, merged often, rebased before review.

**Production.** Each merge to `main` deploys as today, now with the moved services next to the shrinking modulith. Where the services run (VMs, memory) is open in the architecture design (section 12) and must be answered before the first move reaches production.

**The end.** The modulith is empty and deleted. This repository holds `frontend/`, `infra/`, `deploy/`, the compose files, `messaging/`, `service-template/` and the docs.

## 7. Message contracts before the split

One file, `messages.md` in this folder, lists every message between services: type, version, sender, receivers, fields with their types, and for commands the reply. It covers the commands and replies of the architecture design (CheckExpense, GroupFacts, CheckPayment, ConfirmZeroBalance, ZeroBalanceConfirmed, BalanceNotZero, NotYet), the new events (ExpenseRejected, the payment rejection) and the existing events with what they must carry (member lists and group name for notification). The new names go into the domain diagram first. It stays the one contract of every message, also after the moves (decided 21.12, like the one gateway `openapi.yaml`): one place to read, one pull request to change, no copies that drift apart.

## 8. Failure modes of the tooling

| Case | Outcome |
|---|---|
| Relay crashes after sending, before marking | sent again, same id, skipped by the claim |
| RabbitMQ down | outbox rows wait; nothing lost |
| Handler fails every time | first try and 3 retries, dead-letter queue, work rolled back |
| Unreadable message | dead-letter queue at once |
| Two relay instances | `SKIP LOCKED`: each row taken by one |
| jitpack.io down | builds with a cached library work; a fresh build waits |
| A move breaks another person's journey | the CI e2e run fails on the pull request; it is not merged |

## 9. Left to the builder
Table columns and indexes of `outbox`; relay batch size; prefetch; the JSON mapper settings; exact retry pauses within section 3; the example handler of the template; the order of the moves (any order works, the first move does the most modulith wiring).
