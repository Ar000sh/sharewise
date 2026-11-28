# ShareWise: lifecycle quality and architecture

## Presentation companion and proposed requirements

26 November 2026 | Revision 3 | Modular monolith demonstration and microservices transformation plan

This report consolidates the owner's decisions, the current local implementation, proposed quality improvements, and a staged transformation design. It is a technical briefing and presentation reference, not a claim that all proposals have been implemented or deployed.

**Product objective:** make shared financial history understandable, close groups safely, and preserve trustworthy evidence without adding tools that the project's scale and purpose do not justify.

**Presentation requirement supplied by the user:** demonstrate the monolithic implementation; explain the big picture, framework properties and main features; present a detailed microservices transformation plan, service choices, patterns and resulting architecture. Implementing microservices is not required for this presentation.

**Ownership:** the user's implementation responsibility is group lifecycle. Archive presentation, PDF export and read-only expense browsing are explicitly included. Invitations, membership, accounts, expense mutations, payments and shared operations need their respective owners; this report specifies integration needs without assigning their code to the lifecycle owner.

**Reading key:** CONFIRMED = the user's decision; LOCAL = observed in the workspace; PROPOSED = recommended design; COORDINATE = shared or another owner's responsibility; OPEN = decision still needed.

The six supplied lectures are reference material. Their example technologies and exercises are not instructions to change the project. This report leaves the original course PDFs unchanged.

<!-- page -->
# 1. Reading guide and decision summary

The report follows the product from its rules through implementation guarantees, user experience, operations, and future service boundaries.

| Sections | Subject | Main question |
| --- | --- | --- |
| 2-3 | Current work and ownership | What exists, and who owns the next change? |
| 4-7 | Lifecycle and historical access | What does closure promise, and who may see what? |
| 8-10 | Consistency, recovery, invitations | What happens during races, failure and registration? |
| 11-12 | Security | Which controls exist and what still needs strengthening? |
| 13-15 | Search, comparison, accessibility | Can users find and understand a large history? |
| 16-18 | Architecture, evidence, delivery | How do we prove and operate the guarantees? |
| 19-21 | Transformation | Which services, which patterns, and how is closure preserved? |
| 22-24 | Execution and presentation | What comes next, how to demonstrate it, and sources |

**Confirmed model:** every active admin has equal close/reopen authority. Closure means both recorded financial settlement and an admin's decision that the group's work is complete. Zero balances alone do not close the group. Closing creates an immutable archive. Reopening requires a reason and preserves history.

**Confirmed former-member policy:** after departure, a person sees only information available up to departure. When the group closes, their downloadable report contains that same restricted history, not later expenses, payments or corrections.

**Important interpretation:** a database archive is essential to closure; PDF rendering and notification delivery are secondary. If archive persistence fails, closure must roll back. If rendering or delivery fails after commit, preserve the successful closure and recover the failed secondary operation.

**New PDF requirement:** clearly mark changed expenses, show before/after values and provide navigation. Users should not need Ctrl+F to locate edits.

<!-- page -->
# 2. What is implemented locally

LOCAL: search and browsing are present in the working tree. They are not merely ideas. This inspection does not establish what is currently running on VM-01.

| Capability | Local evidence | Limit |
| --- | --- | --- |
| Expense search | RecordBrowser and ExpenseList | Searches available title/person/note text; not a global search engine |
| Filters and sorting | Person, status, dates, title/date/amount order | Client-side processing of already-loaded records |
| Pagination | 10, 25 or 50 rows; previous/next | Does not reduce API payload size |
| Archive browsing | Metadata selection, selected snapshot and comparison baseline | The legacy full-list endpoint remains compatible |
| PDF export | pdfmake; before/after comparison, linked contents and bold change labels | Complete selected snapshot; current filter does not restrict export |
| History | Logical revision comparison plus retained appendix | Uses available recordedBy/createdAt; no invented correction reasons |
| Closure safety | Transaction, locks, revision, server readiness and race/rollback tests | Preview remains advisory; closure rechecks |
| Former-member access | Active-member authorization only | New departure policy is not implemented |
| Invitations | Invitation targets an existing account | Registration-capable invitation link not implemented |

Earlier recorded validation for the browsing change reports 251 frontend tests across 32 files, successful lint/typecheck/build, and a rendered sample with 200 expense and 200 payment records. These are recorded prior results, not a fresh test run or a deployment verification performed for this document.

The working tree contains archive/browser changes and unrelated deployment documentation changes. An additive API contract was committed separately before implementation. Nothing has been pushed or deployed by this work. Existing application PDF code produces an archive document; this presentation companion is separate. See the implementation update at the end for the latest scope and evidence.

<!-- page -->
# 3. Ownership and integration boundaries

| Area | Responsible scope | Lifecycle contribution |
| --- | --- | --- |
| Close/reopen/archive | Lifecycle owner | Commands, snapshots, lifecycle history, archive access and presentation |
| Expense correction/removal | Expense owner | Consume revision IDs and audit facts; present comparisons without creating another mutation API |
| Leave/remove/rejoin | Membership owner | Agree departure checkpoint and membership interval contract |
| Invitation links/expiry | Invitation owner with account owner | Specify closed-group and eligibility checks |
| Identity and names | Account owner | Consume stable user ID and historical label; do not impose unique real names |
| Payment confirmation | Settlement owner | Expose blockers and link to existing payment UI |
| Notifications | Notification owner | Publish lifecycle events and define authorized recipients |
| CI/CD, TLS, monitoring | Shared operations owner | Supply lifecycle tests, metrics and deployment checks |

Previously added title/amount correction code is integration work for the expense owner to review. It should not evolve into a competing implementation.

