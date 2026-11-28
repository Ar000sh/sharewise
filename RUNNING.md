# Running ShareWise

For the complete four-container lab setup, GitHub image publishing and SSH access, see [DEPLOYING.md](DEPLOYING.md).

Sign up, create a group, invite friends, record an equal-split expense, see who owes what, settle up (report a payment,
the creditor confirms or rejects it, or forgives a debt). Accounts and passwords
belong to Keycloak (the identity provider); ShareWise never sees a password. The Next.js server keeps the tokens in an
httpOnly cookie.

## Prerequisites

- Java 21 (Maven is bundled as `./mvnw`), or use the container backend below
- Node.js 22+ and npm
- Docker Desktop **running** (database, Keycloak, backend tests)
- The GitHub CLI `gh`, logged in with `gh auth login` (pull requests; `main` accepts no direct pushes)
- Once per clone, before the first commit: `git config core.hooksPath .githooks` (commit and push gates; see
  `docs/devsetup/README.md`)

## Start everything

```sh
# 1. Database (Postgres 17 on :5432) and Keycloak (on :8180)
docker compose up -d db keycloak
#    Keycloak needs a moment. Wait until this URL answers with JSON:
#    http://localhost:8180/realms/sharewise/.well-known/openid-configuration

# 2. Backend on :8080 (~30 s)
cd backend
./mvnw spring-boot:run

# 3. Frontend on :3000 (second terminal)
cd frontend
npm install
cp .env.example .env.local      # the defaults match the compose file
npm run dev
```

Open http://localhost:3000. You land on the sign-in page; **Create an account** opens Keycloak's registration page.
**Sign in** opens Keycloak's login page: use your existing ShareWise username or email and password. On success you
return to ShareWise automatically. Cancelled or expired attempts show an explanation and keep your destination for retry.
The interface follows the system light/dark setting, with a neutral palette, shared controls and responsive layouts.
If another application uses 8080 or 5432, use the alternate-port setup below rather than pointing ShareWise at that
application or stopping its database.

### Alternate ports and a backend without a local JDK

On this machine Apache occupies 8080 and another project's PostgreSQL occupies 5432. The working ShareWise ports are
frontend **3000**, backend **8081**, database **5433**, and Keycloak **8180**.

From the repository root in PowerShell:

```powershell
$env:SHAREWISE_DB_PORT = '5433'
$env:SHAREWISE_BACKEND_PORT = '8081'
docker compose --profile app up -d --build backend
```

The optional `app` profile builds the backend with Java 21 and the repository's Maven wrapper, starts its own database
and Keycloak dependencies, and waits for database readiness. Existing volumes are kept. The image build skips backend
integration tests; it does not replace `./mvnw verify` in the test stage. The frontend still runs on the host.

From `frontend/` in another PowerShell terminal:

```powershell
$env:BACKEND_URL = 'http://localhost:8081'
npm run dev
```

Alternatively set only `BACKEND_URL=http://localhost:8081` in your own `frontend/.env.local`. Keep `APP_URL` at
`http://localhost:3000` and the Keycloak issuer at `http://localhost:8180/realms/sharewise`. The backend container
validates that public issuer while fetching signing keys from Keycloak's internal Docker address.

If an older project database volume was initialized without the `sharewise` database, inspect it first. Creating the
missing database preserves existing databases; do not delete the volume to fix its name:

```powershell
docker compose exec -T db psql -U sharewise -d postgres -Atc "SELECT datname FROM pg_database WHERE NOT datistemplate;"
# Only if sharewise is absent:
docker compose exec -T db createdb -U sharewise sharewise
# If the backend had already exited because the database was missing:
docker compose --profile app restart backend
```

Check `http://localhost:8081/actuator/health` before using the frontend. A ShareWise health response is JSON with status
`UP`; an Apache HTML 404 at 8080 means the URL points to the wrong application. Unexpected HTML API errors now produce
an HTTP-specific explanation instead of the generic "Something went wrong."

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
   admin. Later, an admin can press **Make admin** next to a member; that member's bell shows "… made you an admin".
