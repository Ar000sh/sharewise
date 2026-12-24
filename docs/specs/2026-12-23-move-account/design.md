# Moving account into its service

**Date:** 23.12.26 · **Status:** implemented and merged 23.12 (PR #41, `sharewise-account` PR #3, PR #42) · **Service:** `Ar000sh/sharewise-account`, port 8081, database `sharewise_account` · **Builds on:** the architecture (`docs/specs/2026-12-06-microservices-architecture/design.md`), the message contract (`docs/specs/2026-12-20-microservices-tooling/messages.md`), the move guide (`docs/moving/README.md`)

**Convention:** "(slides)" comes from the lecture; "(decided)" is the user's decision; "(my call)" is a choice made during implementation.

## 1. Intent

`account` becomes the second service outside the modulith, after `notification`. Like `notification`, it is a leaf with no outgoing or incoming messages: it owns accounts, display names and usernames, and answers only the page through the Next.js gateway.

**Goals**
- Every existing account flow (`GET /me`, `PATCH /me`, `GET /users?ids=`, inviting by username/email, showing display names everywhere) keeps working against a separate process with its own database (`sharewise_account`).
- No other service calls `account` directly or shares its database: `group`, `expense` and `settlement` carry `UserId` values only, and the page resolves names and invite lookups through the gateway (decided 08.12).
- `account` stays independent of RabbitMQ and `sharewise-messaging` so it uses fewer resources and has fewer failure modes.

**Non-goals**
- Moving `group`, `expense` or `settlement` out of the modulith.
- Carrying existing rows from the modulith's `accounts` table over: production app data is reset after a move (deployment design, section 4).
- Adding account deactivation or password management (both belong to Keycloak).

**Anti-goals**
- Split-brain between `sharewise_account.accounts` and the modulith's old `accounts` table.
- Breaking Flyway startup on production by deleting `V101`–`V106` from the modulith before the modulith itself is removed.
- Routing `/me/settlement-payments` to `sharewise-account` instead of settlement.

## 2. What changes for a user

| What | Before the move | After the move |
|---|---|---|
| First login & profile (`GET /me`, `PATCH /me`) | modulith `account` module | `sharewise-account` (`:8081`), created on first `GET /me` |
| Inviting a person | `POST /groups/{groupId}/invitations` with `identifier` | `InviteForm` calls `GET /users/lookup?q=` on `account`, then posts `{ userId, role }` to `group` |
| Display names in groups, expenses, balances, payments, inbox | embedded in group/settlement responses (except inbox) | resolved by the page via `useUserNames` → `GET /users?ids=` |
| `account` is down | whole backend is down | groups, expenses, balances and payments keep working with `"Unknown user"` / `"Someone"`; `/me`, `/users` and `/users/lookup` fail fast after 2 s |

Not visible in the app, only to direct API callers:
- `account` does not check `isActive()` on requests (blocking belongs to Keycloak).
- Unlike the old `GroupService.inviteMember`, any signed-in user can call `GET /users/lookup?q=` for an exact username or email match (accepted trade-off, matching `GET /users?ids=`).

## 3. What crosses the module border

| Before the move | After the move | Kind |
|---|---|---|
| `CurrentUser` (DB-backed lookup in `account`) | JWT `sub` claim parsed directly as `UserId` (`JwtCallerConverter`, no DB access) | token |
| `UserProfiles.findProfiles` (`group`, `settlement`) | page calls `GET /users?ids=` through the gateway and caches results (`useUserNames`) | gateway call |
| `UserProfiles.findByIdentifier` (`GroupService.inviteMember`) | `InviteForm` calls `GET /users/lookup?q=` through the gateway, then sends `userId` to `group` | gateway call |
| `account` events | none (`messages.md` defines 0 events and 0 commands for `account`) | none |

No read copy and no message broker wiring are needed.

## 4. The service (`sharewise-account`)

- **No messaging / RabbitMQ dependency (my call):** `account` publishes and consumes zero messages (architecture design, section 2). The template's `PingService`, `PingHandler`, `PingRoundTripTest`, `account.pinged`, `sharewise-messaging`, `spring.rabbitmq.*`, `V1__outbox_and_processed_messages.sql` and RabbitMQ test dependency were removed so `account` runs cleanly without a broker.
- **Clean baseline migration (`V101__accounts.sql`):** the modulith's `V101`–`V106` migrations cannot be copied verbatim because `V105` references `event_publication` and other modules' tables. `sharewise-account` starts from a single clean `V101__accounts.sql` baseline matching the current schema.
- **Read-only user endpoints:** only `GET /me` creates an account on first login. `JwtCallerConverter` parses `sub` (and token claims for `/me`) without touching the database, so `GET /users?ids=` and `GET /users/lookup?q=` never write rows as a side effect.
- **Error contract:** `ProblemAdvice` in `web` handles `DomainException` and `MissingServletRequestParameterException`, answering `application/problem+json` with stable `code` values.
- **Auth in tests:** `TestTokens` signs JWTs with an in-memory RSA key (same pattern as `sharewise-notification`, conventions 02).

## 5. The modulith side (`sharewise`)

- **No shell:** nothing in the modulith listens to `account` events, so the `account` module is removed completely (`backend/src/main/java/de/hsh/favs/sharewise/account/` and `backend/src/test/java/de/hsh/favs/sharewise/account/`).
- **Root security:** `SecurityConfig` and a slim `JwtCallerConverter` moved to root package `de.hsh.favs.sharewise`. They validate Keycloak JWTs and turn `sub` into a `UserId` principal without querying any table.
- **Controllers decoupled:** `GroupController`, `ExpenseController`, `BalanceController`, `SettlementPaymentController` and `SettlementPlanController` bind `@AuthenticationPrincipal UserId caller` instead of `CurrentUser`. `GroupService.inviteMember` accepts `UserId invitee` instead of `String identifier`.
- **Deleted unused code:** `group/web/UserSummaryResponse.java`, `shared/Email.java`, `shared/EmailTest.java`, `ErrorCode.ACCOUNT_NOT_FOUND`.
- **Migrations kept on purpose:** `backend/src/main/resources/db/migration/account/V101`–`V106` and `- classpath:db/migration/account` in `backend/src/main/resources/application.yml` stay untouched until the modulith itself is deleted, because Flyway refuses to start on existing databases if previously applied migrations are missing (`Detected applied migration not resolved locally`).
- **Tests updated:** `ConventionTests` (`CHECKED = Set.of("group", "expense", "settlement")`), `ModularityTests` (removed `"account"`), root `AccountFixture` (Keycloak sign-up without calling `GET /me`), new `SecurityTest` (401 `UNAUTHENTICATED`, public `/actuator/health`, `JwtCallerConverter` validation), and updated controller/slice tests.

## 6. HTTP contract (contract-first)

Changed in two steps in `docs/api/openapi.yaml` (no `openapi.yaml` inside `sharewise-account`):

1. **PR #41 (additions only):** added `GET /users/lookup?q=` (returns `UserSummary`, never `email`, or `404 ACCOUNT_NOT_FOUND`) and regenerated `frontend/src/api/schema.d.ts`.
2. **PR #42, commit 1 (`b10587a`):**
   - `POST /groups/{groupId}/invitations` takes `{ userId, role }` and returns `{ invitationId, inviteeId, expiresAt }` (`404 GroupNotFound`).
   - `PendingInvitation.invitedBy` is a UUID string instead of `UserSummary`.
   - `Member`, `Balance`, `SettlementPlanEdge` and `SettlementPayment` drop `displayName`, `fromDebtorName` and `toCreditorName`.
   - `UserSummary` stays for `/users` and `/users/lookup`.

## 7. Frontend

- **Gateway route (`SERVICE_ROUTES` in `frontend/src/lib/backend.ts`):**
  ```ts
  { pattern: /^\/(?:me(?=[?]|$)|users(?=[/?]|$))/, envVar: "ACCOUNT_URL" }
  ```
  Careful distinction: `/me` and `/me?...` go to `ACCOUNT_URL`, while `/me/settlement-payments` stays with `BACKEND_URL` (settlement). Caught and fixed in PR #42 commit `436d249` with a dedicated regression test.
- **2 s timeout (architecture design, section 8):** `SERVICE_TIMEOUT_MS` (2 000 ms) is applied to `/api/users`, `/api/users/lookup` and `/api/me` (`GET` and `PATCH`).
- **`useUserNames` latch fix:** components calling `useUserNames` unconditionally before their own data loaded previously passed `ids = []` on the first render, latching `settled` to `true` too early and flashing `"Unknown user"`. Fixed in `frontend/src/lib/useUserNames.ts` so `settled` only latches once `wanted.length > 0 && !isPending`.
- **Components updated:** `InviteForm` (lookup then invite), `GroupDetail`, `MemberList`, `ExpenseList`, `ExpenseForm`, `NewExpense`, `CorrectExpense`, `BalancesTab`, `SettleUpTab`, `PaymentHistory`, `Inbox`.

## 8. How we know nothing broke

1. **`sharewise-account` (`mvn verify`):** 86/86 tests green (domain, service, security, database, controller).
2. **`sharewise` backend (`gate.mjs ci backend`):** all 426 tests green against real Postgres and Keycloak Testcontainers, including `ModularityTests`, `ConventionTests`, `SecurityTest` and `MallorcaSliceTest`.
3. **`sharewise` frontend (`gate.mjs ci frontend`):** lint, typecheck, all Vitest tests (including `useUserNames` regression, `/api/users/lookup` and `/api/me` timeout tests, and `/me/settlement-payments` routing test) and Next.js build green.
4. **Playwright E2E (`ci.yml`):** runs against built modulith + frontend images alongside `ghcr.io/ar000sh/sharewise-account:$ACCOUNT_TAG` and `sharewise-notification:$NOTIFICATION_TAG`; green on PR #42 and `main` (`efc2f36`).
5. **Live local verification:** confirmed newly registered accounts (`alice`, `bob`) are written only to `sharewise_account.accounts`, leaving the modulith's old `accounts` table untouched.

## 9. Order of work

1. `sharewise` PR #41 (`feature/account-lookup-contract`): `GET /users/lookup` contract + regenerated `schema.d.ts` — merged (`4172f4b`).
2. `sharewise-account` PR #3 (`feature/move-account`): standalone service without messaging — merged (`6bbc4f480afb628f46a2640a5f0beb2f1981aa7b`).
3. `sharewise` PR #42 (`feature/move-account`): contract switch, frontend gateway + `useUserNames`, modulith removal, compose/CI/`services.env` (`ACCOUNT_TAG`), docs, `/me/settlement-payments` routing fix — merged (`efc2f36`).
4. `production-reset` workflow on `main` (resets app DBs including `sharewise_account`, keeps Keycloak logins and TLS certificate).
5. `sharewise` `chore/move-account-spec` (this design/plan, `/api/me` 2 s timeout, convention doc cleanup) and `sharewise-account` `chore/moving-done` (`docs/MOVING.md` checked off).

## 10. Failure modes

| Case | What happens | Mark |
|---|---|---|
| Deleting `V101`–`V106` from the modulith | Flyway refuses to start on production DBs | handled: kept until modulith is deleted |
| `/me` regex matches `/me/settlement-payments` | inbox payments return 404 from `account` | handled: regex tightened (`436d249`) + test |
| `useUserNames` called with `ids = []` during parent load | `settled` latches early and flashes `"Unknown user"` | handled: latch only when `wanted.length > 0` + regression test |
| `account` is down or hangs | `/me`, `/users`, `/users/lookup` time out after 2 s (502); other services keep working, names show `"Unknown user"` / `"Someone"` | handled: `SERVICE_TIMEOUT_MS` |
| Inviting a user after `production-reset` before they sign in again | `GET /users/lookup` returns `404 ACCOUNT_NOT_FOUND` | accepted: documented in `docs/moving/README.md` |
| `ACCOUNT_URL` missing locally | requests go to modulith (`:8080`) and 404 | handled: `.env.example`, `RUNNING.md`, `playwright.config.ts` |

## 11. Files touched (summary)

- **`sharewise`:** `docs/api/openapi.yaml`, `frontend/src/api/schema.d.ts`, `frontend/src/lib/{backend,useUserNames}.ts`, `frontend/src/app/api/{me,users/lookup}/route.ts`, group/expense/settlement/inbox UI components + tests, `backend/` (root `SecurityConfig` & `JwtCallerConverter`, removed `account/`, updated controllers & tests, kept `V101`–`V106`), `deploy/services/{services.env,compose.yml}`, `deploy/app/compose.yml`, `docker-compose.ci.yml`, `.github/workflows/ci.yml`, `frontend/{.env.example,playwright.config.ts}`, `RUNNING.md`, `docs/moving/README.md`, `docs/conventions/01_ARCHITECTURE_AND_NAMING.md`, `docs/diagram-deltas.md`, `.claude/rules/migrations.md`.
- **`sharewise-account`:** standalone Spring Boot service on port `8081` with `V101__accounts.sql`, no `sharewise-messaging`, `ProblemAdvice`, `JwtCallerConverter`, 86 tests, `CLAUDE.md`, `docs/MOVING.md`.
