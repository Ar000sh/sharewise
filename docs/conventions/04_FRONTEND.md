# 04 Frontend (Next.js, TypeScript)

Stack: Next.js (App Router, `src/` layout), React, Tailwind, Vitest + Testing Library, Playwright. Formatting is whatever `npm run lint` accepts; there is no second formatter.

## 1. Folders and file names

```
src/
  app/                 routes only: page.tsx, layout.tsx, route.ts (no business logic)
    api/<endpoint>/route.ts      one route handler per backend endpoint
  components/          React components, one per file, PascalCase.tsx, test beside it (Name.test.tsx)
  lib/                 plain TypeScript: api.ts, errors.ts, money.ts, session.ts, useApi.ts …
  api/schema.d.ts      GENERATED from docs/api/openapi.yaml (npm run gen:api); never edited by hand
e2e/                   Playwright specs (*.spec.ts)
```
- Components: `PascalCase.tsx`, one exported component per file, named like the file. Hooks: `useThing.ts`. Plain modules: `camelCase.ts`.
- Route handlers mirror the backend path (`/api/groups/{groupId}/expenses` → `src/app/api/groups/[groupId]/expenses/route.ts`), each starts with `await connection()` and forwards through `proxyToBackend`. One exception: an *aggregating* handler that has no single backend endpoint (`/api/inbox` asks `/invitations`, `/notifications` and `/me/settlement-payments` and merges the answers, so the inbox page needs one call) is named after what it serves, still calls the backend only through `proxyToBackend`, and passes a 401 of the modulith on unchanged. A 401 of a moved service alone counts as a failed part, and a part from a moved service gets `SERVICE_TIMEOUT_MS`, so one service in trouble neither signs anybody out nor holds up the page.

## 2. API access and types

- **Only `api<T>(path)`** (`lib/api.ts`) talks to the backend from the browser; **only `proxyToBackend`** (`lib/backend.ts`) talks to it from a route handler. No other `fetch` of the backend, no CORS. One exception: the sign-in callback (`/api/auth/callback`) calls `/me` directly, because the brand-new token is not in a cookie yet.
- `proxyToBackend` also does the authentication: a request other than GET or HEAD whose `Origin` is not `APP_URL` is answered `403` with the frontend-only code `FORBIDDEN_ORIGIN` and never reaches the backend (CSRF, F2); the bearer token is the access token from the session cookie; an access token with less than 30 seconds left is refreshed first (one refresh at a time per refresh token) and the new tokens are set on the response; a refresh that fails clears the cookie and answers `401 UNAUTHENTICATED`.
- Types come from the contract: `components["schemas"]["Expense"]`. Do not hand-write a type that the contract has.
- Field names in the UI are the contract's (= the diagram's): `paidBy`, `totalAmount`, `participantId`, `owedShare`, `netBalance`. No renaming in components.
- The session (Keycloak access + refresh token) lives in the httpOnly cookie `sw_session`, set and cleared by the `/api/auth/*` route handlers (OIDC code flow with PKCE; no password form of our own). Components never read or write it.

## 3. Money

Amounts in the API are decimal strings (`"900.00"`). All parsing, formatting and arithmetic for them lives in **`lib/money.ts`** and nowhere else: user input → `parseEuro`, display → `formatEuro`, share previews → integer-cent helpers inside that file. No `parseFloat`, no `Number(amount)`, no floating point on money, no `toFixed` outside `money.ts`. Tests: `0,10`, `19.99`, a thousand separator is rejected, three decimals are rejected.

## 4. Errors and loading

- Every failed call ends in `ApiError`. Display text comes from `messageFor(error)` (`lib/errors.ts`), which maps each contract `code` (plus `BACKEND_UNREACHABLE`, `NETWORK_ERROR`) to a sentence and falls back to the server `detail`. Adding a contract `ErrorCode` means adding its message there.
- A page never renders blank on failure: errors show the `ErrorBanner`. Loading shows "Loading…".
- A `401` anywhere sends the visitor to `/login?next=<path>`, in one place: `api()` (`lib/api.ts`), which still throws, so no caller handles a 401 on its own. `next` and `returnTo` are only ever read through `safeReturnTo` (`lib/session.ts`).
- Balances are eventually consistent: after an own write (an expense, a payment, a waiver) the open tab re-fetches and re-checks for a short, bounded time (`useLookAgain`), because the ledger books the change a moment after it was saved. Other members' changes arrive because the open group page asks again every 10 seconds and on window focus (`useApi(path, { poll: true })`). Never assume the new balance is there immediately.