3. **Bob / Carol:** reload, open the bell (**Inbox**), read "Alice … invited you to Mallorca 2027" and press **Accept**
   (or **Decline**). Alice's bell shows "… joined Mallorca 2027" a moment later (it arrives through an event).
4. **Alice:** add "Hotel", 900 €, paid by Alice, everyone. **Bob:** "Dinner", 180 €, paid by Bob, everyone.
5. Balances tab: Alice +540,00 €, Bob -180,00 €, Carol -360,00 €. They arrive through an event, so they can lag the
   expense by a moment.
6. **Carol:** Settle up tab, "You owe" shows 360,00 € to Alice; **I paid**, **Send payment**. The row now says
   "360,00 € awaiting confirmation"; no balance has changed yet.
7. **Alice:** the bell (**Inbox**) shows a badge and lists "Carol Tester marked 360,00 € as paid to you": **Confirm**
   (or **Reject** with a reason). Carol's bell then reads "Alice Tester confirmed your payment in Mallorca 2027". After
   a moment the plan shows only "Bob Tester owes 180,00 €" and the Balances tab Alice +180,00 €, Bob -180,00 €, Carol
   0,00 €.
8. **Alice:** **Waive** on Bob's row fills the "Waive manually" form below the plan; give a reason and **Waive debt**.
   Bob's debt is forgiven at once, no confirmation needed, and the plan says "Everybody is settled."

## Tests

The CI E2E job enables the Compose `app` profile so the optional backend starts.
Its host-networked backend uses published localhost ports for PostgreSQL and
Keycloak; the base development configuration uses Docker service names instead.

```sh
cd backend  && ./mvnw verify                                             # needs Docker (Postgres and Keycloak containers)
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
npx @redocly/cli lint docs/api/openapi.yaml                              # the API contract
```

`ModularityTests` fails the build if a module reaches into another module's internals.
`MallorcaSliceTest` runs the whole slice (all four modules, real Postgres, real Keycloak) as one scenario: the expenses,
then a confirmed payment, a rejected one and a waiver. The Keycloak test container takes about 75 s to start, once per
test run.

### End-to-end test in a real browser (Playwright)

