# Moving a module out of the modulith

The guide for each team member who moves one module into its service. Read it once before you start, keep it open while you work. The why behind it: `docs/specs/2026-12-06-microservices-architecture/design.md` (the target), `docs/specs/2026-12-20-microservices-tooling/design.md` (the way there), `docs/specs/2026-12-20-microservices-deployment/design.md` (production).

## Who moves what

| Service | Repository | Port | Module in the modulith |
|---|---|---|---|
| account | `Ar000sh/sharewise-account` | 8081 | moved on 23.12 |
| group | `Ar000sh/sharewise-group` | 8082 | `backend/.../group` |
| expense | `Ar000sh/sharewise-expense` | 8083 | `backend/.../expense` |
| settlement | `Ar000sh/sharewise-settlement` | 8084 | moved on 27.12 (a shell with one handler) |
| notification | `Ar000sh/sharewise-notification` | 8085 | moved on 22.12 |

**Left for whoever moves group** (design `docs/specs/2026-12-27-move-settlement/design.md`): settlement asks `group.check-payment` and the modulith's group answers it (`CheckPaymentHandler`); `GroupCommandsConfig` binds the routing key `group` to `modulith.commands`. Both go with the group module, and `sharewise-group` answers instead. Deleting the bean does not remove the binding in RabbitMQ: `reset.sh` deletes the modulith's queues during group's move; a binding left behind would deliver every command twice. The settlement shell (`MemberBalanceStatusChangedHandler`) and the transitional `settlement.member-balance-status-changed` go too, once group asks the ledger before a leave.

Everybody moves at the same time. After every merge, in any repository, the whole app must still work (the e2e run here checks it).

## Set up once

```sh
# the two repositories side by side: the service's CLAUDE.md reads the rules from ../sharewise
git clone https://github.com/Ar000sh/sharewise.git
git clone https://github.com/Ar000sh/sharewise-<service>.git
cd sharewise-<service> && git config core.hooksPath .githooks     # the commit and push gates
cd ../sharewise && docker compose up -d db keycloak rabbitmq       # Postgres (with sharewise_<service>), Keycloak, RabbitMQ
```
On a Postgres volume from before 20.12 the service databases are missing: `RUNNING.md`, "Service databases". Docker Desktop must run for every test.

**To run the whole app locally** (`RUNNING.md`): copy `frontend/.env.example` to `frontend/.env.local` again after every move, because each move adds a new `<SERVICE>_URL`, and start every service that has already moved, today `sharewise-account` and `sharewise-notification`. Without `sharewise-account`, sign-in profile loading and name lookup fail; without `sharewise-notification`, the inbox says "Entries could not be loaded".

## The move, step by step

1. **Build against the agreed messages.** `docs/specs/2026-12-20-microservices-tooling/messages.md` is the contract of every message between the services (agreed 21.12). Need a change? Open a pull request here and get a yes from the people on the other side first.
2. **Copy the module in.** Copy the module's packages (`api`, `domain`, `application`, `persistence`, `web`) into your repository under `de.hsh.favs.sharewise.<service>`, its migrations into `src/main/resources/db/migration` after `V1` (keep their numbers), its tests into `src/test`. Copy what you use from `shared` (`Money`, the ids) into your service; there is no shared code but the messaging library. Two traps: the modulith's `ProblemExceptionHandler` lies in `shared/web`, so a copied controller answers errors without a `code` until you bring it along (`ProblemAdvice` in `sharewise-notification`), and every copied file needs the new package, also in the strings of `LayerRulesTest`.
3. **Replace what crossed the module border** (architecture design, sections 3 to 5):
   - a call to another module's `api` port → a command and its reply, a read copy fed by events, or data the page asks the other service for through the gateway;
   - `ApplicationEventPublisher` for an event other services need → `outbox.event(type, 1, payload)` in the same transaction as the data;
   - an `@ApplicationModuleListener` for another module's event → a `MessageHandler` in `application` for that type (one per type and version), and the type under `sharewise.messaging.consumes`;
   - the event record's `messageId` → the header `message-id`; the library claims it for you, do not claim twice.
