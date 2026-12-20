# Review: microservices tooling

Branch `feature/microservices-tooling`. Before: every teammate would have built their own outbox, relay and receiver when moving a module out. Now: one library and one service template exist, are proven against real RabbitMQ and Postgres, and the message contracts are written down. New: `messaging/` (library), `service-template/`, the gate group `messaging`, RabbitMQ in `docker-compose.yml`, `messages.md`. The modulith is unchanged.

## Features and where to start

No user-facing feature: the "features" are what a service does with the library. Library paths are under `messaging/src/main/java/de/hsh/favs/sharewise/messaging/`, template paths under `service-template/src/main/java/de/hsh/favs/sharewise/template/`.

| What a service does | Start at | Test to read |
|---|---|---|
| **Send a message with its data** | `Outbox.event` / `Outbox.command` (needs a running transaction) | `OutboxTest`, `MessagingEndToEndTest`, `OutboxInTheJpaTransactionTest` (template: JPA data and outbox row in one transaction) |
| **Get it to RabbitMQ** | `OutboxRelay.relayOnce` (scheduled in `MessagingAutoConfiguration.RelaySchedule`) | `OutboxRelayTest` |
| **Receive it once** | `Receiver.onMessage` → `ProcessedMessages.claim` → `MessageHandler.handle` | `ReceiverTest` |
| **Retry, then dead letter** | the loop in `Receiver.onMessage`; queues in `Topology.declarables` | `ReceiverTest`, `RejectedWithoutRetryTest`, `TopologyTest` |
| **Start a new service** | `service-template/README.md` → `application/PingService`, `application/PingHandler` | `PingRoundTripTest`, `LayerRulesTest` |
| **Agree on messages** | `docs/specs/2026-12-20-microservices-tooling/messages.md` | – |

```mermaid
sequenceDiagram
  participant S as sending service
  participant O as outbox table
  participant R as RabbitMQ
  participant H as receiving service
  S->>O: data + Outbox.event, one transaction
  O->>R: OutboxRelay sends, marks sent after confirm
  R->>H: Receiver: claim message-id + handler, one transaction
  H-->>R: ack after commit (a redelivery finds the claim and is skipped)
  R-->>R: handler fails 1 + 3 times: to <queue>.dlq
```

## Know these before you read

- **The modulith is not touched.** RabbitMQ enters it only where a module has moved out (design section 6, parallel strangler).
- **Retry is a loop in `Receiver`, not a retry library.** The pauses 1 s, 5 s and 30 s are not a multiplier series, and the loop fits on one slide.
- **The relay orders by a `position` sequence, not `occurred_at`.** Two rows from one transaction can share a timestamp.
- **Handlers are looked up by type and version.** A version no handler reads goes to the dead letters at once (`MessageHandler.version`, default 1).
- **The library is public through JitPack** (`jitpack.yml`), so nobody needs a token to pull it.
- Full reasons: `docs/specs/2026-12-20-microservices-tooling/design.md`; the target: `docs/specs/2026-12-06-microservices-architecture/design.md`.

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D origin/main...HEAD -- docs/specs/2026-12-20-microservices-tooling   # design, plan, messages: a good first read
$D origin/main...HEAD -- messaging/src/main                           # the library
$D origin/main...HEAD -- .githooks .github docker-compose.yml          # gate, CI, broker
node .githooks/gate.mjs ci messaging   # library tests and template build, Docker must run
```

## Open

- JitPack is unproven until the tag `messaging-v0.1.0` exists on `main`; read its build log before anyone copies the template.
- Hosting (where the services and RabbitMQ run in production) must be decided before the first move reaches production.
- Deferred review notes for design section 8: unroutable messages are marked sent, retry pauses (36 s) exceed the saga deadline (30 s), the relay can block under a broker alarm.
- The new message names in `messages.md` are proposals for the team.
