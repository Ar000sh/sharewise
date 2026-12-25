# Move account into its service: Implementation Plan

**Goal:** Accounts, display names and user lookup are served by `sharewise-account` (`:8081`) with its own database (`sharewise_account`), with zero RabbitMQ dependency and no split-brain with the modulith.

**Architecture:** `account` is a leaf service with no messages. The modulith validates JWTs via root `SecurityConfig` + `JwtCallerConverter` (`sub` → `UserId`, no DB access). All other services carry `UserId` values only; the Next.js gateway routes `/me`, `/users` and `/users/lookup` to `ACCOUNT_URL` (2 s timeout) while keeping `/me/settlement-payments` on settlement.

**Spec:** `design.md` next to this file.

## Pull requests

| PR | Repository, branch | Summary | Status |
|---|---|---|---|
| #41 | `sharewise`, `feature/account-lookup-contract` | Add `GET /users/lookup?q=` to `openapi.yaml` and regenerate `schema.d.ts` | merged (`4172f4b`) |
| #3 | `sharewise-account`, `feature/move-account` | Standalone service without messaging, clean `V101__accounts.sql`, 86 tests | merged (`6bbc4f4`) |
| #42 | `sharewise`, `feature/move-account` | Contract switch, frontend gateway + `useUserNames`, remove `account/` from modulith (keep `V101`–`V106`), compose/CI/`services.env`, `/me/settlement-payments` fix | merged (`efc2f36`) |
| – | `sharewise`, `chore/move-account-spec` | This design & plan, 2 s timeout on `/api/me`, convention & diagram-delta cleanup | open |
| – | `sharewise-account`, `chore/moving-done` | Check off `docs/MOVING.md` | open |

## Completed tasks

- [x] **Contract additions (PR #41):** `GET /users/lookup?q=` in `docs/api/openapi.yaml` (own commit) and `frontend/src/api/schema.d.ts` regenerated.
- [x] **Standalone service (`sharewise-account` PR #3):**
  - [x] Removed `PingService`, `PingHandler`, `PingRoundTripTest`, `account.pinged`, `sharewise-messaging`, RabbitMQ settings and `V1__outbox_and_processed_messages.sql`.
  - [x] Created clean `V101__accounts.sql` baseline.
  - [x] Implemented `Account`, `AccountService`, `AccountController`, `JwtCallerConverter` (no DB writes), `ProblemAdvice`, no `isActive()` check.
  - [x] 86/86 tests green via `./mvnw verify`.
- [x] **Contract switch (PR #42, `b10587a`):** removed `displayName`, `fromDebtorName`, `toCreditorName` from group/settlement; changed invitation request to `{ userId, role }`, response to `inviteeId`, and `PendingInvitation.invitedBy` to UUID string.
- [x] **Frontend gateway & UI (PR #42, `3b60e0b`, `436d249`):**
  - [x] Added `/api/users/lookup` route and `ACCOUNT_URL` in `SERVICE_ROUTES` (fixing regex so `/me/settlement-payments` stays on `BACKEND_URL`).
  - [x] Switched components & tests to `useUserNames` and fixed early `settled` latch on initial empty `ids=[]`.
  - [x] Updated `InviteForm` to call `/users/lookup?q=` then invite by `userId`.
- [x] **Modulith removal (PR #42, `72530eb`):**
  - [x] Moved `SecurityConfig` and slim `JwtCallerConverter` to root package `de.hsh.favs.sharewise`.
  - [x] Decoupled `GroupController`, `ExpenseController`, `BalanceController`, `SettlementPaymentController`, `SettlementPlanController` and `GroupService`.
  - [x] Deleted `account/`, `group/web/UserSummaryResponse.java`, `shared/Email.java`, `shared/EmailTest.java`, `ErrorCode.ACCOUNT_NOT_FOUND`.
  - [x] Kept `backend/src/main/resources/db/migration/account/V101`–`V106` and `application.yml` location for Flyway safety.
  - [x] Updated `ConventionTests`, `ModularityTests`, root `AccountFixture`, added `SecurityTest`; all 426 backend tests green.
- [x] **Infra & CI (PR #42, `03bab72`):** set `ACCOUNT_TAG=6bbc4f480afb628f46a2640a5f0beb2f1981aa7b` in `deploy/services/services.env`; added `account` to `deploy/services/compose.yml` and `docker-compose.ci.yml`; added `ACCOUNT_URL` to `deploy/app/compose.yml`, `docker-compose.ci.yml`, `frontend/.env.example`, `frontend/playwright.config.ts`; waited on `:8081/actuator/health` in `.github/workflows/ci.yml`.
- [x] **Formal close-out (`chore/move-account-spec` & `chore/moving-done`):**
  - [x] Added `SERVICE_TIMEOUT_MS` (2 s) to `frontend/src/app/api/me/route.ts` with test.
  - [x] Added this `design.md` and `plan.md`.
  - [x] Cleaned up stale `account` references in `docs/conventions/01_ARCHITECTURE_AND_NAMING.md` and `docs/diagram-deltas.md`.
  - [x] Checked off `docs/MOVING.md` in `sharewise-account`.
- [ ] **Production reset:** run GitHub Actions workflow `production-reset` on `main` (confirm with `reset`) if not run yet after PR #42 deploy.