**Requested settlement improvement:** place Confirm/Reject on pending incoming payments in Settle up as well as in the inbox. Both controls must use the same existing backend command, authorization and duplicate-submission protection. Pending amounts do not imply confirmed payment. This is a settlement handoff, not a second lifecycle feature.

**Requested invitation improvement:** support a person who has not registered and provide convenient links for existing accounts. This belongs in the invitation/account workstream, although lifecycle supplies the rule that closed groups cannot accept new members.

Use contracts and acceptance tests to coordinate. Before changing an endpoint, update OpenAPI and involve the affected owner. Before changing an event, agree its producer, consumers, schema and compatibility expectations.

<!-- page -->
# 4. Meaning of closure and debts

CONFIRMED: closure means both financial completion of recorded obligations and an admin's declaration that the group is finished for now. The system can establish recorded balances; it cannot establish that nobody forgot a real-world expense or that a bank transfer actually occurred.

**Outstanding debt** is an unpaid obligation represented by a negative individual net balance after booked expenses and recognized settlements. Positive balances represent amounts to receive. A group's algebraic balance sum normally being zero does not mean its members are settled: +20 and -20 sum to zero while a debt remains.

An illustrative equal split: one person pays EUR 40 for two people. Before repayment, the payer is owed EUR 20 and the other owes EUR 20. If the expense was assigned entirely to the payer, it creates no inter-member debt. New members must not be retroactively added to old splits without an authorized expense correction.

| Transition | Preconditions | Result |
| --- | --- | --- |
| OPEN to CLOSED | Active admin; current revision; each balance zero; no pending payments; all relevant financial events booked | Persist snapshot, lifecycle entry and new revision atomically |
| CLOSED to OPEN | Active admin; current revision; nonblank reason | Preserve archives and payments; restore permitted working operations |
| Last balance becomes zero | No explicit closure command | Remain OPEN |
| Close again after reopening | All closure preconditions again satisfied | New archive version; earlier versions unchanged |

Closing is not bank processing. ShareWise records members' expense and settlement assertions. It must not label those assertions as bank-verified transactions.

A single-person expense may remain useful for trip totals and history even when it creates no debt. Recommend showing "Only your share; no repayment needed" rather than silently discarding it. This is display guidance for the expense owner.

<!-- page -->
# 5. Permissions and closure readiness

CONFIRMED: all active admins are equal. The creator does not have a hidden superior lifecycle role. A departed admin has no current admin authority merely because an old snapshot records that role.

| Actor | Close/reopen | Read current group | Historical access |
| --- | --- | --- | --- |
| Active admin | Yes, subject to lifecycle checks | Yes | Authorized group archives |
| Active ordinary member | No | Yes | Authorized group archives |
| Former member | No | No new activity | Departure-limited view; restricted download after closure |
| Outsider or unused invite holder | No | No | No |

LOCAL: the lifecycle-owned readiness query returns the current revision, allowed action and structured blockers such as BALANCES_NOT_ZERO, PAYMENTS_PENDING and FINANCIAL_PROCESSING_PENDING. The UI displays the server's assessment, including whether ledger booking is complete.

The preview should explain the next action: review balances, answer a pending payment, or wait for processing. It should not offer a payment request mechanism that has not been implemented. Active admins can review completion and explicitly confirm closure; ordinary members see status and explanations without administrative controls.

**Race rule:** the preview is advisory. The close command repeats authorization and all preconditions after acquiring its locks. Never trust canClose supplied by a client or a previously cached response.

Suggested confirmation: "All recorded balances are settled. Confirm that expense recording is complete. Closing preserves an archive and blocks changes; an admin can reopen with a reason."

OPEN: whether a newly joined active member may read archives from before joining is not decided by the departure policy. Preserve existing behavior until the membership/privacy owners agree otherwise; do not infer symmetry automatically.

<!-- page -->
# 6. Former members: time-bounded access

CONFIRMED: after leaving, a person sees only information available up to departure. On closure, their download must exclude every later expense, payment, correction, name change and role change.

**Why a date filter is unsafe:** an expense entered tomorrow can use yesterday's expense date. An old expense can be corrected after departure. Filtering current records by business date would leak new information or rewrite what the person originally saw.

PROPOSED: the membership exit operation and lifecycle history component coordinate a durable departure checkpoint. It preserves the authorized financial view, names and roles at the departure boundary, with member ID, membership interval, cutoff time and revision/reference boundary. It captures the information the member was entitled to see then, not only expenses in which they personally participated.

The departure snapshot and membership transition must either both persist or both fail. Agree lock order and handling of unbooked financial changes with the membership and settlement owners. Existing zero-balance exit rules remain their responsibility.

**While OPEN:** show a clearly labelled read-only "History through your departure" view. Do not load the live collection and hide rows in JavaScript.

**Once CLOSED:** enable a report labelled "Former-member statement - information through departure". It is not the full final group archive and must not imply that its figures include later settlements. Permit only minimal closure metadata needed to enable this download; do not disclose the later closing admin or detailed closure history without a separate entitlement decision.

A later reopen/reclose does not update the former member's content or comparison badges. Rejoin behavior and multiple membership intervals need an explicit policy. For legacy departures with no trustworthy checkpoint, fail closed rather than inventing historical state; provide a clear unavailable-history explanation.

Cached responses and download authorization must be scoped to user and entitlement. Previously downloaded files cannot be revoked remotely.

<!-- page -->
# 7. Reopening, corrections and historical accuracy

CONFIRMED: reopening requires an explanation and permits authorized editing/correction work. Existing permissions continue; reopening does not make every member an admin. Expense rename, correction and removal remain expense-owner operations.

