# Running ShareWise

Sign up, create a group, invite friends, record an expense (split equally, by exact amounts or by percentages), see who owes what, settle up (report a payment,
the creditor confirms or rejects it, or forgives a debt). Accounts and passwords
belong to Keycloak (the identity provider); ShareWise never sees a password. The Next.js server keeps the tokens in an
httpOnly cookie.

## Prerequisites
- Java 21 (Maven is bundled as `./mvnw`)
- Node.js 22+ and npm
- Docker Desktop **running** (database, Keycloak, backend tests)
- The GitHub CLI `gh`, logged in with `gh auth login` (pull requests; `main` accepts no direct pushes)
- Once per clone, before the first commit: `git config core.hooksPath .githooks` (commit and push gates; see
  `docs/devsetup/README.md`)

## Start everything

```sh
# 1. Database (Postgres 17 on :5432), Keycloak (on :8180) and RabbitMQ (on :5672, page on :15672)
docker compose up -d db keycloak rabbitmq
#    Keycloak needs a moment. Wait until this URL answers with JSON:
#    http://localhost:8180/realms/sharewise/.well-known/openid-configuration

# 2. Backend on :8080 (~30 s)
cd backend
./mvnw spring-boot:run

# 3. The services moved out of the modulith, each in its own repository next to this one (one terminal each)
cd ../sharewise-account         # :8081, accounts and display names
./mvnw spring-boot:run
cd ../sharewise-group           # :8082, groups, memberships and invitations
./mvnw spring-boot:run
cd ../sharewise-expense         # :8083, expenses, splits and revisions
./mvnw spring-boot:run
cd ../sharewise-settlement      # :8084, balances, the settlement plan and settlement payments
./mvnw spring-boot:run
cd ../sharewise-notification    # :8085, the inbox; without it the inbox says "Entries could not be loaded"
./mvnw spring-boot:run

# 4. Frontend on :3000 (another terminal)
cd frontend
npm install
cp .env.example .env.local      # the defaults match the compose file; again after a service has moved (new *_URL)
npm run dev
```

Open http://localhost:3000. You land on the sign-in page; **Create an account** opens Keycloak's registration page.
If port 5432 is taken by another local Postgres, stop that one first (the compose file maps the fixed port).

### What the three Keycloak variables in `frontend/.env.example` are
- `KEYCLOAK_ISSUER` the realm URL (`http://localhost:8180/realms/sharewise`). The browser, the Next.js server and the
  backend (`application.yml`) must all see the same value.
- `KEYCLOAK_CLIENT_ID` the public client of the frontend (`sharewise-web`, code flow with PKCE).
- `APP_URL` the public address of the frontend (`http://localhost:3000`); redirects after sign-in and sign-out are built
  from it, and the realm file must list it as a redirect URI.

### Signing up and in
- Sign-up happens on Keycloak's own registration page: username, first name, last name, email and password (at least
  8 characters). The username is 3 to 30 lowercase letters, digits, dots, underscores or hyphens (no `@`); it is what
  other people type to invite you, together with your email. You can sign in with the username or the email. There is
  no email verification locally.
- The ShareWise account is created on the first authenticated request after sign-in (display name and username from
  the token, see the design doc `docs/specs/2026-10-30-keycloak-auth/design.md`). A person who signed up at Keycloak but
  never opened ShareWise has no account yet and cannot be invited.
- **After the username change (migration V106 and the changed realm) delete the old local data once:** `docker compose
  down -v`. The realm is imported again and the database starts empty; there is no backfill.
- **Sign out** ends the Keycloak session too and shows a Keycloak confirmation page ("Logout"); confirm it to come
  back.
- Admin console: http://localhost:8180 with `admin` / `admin`. These credentials are in `docker-compose.yml` and are
  for local development only.

### Changing or wiping Keycloak
- Keycloak keeps its data (users and realm) in the named volume `sharewise-keycloak`. Users survive a restart and
  `docker compose down`.
- The realm file `docker/keycloak/sharewise-realm.json` is imported only while that volume has no realm. After you
  change the file, run `docker compose down -v` and start again; recreating the container is not enough.
- `down -v` wipes Keycloak and Postgres **together**, on purpose. If only Keycloak were wiped, a user who signs up
  again with an email that still exists in ShareWise would get a new Keycloak id, and the backend would answer 401.
- Running this branch's backend once applies migration V105, which deletes all local data (accounts, groups,
  expenses) and drops the password columns. Afterwards the backend of `main` no longer starts on that database;
  `docker compose down -v` restores it.