## 5. Components

- Client components say `"use client"` on the first line; keep server components (pages, layouts) free of state and effects.
- State: local `useState`; server data only through `useApi`, which is TanStack Query (`lib/useApi.ts`, client defaults in `lib/queryClient.ts`). No client state library. Component tests render inside `renderWithQueryClient` (`lib/renderWithQueryClient.tsx`).
- Forms are controlled, labelled (`<label>` text is what Playwright and screen readers use), validate on submit, and disable the submit button while busy.
- Styling with Tailwind utility classes; a layout must work at phone width. Six named utilities in `globals.css` hold what every screen repeats, each with its hover: `btn-primary` (the one strong action of a form), `btn-secondary` (every other action), `btn-danger` (an action that removes or ends something: remove, leave, reject, decline, archive; also the confirm button of its dialog), `chip` (a choice among siblings: tabs, filters, the split strategy, the main navigation; selected through `aria-selected`, `aria-pressed`, `aria-current` or a checked radio inside it, and it never moves on hover because it may sit in a scrolling row), `link-action` (a text button or a back link), `card` (a raised surface for a form or a list of rows). A clickable element uses one of them, not its own `hover:` classes; the one exception is a whole list row that is a link (the group list), which tints with `hover:bg-surface-2`. Text fields, selects, checkboxes, borders and the focus ring get their look from `globals.css` too, so a component gives an `<input>` layout classes only.
- **Colours and dark mode.** The page follows the browser's light or dark setting. Every colour is a token in `globals.css` (the "Journey" theme, design `docs/specs/2026-11-23-ui-journey/design.md`) with a light and a dark value that switch in `prefers-color-scheme: dark`; `color-scheme: light dark` lets form controls follow. So:
  - Use the tokens, never fixed black, white or grey: page `bg-background`, raised surfaces `bg-surface`, tinted fills `bg-surface-2`, text `text-foreground`, quiet text `text-muted`, borders `border-line` (the default), money and state `text-positive` / `text-negative`, accent `bg-accent` with `text-on-accent`, warnings `bg-warning` with `text-on-warning`, avatars `bg-person-1` to `bg-person-5`. A token needs no `dark:` variant.
  - Money direction is never shown by colour alone: a sign and words ("is owed", "owes") go with `text-positive` / `text-negative`.
  - A fixed-palette background (`bg-red-600`, `bg-red-50`) always brings its own text colour in the same class string. A background without a text colour inherits the page's, which is unreadable on a light fill in dark mode (the inbox dropdown had `bg-white` and showed pale text on white).
  - A fixed-palette coloured text (`text-red-700`) needs a `dark:` counterpart (`dark:text-red-400`), unless it sits on its own fixed background. Prefer the tokens, which need neither.
  - New UI is looked at in **both** modes before it is called done (browser or OS setting; a Playwright run can use `colorScheme: "dark"`).
  - Checked by `src/lib/themeRules.test.ts`, which scans every component and page; it fails with the file and the offending class string.
- Text in the UI is English, sentence case, and uses the glossary (`docs/domain/Ubiquitous_Language.md`): "group", "expense", "paid by", "split between" (modes "Equally", "Exact amounts", "Percentages"), "balance". Not "payer", "bill" or "user" for a group participant.
- No `console.log`, no commented-out code, no `any` (use `unknown` and narrow), no `// @ts-ignore`.

## 6. Tests

| Level | Tool | Rule |
|---|---|---|
| Unit (`lib/*`) | Vitest | pure functions: money, errors, `safeReturnTo`, session cookie |
| Component | Vitest + Testing Library | one file per component; mock `@/lib/api`; query by role and label, not by class or test id; assert the message a user reads |
| Route handler | Vitest (`@vitest-environment node`) | `fetch` mocked; assert target URL, method, forwarded headers and the cookie handling |
| Journey | Playwright (`e2e/`) | fresh users per run (unique emails); no fixed sleeps; assertions retry |

Test names are sentences about behaviour (`callbackWithAWrongStateSetsNoSessionCookie`). Run: `npm run lint && npm run typecheck && npm test && npm run build`, and `npm run e2e` with the backend running.

## 7. Dependencies and tooling

- A new dependency needs a reason in the commit message. Prefer the platform and what is already installed.
- `package-lock.json` is committed and changed only by `npm install <pkg>` / `npm ci`. On Windows `npm install` can drop optional platform packages from the lock file: check `git diff package-lock.json` before committing and never commit a lock file that lost other platforms' entries.
- `typecheck` runs `next typegen` first, so a fresh checkout works.
