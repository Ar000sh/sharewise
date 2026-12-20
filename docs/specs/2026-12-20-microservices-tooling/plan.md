# Microservices tooling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared tools every service needs before the team splits: the messaging library, its proof, the service template, RabbitMQ in the stack and the message contracts.

**Architecture:** `messaging/` is a stand-alone Maven project (a Spring Boot auto-configuration) with an outbox, a relay, a receiver that claims each message id, retry with a dead-letter queue and the RabbitMQ topology. `service-template/` is an empty service that uses it. Both are built by a new gate group `messaging`, locally and in CI. The modulith is not changed.

**Tech Stack:** Java 21, Spring Boot 4.1.2 (`spring-boot-starter-amqp`, `-jdbc`, `-flyway`), RabbitMQ 4.1, PostgreSQL 17, Testcontainers, Awaitility, ArchUnit, JitPack.

**Spec:** `docs/specs/2026-12-20-microservices-tooling/design.md` (target: `docs/specs/2026-12-06-microservices-architecture/design.md`)

**Branch:** `feature/microservices-tooling`, cut from `chore/microservices-considerations` so the pull request carries both designs.

## Global Constraints
- Spring Boot parent `4.1.2`, Java `21`, `spring-javaformat` `0.0.48` with `validate` bound as in `backend/pom.xml`.
- Library coordinates: groupId `com.github.Ar000sh.sharewise`, artifactId `sharewise-messaging`, version `0.1.0-SNAPSHOT`; release tags `messaging-v<version>`; Java package `de.hsh.favs.sharewise.messaging`.
- Headers exactly: `message-id`, `message-type`, `message-version`, `occurred-at`, `correlation-id`. Body JSON. Never a Java class name.
- Exchanges `sharewise.events` (topic) and `sharewise.commands` (direct); queues `<service>.events`, `<service>.commands`; dead letters through exchange `sharewise.dead-letter` into `<queue>.dlq`.
- Tables `outbox` and `processed_messages` (`message_id UUID PRIMARY KEY, processed_at TIMESTAMPTZ NOT NULL`, as in the modulith).
- Relay every `1s`, `FOR UPDATE SKIP LOCKED`, publisher confirms. Retry: first try plus 3 retries with pauses `1s, 5s, 30s`, then dead letter; unreadable messages go to the dead letter at once.
- Conventions apply (`docs/conventions/`): Javadoc on public types, test names as sentences, one rule tested once, no thread-based tests.
- Never `--no-verify`; keep line endings; no regexes through heredocs.