- The e2e tests register a fresh user per run, so test users accumulate in the local realm. `docker compose down -v`
  clears them.

### Try the Mallorca example (needs one browser profile per person)
Use a normal window for Alice and private/incognito windows (or other browsers) for Bob and Carol, because the session
cookie is per browser.
1. **Bob / Carol:** sign up first (choose a username). Only people with an account can be invited.
2. **Alice:** sign up, create the group "Mallorca 2027", open the Members tab, type Bob's username (or Carol's email)
   into **Username or email** and press **Invite**. "No account found" means that person has not signed in yet.
   Only an admin sees this form (the creator is the first admin); pick **Joins as** Admin to invite someone as an
   admin. Later, an admin can press **Make admin** next to a member; that member's inbox shows "… made you an admin".
3. **Bob / Carol:** reload, open **Inbox** in the top bar, read "Alice … invited you to Mallorca 2027" and press **Accept**
   (or **Decline**). Alice's inbox shows "… joined Mallorca 2027" a moment later (it arrives through an event).
4. **Alice:** **Add expense** (top of the group page; on a phone the button at the bottom), "Hotel", 900 €, paid by
   Alice, **Select everyone**, **Save expense**. **Bob:** the same with "Dinner", 180 €, paid by Bob. After saving, the
   group page says "Updating…" for a moment and then shows your own balance ("You are owed +540,00 €").
5. Balances tab: Alice +540,00 €, Bob -180,00 €, Carol -360,00 €. They arrive through an event, so they can lag the
   expense by a moment.
5. **Carol:** Settle up tab, "You owe" shows "Pay Alice Tester 360,00 €"; **Report a payment** opens a dialog,
   **Report payment**. The row now says "360,00 € awaiting confirmation"; no balance has changed yet.
6. **Alice:** **Inbox** in the top bar shows a count and lists "Carol Tester marked 360,00 € as paid to you"; the same
   payment is first on her Settle up tab under "Needs your answer". **Confirm** in either place (or **Reject** with a
   reason); it disappears from both. Carol's inbox then reads "Alice Tester confirmed your payment in Mallorca 2027".
   After a moment the plan shows only "Bob Tester pays you 180,00 €" and the Balances tab Alice +180,00 €, Bob
   -180,00 €, Carol 0,00 €. The payment history at the bottom of Settle up lists Carol's payment as confirmed.
7. **Alice:** **Waive debt** on Bob's row opens a dialog about Bob; give a reason and **Waive debt**. Bob's debt is
   forgiven at once, no confirmation needed, and the plan says "Everybody is settled."
8. **Leaving and removal** (balances must be 0, R11): **Carol** opens the Members tab and presses **Leave group**; the
   group disappears from her list, and the expense list shows her as "Carol Tester (left)". **Alice** can press
   **Remove** next to a member instead; the removed person's inbox says "… removed you from Mallorca 2027". With a
   balance the dialog says "The balance must be 0 first"; the last admin is told to make another member an admin first.
9. **Locking and archiving** (L1 to L6): **Alice** presses **Lock expenses** under the group header and confirms.
   Everybody sees "Expenses locked" and no **Add expense** any more; settling up still works, and the others' inbox
   says "Alice … locked the expenses of Mallorca 2027". **Unlock expenses** undoes it. When all balances are 0, Alice
   presses **Archive group** (there is no automatic archive). An archived group is read-only.
10. **Correcting and removing an expense** (R6 to R8, R10; do it while the group is open, before step 8): on the
    Expenses tab the recorder, the payer or an admin sees **Correct** and **Remove** on an expense. **Correct** opens
    the form with the old values; change the amount, give a reason and **Save correction**. The row gets a "Corrected"
    badge, **History** shows the old version, and the balances move by the difference only. **Remove** asks first; the
    row stays struck through with "no longer counts". The others' inbox says "… corrected (removed) an expense in
    Mallorca 2027". An expense of somebody who has left can no longer change.

## Tests

```sh
cd backend  && ./mvnw verify                                             # needs Docker (Postgres and Keycloak containers)
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
npx @redocly/cli lint docs/api/openapi.yaml                              # the API contract
cd messaging        && ./mvnw install                                   # the messaging library, needs Docker
cd service-template && ./mvnw verify -Dsharewise-messaging.version=0.1.0-SNAPSHOT   # after the line above
```

`ModularityTests` fails the build if a module reaches into another module's internals.
The business rules are tested in the services; the scenario across all of them is the end-to-end test below. The Keycloak test container takes about 75 s to start, once per
test run.