Recommend a trimmed, nonblank reason up to the current UI limit of 500 characters, validated on the server too. Free text is sufficient initially; optional reason categories can follow evidence of need. Store actor, server timestamp and lifecycle revision. Do not replace the reason with a generic prefilled sentence that provides no explanation.

**Removal means historical removal, not evidence destruction.** Use the expense owner's soft-removal/reversal mechanism. Corrected records and confirmed payments stay traceable; changes may create new balances requiring further settlement. Never erase a confirmed payment to make a revised expense balance.

| Preserved fact | Meaning |
| --- | --- |
| Stable IDs and names | Identity plus the label captured at the historical boundary |
| Roles | Role at closure/departure, separate from today's permission |
| Expense revisions | Title, amount, payer, split, status and predecessor reference |
| Payment history | Amount, parties, state and recorded/resolved times |
| Lifecycle metadata | Closing/reopening actor, time, revision and reason |

Names captured at closure are not necessarily names at the original expense date. Complete name-change history would require account-owner audit facts; the report must not promise it already exists.

**Notification proposal:** notify active members of lifecycle transitions; notify affected participants of corrections through the expense owner's existing events. Reopening and correction are distinct events, deduplicated separately. A former member must not receive a later correction's title, amount or reason under the confirmed cutoff policy. Thus "all relevant people" means all currently authorized recipients, not every historic participant indiscriminately.

OPEN: whether reopening restricts work exclusively to corrections, or restores all currently allowed OPEN operations. Current code restores OPEN generally. A correction-only mode is a separate rule change and must not be claimed as implemented.

<!-- page -->
# 8. Concurrency and consistency

LOCAL: lifecycle uses a group write lock, current revision checks, and a database transaction. Financial writers participate in the group lock. Closure also obtains a ledger lock and verifies that expected financial references have been booked.

**Concept:** a row lock serializes competing operations on one group. A transaction makes state, archive and lifecycle history succeed or fail together. The revision rejects a stale browser action even when it arrives after another operation has completed.

| Collision | Required outcome |
| --- | --- |
| Two admins close | One succeeds; the other gets a conflict; one archive version |
| Expense acquires lock first | Closure considers it, or reports booking still pending |
| Closure acquires lock first | Closure completes; expense subsequently sees CLOSED and is refused |
| Admin's role changes concurrently | Authorization is rechecked against locked current membership |
| Close response is lost | Refresh discovers the result; stale retry cannot create another archive |

Never decide closure from a possibly delayed "all balances settled" flag. Require every relevant ledger reference, then check each balance. Future correction/removal/payment types must join this protocol, not bypass it.

Lock order matters: group before ledger for synchronous commands; existing asynchronous listeners follow their documented narrower locking rules. New writers require review for lock inversion and long-held locks.

Keep PDF rendering, email and network delivery outside the closure transaction. A slow external service must not hold a group database lock.

Acceptance tests must use real PostgreSQL concurrency, synchronization barriers and bounded waits. Tests that only mock repositories cannot prove database locking behavior. Add close-versus-expense, role-change-versus-close and transaction rollback tests alongside the existing close-versus-close test.

<!-- page -->
# 9. Failure recovery and durable evidence

The user's request to keep data persistent is applied to the authoritative database state. A failed optional feature must not undo valid financial facts. Conversely, a failed mandatory archive save cannot be reported as a successful closure.

| Failure | Database result | Recovery / user message |
| --- | --- | --- |
| Validation or snapshot persistence fails | Closure rolls back; group remains open | Explain failure; allow retry |
| Commit succeeds, HTTP response is lost | Group closed; archive exists | Reload lifecycle state before retry |
| PDF generation fails | Archive and closure remain valid | Retry export; keep accessible HTML view |
| Notification consumer fails | Closure stays valid; event publication retained | Retry delivery; monitor outstanding work |
| Database is unavailable | No successful mutation claimed | Bounded failure with correlation reference |
| Old snapshot format cannot be read | Do not overwrite stored data | Compatibility reader or supported recovery path |

LOCAL: Spring Modulith event publication persistence and replay of outstanding events on restart are configured. Do not describe this as proof that all failures are automatically retried promptly while the process stays running; validate and document the recovery mechanism.

PROPOSED: measure pending publication age, provide bounded replay/operator guidance, and deduplicate notifications using an event ID and recipient. A user's report is useful feedback but not the sole delivery-recovery strategy.

Archive data needs its own schema version. Archive number, snapshot schema version and PDF layout version answer different questions. Preserve old JSON fixtures and test that later releases can still read and export them.

An archive can be immutable through application rules without being cryptographically certified. A checksum can detect accidental mismatch when anchored appropriately; a hash stored beside editable data does not prove authenticity against an attacker who controls both. Signing is deferred unless a real requirement justifies key management.

<!-- page -->
# 10. Invitation links: required handoff

LOCAL: invitations target an existing account ID and expire logically after seven days. There is no registration-capable invitation link in the inspected model. The requested link feature is important but belongs to the invitation/account owners.

**Proposed first design: a recipient-bound invitation.** An admin supplies an email address; the application issues a single-use invitation link. The recipient opens it, signs in or registers, verifies ownership of the invited address, reviews the group and accepts. Existing accounts may sign in with email when configured; the inviter no longer needs to know a username.

An invitation link grants an opportunity to join. It is not a login credential and must not bypass authentication or reveal group expenses before acceptance. A different signed-in user should see a safe account-switch prompt, without leaking recipient details.

