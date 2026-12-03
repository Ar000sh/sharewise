# UI hover polish: every clickable element gets a fitting, coloured hover

## Intent
Every button, tab, chip and link shows on hover that it can be clicked, in a way that fits what it does, in both themes.
Two problems today: the group tabs lift by 2 px on hover inside a sideways-scrolling row (`overflow-x-auto`), which also
clips vertically, so the lifted tab is cut off or brings up a scrollbar; and the top navigation, the profile link, the
back links, the underlined text buttons and the payment-history filters have no hover at all. All actions are yellow or
navy outline, so a destructive action (Remove, Leave, Reject) looks like a harmless one.

## Goals, non-goals
- Goals: one named style per kind of clickable element, defined once in `globals.css`; colour that carries meaning
  (red for destructive, teal for neutral hover, yellow for navigation and tabs); smooth transitions; both themes readable.
- Non-goals: no change to behaviour, data, the contract or the layout of any screen; no new dependency.
- Anti-goal: hover effects that move an element out of its container (the tab bug), or a colour that is unreadable in one theme.

## Approaches
| | Approach | Trade-off |
|---|---|---|
| **1 (chosen)** | Named utilities in `globals.css` (`btn-danger`, `chip`, `link-action`, teal hover on `btn-secondary`); components name them | one place per look, follows the existing `btn-primary` / `btn-secondary` / `card` pattern (04, section 5) |
| 2 | Tailwind `hover:` classes in each component | the same hover in ~15 places, drifts with the next button |
| 3 | Global selectors (`nav a:hover`, `[role=tab]:hover`) | no component change, but the markup no longer says why it looks so; the tab bug came from such a rule |

## The design
| Style | Used for | Rest | Hover |
|---|---|---|---|
| `btn-primary` | the one strong action (unchanged) | yellow fill | lift 2 px, yellow glow (as today) |
| `btn-secondary` | every other action | navy outline | lift 2 px, teal border, teal 14 % tint, soft shadow |
| `btn-danger` (new) | destructive actions: Remove (expense, member), Leave group, Reject (payment), Decline (invitation), Archive group; both the button that opens the dialog and the confirm button in it | red outline, red text | lift 2 px, red fill, `on-negative` text |
| `chip` (new) | group tabs, payment-history filters, top navigation, profile link | surface fill, line border; selected or current: navy fill (tabs, filters) or tinted (nav) | **no movement**: yellow 30 % tint and yellow border fade in |
| `link-action` (new) | underlined text buttons and "← Back" links | bold, underlined | teal text, thicker underline |

- New token `--on-negative`: `#ffffff` light, `#11283f` dark (white on the dark theme's coral `#ff9d8f` is too weak).
- All transitions 150 ms on colour, background, border, shadow and transform. With `prefers-reduced-motion: reduce`
  the transform is dropped and colours switch at once (extends the existing rule).
- The old base-layer hover rules for `[role="tab"]` are removed; radios and checkboxes keep theirs.
- The "selected" look of a chip comes from `aria-selected="true"`, `aria-pressed="true"` or `aria-current="page"`, the
  attributes the components already set, so no second class says the same thing.

## Contrast (checked by script, WCAG ratios, text needs 4.5)
| Pairing | Light | Dark |
|---|---|---|
| text on chip hover tint | 13.15 | 7.58 (yellow text on `#1c3a57`, see below) |
| text on `btn-secondary` hover tint | 12.25 | 9.36 |
| red text of `btn-danger` on page / surface | 6.28 / 6.57 | 8.68 / 7.31 |
| `on-negative` on red fill | 6.57 | 7.48 |
| teal `link-action` hover on page / surface | 5.82 / 6.09 | 9.95 / 8.37 |

**Decision changed while building (03.12):** the screenshots showed the 30 % yellow tint over dark navy as a muddy olive.
The chip hover now has its own tokens, `--chip-hover` and `--on-chip-hover`: light keeps the yellow tint with navy text,
dark brightens the navy to `#1c3a57` with yellow text. The tab row also got padding cancelled by a negative margin, so
the focus ring is not cut off by the scrolling row.

## Calls (taken without asking, easy to change)
- Waive debt stays as it is (generous act, not destructive). Lock and Unlock expenses stay secondary (reversible). Sign out stays secondary.
- In a destructive dialog the confirm button is `btn-danger`, not yellow, so the dialog has no yellow action.

## Done when
Contrast script passes; light and dark screenshots of the group page (tabs hovered), Settle up, Inbox and a dialog look
right; `npm run lint && npm run typecheck && npm test && npm run build` green; `04_FRONTEND.md` section 5 names the new utilities.