Three people register on Keycloak's registration page in three browsers, share a group, check the balances and settle
up (Carol reports a payment, Alice confirms it in her bell, the plan shrinks to Bob's debt); a second test covers a
wrong password, sign-out and the redirect to sign-in.

```sh
docker compose up -d db keycloak                # the realm allows http://localhost:3100, the port of the e2e frontend
(cd backend && ./mvnw spring-boot:run)          # leave running
cd frontend
npx playwright install chromium                 # once
npm run e2e                                     # starts the frontend itself on :3100
```

Every run registers fresh users (unique emails), so it can be repeated against the same database.

## Images and the CI pipeline

Every pull request and every push to `main` runs `.github/workflows/ci.yml`:

```
backend, frontend, repo (checks) -> image-backend + image-frontend (parallel) -> e2e on the images -> publish (main only) -> ci-passed
```

No image is built before the checks are green; the two images are then built at the same time, one job per image. The three check jobs run `node .githooks/gate.mjs ci <backend|frontend|repo>`, the same checks as the push gate, so
the list exists once. `ci-passed` is the check that branch protection requires on `main`. A `main` build pushes
`ghcr.io/ar000sh/sharewise-backend` and `ghcr.io/ar000sh/sharewise-frontend` with the commit SHA and `latest` as tags;
the images are the ones the e2e job tested, not a rebuild. A failed e2e run keeps its traces, screenshots and container
logs as the build artifact `e2e-failure`.

Build and run the images yourself (the settings come from environment variables, the images hold none):

```sh
docker build -t sharewise-backend backend
docker build -t sharewise-frontend frontend
docker compose up -d db keycloak
docker run --rm -d --network host sharewise-backend              # :8080, defaults of application.yml
docker run --rm -d --network host -e PORT=3100 -e APP_URL=http://localhost:3100 -e BACKEND_URL=http://localhost:8080 \
  -e KEYCLOAK_ISSUER=http://localhost:8180/realms/sharewise -e KEYCLOAK_CLIENT_ID=sharewise-web sharewise-frontend
```

`--network host` makes `localhost` mean the same to browser, frontend and backend (the Keycloak issuer URL must be the
same for all three). On Docker Desktop switch it on first (Settings, Resources, Network, "Enable host networking");
otherwise the ports are not reachable from your machine. The CI runner is Linux and needs no setting. The same stack
as in CI: `BACKEND_IMAGE=sharewise-backend FRONTEND_IMAGE=sharewise-frontend docker compose -f docker-compose.yml -f
docker-compose.ci.yml up -d`, then `cd frontend && E2E_BASE_URL=http://localhost:3100 npm run e2e` (tests that URL
instead of starting its own dev server).

Pull requests: `gh pr create`, wait for the checks (`gh pr checks`), merge with a merge commit (GitHub or
`gh pr merge --merge`).

## Frontend without a backend

The Prism mock serves the examples of the contract, which has no sign-in endpoints any more, so the sign-in redirect to
Keycloak still needs a running Keycloak. The mock is only useful for looking at pages with a fixed answer:

```sh
sh docs/api/mock.sh                                   # Prism serves the examples of docs/api/openapi.yaml on :4010
BACKEND_URL=http://localhost:4010 npm run dev         # in frontend/
```

## Reset the database

`docker compose down -v` deletes the volumes of Postgres and Keycloak (all accounts and users). Flyway recreates the
schema on the next backend start and Keycloak imports the realm file again. Plain `docker compose down` keeps both
volumes.

## Where things are

- `docs/api/openapi.yaml` the API contract (change it first, then code)
- `docs/specs/2026-10-24-sharewise-modulith-ex4/design.md` design decisions, `plan.md` in the same folder the plan
- `docs/specs/2026-10-30-keycloak-auth/design.md` sign-in with Keycloak (decisions, failure modes)
- `docs/notes/2026-11-04-money-flow.md` how expenses, balances, the plan and settlement payments work (with diagrams); `docs/specs/2026-11-02-settlements/design.md` is the first design, `docs/specs/2026-11-02-settlements/inbox-design.md` what changed
- `docs/diagram-deltas.md` where the code differs from the domain diagram, and why
- `backend/src/main/java/de/hsh/favs/sharewise/{account,group,expense,settlement,shared}` the modules

## Group closure and archive versions

In an open group, settle every balance and answer pending payments. An admin can then choose **Close group**, review the warning and confirm. The server may ask you to retry while ledger updates finish. **Archives** shows each immutable version.

For a correction, an admin chooses **Reopen for corrections** and enters a reason. Use **Correct expense** to replace an equal-split title/amount; payer and participants stay unchanged, and original records and confirmed payments remain. Settle any resulting debt, then close again for the next archive version. Ordinary members cannot close or reopen.

The V207 migration refuses unexpected old CLOSED_FOR_SETTLEMENT/ARCHIVED rows instead of silently reopening them. Review any manually populated legacy states before applying it. Fresh and previously OPEN-only databases migrate automatically.

### Expense browsing and archive downloads

Expense lists support title/person search, payer/status/date filters, date/title/amount sorting and 10/25/50 rows per page. Filters combine; Clear filters restores the whole list. Historical expense records remain distinguishable and are not new spending.

In the group lifecycle panel, select an archive version and choose View archive. Browse expenses, payments, or members and balances. Download PDF exports the complete selected snapshot, not only the visible page or filtered results. Reopening does not change previously saved archives. PDF generation happens locally in the browser with bundled fonts.

Choose **Changes and revisions** to compare the selected archive with its predecessor. Filter Status by Edited, Added or Removed; expand Revision history for intermediate records. The PDF has a linked contents list and change summary, bold change labels and before/after values. Archive 1 has no previous archive baseline.

Closure confirmation now shows server-calculated blockers, including delayed financial booking. The preview is advisory: the close command rechecks the rules. The archive selector polls metadata only; opening a version fetches that snapshot and its comparison baseline. The earlier full-list endpoint remains compatible.

The former-member departure view and registration invitation links remain coordinated work with their owners. Current archive access still requires active membership. See `docs/specs/2026-11-25-lifecycle-quality-review/implementation.md` for the precise implementation and handoffs.