4. **Your HTTP interface.** It stays in `docs/api/openapi.yaml` in `sharewise`, the gateway's contract for all services (decided 21.12): a change to your paths (e.g. 202 instead of 201) is a pull request there, contract first, in its own commit (`/contract-change`), before your service implements it.
5. **Delete the template's example** (`PingService`, `PingHandler`, `PingRoundTripTest`, `template.pinged`) once your own code sends and receives.
6. **Green in your repository:** `./mvnw verify`, then a pull request; `main` takes no direct push.
7. **The modulith side, in `sharewise`, one pull request:**
   - **your module leaves a shell** (conventions 01, section 5): delete everything of it in `backend/` except the event records and value types in its `api` that modules still in the modulith listen to, **and its migrations**;
   - **keep your module's migration files in the modulith** (`backend/src/main/resources/db/migration/<module>/` and its line in `application.yml`) until the modulith itself is gone. Production's database has already run them, and Flyway refuses to start when a file it ran is missing ("Detected applied migration not resolved locally"); the reset does not help, because it comes after the deploy. Tried with expense's files; account, group and settlement are expected to fail the same way. Notification's could go only because its numbers (`V5xx`) were the highest. The unused tables do no harm;
   - in the shell's `application`: one `ModuleEventHandler` subclass per message type the modulith now receives from your service (`ExpenseRecordedHandler` for `expense.recorded`, ...), and the type under `sharewise.messaging.consumes` in `backend/src/main/resources/application.yml`; it hands the message to the listening modules as the event they know, so they do not change;
   - where your module listened to events of modules still in the modulith: a listener in that module that calls `Outbox.event` with the message of `messages.md`: the `<Module>OutboxListener` (conventions 01, section 5). Those of group, expense and settlement exist since the move of notification; add your missing types there. They read the group's name through `GroupDirectory`, so **whoever moves group** gives those of expense and settlement the name from the read copy;
   - the base is there already (`shared/ModuleEventHandler`, the library, the tables, the module rules): add nothing else to the backend; adjust the event and listener counts in `ConventionTests`;
   - your image tag in `deploy/services/services.env`; your compose entry in `deploy/services/compose.yml` (copy the commented `expense` block there; your service runs on the services VM) and in `docker-compose.ci.yml` (its header says what it needs); `<SERVICE>_URL` for the frontend in `deploy/app/compose.yml` (`http://10.20.1.6:<port>`) and in `docker-compose.ci.yml`; your paths in `SERVICE_ROUTES` (`frontend/src/lib/backend.ts`) with a test;
   - the e2e run must stay green: it runs the modulith with every service moved so far.
8. **After the merge and its deploy: reset production's app data.** Actions → `production-reset` → Run workflow on `main`, type `reset`. Your new database is empty and your read copies know no groups yet; everyone starts over, logins stay (RUNNING.md, Production). The ShareWise accounts are deleted too: **everybody signs in once before they can be invited again**, until then an invitation answers "No account found".

## Rules that are easy to break

- **Send only inside a transaction.** `Outbox.event` refuses to run without one; that is on purpose (data and message are saved together or not at all).
- **No `consumes` entry without a handler.** A received type nobody handles goes to the dead-letter queue.
- **Never read another service's database.** Your user cannot even connect to it. What you need from another service comes as a message or through the page.
- **Messages arrive at least once and maybe late.** Handlers are run once per message id by the library; a read copy keeps the time of the last change and ignores an older one.
- **Only compatible changes to a message:** add fields, never rename or remove one; a breaking change is version 2 and the old version keeps being sent until every receiver has moved.
- **Your port is fixed** (table above), everywhere: locally, in CI, in production.
- **The rules of `sharewise` apply in your repository too:** the conventions (`docs/conventions/`), branches and pull requests with merge commits, never `--no-verify`. Your `CLAUDE.md` points there.

## Open requests between the services

What one service needs from another. **If your service is named here, do its item or answer it before your next pull request**, and delete the line in the pull request that settles it.

**expense** (from group, 01.01), before expense goes live:
- **Nobody answers `group.check-expense` in the modulith yet.** Your pull request here needs a `CheckExpenseHandler` in the modulith's group module that replies `expense.group-facts`, and `group.created` in its `GroupOutboxListener`. Otherwise every expense ends in `CHECK_TIMED_OUT`. `CheckExpenseHandler` in `sharewise-group` can serve as the model; settlement's branch `feature/move-settlement` already adds the `GroupCommandsConfig` you need, so share it.

**settlement** (from group, 01.01; the reasons: `docs/specs/2027-01-01-move-group/design.md`, section 7):
- Now: the transitional `settlement.member-balance-status-changed` has group's yes, with one correction in `messages.md`: group receives it "until the saga ships", not "while group is in the modulith".
- Now: deleting `GroupCommandsConfig` does not remove its binding in RabbitMQ, as your design says. group's move takes care of it (`reset.sh`); nothing to do but correct the sentence.
- Before group's stage 2: a handler for `settlement.confirm-zero-balance`. Check under the ledger lock. Answer `group.zero-balance-confirmed` or `group.balance-not-zero` only when every listed reference is booked; otherwise answer `group.not-yet` at once, with all missing references and open payments. Never wait inside the handler: the library has one thread for both queues, so it would block the booking it waits for.
- Before group's stage 2: remember every processed booking reference. A correction of only the title or the date writes no ledger entry, so `isBooked` stays false and leaving or archiving would be refused for ever.
- Together with group's stage 2: stop sending `settlement.member-balance-status-changed`.

## When something goes wrong

- **A message ends in the dead-letter queue:** open the RabbitMQ management page (locally http://localhost:15672, guest/guest), look at `<service>.events.dlq` and the message's headers; fix the handler, then move the message back to its queue there.
- **"not a member" after a move:** the read copy is empty; the reset after the move fixes it.
- **The e2e run here fails after your release pull request:** look at which journey failed and whose service serves it; fix it with that person.
