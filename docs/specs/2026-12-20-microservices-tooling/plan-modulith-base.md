# The modulith's messaging base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The modulith can receive messages from moved services and send its events to them, built once, so five parallel moves only add one handler or listener each instead of all editing the same backend files (decided 21.12).

**Architecture:** The backend uses the messaging library as one more service named `modulith` (tooling design, section 3): its own `outbox` and `processed_messages` tables and RabbitMQ settings. A received message is claimed once by the library and handed to the modules as the Spring event it was, inside the same transaction, by a subclass of `ModuleEventHandler` in `shared`; the modules' listeners keep their own claims. Sending stays what the move guide says: a listener in the modulith calls `Outbox.event`.

**Tech Stack:** Spring Boot 4.1, Spring Modulith 2.1, `com.github.Ar000sh:sharewise:messaging-v0.1.0` (JitPack), Testcontainers RabbitMQ.

**Spec:** `docs/specs/2026-12-20-microservices-tooling/design.md`, section 3 (the modulith paragraph) and section 6.

**Branch:** `feature/modulith-messaging`

## Global Constraints
- No user-visible change; `consumes` stays empty, so no message flows until a move adds a type.
- Migrations in `shared` (`V002`), never an edit of `V001`.
- Every test context of the backend gets a real RabbitMQ (Testcontainers), like Postgres: the library starts a receiver and a relay in every context.
- Local RabbitMQ: `guest` must work from the host (the modulith and the services connect with the defaults), so the local broker allows `guest` beyond localhost; production has its own user.

## Review Focus
1. A message delivered twice → the module event is published once (the library's claim).
2. A handler whose module listener fails → the event stays in Spring Modulith's registry and is retried; the message is not redelivered (claim committed with the event publication).
3. The backend starting without RabbitMQ (local, someone forgot `docker compose up rabbitmq`) → the app still starts; the receiver retries in the background.

---

### Task 1: The library in the backend, tables, settings, test broker
- [ ] `backend/pom.xml`: the JitPack repository, `com.github.Ar000sh:sharewise:messaging-v0.1.0`, test `testcontainers-rabbitmq`.
- [ ] `db/migration/shared/V002__messaging_outbox_and_processed_messages.sql`: the library's two tables (copy of its `V1`).
- [ ] `application.yml`: `sharewise.messaging.service: modulith`, `consumes: []` with a comment that a move adds its types.
- [ ] `TestcontainersConfiguration`: a `RabbitMQContainer` bean with `@ServiceConnection`.
- [ ] Verify: `./mvnw -q verify` — all backend tests green with the library in every context.

### Task 2: `ModuleEventHandler`
- [ ] Test first, `shared/ModuleEventHandlerTest` (Testcontainers, the whole context): a test handler maps `modulith.test-happened` to a test event; a test listener counts it.
  - `aReceivedMessageReachesTheModuleListenerAsItsEvent`: publish one message on `sharewise.events` with routing key `modulith.test-happened` → the listener sees the event with the message's id as `MessageId`.
  - `aMessageDeliveredTwiceReachesTheListenerOnce`.
- [ ] `shared/ModuleEventHandler<P>` (abstract, implements `MessageHandler`): `type()`, `payloadType()`, `toEvent(P payload, MessageId id)`; `handle` reads the payload and publishes the event with `ApplicationEventPublisher` in the receiver's transaction. Javadoc: why (one claim for the modulith, the modules' claims stay), how a move uses it.
- [ ] Verify: the two tests, then `./mvnw -q verify`.

### Task 3: Local broker, docs
- [ ] `docker/rabbitmq/local.conf` with `loopback_users = none`, mounted by `docker-compose.yml` (local and CI only).
- [ ] Move guide step 7: the modulith side is a `ModuleEventHandler` per received type and a listener with `Outbox.event` per sent event; nothing else in the backend.
- [ ] Verify: the backend started locally against the compose broker connects (log line of the listener container), push gate green.
