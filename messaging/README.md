# sharewise-messaging

The one way a ShareWise service sends and receives messages over RabbitMQ. Design: `docs/specs/2026-12-20-microservices-tooling/design.md` (section 3); the target architecture: `docs/specs/2026-12-06-microservices-architecture/design.md`.

## What it does

| Part | In one line |
|---|---|
| `Outbox` | `event(type, version, payload)` and `command(toService, type, version, payload, correlationId)` write a row in the caller's transaction and fail without one (transactional outbox) |
| `OutboxRelay` | every second sends unsent rows in the order they were added, marks a row sent only after the broker confirmed it |
| Receiver | per message, in one transaction: claim the id in `processed_messages`, run the `MessageHandler` of its type; a redelivery is skipped |
| Retry and dead letter | a failing handler runs again after 1 s, 5 s and 30 s, then the message goes to `<queue>.dlq`; an unreadable message goes there at once |
| Topology | exchanges `sharewise.events` (topic), `sharewise.commands` (direct), `sharewise.dead-letter`; queues `<service>.events`, `<service>.commands` and their `.dlq` |

Every message carries the headers `message-id`, `message-type`, `message-version`, `occurred-at` and, for commands and replies, `correlation-id`. The body is JSON.

## Use it in a service

The service template (`service-template/`) has all of this done already. By hand:

1. Add the JitPack repository and the dependency to the service's `pom.xml`:
   ```xml
   <repositories>
     <repository><id>jitpack.io</id><url>https://jitpack.io</url></repository>
   </repositories>

   <dependency>
     <groupId>com.github.Ar000sh.sharewise</groupId>
     <artifactId>sharewise-messaging</artifactId>
     <version>messaging-v0.1.0</version>
   </dependency>
   ```
2. Copy `src/main/resources/db/messaging/V1__outbox_and_processed_messages.sql` into the service's Flyway folder.
3. Configure:
   ```yaml
   sharewise:
     messaging:
       service: expense          # names the queues and is the routing key of commands to it
       consumes:                 # the event types this service receives
         - group.member-joined
   ```
   Optional: `relay-interval` (1s), `retry-pauses` (1s, 5s, 30s), `relay-enabled` and `receiver-enabled` (true).
4. Send in the same transaction as the data: `outbox.event("expense.recorded", 1, payload)`.
5. Receive with a bean that implements `MessageHandler` (`type()` and `handle(IncomingMessage)`); `message.payload(MyRecord.class)` reads the body.

## Build and test

`./mvnw verify` here (Docker must run: the tests use real PostgreSQL and RabbitMQ). The push gate and CI run it as the group `messaging`.

## Release

A release is a tag `messaging-v<version>` on `main`; JitPack builds it on the first request (`jitpack.yml` at the repository root). A change that breaks a receiver is a new major version (architecture design, section 6).