Recommended controls: random unguessable token stored as a digest, expiry, revocation, one-time atomic redemption, attempt limits, configured trusted URL origin, and token redaction in logs. Prevent referrer leakage on the landing page. Keep the pending invitation safely across registration without an arbitrary external return URL. These token controls adapt OWASP recovery-link guidance; the invitation business policy is our design. [S2]

Recheck group state, invitation state, recipient binding and permitted role at acceptance. Default new links to ordinary membership; any admin-grant flow needs explicit owner agreement. Concurrent redemption must not duplicate membership. A GET request from an email preview bot must not consume the invitation.

A broadly shareable bearer link is a different product choice: anyone holding it can attempt to join. Defer it, or require admin approval/use limits; do not silently introduce it as equivalent to a private invitation.

OPEN: adopt recipient-bound email invitation as proposed, or choose a shareable group link. The user has requested links but has not selected this policy.

<!-- page -->
# 11. Security assessment: concrete findings

The inspected design is a reasonable lab foundation, but it is not evidence of production readiness. Findings concern local source and configuration, not a penetration test or inspection of the live Keycloak realm.

| Observation | Assessment and next action | Owner |
| --- | --- | --- |
| Keycloak code flow with PKCE and state | Useful existing authentication protection; preserve and test redirects | Account |
| Backend bearer JWT authentication | Authentication exists; group authorization remains required per object | Account + feature owners |
| Cookie HttpOnly and SameSite=Lax | Present; session/login cookies lack Secure | Account + operations |
| Checked-in verifyEmail=false | Registration is not proof of verified email ownership | Account/invitations |
| Exact Origin check on mutating BFF requests | Existing CSRF defense at the cookie boundary; retain negative tests | Frontend/account |
| Active-member archive guard | Protects current access, but cannot fulfill former-member cutoff | Lifecycle + membership |
| JWT issuer configured | Explicit intended-audience validation not found in inspected configuration; verify/add | Account |

For public access, use HTTPS and Secure cookies, consistent trusted origins and redirect allowlists. Keep a deliberate localhost lab configuration separate. HttpOnly limits JavaScript access; it does not mean the browser never holds the tokens. The current session cookie contains access and refresh tokens. [S3]

The realm allows email login and disallows duplicate emails, but disables verification in the checked-in import. Enable and test verification and email delivery before relying on email-bound invitations. Existing live accounts and realm settings need separate verification. [S4]

Spring's issuer validation does not by itself establish the application's intended audience. Define the accepted audience and test wrong-issuer, expired and wrong-audience tokens. [S5]

The backend disables CSRF because it accepts bearer headers and does not use browser session cookies. That rationale does not remove the need for CSRF defenses in the Next.js cookie-authenticated boundary.

<!-- page -->
# 12. Authorization, privacy and abuse tests

Security must be enforced where data is returned and commands are executed. UI visibility is a convenience, not an authorization boundary. Deny unrecognized access and validate entitlement on each request. [S1]

| Threat | Required check |
| --- | --- |
| Guess another group's archive ID | Reject cross-group access at the backend |
| Former admin submits an old close request | Reject using current active membership and revision |
| Former member receives a full snapshot then UI hides rows | Never send unauthorized later fields |
| User switches accounts in one browser | Invalidate account-scoped query caches and histories |
| Invitation token leaks into logs | Redact token and URL; avoid analytics on token landing routes |
| Oversized search/reason/export request | Bound inputs and workload; give understandable errors |
| Shared cache stores personal archive response | Use deliberate private/no-store response policy and user-scoped application cache |

Historical role labels are evidence, not grants. Identity checks use stable IDs, not duplicate-prone display names. Disambiguate people with a safe account label/reference; do not expose email addresses just to solve a UI ambiguity without a disclosure policy.

Downloaded PDFs may be copied and retained. Explain their historical scope and avoid public guessable download links. Client-side PDF generation is acceptable only after the server has returned the viewer's authorized data; full data must never be sent to a former member for client-side redaction.

Before public rollout, coordinate dependency scanning, secret handling, trusted proxy settings, private database/network ports and restricted detailed health/management endpoints. These are shared operational tasks, not a reason to expand lifecycle into an infrastructure rewrite.

Evidence goal: negative API tests for every archive/readiness endpoint, token validation tests with the account owner, and an explicit former-member fixture containing later backdated expenses, corrections and renamed users. The former member must see none of those updates.

<!-- page -->
# 13. Search and accessible archive navigation

LOCAL: the requested search bar, filters, sorting and page-size controls are implemented in the working tree. The expense list and archive sections use a reusable read-only browser. This does not prove deployment to the VM.

PROPOSED next UX: keep a compact summary at the top, then Expenses, Payments, Changes and Members/Balances sections. Support archive version selection, text search, payer, status and date range filters. Display active filters and matching counts. Differentiate no records, no matches, loading, errors and access restrictions.

The user should be able to select "Edited", "Added" or "Removed" without searching status text. "Edited" describes a logical expense that differs from a selected baseline, not simply an old row with status CORRECTED. Display one current logical expense by default with expandable revision history; the expense owner provides stable revision links.

Accessibility targets: all controls operable by keyboard, visible focus, meaningful labels, status announcements after filtering, predictable focus after dialogs and no color-only indicators. Test narrow screens, zoom and long names. Responsive tables need labelled cells or a suitable card presentation. These targets draw on WCAG guidance; compliance requires testing, not an assertion. [S6]

Use semantic HTML as the accessible primary record. PDF export is complementary; visual polish alone does not establish tagged-PDF or PDF/UA accessibility. Verify reading order and accessibility support of the actual generator before making that claim.