## Review Focus
1. Relay order: rows of one service are sent in `occurred_at` order, so a receiver sees "joined" before "left" in the normal case → test `rowsAreSentInTheOrderTheyWereAdded` (Task 3).
2. A send the broker refuses (no confirm) leaves the row unsent, it is not marked → test `aRowTheBrokerDidNotConfirmStaysUnsent` (Task 3).
3. A handler that fails after writing rolls back its writes and its claim, so the retry runs it again → test `aFailingHandlerLeavesNeitherItsWorkNorItsClaim` (Task 4).
4. An unreadable message is not retried (retry pauses would block the queue for 36 s) → test `anUnreadableMessageGoesToTheDeadLetterWithoutRetry` (Task 4).
5. JitPack builds with Java 8 unless told otherwise → `jitpack.yml` pins `openjdk21`, checked by a real tag build (Task 5, needs the user's go).

---

### Task 1: The `messaging` project and its gate group

**Files:**
- Create: `messaging/pom.xml`, `messaging/mvnw`, `messaging/mvnw.cmd`, `messaging/.mvn/wrapper/*` (copied from `backend/`), `messaging/src/main/java/de/hsh/favs/sharewise/messaging/package-info.java`
- Modify: `.githooks/gate.mjs` (`CHECKS`), `.githooks/gate-groups.mjs`, `.githooks/gate-groups.test.mjs`, `.github/workflows/ci.yml` (job `messaging`, `ci-passed.needs`)

**Interfaces:**
- Produces: gate group `messaging` with check `messaging install (library tests, Docker)`: `${mvnw} -q install` in `messaging/`; later Task 6 adds the template check to the same group.

- [ ] **Step 1: Write the failing tests in `gate-groups.test.mjs`**
  - `a push touching messaging/ runs messaging and repo, not backend or frontend`: `groupsToRun(['messaging/pom.xml'])` deep-equals `['messaging', 'repo']`.
  - `a push touching service-template/ runs messaging`: `groupsToRun(['service-template/pom.xml'])` deep-equals `['messaging', 'repo']`.
  - `unknown files run every group`: `groupsToRun(null)` deep-equals `['backend', 'frontend', 'messaging', 'repo']`.
  - Existing tests that expect `['backend', ...]` for other files stay; a backend file does not run `messaging`.
- [ ] **Step 2: Run** `node --test .githooks/gate-groups.test.mjs` — Expected: the three new tests FAIL.
- [ ] **Step 3: Implement** in `groupsToRun`: `messaging` when a file starts with `messaging/` or `service-template/`; `backend` is skipped when every file is under `frontend/`, `messaging/`, `service-template/` or is `.md`. Update the comment block above it.
- [ ] **Step 4: Run** the test again — Expected: PASS.
- [ ] **Step 5: Create `messaging/pom.xml`** with the coordinates of the Global Constraints, parent `spring-boot-starter-parent:4.1.2`, dependencies `spring-boot-starter-amqp`, `spring-boot-starter-jdbc`, `spring-boot-autoconfigure`; test: `spring-boot-starter-test`, `spring-boot-starter-flyway`, `org.postgresql:postgresql`, `testcontainers` `postgresql` and `rabbitmq` (+ junit-jupiter), `org.awaitility:awaitility`. No `spring-boot-maven-plugin` repackage (it is a library). Add the `spring-javaformat` plugin as in `backend/pom.xml`.
- [ ] **Step 6: Add** the `messaging` group to `CHECKS` in `gate.mjs` (Docker check as for backend), the CI job `messaging` (copy of job `backend`, `node .githooks/gate.mjs ci messaging`, `cache: maven`) and add it to `ci-passed.needs`.
- [ ] **Step 7: Run** `cd messaging && ./mvnw -q install` — Expected: BUILD SUCCESS (no tests yet).
- [ ] **Step 8: Commit** `chore(messaging): library project and its gate group`.

### Task 2: Envelope, outbox and claim

**Files:**
- Create in `messaging/src/main/java/de/hsh/favs/sharewise/messaging/`: `MessageHeaders.java`, `Outbox.java`, `ProcessedMessages.java`, `MessagingProperties.java`, `MessagingAutoConfiguration.java`; `messaging/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`; `messaging/src/main/resources/db/messaging/V1__outbox_and_processed_messages.sql`
- Test: `messaging/src/test/java/de/hsh/favs/sharewise/messaging/OutboxTest.java`, `ProcessedMessagesTest.java`, `TestApplication.java`, `Containers.java` (shared Postgres and RabbitMQ containers, `@ServiceConnection`)

**Interfaces:**
- Produces:
  - `MessageHeaders`: string constants `MESSAGE_ID = "message-id"`, `MESSAGE_TYPE`, `MESSAGE_VERSION`, `OCCURRED_AT`, `CORRELATION_ID`.
  - `MessagingProperties` (`@ConfigurationProperties("sharewise.messaging")`): `String service` (required), `List<String> consumes` (default empty), `Duration relayInterval` (default `1s`), `List<Duration> retryPauses` (default `1s, 5s, 30s`).
  - `Outbox.event(String type, int version, Object payload)` → `UUID` message id; routing: exchange `sharewise.events`, key `type`.
  - `Outbox.command(String toService, String type, int version, Object payload, String correlationId)` → `UUID`; exchange `sharewise.commands`, key `toService`. A reply is a command to the asking service.
  - Both are `@Transactional(propagation = MANDATORY)`.
  - `ProcessedMessages.claim(UUID messageId)` → `boolean` (`INSERT ... ON CONFLICT (message_id) DO NOTHING`, true when inserted), no own transaction.
  - Table `outbox`: `message_id UUID PK, exchange TEXT, routing_key TEXT, type TEXT, version INT, correlation_id TEXT NULL, payload JSONB, occurred_at TIMESTAMPTZ, sent_at TIMESTAMPTZ NULL`, index on `occurred_at WHERE sent_at IS NULL`.

- [ ] **Step 1: Write the failing tests**
  - `OutboxTest.anEventAddedOutsideATransactionIsRefused`: `assertThatThrownBy(() -> outbox.event("test.happened", 1, Map.of("a", 1))).isInstanceOf(IllegalTransactionStateException.class)`; `outbox` table is empty.
  - `OutboxTest.anAddedEventWaitsUnsentWithItsRouting`: inside `TransactionTemplate`: `UUID id = outbox.event("test.happened", 1, Map.of("a", 1))`; the row with `id` has exchange `sharewise.events`, routing key `test.happened`, version 1, payload `{"a": 1}`, `sent_at` null.
  - `OutboxTest.aCommandIsRoutedToItsService`: `outbox.command("group", "expense.check", 1, Map.of(), "e-1")` → exchange `sharewise.commands`, routing key `group`, correlation id `e-1`.
  - `ProcessedMessagesTest.aMessageIdIsClaimedOnceAndThenRefused` and `aClaimRolledBackWithItsWorkCanBeClaimedAgain` (same two rules as the modulith's test).
- [ ] **Step 2: Run** `./mvnw -q test` in `messaging/` — Expected: compilation FAILS (classes missing).
- [ ] **Step 3: Implement** the classes of the Interfaces block. The test application runs Flyway on `classpath:db/messaging`. The payload is written with the Jackson mapper Spring Boot provides.
- [ ] **Step 4: Run** `./mvnw -q test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(messaging): outbox and processed messages`.

### Task 3: Topology and relay

**Files:**
- Create: `Topology.java` (declarables), `OutboxRelay.java`
- Test: `TopologyTest.java`, `OutboxRelayTest.java`

**Interfaces:**
- Consumes: `MessagingProperties`, table `outbox` (Task 2).
- Produces:
  - Declared from `service` and `consumes`: the exchanges of the Global Constraints, queue `<service>.events` bound to each `consumes` type, queue `<service>.commands` bound with key `<service>`, both with `x-dead-letter-exchange = sharewise.dead-letter` and `x-dead-letter-routing-key = <queue>`, and the `<queue>.dlq` queues bound to the dead-letter exchange.
  - `OutboxRelay.relayOnce()` → `int` (rows sent); scheduled every `relayInterval`. Per call: one transaction, up to 100 rows `ORDER BY occurred_at FOR UPDATE SKIP LOCKED`, each sent with the five headers and waited for its confirm; confirmed rows get `sent_at`; the first unconfirmed row stops the batch, it and the rest stay unsent.

- [ ] **Step 1: Write the failing tests**
  - `TopologyTest.theServiceQueuesExistWithTheirDeadLetterQueues`: with `service=test`, `consumes=[test.happened]`, the RabbitMQ admin finds `test.events`, `test.commands`, `test.events.dlq`, `test.commands.dlq`.
  - `OutboxRelayTest.anUnsentRowIsSentWithItsHeadersAndMarked`: add an event, `relayOnce()` returns 1; a message read from `test.events` has `message-id` = the returned id, `message-type` `test.happened`, `message-version` 1, body `{"a":1}`; the row has `sent_at`.
  - `OutboxRelayTest.aRowSentButNotMarkedIsSentAgainWithTheSameId`: after a relay, set `sent_at = NULL` (the crash), `relayOnce()` again; two messages in the queue, same `message-id`.
  - `OutboxRelayTest.rowsAreSentInTheOrderTheyWereAdded` (Review Focus 1): three events in three transactions; read order equals add order.
  - `OutboxRelayTest.aRowTheBrokerDidNotConfirmStaysUnsent` (Review Focus 2): route to an exchange that does not exist (insert a row with exchange `missing`), `relayOnce()` returns 0 and the row's `sent_at` is null.
- [ ] **Step 2: Run** `./mvnw -q test` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `Topology` and `OutboxRelay` (`RabbitTemplate` with publisher confirms `correlated`, `spring.rabbitmq.publisher-confirm-type=correlated` set by the auto-configuration). The scheduler is off in tests (`sharewise.messaging.relay-enabled=false`, default true) so tests call `relayOnce()` themselves.
- [ ] **Step 4: Run** `./mvnw -q test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(messaging): topology and outbox relay`.

### Task 4: Receiver, retry and dead letter

**Files:**
- Create: `MessageHandler.java`, `IncomingMessage.java`, `Receiver.java`
- Test: `ReceiverTest.java`

**Interfaces:**
- Consumes: `ProcessedMessages.claim` (Task 2), the queues of Task 3.
- Produces:
  - `interface MessageHandler { String type(); void handle(IncomingMessage message); }` — a service registers handlers as beans; two handlers for one type fail the start.
  - `record IncomingMessage(UUID messageId, String type, int version, Instant occurredAt, String correlationId, String payloadJson)` with `<T> T payload(Class<T> type)`.
  - The receiver listens on `<service>.events` and `<service>.commands`. Per message, in one transaction: `claim`; if false, acknowledge and skip; else call the handler for `message-type`; commit; acknowledge.
  - Missing header, bad JSON or no handler for the type: `AmqpRejectAndDontRequeueException` before any retry. Handler exception: retry with `retryPauses`, then reject without requeue (dead letter).

- [ ] **Step 1: Write the failing tests** (tests set `retryPauses` to `10ms,10ms,10ms` unless noted)
  - `ReceiverTest.theSameMessageDeliveredTwiceIsHandledOnce`: publish one message twice with the same `message-id`; a counting handler reaches 1 and stays 1 (Awaitility for the first, then `during(1s)`).
  - `ReceiverTest.aHandlerThatAlwaysFailsEndsInTheDeadLetterAfterThreeRetries`: handler throws; the message arrives in `test.events.dlq`; the handler was called 4 times.
  - `ReceiverTest.aFailingHandlerLeavesNeitherItsWorkNorItsClaim` (Review Focus 3): handler inserts a row in a test table and then throws on its first call only; at the end the test table has exactly 1 row and `processed_messages` has the id once.
  - `ReceiverTest.anUnreadableMessageGoesToTheDeadLetterWithoutRetry` (Review Focus 4): `retryPauses` `10s,10s,10s`; a message with body `not json` arrives in the dead-letter queue within 3 s.
  - `ReceiverTest.aMessageWithoutHandlerGoesToTheDeadLetter`: type `nobody.listens` → dead-letter queue.
  - `ReceiverTest.aReplyArrivesWithItsCorrelationId`: `outbox.command("test", "test.reply", 1, Map.of(), "e-7")` relayed; the handler sees `correlationId` `e-7`.
- [ ] **Step 2: Run** `./mvnw -q test` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** with a `SimpleRabbitListenerContainerFactory` (manual acknowledgement through the container's `AUTO` mode is fine), a stateless retry interceptor with the pauses and a `RejectAndDontRequeueRecoverer`; `AmqpRejectAndDontRequeueException` is not retried.
- [ ] **Step 4: Run** `./mvnw -q test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(messaging): receiver with claim, retry and dead letter`.

### Task 5: End-to-end proof, JitPack and the library's README

**Files:**
- Create: `messaging/src/test/java/de/hsh/favs/sharewise/messaging/MessagingEndToEndTest.java`, `jitpack.yml` (repository root), `messaging/README.md`

- [ ] **Step 1: Write the test** `MessagingEndToEndTest`, scheduler on, `relayInterval` `100ms`:
  - `aSavedEventReachesItsHandlerOnce`: in one transaction insert a business row and `outbox.event("test.happened", 1, ...)`; Awaitility: the handler ran once, `processed_messages` holds the id, the outbox row is sent.
  - `nothingIsSentWhenTheTransactionRollsBack`: same, transaction rolled back; `during(1s)` the handler never runs and `outbox` is empty.
  - `rowsWaitWhileRabbitIsDownAndAreSentWhenItIsBack`: relay against a connection factory on a closed port leaves rows unsent (`relayOnce()` returns 0, no exception escapes); switching to the real broker sends them. (Two `RabbitTemplate`s, not stopping the container: its port would change.)
- [ ] **Step 2: Run** `./mvnw -q test` — Expected: PASS (it proves the parts together; if it fails, the fault is in Tasks 2–4, debug there).
- [ ] **Step 3: Write** `jitpack.yml`: `jdk: [openjdk21]`, `install: cd messaging && ./mvnw -q install -DskipTests`. Write `messaging/README.md`: what it does (four parts, the headers, the topology), how to add it (JitPack repository `https://jitpack.io`, dependency `com.github.Ar000sh.sharewise:sharewise-messaging:messaging-v0.1.0`), the configuration keys, copying `db/messaging/V1__...sql` into the service's Flyway folder, how to release (tag `messaging-v<version>` on `main`).
- [ ] **Step 4: Commit** `feat(messaging): end-to-end proof and JitPack release`.
- [ ] **Step 5 (stop: needs the user's go, it publishes):** after the branch is merged, tag `messaging-v0.1.0` on `main`, push the tag, request `https://jitpack.io/com/github/Ar000sh/sharewise/messaging-v0.1.0/` and read the build log. Expected: build OK, `sharewise-messaging-messaging-v0.1.0.jar` listed. If JitPack names the artifact differently, correct the coordinates in `messaging/README.md` and the template.

### Task 6: The service template

**Files:**
- Create under `service-template/`: `pom.xml`, Maven wrapper (copied), `Dockerfile` (adapted from `backend/Dockerfile`), `README.md`, `.github/workflows/ci.yml` (for the new repository; inactive here), `src/main/java/de/hsh/favs/sharewise/template/` with `TemplateApplication.java`, `SecurityConfig.java` (adapted from `backend/.../account/SecurityConfig.java`), `example/application/PingService.java`, `example/application/PingHandler.java`, empty `api`, `domain`, `persistence`, `web` packages with `package-info.java`; `src/main/resources/application.yml`, `db/migration/V1__outbox_and_processed_messages.sql` (copy of the library's)
- Test: `src/test/java/.../template/LayerRulesTest.java`, `PingRoundTripTest.java`
- Modify: `.githooks/gate.mjs` (`CHECKS.messaging`: second check `template verify`: `${mvnw} -q verify -Dsharewise-messaging.version=0.1.0-SNAPSHOT` in `service-template/`)

**Interfaces:**
- Consumes: the library as `com.github.Ar000sh.sharewise:sharewise-messaging:${sharewise-messaging.version}`, property default `messaging-v0.1.0`, repository `https://jitpack.io`; in this repository the gate installs the snapshot first (Task 1's check) and passes the snapshot version.
- Produces: `PingService.ping()` → `UUID` (adds `template.pinged` to the outbox in a transaction); `PingHandler` handles `template.pinged` and counts it. Configuration `sharewise.messaging.service=template`, `consumes=[template.pinged]`.

- [ ] **Step 1: Write the failing tests**
  - `PingRoundTripTest.aPingSentThroughTheOutboxReachesItsHandler`: Testcontainers Postgres and RabbitMQ, `pingService.ping()`; Awaitility: `pingHandler.count()` is 1.
  - `LayerRulesTest`: the layer rules of `backend/.../ConventionTests` that apply inside one service (domain depends on no Spring web, persistence or application class; web does not use persistence; application does not use web). Port them, do not invent new ones.
- [ ] **Step 2: Run** `node .githooks/gate.mjs ci messaging` — Expected: template tests FAIL (classes missing).
- [ ] **Step 3: Implement** the files listed. `README.md` says in steps how a module moves in (copy the repository from the template, rename the package `template` to the service name, delete `example/`, copy the module's packages, move its migrations, set `sharewise.messaging.*`, set the image name in the workflow) and links design section 6 for the rest of a move.
- [ ] **Step 4: Run** `node .githooks/gate.mjs ci messaging` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(template): service template with the messaging library`.

### Task 7: RabbitMQ in the stack, message contracts, docs

**Files:**
- Modify: `docker-compose.yml` (service `rabbitmq`), `docker-compose.ci.yml` (its health check), `RUNNING.md`, `docs/devsetup/README.md`, `docs/conventions/01_ARCHITECTURE_AND_NAMING.md` (section 5: services use `sharewise-messaging`, one way), `docs/domain/ShareWise_Domain_Model.drawio` (the new names of the architecture design, section 11)
- Create: `docs/specs/2026-12-20-microservices-tooling/messages.md`

- [ ] **Step 1: Add** `rabbitmq` to `docker-compose.yml`: image `rabbitmq:4.1-management`, ports `5672` and `15672`, a comment like the others (management page `http://localhost:15672`, guest/guest for local only). In `docker-compose.ci.yml` a health check `rabbitmq-diagnostics -q ping`.
- [ ] **Step 2: Run** `docker compose up -d rabbitmq` and open `http://localhost:15672` — Expected: login page; `docker compose ps` shows it healthy. Then `docker compose stop rabbitmq`.
- [ ] **Step 3: Write `messages.md`**: one table per message: type (routing key, e.g. `expense.recorded`), version 1, sender, receivers, fields with types, for commands the reply and the correlation id. Contents: the 19 existing events (fields from the records in `*/api/` and `shared/events/`, minus `messageId` which becomes the header; plus the member list and group name the architecture design section 3 asks for), and CheckExpense, GroupFacts, CheckPayment, ConfirmZeroBalance, ZeroBalanceConfirmed, BalanceNotZero, NotYet, ExpenseRejected, the payment rejection. Mark `SettlementPaymentRecorded` and `AllBalancesSettled` as not sent (architecture design section 2).
- [ ] **Step 4: Add the new names to the domain diagram** (one note or the event boxes, as the `noteMessageId` cell was done) so the diagram has every name `messages.md` uses.
- [ ] **Step 5: Update** `RUNNING.md` (RabbitMQ start, management page, `messaging/` and `service-template/` build commands), `docs/devsetup/README.md` (the new gate group), conventions 01 section 5.
- [ ] **Step 6: Run** the push gate `node .githooks/gate.mjs pre-push < /dev/null` — Expected: all groups green.
- [ ] **Step 7: Commit** in three commits: `chore(infra): RabbitMQ in the local and CI stack`, `docs(specs): message contracts between services`, `docs(shared): conventions and running notes for messaging`.
