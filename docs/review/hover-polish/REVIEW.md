# Review: hover polish

Branch `feature/ui-hover-polish`. Before: the group tabs lifted on hover inside a sideways-scrolling row and were cut
off, several links and the top navigation had no hover, and destructive actions looked like harmless ones. Now: every
clickable element has one fitting, coloured hover that reads in both themes. New: the utilities `btn-danger`, `chip`,
`link-action` and the tokens `--on-negative`, `--chip-hover`, `--on-chip-hover`. Frontend only: no backend, contract or
migration change.

## Features and where to start

Everything starts in `frontend/src/app/globals.css`: each utility is defined there once, and components only name it.

| What the user sees | Defined in `globals.css` | Used in (`frontend/src/`) | How it was checked |
|---|---|---|---|
| **Tabs, filters, split strategy and top bar react without moving** | `@utility chip` (selected from `aria-selected`, `aria-pressed`, `aria-current` or a checked radio) | `components/GroupDetail.tsx`, `PaymentHistory.tsx`, `ExpenseForm.tsx`, `MainNav.tsx`, `AuthBar.tsx` | screenshots, tab row at 390 px |
| **Destructive actions are red** | `@utility btn-danger`, token `--on-negative` | `ExpenseList.tsx`, `MemberList.tsx`, `LeaveGroup.tsx`, `Inbox.tsx`, `SettleUpTab.tsx`, `GroupLifecycle.tsx` (`final` flag) | contrast script |
| **Other actions hover teal** | `@utility btn-secondary` (changed hover) | unchanged call sites | contrast script |
| **Text buttons and back links turn teal** | `@utility link-action` | `GroupHero.tsx`, `GroupList.tsx`, `Inbox.tsx`, `NewExpense.tsx`, `CorrectExpense.tsx`, `app/groups/new/page.tsx` | screenshots |
| **Count badges stay visible on a hovered chip** | – (`ring-2 ring-surface` on the badge) | `MainNav.tsx`, `GroupDetail.tsx` | screenshots |

```mermaid
stateDiagram-v2
  [*] --> Rest
  Rest --> Hover: pointer over (not selected)
  Hover --> Rest: pointer leaves
  Rest --> Selected: aria-selected / aria-pressed / checked radio
  Selected --> Selected: hover changes nothing
```

## Know these before you read

- **`chip` never moves on hover.** A row with `overflow-x-auto` also clips vertically, so the lifted tab was cut off.
- **The tab row has `-m-2 p-2`.** The padding gives the focus ring room inside the scrolling row; the margin cancels it.
- **Dark mode has its own chip hover tokens.** Yellow mixed into dark navy looked olive; dark uses lighter navy with yellow text.
- **`--on-negative` is navy in dark mode.** White on the dark theme's coral red only reaches contrast 2.0.
- **No new tests.** Only CSS and class names changed, and convention 04 forbids querying by class; checked by a contrast script (WCAG, both themes) and screenshots.
- Full reasons: `docs/specs/2026-12-03-ui-hover-polish/design.md`; the rule for new buttons: `docs/conventions/04_FRONTEND.md` section 5.

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D main...HEAD -- frontend/src/app/globals.css                # the whole look: a good first read
$D main...HEAD -- frontend/src/components                     # the class swaps
git show 3d2e6a1                                              # the main commit with its message
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npm run dev    # then hover in light and dark mode
```

## Open

- Hover sticks after a tap on a phone (the red Remove stays red); a fix would be `@media (hover: hover)`.
- "Waive debt" is not red, which is a product call; also the logo link has no hover.
- Doc 04's token list does not name the three new tokens.
- Screenshots came from a test page with the real built CSS, not from the signed-in app.