Names need not be globally unique. Archive-only disambiguation exists locally; consistent identity display across invitations, settlement and members remains account/shared-UI work.

Tags are a later optional enhancement, not a substitute for useful search. Coordinate a small explicit taxonomy with the expense owner before adding categories; do not infer private or misleading labels automatically.

<!-- page -->
# 14. PDF comparison: make edits immediately visible

CONFIRMED requirement: the PDF must clearly expose edits, with bold expense titles, an Edited label, comparison to the preceding version and navigation that does not require Ctrl+F.

PROPOSED default: compare selected archive N with archive N-1, naming both versions and dates. Let the archive screen choose another authorized baseline later. For archive 1, say "First archive - no earlier archive baseline"; within-expense revision history can still be shown if available.

At the front, provide a Changes summary with counts of Added, Edited and Removed logical expenses. Include clickable links to changed entries and bookmarks/contents navigation where the selected PDF generator supports them. Offer the same filters in HTML. A static PDF need not pretend to be an interactive web search interface.

**Illustrative layout only - synthetic data, not actual group activity:**

| Expense | Change | Before: archive 1 | After: archive 2 |
| --- | --- | --- | --- |
| **Dinner [EDITED]** | Amount corrected | EUR 40.00 | EUR 44.00 |
| **Groceries [EDITED]** | Title renamed | Supermarket | Groceries |
| **Taxi [ADDED]** | New logical expense | Not present | EUR 12.00 |
| **Tickets [REMOVED]** | Soft-removed | EUR 16.00 active | Removed; excluded from active total |

Each detail entry should show a stable reference, bold title and text badge, editor and correction time where supplied, correction reason where available, and a field-level before/after table. Unknown editor/time must say unavailable; the exporter must not invent them.

Compare using stable logical root ID and predecessor links, never title matching. Distinguish archive-to-archive differences from all intermediate expense revisions: 40 to 44 to 40 is unchanged between archive endpoints but has correction history. Show that history separately rather than hiding it or falsely counting it as an endpoint change.

Payment state changes belong in a separate Payments changes section. They must not be styled as expense edits or treated as new expense spending.

<!-- page -->
# 15. Archive export contract and scale

The export is derived from immutable authorized snapshot data. It is not a live database query whose contents change between pages. Preserve an accessible HTML view alongside the PDF.

| Report section | Content |
| --- | --- |
| Cover/summary | Group, archive number, cutoff, currency, report scope and baseline |
| Changes | Linked summary and before/after fields with text badges |
| Current expense facts | Current logical records and split details at that snapshot |
| Payment history | Parties, amounts, recorded/confirmed/rejected states and times |
| Balances | Individual balances at the relevant snapshot boundary |
| Audit appendix | Earlier revisions, removals, references and known actor/time metadata |

Use repeated table headings, page numbers, consistent monetary formatting and timezone-labelled timestamps. Never add repayments to expense totals or include superseded revisions twice. Long titles, long notes, large participant lists and Unicode names need tests, including a single row too large for a page; a blanket "never split rows" setting can fail in that case.

An export includes all records authorized for the selected snapshot, regardless of current UI search filters. A separately requested filtered export must be labelled partial. For former members, "all" means their restricted departure statement, never the group's full final archive. Comparisons must not reveal changes beyond that cutoff.

LOCAL: fetch archive summaries first, selected detail and its comparison baseline on demand, and reuse immutable versions in the current browser session. Pagination still operates on the selected snapshot's records. Add server record pagination only after measuring; 200 rows alone do not justify a search cluster.

Track archive version, snapshot schema version and optional renderer version independently. A rendered PDF need not have byte-identical metadata every time to contain identical historical facts. If exact binary retention becomes required, retain an authorized server-generated artifact with a separate storage/recovery policy.

<!-- page -->
# 16. Current modular monolith: explain the frameworks

The business backend remains one Spring Boot deployment with explicit modules: account, group, expense, settlement and notification, plus shared value types. Multiple containers for frontend, backend, Keycloak and PostgreSQL do not imply microservices for the business domain.

```mermaid
flowchart TD
  Browser[Browser: React UI] --> BFF[Next.js BFF: session and API proxy]
  BFF --> Keycloak[Keycloak: identity provider]
  BFF --> Backend[One Spring Boot backend: Account, Group, Expense, Settlement, Notification]
  Backend --> DB[(PostgreSQL: local ACID transactions)]
```

| Technology/concept | Why it is used here | Property to explain |
| --- | --- | --- |
| Spring Boot | Application configuration and runtime | Auto-configuration supports the app; domain rules stay explicit |
| Spring Modulith | Module verification and event publication infrastructure | Java package boundaries can be checked; events do not automatically create services |
| JPA + PostgreSQL | Persist aggregates, archives and transactions | Locks and transaction boundaries determine correctness |
| Flyway | Versioned database evolution | Migrations must preserve historical data and compatibility |
| Next.js + React Query | Browser/BFF boundary and cached server state | Cache freshness is not an authority for financial commands |
| OpenAPI | Shared HTTP contract and generated types | Contract changes precede implementation |

Group owns the GroupFinancialHistory port; Settlement implements it using its data and ExpenseHistory. This is dependency inversion: lifecycle asks for facts through an agreed contract instead of reading another module's private tables.

Existing module verification checks the graph. Proposed improvements should add narrow architecture checks only where gaps are demonstrated. Local database transactions remain a major benefit; distributing the same workflow would introduce coordination that is unnecessary for the current demo. [C3, C7, C8]

<!-- page -->
# 17. Quality evidence and acceptance tests

Quality means demonstrated behavior. Targets below are proposed acceptance criteria, not benchmark results or a certification.