### Messaging (the library and the service template)
`messaging/` is the library every service uses to send and receive over RabbitMQ (outbox, relay, receiver with claim,
dead letter); `service-template/` is the empty service a module is copied into. Both test against their own Postgres
and RabbitMQ containers; the push gate and CI run them as the group `messaging`. How a service uses the library:
`messaging/README.md`; how a module moves in: `service-template/README.md`.

To look at the broker locally: `docker compose up -d rabbitmq`, then the management page http://localhost:15672
(guest/guest, local only). Queues, their dead-letter queues (`<queue>.dlq`) and requeueing by hand are there.

**After group's move, once per local RabbitMQ:** the old bindings of the modulith's queues outlive the move. Stop the
modulith, then delete its queues; it declares them again at its start:
```sh
docker compose exec rabbitmq rabbitmqctl delete_queue modulith.commands
docker compose exec rabbitmq rabbitmqctl delete_queue modulith.events
```

### End-to-end test in a real browser (Playwright)
Three people register on Keycloak's registration page in three browsers, share a group, check the balances and settle
up (Carol reports a payment, Alice confirms it in her inbox, the plan shrinks to Bob's debt); a second test covers a
wrong password, sign-out and the redirect to sign-in.
```sh
docker compose up -d db keycloak rabbitmq       # the realm allows http://localhost:3100, the port of the e2e frontend
(cd backend && ./mvnw spring-boot:run)          # leave running
(cd ../sharewise-account && ./mvnw spring-boot:run)        # leave running, another terminal
(cd ../sharewise-group && ./mvnw spring-boot:run)          # leave running, another terminal
(cd ../sharewise-expense && ./mvnw spring-boot:run)        # leave running, another terminal
(cd ../sharewise-settlement && ./mvnw spring-boot:run)     # leave running, another terminal
(cd ../sharewise-notification && ./mvnw spring-boot:run)   # leave running, another terminal
cd frontend
npx playwright install chromium                 # once
npm run e2e                                     # starts the frontend itself on :3100
```
Every run registers fresh users (unique emails), so it can be repeated against the same database.

## Images and the CI pipeline

Every pull request and every push to `main` runs `.github/workflows/ci.yml`:

```
backend, frontend, repo (checks) -> image-backend + image-frontend (parallel) -> e2e on the images -> ci-passed (pull requests only)
                                                                                                    publish -> infra -> deploy (main only, see Production)
```

No image is built before the checks are green; the two images are then built at the same time, one job per image. The check jobs run `node .githooks/gate.mjs ci <backend|frontend|messaging|repo>`, the same checks as the push gate (messaging feeds only `ci-passed`, no image uses it yet), so
the list exists once. `ci-passed` is the check that the repository ruleset `main` (Settings → Rules → Rulesets) requires before a pull request may merge. A `main` build pushes
`ghcr.io/ar000sh/sharewise-backend` and `ghcr.io/ar000sh/sharewise-frontend` with the commit SHA and `latest` as tags;
the images are the ones the e2e job tested, not a rebuild. A failed e2e run keeps its traces, screenshots and container
logs as the build artifact `e2e-failure`.

Build and run the images yourself (the settings come from environment variables, the images hold none):
```sh
docker build -t sharewise-backend backend
docker build -t sharewise-frontend frontend
docker compose up -d db keycloak rabbitmq
docker run --rm -d --network host sharewise-backend              # :8080, defaults of application.yml
. deploy/services/services.env
docker run --rm -d --network host ghcr.io/ar000sh/sharewise-account:$ACCOUNT_TAG             # :8081
docker run --rm -d --network host ghcr.io/ar000sh/sharewise-group:$GROUP_TAG                 # :8082
docker run --rm -d --network host ghcr.io/ar000sh/sharewise-expense:$EXPENSE_TAG             # :8083
docker run --rm -d --network host ghcr.io/ar000sh/sharewise-settlement:$SETTLEMENT_TAG       # :8084
docker run --rm -d --network host ghcr.io/ar000sh/sharewise-notification:$NOTIFICATION_TAG   # :8085
docker run --rm -d --network host -e PORT=3100 -e APP_URL=http://localhost:3100 -e BACKEND_URL=http://localhost:8080 \
  -e ACCOUNT_URL=http://localhost:8081 -e GROUP_URL=http://localhost:8082 -e EXPENSE_URL=http://localhost:8083 -e SETTLEMENT_URL=http://localhost:8084 -e NOTIFICATION_URL=http://localhost:8085 \
  -e KEYCLOAK_ISSUER=http://localhost:8180/realms/sharewise -e KEYCLOAK_CLIENT_ID=sharewise-web sharewise-frontend
```
`--network host` makes `localhost` mean the same to browser, frontend and backend (the Keycloak issuer URL must be the
same for all three). On Docker Desktop switch it on first (Settings, Resources, Network, "Enable host networking");
otherwise the ports are not reachable from your machine. The CI runner is Linux and needs no setting. The same stack
as in CI: `BACKEND_IMAGE=sharewise-backend FRONTEND_IMAGE=sharewise-frontend docker compose
--env-file deploy/services/services.env -f docker-compose.yml -f docker-compose.ci.yml up -d`, then `cd frontend && E2E_BASE_URL=http://localhost:3100 npm run e2e` (tests that URL
instead of starting its own dev server).

Pull requests: `gh pr create`, wait for the checks (`gh pr checks`), merge with a merge commit (GitHub or
`gh pr merge --merge`).

## Production

ShareWise runs at **https://sharewisefavs.duckdns.org** on three AWS VMs in Stockholm (`eu-north-1`), for demos only
(design: `docs/specs/2026-11-29-production-deploy/design.md`). The name is a free DuckDNS entry, set by hand at
duckdns.org to the Elastic IP `56.228.147.69`; that IP never changes, so no DuckDNS updater may run anywhere (it would
overwrite the entry with a home IP). `nslookup sharewisefavs.duckdns.org` must answer `56.228.147.69`.

| VM | Runs | Reachable from the internet |
|---|---|---|
| `sharewise-app` (t3.small, 10.20.1.4) | Caddy (HTTPS), frontend (the gateway), backend (the modulith), Keycloak, RabbitMQ | ports 80 and 443 only; `/realms/master` and `/admin` answer 404; RabbitMQ (5672) only from the services VM |
| `sharewise-services` (t3.small, 10.20.1.6) | every service moved out of the modulith, the one-shot `db-init` | nothing; the services' ports (8081 to 8085) only from the app VM |
| `sharewise-data` (t3.micro) | Postgres with `sharewise`, `keycloak` and one database per service (`sharewise_<service>`) | nothing |

**Services** (design `docs/specs/2026-12-20-microservices-deployment/design.md`). The AWS Free Plan launches only
free-tier-eligible instance types (t3.micro, t3.small, c7i-flex.large, m7i-flex.large, and the t4g ones): check before
changing a VM type. `deploy/services/services.env` names the
image tag of every service moved out of the modulith; a release is a pull request that changes its line, and its e2e
run starts exactly those images. `db-init` creates each service's database and user on the data VM on every deploy and
sets their passwords from `/opt/sharewise/.env` (Terraform made them). How a module moves: `docs/moving/README.md`.

**After a module moved: `production-reset`.** Actions → production-reset → Run workflow on `main`, confirm with
`reset`. It empties the modulith's and every service's database (all groups, expenses, payments, inbox entries),
restarts the app containers so the tables are made again, deletes the modulith's queues in RabbitMQ (their old
bindings would otherwise outlive a move), and keeps `keycloak` (every login) and the certificate.

