# ShareWise service template

An empty Spring Boot service that a module of the modulith is copied into. It already has what every service needs, done one way: the package layout of the modulith, token checking against Keycloak, Flyway on its own database, the messaging library (`messaging/` in the sharewise repository) with an example of sending and receiving, the layer rules as tests, a Dockerfile and a pipeline.

The whole move of a module (the modulith side, compose, gateway, e2e): `docs/specs/2026-12-20-microservices-tooling/design.md`, section 6.

## What is in it

| Part | Where |
|---|---|
| Layers `api`, `domain`, `application`, `persistence`, `web` | `src/main/java/de/hsh/favs/sharewise/template/` |
| Token check (resource server, caller = token subject) | `SecurityConfig.java` |
| Library tables (outbox, processed_messages) | `src/main/resources/db/migration/V1__outbox_and_processed_messages.sql` |
| Proof that JPA data and the outbox row share one transaction (the service saves with JPA, the library writes with JDBC) | `src/test/.../OutboxInTheJpaTransactionTest.java` |
| Example: send and receive one message | `application/PingService.java`, `application/PingHandler.java`, `PingRoundTripTest.java` |
| Layer rules (from the modulith's ConventionTests) | `src/test/.../LayerRulesTest.java` |
| Image and pipeline | `Dockerfile`, `.github/workflows/ci.yml` |

## Move a module in

1. Create the service's repository and copy this folder's contents to its root (including `.mvn/` and `.github/`).
2. Rename: in `pom.xml` the `artifactId` and `name` (`sharewise-expense`); the package `template` to the service (`de.hsh.favs.sharewise.expense`) and `TemplateApplication` to `ExpenseApplication`; in `application.yml` the application name, `server.port` (the service's, `docs/moving/README.md`), the database and user (`sharewise_expense`) and `sharewise.messaging.service` (`expense`); in the `Dockerfile` the repository in the `LABEL` and the `EXPOSE` port. The five service repositories of the team were made this way already (`docs/specs/2026-12-20-service-repositories/design.md`).
3. Delete the example: `PingService`, `PingHandler`, `PingRoundTripTest`, and `template.pinged` under `consumes`.
4. Copy the module's packages from the modulith into the layers, and its migrations into `db/migration` after `V1` (keep their numbers).
5. List the event types the service receives under `sharewise.messaging.consumes`; send through `Outbox`, receive with `MessageHandler` beans (`messaging/README.md`).
6. `./mvnw verify` (Docker must run). On `main` the pipeline pushes the image to `ghcr.io/<owner>/<repository>`.

## Run it alone

Start the broker, the database and Keycloak from the sharewise repository (`docker compose up -d rabbitmq db keycloak`), create the service's database and user, then `./mvnw spring-boot:run`. The RabbitMQ management page is at http://localhost:15672.