| ID | Acceptance evidence | Test level |
| --- | --- | --- |
| LC-01 | Equal active admins can act; members/former admins cannot | Domain + API |
| LC-02 | Every balance zero; pending/unbooked changes prevent close | Integration |
| LC-03 | Concurrent closes create exactly one archive | PostgreSQL concurrency |
| LC-04 | Close versus expense has a valid serialized outcome | Cross-owner integration |
| LC-05 | Archive write failure leaves no partial closure/history | Fault-injection integration |
| LC-06 | Reopen and reclose preserve old snapshot facts | Integration + browser |
| LC-07 | Former view ignores later/backdated records and later edits | Authorization integration |
| LC-08 | PDF shows Edited, before/after and navigable change entries | Export structure + rendered review |
| LC-09 | Search/filter/page work together; export stays complete | Component + browser |
| LC-10 | Failed notification is recoverable without duplicates | Event/recovery integration |
| LC-11 | Old schema fixture still renders in a later version | Compatibility test |
| LC-12 | Unauthorized group/archive IDs never disclose data | Negative API tests |

Use existing JUnit/Testcontainers for real persistence, Vitest/Testing Library for components, and Playwright for complete journeys. Retain tests that verify behavior rather than duplicating implementation details.

Proposed reproducible dataset: 200 logical expenses, 200 payment records, five archive versions, duplicate names, long notes, revised/removed records and one former member. Record browser, machine, image SHA and dataset size with results.

Start measurement targets at p95 under one second for archive summary/detail requests on the agreed lab setup and PDF completion within five seconds for the fixture. Treat them as hypotheses to measure and refine, not guarantees. Report payload bytes, database queries and export memory as well as elapsed time. Keyboard-only navigation and a narrow viewport are release checks.

<!-- page -->
# 18. Observability, deployment and proxy roles

Proposed lifecycle telemetry: close/reopen duration, outcome counts, processing-pending counts and event-publication age. Use request correlation IDs in structured logs. Keep personal financial notes and tokens out of routine logs; avoid user/group IDs as metric labels. A durable audit record answers who changed a group, while operational telemetry answers why a request failed. [C4, C5, C6]

LOCAL deployment files distinguish image publication from deployment. The checked-in deploy workflow supports scheduled polling and a manual trigger. A successful skipped run can mean no eligible publication was selected. It does not establish that new containers were installed. Verify the requested source SHA, published image and running image before declaring success.

Desired path: feature branch -> reviewed PR -> passing main build/publication -> deployment selects the eligible image -> Compose updates -> readiness and smoke checks -> record running SHA. Automatic deployment can coexist with PR review. VS Code can run Git and workflow commands; it does not eliminate remote permissions or CI checks.

**Proxy terminology:** the Next.js BFF forwards browser API requests to the backend, so an application proxy exists. The documented lab access uses SSH local port forwarding through a jump host; that is a tunnel, not evidence of an HTTP reverse proxy. Firefox SOCKS configuration is another separate mechanism. The inspected files do not establish a deployed Nginx/Caddy/Traefik ingress or the live cloud routing configuration.

Coordinate HTTPS ingress and trusted forwarded-header configuration with operations for public access. Preserve loopback-only lab ports and avoid exposing database/management ports unnecessarily.

Add release evidence rather than more deployment tools: version display, health plus a non-destructive authorized smoke check, migration compatibility, backup/restore exercise, and rollback instructions. Reverting an image alone does not undo a database migration. A green health endpoint also does not prove lifecycle works. [C5, C6]

<!-- page -->
# 19. Transformation: service choices and patterns

This is a proposed target and explanation for the presentation, not a current implementation instruction. Select boundaries by ownership and consistency needs, not one service per entity or one container per diagram box.

| Candidate service | Owns | Why / extraction order |
| --- | --- | --- |
| Notification | Delivery attempts, inbox, recipient deduplication | First: asynchronous side effects; failure need not block financial writes |
| Group | Membership, invitations, lifecycle, archive and departure statements | Cohesive authority and historical access rules |
| Finance | Expenses, revisions, payments and ledger | Keep tightly coupled financial consistency together initially |
| Identity provider | Authentication and credentials in Keycloak | Existing external component, not a new custom password service |

Account profile logic can remain a module within Group initially. Expense and Settlement remain modules inside Finance; this avoids immediately turning reversal/replacement and ledger booking into distributed transactions. Archive/PDF need not become an independent service.

Selected patterns: incremental extraction through existing APIs; private service data ownership; transactional outbox for publication; idempotent consumers; timeouts and bounded retries; persisted process coordination for distributed closure. Read models may be eventually consistent for display, but a stale read must not authorize closure.

A broker is justified when a separately deployed consumer needs durable asynchronous delivery. Choose one after evaluating team familiarity and delivery/ordering requirements; no broker is needed merely to rename in-process events. Do not promise exactly-once effects from transport alone.

Defer Kubernetes, service mesh, full event sourcing, a dedicated search engine and multiple messaging platforms until a measurable operational need exists. A saga coordinator becomes justified by actual cross-service consistency, not by the desire to name more patterns. This follows the tradeoffs in the architecture spectrum and outbox material. [C8]

<!-- page -->
# 20. Proposed resulting architecture

```mermaid
flowchart TD
  Browser[Browser] --> BFF[Next.js BFF]
  BFF --> Keycloak[Keycloak]
  BFF --> Group[Group service and private database]
  BFF --> Finance[Finance service and private database]
  Group -->|Close protocol| Finance
  Group -->|Outbox| Broker[Durable event broker]
  Finance -->|Outbox| Broker
  Broker --> Notification[Notification service and private database]
```