**How a change gets there.** Every merge into `main`: the pipeline publishes the images, `infra` runs
`terraform apply` (`infra/`; usually "no changes"), `deploy` sends `deploy/deploy.sh <role> <sha>` to the data VM,
then the app VM, through SSM Run Command (no SSH, no port 22) and waits until `/login` answers. Branches and pull
requests never deploy, and the AWS role accepts only `main` of this repository. One rollout runs at a time; the newest
commit wins. `ci-passed` does not wait for the deploy: look at the `deploy` job of the `main` run.

**Money.** The account runs on the AWS Free Plan credit ($157 on 20.12.26, about $56 a month for the three VMs, so until
about mid-March 2027). Production stays up during the move (design 2026-12-20). Check what is left:
`aws freetier get-account-plan-state --region us-east-1`. When the credit or the plan ends (29.05.2027 at the
latest), AWS closes the account and the app is gone (design F11). A budget alert at $20 and $40 a month is set by hand
in the AWS console (it needs the owner's e-mail address).

**Working with it** (after `aws login`, region `eu-north-1`):
```sh
# Logs of one container (app VM; the data VM is tag sharewise-data, container sharewise-postgres-1)
id=$(aws ec2 describe-instances --filters Name=tag:Name,Values=sharewise-app Name=instance-state-name,Values=running \
  --query "Reservations[0].Instances[0].InstanceId" --output text)
cmd=$(aws ssm send-command --instance-ids "$id" --document-name AWS-RunShellScript \
  --parameters '{"commands":["docker logs --tail 50 sharewise-backend-1 2>&1"]}' --query Command.CommandId --output text)
aws ssm get-command-invocation --command-id "$cmd" --instance-id "$id" --query StandardOutputContent --output text

# RabbitMQ's management page (queues, dead letters, requeue): forward it to http://localhost:15672, user sharewise,
# password RABBITMQ_PASSWORD from /opt/sharewise/.env on the app VM (the forward reaches the container's IP)
#   aws ssm start-session --target "$id" --document-name AWS-StartPortForwardingSessionToRemoteHost \
#     --parameters '{"host":["<rabbitmq container IP>"],"portNumber":["15672"],"localPortNumber":["15672"]}'

# Deploy by hand: compose files of one commit, images of another (optional third argument, e.g. a rollback)
#   commands: curl -fsSL -o /tmp/deploy.sh https://raw.githubusercontent.com/Ar000sh/sharewise/<sha>/deploy/deploy.sh && bash /tmp/deploy.sh app <sha> [image-sha]
```

**Keycloak in production.** The admin console is not reachable on purpose. A change (switch registration off, delete
a user) goes through SSM with `kcadm.sh` inside the `sharewise-keycloak-1` container; the admin password is in
`/opt/sharewise/.env` on the app VM. The realm file is imported only on the very first start: a later edit of
`docker/keycloak/sharewise-realm.json` reaches production only by hand (design F8).

**Setting it up from scratch** (once; already done for the current account): `aws login`, `bash infra/bootstrap.sh`
(state bucket, the fixed IP, the IAM roles), point a DNS name at the printed IP, put the printed values and that name
(`PUBLIC_HOST`) into the GitHub repository variables (`gh variable set`), the name into the realm file and into
`infra/variables.tf` (`public_host`), then
`terraform -chdir=infra init -backend-config=bucket=<TFSTATE_BUCKET>` and `terraform -chdir=infra apply`. Terraform
cannot replace the data VM (`prevent_destroy`); a plan that tries fails.

## Frontend without a backend
The Prism mock serves the examples of the contract, which has no sign-in endpoints any more, so the sign-in redirect to
Keycloak still needs a running Keycloak. The mock is only useful for looking at pages with a fixed answer:
```sh
sh docs/api/mock.sh                                   # Prism serves the examples of docs/api/openapi.yaml on :4010
BACKEND_URL=http://localhost:4010 npm run dev         # in frontend/
```

## Service databases
Each service has its own database and user, `sharewise_<service>` with the same word as local password
(`docker/postgres/create-service-databases.sh`). Postgres makes them on a fresh volume. On a volume from before
20.12.26 run once:
```sh
MSYS_NO_PATHCONV=1 docker compose exec db sh /docker-entrypoint-initdb.d/create-service-databases.sh   # Git Bash
docker compose exec db sh /docker-entrypoint-initdb.d/create-service-databases.sh                     # elsewhere
```
It creates only what is missing. How a module moves into its service: `docs/moving/README.md`.

## Reset the database
`docker compose down -v` deletes the volumes of Postgres and Keycloak (all accounts and users). Flyway recreates the
schema on the next backend start and Keycloak imports the realm file again. Plain `docker compose down` keeps both
volumes.

## Where things are
- `docs/api/openapi.yaml` the API contract (change it first, then code)
- `docs/specs/2026-10-24-sharewise-modulith-ex4/design.md` design decisions, `plan.md` in the same folder the plan
- `docs/specs/2026-10-30-keycloak-auth/design.md` sign-in with Keycloak (decisions, failure modes)
- `docs/notes/2026-11-04-money-flow.md` how expenses, balances, the plan and settlement payments work (with diagrams); `docs/specs/2026-11-02-settlements/design.md` is the first design, `docs/specs/2026-11-02-settlements/inbox-design.md` what changed
- `docs/moving/README.md` the guide for moving a module into its service repository (`Ar000sh/sharewise-<service>`)
- `docs/specs/2026-12-06-microservices-architecture/design.md` the services we move to; `docs/specs/2026-12-20-microservices-tooling/design.md` the shared tools and the way there, `messages.md` there the messages between services
- `docs/diagram-deltas.md` where the code differs from the domain diagram, and why
- `backend/` the modulith, empty of business modules since 02.01.27: each moved to its service `sharewise-<module>` (account, group, expense, settlement, notification)
