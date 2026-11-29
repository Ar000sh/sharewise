# Lifecycle quality implementation

Updated: 26 November 2026. This document describes the implementation changes, separately from the larger presentation proposal in design.md.

## Implemented scope

- Contract-first additive endpoints: `GET /groups/{groupId}/closure-readiness`, `GET /groups/{groupId}/archive-summaries`, and `GET /groups/{groupId}/archives/{version}`. The old full-list archive endpoint remains compatible.
- Readiness checks the current group revision, active-admin status, pending payments, complete ledger booking and individual balances. It returns explanations instead of throwing on expected financial blockers. Close still repeats all authoritative checks under its existing transaction and locks.
- `GroupFinancialHistory.review` is the lifecycle read port extension. Its implementation shares the financial capture logic; it does not introduce a second payment rule or modify financial commands. An incomplete ledger is never reported ready.
- Metadata-only archive queries exclude snapshot JSON. Lifecycle polling counts archives without loading them. The UI fetches the selected archive and its immediate predecessor only after opening the archive, and reuses cached immutable versions during selection. Server authorization still applies to each network request.
- New snapshots store `schemaVersion: 1`. Historical JSON without a version is decoded as schema 1 without changing the persisted JSON. Unknown versions fail explicitly rather than being silently interpreted.
- Archive changes follow `correctedFrom` chains. Added/Edited/Removed describe differences between archive endpoints; intermediate corrections are retained even if the final values equal the earlier archive. Duplicate titles and tied timestamps do not determine identity or revision order.
- The Changes and revisions section supports text/person/status/date filters and pagination, with before/after fields and expandable revision history.
- PDFs show a clickable contents list and change index, bold change labels, before/after tables, links to detailed entries, and the complete history appendix. Tables may continue across pages so long notes do not create an oversized unbreakable row. Money totals exclude replaced/removed records and repayments.
- `sharewise.group.lifecycle` timers count close/reopen outcomes only after transaction completion, tagged by operation and committed/rolled_back. They contain no user IDs, group IDs or financial notes. Exposing metrics publicly is not part of this change.

## Boundaries and retained behavior

Reopening restores the existing OPEN behavior and permissions; no new correction-only state is introduced. All active admins retain equal authority. Microservices extraction and live deployment are not part of this monolith implementation.

Expense removal is soft: the row stays historical with `REMOVED`, a removal reason and timestamp, and the ledger receives an authoritative reversal. Confirmed payments remain retained and are never deleted to manufacture a balance.

Pending incoming payments can now be Confirmed or Rejected directly in Settle up. The UI uses the existing settlement commands and refreshes the answered payment state.

Session cookies add `Secure` when `APP_URL` uses HTTPS. The Keycloak realm maps `sharewise-web` into access-token audiences, and the backend resource server validates that audience. Live SMTP/email-verification and HTTPS deployment verification remain infrastructure work.

Archive access remains active-member-only. Former-member access requires a trustworthy departure snapshot; current membership code has no leave/remove operation to invoke that capture. Returning current records with a date filter would violate the confirmed privacy requirement, so no such fallback is provided.

## Membership and former-member handoff

Leave/remove membership transitions and the balance/last-admin rules are implemented in the modular monolith. They must persist an atomic departure checkpoint before former-member archive access is enabled. `GroupFinancialHistory.Snapshot` is a full closure snapshot and is not an authorized former-member statement by itself.

Once that operation exists, lifecycle can expose the frozen view and, on group closure, a departure-limited statement. The full closure snapshot must never be returned to the former member for client-side redaction. Rejoin and pre-join archive permissions remain policy decisions for membership/lifecycle coordination.

## Remaining coordinated work

- Invitations: registration-capable links, recipient binding, email verification and redemption controls. The existing account-bound invitation remains the implemented starting point.
- Former-member access: persist an atomic departure checkpoint and membership interval; expose only the frozen entitlement snapshot after implementing leave/remove and rejoin policy.
- Account/operations: SMTP or an equivalent verified-email provider, live HTTPS deployment validation, replay/operator evidence and performance thresholds.
- Expense owner: additional correction dimensions and removal audit detail beyond the implemented reason field; archive/export audit facts remain limited to available `recordedBy` and `createdAt` values.
- Rejoin/pre-join archive policy and legacy-departure fail-closed behavior.

## Review and validation

Review the contract, GroupArchiveService, GroupFinancialHistoryImpl and archiveChanges together. Tests cover real database rollback and close-versus-expense concurrency, authorized selective reads, unversioned JSON compatibility, comparison identity, unchanged endpoints with intermediate revisions, cyclic-history rejection and lazy loading/cached version switching.

PDF stress validation uses synthetic data: 200 active expenses, 201 payment records, duplicate names, changed/removed/added records and a note longer than one page. This is layout evidence, not a load-test claim or bank verification. Final test outcomes are recorded in plan.md after validation completes.