The browser uses the existing Next.js BFF. It calls Group for lifecycle/membership and Finance for expenses/payments. Each business service validates tokens and its own authorization; a gateway is not the sole security boundary. Keycloak remains the identity provider.

Each service owns its tables and credentials. Separate logical databases on the same PostgreSQL host can be an initial deployment choice, but services must not share table writes or use cross-service joins. Independent database operations become a deliberate responsibility after extraction.

Group coordinates closure and stores the completed archive. Finance supplies a fenced, committed financial snapshot. Notification consumes committed business events through a broker and owns delivery retries. Responses and events carry correlation/operation IDs and schema versions.

Current monolith event objects should not be exported blindly. Define stable integration schemas with event ID, aggregate ID, aggregate version, timestamp and necessary payload. Avoid broadcasting full financial snapshots to notification consumers. Deduplicate by event/recipient and handle out-of-order aggregate versions deliberately.

Authorization deserves explicit design: stale membership projections cannot permit a removed member to write. For the first extraction, a Group authorization/fencing contract with Finance should establish current permission and the lifecycle generation; timeout fails closed. Any later caching needs bounded revocation semantics and tests.

The diagram is a target decomposition, not a claim of independent scaling or availability already achieved. Extraction adds network failures, deployment coordination, service credentials, schema compatibility and more operational work. Those costs must appear beside the benefits in the presentation.

<!-- page -->
# 21. Distributed closure: the difficult part

A transaction annotation cannot span independently owned databases. Copying the existing close method into two services would break its consistency guarantee. The transformation therefore needs a durable, recoverable close protocol.

1. Group checks admin/revision and persists a close operation ID plus a monotonically increasing fencing generation. It blocks conflicting membership and lifecycle operations. The user-facing states can remain OPEN/CLOSED with an explicit "Closing in progress" operation status.
2. Finance accepts the idempotent PrepareClose command. Under its local lock it fences new financial writes, drains or refuses outstanding booking, checks pending payments and balances, then persists an immutable financial snapshot and its operation reference. Pre-fence accepted writes must be included.
3. Group obtains that exact prepared snapshot, captures its local membership/name metadata and atomically stores the full archive, CLOSED status and lifecycle entry. The group-side fence prevents the membership boundary from moving while this occurs.
4. Group publishes closure through an outbox. Finance records the closed generation and keeps the write fence. Notification delivers authorized messages independently.

If Finance finds nonzero balances, abort the operation explicitly and resume only after the matching abort is acknowledged. If Group fails before final commit, retry/status queries resolve whether the archive exists. If Group commits but acknowledgement is lost, retry finalization; do not reopen or remove the fence merely because a timeout elapsed.

An operator/reconciler needs visibility of stuck operations. Commands use operation IDs and generation checks so an old abort cannot unlock a newer closure. Reopen requires a corresponding coordinated protocol; never advertise writable OPEN while Finance still denies writes, or permit Finance writes while Group still regards the group as closed.

This is a proposed orchestrated process with local transactions, outbox delivery and semantic compensation. Its compensation releases an uncommitted operation's fence; it never erases confirmed payments or rewrites committed archives. Departure snapshots require a comparable consistent boundary and must be validated before membership extraction.

<!-- page -->
# 22. Prioritized execution and documentation

| Priority | Work package | Completion evidence |
| --- | --- | --- |
| P0 | Agree remaining policies and ownership | Signed-off model, no competing expense/invitation implementation |
| P0 | Security gaps before public links | Verified email flow, HTTPS cookie profile, object access and audience tests |
| P1 | Lifecycle readiness and race/rollback tests | Clear blockers and real database guarantees |
| P1 | Former-member departure checkpoint | No later-data leakage; membership integration tests |
| P1 | PDF change summary and schema compatibility | Before/after sample, navigation, preserved old fixtures |
| P2 | Selective archive loading and accessibility | Measured dataset results and keyboard/mobile review |
| P2 | Recovery/observability and browser journey | Traceable errors, replay demonstration, working demo |
| Future | Staged microservices extraction | Contract and failure tests before each cutover |

Transformation sequence: establish module/API contracts and baseline tests; extract Notification with outbox and deduplication; prepare Finance ownership and stable integration schemas; backfill its data with counts/checksums and reconcile; implement fencing/closure coordination; switch one authoritative write path during a controlled cutover; verify rollback and recovery before removing old code. Avoid independent dual writes to two databases.

Keep Group and its archive close together until the consistency protocol is proven. A rollback after new writes may need reverse migration or forward repair; do not assume routing to the old service is sufficient.

Documentation deliverables: update the domain rules and diagram when approved behavior changes; update OpenAPI before endpoint changes; record architecture decisions, ownership, transition table, compatibility policy, test matrix and operational recovery instructions. This report is the proposed consolidated baseline; it does not retroactively make pending requirements implemented.

OPEN decisions: correction-only reopening versus general OPEN; recipient-bound versus reusable invitations; rejoin and pre-join archive access; policy for missing historical departure records. The confirmed former-member cutoff and equal-admin rule are not open questions.

<!-- page -->
# 23. Presentation and demo script

Suggested narrative: "We kept one modular backend to preserve simple transactions. We improved lifecycle quality through explicit invariants, historical permissions and measurable evidence. Our extraction plan explains what becomes harder when those boundaries cross a network."

