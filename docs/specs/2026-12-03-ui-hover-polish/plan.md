# UI hover polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every clickable element gets a fitting, coloured hover that stays inside its container and reads well in both themes.

**Architecture:** Three new named utilities (`btn-danger`, `chip`, `link-action`) and a teal hover for `btn-secondary` in `globals.css`; components only swap class names. No behaviour change.

**Tech Stack:** Tailwind 4 `@utility`, CSS `color-mix`, Next.js 16.

**Spec:** `docs/specs/2026-12-03-ui-hover-polish/design.md`

## Global Constraints
- Colours only through theme tokens; no fixed colour in a component (`themeRules.test.ts`).
- New token `--on-negative`: `#ffffff` light, `#11283f` dark, exposed as `--color-on-negative`.
- Transitions 150 ms ease; `prefers-reduced-motion: reduce` drops the transform.
- `chip` never moves (no transform), so it cannot leave a scrolling row.
- Component tests query by role and label; class changes must not need test changes.
- Keep line endings (edit tools only); check `git diff --stat`.

## Review Focus
- A tab row that scrolls sideways at phone width: the hovered tab is not clipped and no vertical scrollbar appears (screenshot at 390 px, Task 2).
- A disabled `btn-danger` (busy): no lift and no red fill on hover, same as the other buttons.
- Dark mode `btn-danger` hover: navy text on coral, not white (screenshot, Task 2).
- Keyboard focus on a chip or link: the focus ring is still visible over the tint.
- A selected tab or current nav entry keeps its selected look while hovered (no yellow tint over navy).

---

### Task 1: The styles and their use

**Files:**
- Modify: `frontend/src/app/globals.css` (tokens, `btn-secondary` hover, new `btn-danger`, `chip`, `link-action`, base-layer hover rules, reduced-motion rule)
- Modify: `frontend/src/components/GroupDetail.tsx:61`, `PaymentHistory.tsx:54`, `MainNav.tsx:28`, `AuthBar.tsx:23` → `chip`
- Modify: `ExpenseList.tsx` (Remove, Remove expense), `MemberList.tsx` (Remove, Remove name), `LeaveGroup.tsx` (both), `Inbox.tsx` (Reject, Decline), `SettleUpTab.tsx` (Reject payment, Reject with reason), `GroupLifecycle.tsx` (archive trigger and confirm only) → `btn-danger`
- Modify: `GroupHero.tsx:70`, `GroupList.tsx:57`, `Inbox.tsx:73`, `app/groups/new/page.tsx:8`, `CorrectExpense.tsx:34`, `NewExpense.tsx:31` → `link-action`
- Modify: `docs/conventions/04_FRONTEND.md` section 5 (name the six utilities)

**Interfaces:**
- Produces: utilities `btn-danger`, `chip`, `link-action`; colour `on-negative`.

- [ ] **Step 1:** In `globals.css` add `--on-negative` to both `:root` blocks and `--color-on-negative` to `@theme inline`.
- [ ] **Step 2:** `btn-secondary` hover: `border-color: var(--color-positive)`, background `color-mix(in srgb, var(--color-positive) 14%, var(--color-surface))`, keep lift and shadow; add `border-color` to its transition.
- [ ] **Step 3:** Add `@utility btn-danger`: the `btn-secondary` shape with `--color-negative` border and text; hover lifts 2 px, fills `--color-negative`, text `--color-on-negative`; same `:active` and `:disabled` as the others.
- [ ] **Step 4:** Add `@utility chip`: `inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-4 font-bold`, border `--color-line`, background `--color-surface`, transitions on colour, background, border. Hover when not selected: background `color-mix(in srgb, var(--color-accent) 30%, var(--color-surface))`, border `--color-accent`. Selected (`[aria-selected="true"]`, `[aria-pressed="true"]`): navy fill (`--color-foreground` background and border, `--color-background` text). Current (`[aria-current="page"]`): `--color-surface-2` background, border `--color-line`. Nav and profile chips pass `border-transparent bg-transparent` so the top bar stays flat at rest.
- [ ] **Step 5:** Add `@utility link-action`: bold, underline, `text-underline-offset: 3px`, transition colour and `text-decoration-thickness`; hover: `--color-positive`, thickness 3 px.
- [ ] **Step 6:** Remove the `[role="tab"]` entries from the base hover layer and the reduced-motion list; add `.btn-danger` to the reduced-motion list.
- [ ] **Step 7:** Swap the classes in the components listed above; drop the inline classes that `chip` now holds (selection colours, `min-h-11`, `rounded-full`, `border-2`, `px-*`, `font-bold`).
- [ ] **Step 8:** Update `04_FRONTEND.md` section 5: "Six named utilities… `btn-danger` (an action that removes or ends something), `chip` (tabs, filters, navigation), `link-action` (a text button or back link)".
- [ ] **Step 9:** Run `npm run lint && npm run typecheck && npm test && npm run build` in `frontend/`. Expected: all green, no test changed.
- [ ] **Step 10:** Commit `feat(frontend): coloured hover for every button, chip and link`.

### Task 2: Look at it in both themes

- [ ] **Step 1:** Run the contrast script (values in the design) once more against the final token values. Expected: all `ok`.
- [ ] **Step 2:** Start the stack (`RUNNING.md`), open the group page, Settle up, Inbox and the Remove dialog in light and dark, at desktop and 390 px width, with a tab, a chip, a secondary, a danger button and a link hovered; screenshot each.
- [ ] **Step 3:** Fix what looks wrong in `globals.css` only; rerun the gate; commit `fix(frontend): ...` if anything changed.
