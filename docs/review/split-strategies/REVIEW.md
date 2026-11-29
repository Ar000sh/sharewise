# Review: split strategies (exact and percentage)

Branch `feature/split-strategies`. Before: an expense could only be split equally (`SPLIT_NOT_SUPPORTED` for the other two). Now: a member can split an expense equally, by typed amounts or by percentages, and the shares always add up to the total. New: `ExactSplit`, `PercentageSplit`, `SplitEntry`, the error codes `SHARES_NOT_TOTAL` and `PERCENTAGES_NOT_100`; no table, no module, no event changed.

## Features and where to start

Start at the entry point and follow the path yourself: **controller → service → domain (the rules)**, then the test. Backend paths are under `backend/src/main/java/de/hsh/favs/sharewise/`, frontend under `frontend/src/`.

| Feature | Start at (backend) | Frontend | Test to read |
|---|---|---|---|
| **Record an exact split** (J4b) | `expense/web/ExpenseController.recordExpense` `POST /groups/{id}/expenses` → `ExpenseService.recordExpense` → `ExactSplit.split` → `Expense.record` | Add expense page `app/groups/[id]/expenses/new/page.tsx` → `components/NewExpense.tsx` → `ExpenseForm.tsx` (`chooseStrategy`, `submit`) | `ExactSplitTest`, `ExpenseControllerTest.anExactSplitIs201WithTheTypedShares` |
| **Record a percentage split** (J4c, the leftover cent) | same path → `PercentageSplit.split` | `lib/money.ts` `percentToHundredths`, `percentageShares` | `PercentageSplitTest.leftoverCentsGoToTheLargestDroppedFraction`, `money.test.ts` (the twin) |
| **A wrong sum is refused** (R4) | `Expense.record` (last check) → `SHARES_NOT_TOTAL`; `PercentageSplit` → `PERCENTAGES_NOT_100` | `ExpenseForm.submit` shows the message, sends nothing | `ExpenseTest.sharesThatDoNotAddUpToTheTotalAreRefusedWithSharesNotTotal`, `ExpenseControllerTest.exactAmountsThatDoNotAddUpAre422SharesNotTotal` |
| **The list says how it was split** | none (the response already has `splitStrategy`) | `components/ExpenseList.tsx` (`SPLIT_WORDS`) | `Expenses.test.tsx` `namesTheSplitStrategyTheExpenseWasRecordedWith` |
| *Touched:* equal split | `ExpenseService` switch → `EqualSplit` (unchanged) | `equalShares` moved to `lib/money.ts` | `MallorcaSliceTest.remainderCentsGoToTheFirstParticipantsAndTheSumStaysZero` |

Entry points: the **controller** (HTTP), and the form (component), which calls the route handler `app/api/groups/[groupId]/expenses/route.ts`, which forwards to the controller. No listener changed: settlement and notification only see the finished `ExpenseShare`s.

```mermaid
sequenceDiagram
  participant F as ExpenseForm
  participant C as ExpenseController
  participant S as ExpenseService
  participant X as Equal/Exact/PercentageSplit
  participant E as Expense.record
  F->>C: POST participants [{participantId, value?}], splitStrategy
  C->>C: parse values, wrong shape = 400
  C->>S: command with SplitEntry list
  S->>X: switch on strategy, returns shares
  S->>E: record(view, shares, ...)
  E-->>S: refuses unless group open, members, R18, sum (SHARES_NOT_TOTAL)
  S-->>F: save, publish ExpenseRecorded, 201
```

## Know these before you read

- **`participants: [{participantId, value?}]` replaces `participantIds`.** One entry per person; the old shape could carry two lists that disagree. Named `participantId` like `ExpenseShare` (renamed in the branch review, `091b0de`). Only this project calls the API.
- **The sum rule lives once, in `Expense.record`** (a 422, no longer a 500). The split functions check only their own input (value ≤ 0, percentages ≠ 100) and run *before* it, so a hand-made bad request can get that error before "group not open"; the form checks first, so users do not see it.
- **The leftover cent goes to the largest dropped fraction**, ties by list order (R4 reworded), so the person who typed the biggest percentage never pays less. For an equal split the result is unchanged. Java and TypeScript compute it twice; both tests carry the same table.
- **An empty `participants` list is a 400** (`minItems: 1`); `NO_PARTICIPANTS` stays the domain answer (duplicates).
- **A share can round to 0.00** (0.50 at 99 % / 1 %), as an equal split already can (0.02 among 3). Allowed on purpose; the typed percentage is not stored, the shares are the truth.
- **The form** (on `main`'s Add expense page): the mode is a pill choice with real radios underneath; each box shows its unit (€ or %); euro shares are previewed only when the percentages add up to exactly 100; EXACT shows the boxes and `Remaining` only (D8 is stricter, see Open); switching the mode clears the typed values.
- Full reasons: `docs/specs/2026-11-17-split-strategies/design.md` (decisions D1 to D12, failure modes F1 to F11) and `git log`.

## Diff and run

```sh
D="git diff -w --ignore-cr-at-eol"     # hides line-ending noise
$D origin/main...HEAD -- docs/api/openapi.yaml                                  # the contract: a good first read
$D origin/main...HEAD -- backend/src/main/java/de/hsh/favs/sharewise/expense    # the backend rules
$D origin/main...HEAD -- frontend/src/components/ExpenseForm.tsx frontend/src/components/ExpenseList.tsx frontend/src/lib/money.ts
git show 4dfd796 --stat                # the design commit; then ce0a3ee (contract), c26c6e2 (domain)
docs/notes/2026-11-04-money-flow.md   # section 15: the three strategies with worked examples
cd backend && ./mvnw -q verify         # Docker must run
cd frontend && npm test && npm run e2e
```

## Open

- Verified 29.11.: the full pre-push gate was green on `417e630`; after it, the rename (`ExpenseControllerTest`, `MallorcaSliceTest`, all frontend tests) and `f3aedcf` (`ExpenseTest`, `ExpenseControllerTest`) were run on their own. Real data in the browser: list, Balances and Settle up match the server's numbers.
- **Not run locally:** `npm run e2e`; CI runs it on the pull request. A backend started before `091b0de` refuses the form's new `participantId` (400): restart it.
- Accepted in the review, not changed: the value checks differ slightly from the contract pattern (`"5.000"` accepted for EXACT, a percentage over 999 is a 400, not a 422); the percentage preview counts an unreadable box as 0 %; D8 promises a euro preview for EXACT.
- Not this branch: the group header says "You owe -30,00 €" (sign plus words), from `main`'s `GroupHero.tsx`.