| Segment | Demonstration / explanation |
| --- | --- |
| Product and scope | Explain OPEN/CLOSED, equal admins, automatic archive on explicit closure |
| Monolith architecture | Walk browser -> BFF -> modules -> database; show the financial-history port |
| Workflow | Show a closure blocker, settlement, successful closure, archive download |
| Correction cycle | Reopen with reason, use expense owner's correction, settle difference, reclose |
| Findability | Search/filter a large fixture; show Edited labels, before/after fields and linked PDF navigation |
| Historical privacy | Former member sees departure-limited information when implemented |
| Engineering evidence | Concurrency/rollback tests, immutable prior archive, failure correlation |
| Transformation | Explain service choices, target diagram and prepare/finalize closure protocol |
| Tradeoffs | Discuss operational cost, ownership and why particular tools were deferred |

Label each demo capability honestly. Do not demonstrate an unimplemented requirement through slides while describing it as a working feature. Use synthetic accounts and data, precheck the running image SHA, and keep screenshots/video only as a labelled fallback for infrastructure failure.

Every team member should explain authentication versus authorization; module versus service; transaction versus event publication; polling/cache versus authoritative state; image publication versus deployment; and why archive snapshots are immutable while current working data can change.

Good defense questions: Why is a zero group total insufficient? Why can a stale revision not close a later cycle? Why does a former-member view need a snapshot rather than a date filter? Why can notification fail without undoing closure? Why keep Expense and Settlement together in Finance first? Why is a distributed close operation more complex than a local transaction?

Suggested pacing: roughly half the presentation on the working product and its evidence, and half on technical explanation and transformation, adjusted to the actual time allocation. The course has not supplied a time limit in this conversation.

<!-- page -->
# 24. Sources, evidence and limits

Course references use PDF page positions. They support concepts; service boundaries and proposed acceptance targets are project decisions.

- [C3] 03.TechStack.pdf, pages 43-44 and 48: Spring transactions, tests and build automation.
- [C4] 04.Cloud native and virtualization.pdf, pages 8, 11 and 45-46: isolation, observability and immutable infrastructure.
- [C5] 05.Container.pdf, pages 48, 52, 57, 59 and 64: build/release/run, configuration, parity, logs and disposability.
- [C6] 06.DevOps.pdf, pages 11, 13, 16 and 19: incremental change, pipeline checks, telemetry and delivery/deployment distinction.
- [C7] 07.Microservices.pdf, page 45: start with a monolith and focus on modularity.
- [C8] 08.Microservices patterns.pdf, pages 2, 17, 20 and 23-30: architecture tradeoffs, outbox, local transactions and distributed coordination.

Primary security/accessibility references checked 25 November 2026:

- [S1] [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): server-enforced permissions and deny-by-default.
- [S2] [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html): token safety principles adapted to invitations, not an invitation specification.
- [S3] [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): HTTPS and cookie protection.
- [S4] [Keycloak Server Administration](https://www.keycloak.org/docs/latest/server_admin/): email verification and account/login configuration.
- [S5] [Spring Security JWT Resource Server](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html): issuer/time validation and intended-audience validation.
- [S6] [W3C WCAG 2.2 Understanding](https://www.w3.org/WAI/WCAG22/Understanding/): keyboard access, reflow and status messages.

Local evidence: GroupArchiveService, GroupFinancialHistoryImpl, GroupLifecycleIntegrationTest, ModularityTests, RecordBrowser, ArchiveBrowser, archiveReport, SecurityConfig, session.ts, backend.ts, sharewise-realm.json, compose.deploy.yml and sharewise-deploy/.github/workflows/deploy.yml. Paths are relative to the corresponding repository; the editable source sits in docs/specs/2026-11-25-lifecycle-quality-review/design.md.

Limits: selective source/configuration review, no live VM inspection and no full security audit. The implementation update below separates fresh verification from earlier recorded evidence. Proposed features remain proposals until implemented, reviewed, tested and deployed. The generated companion PDF is visually reviewed separately from the application's own archive generator.

<!-- page -->
# 25. Implementation update: 26 November

The approved lifecycle subset is implemented locally. The modular monolith and existing OPEN/CLOSED rules remain in place. No production deployment was performed.

| Change | Purpose and technical concept |
| --- | --- |
| Closure readiness | Server explains blockers; close repeats checks under transaction and locks. A preview is advisory, not permission to close later. |
| Selective archive reads | Poll metadata, load selected snapshot and previous version on demand, then cache immutable data. Reduces repeated history transfer. |
| Snapshot compatibility | Schema 1 is explicit for new snapshots; missing legacy version defaults to 1 without rewriting persisted history. |
| Searchable comparisons | Follow correction IDs, group logical expenses, show before/after fields and retained intermediate revisions. Titles are not identifiers. |
| Navigable PDF | Bold Edited/Added/Removed labels, linked contents and change index, detailed records and history appendix. Export ignores UI filters. |
| Consistency evidence | Real-database concurrent closure, expense-versus-close and forced archive-persistence rollback tests. |
| Lifecycle telemetry | Timers record committed/rolled-back outcomes after transaction completion, without personal or group identifiers. |

**Review boundaries:** departure-limited access is not enabled until the membership owner atomically captures a departure checkpoint. Invitation links, account hardening, expense mutations and payment Confirm/Reject UI remain coordinated tasks. No replacement implementations were added for those owners.

**How to demonstrate:** open a group, inspect closure blockers, close after settlement, download version 1, reopen with a reason, correct through the existing expense flow, settle and close again. Select version 2, open Changes and revisions, filter Edited and follow the PDF change-index links. Verify version 1 remains unchanged.

**Verification:** fresh outcomes and remaining validation limits are recorded in implementation.md and plan.md. Application PDF stress data contains 200 active expenses and 201 payments, with duplicate names and a long note. It renders to 29 pages with 47 valid internal links; this is layout evidence, not a load-test or accessibility certification.
