# ShareWise (code repository)

"Shared expenses made simple": a group expense app (like Splitwise) built for the FAVS module (Hochschule Hannover, WS 26/27). Spring Boot modulith in `backend/`, Next.js in `frontend/`. The path of the semester: modular monolith → containers → CI/CD → cloud → microservices with messaging. Study notes live in the separate FAVS folder; this repo holds code and its docs only.

**Services phase (since 20.12.26).** Each module moves into its own repository `Ar000sh/sharewise-<service>` (account, group, expense, settlement, notification), cloned next to this one. This repository stays the hub: the frontend (the gateway), the infrastructure, the messaging library `messaging/`, the service template, the conventions and the domain diagram, which the service repositories' `CLAUDE.md` read from `../sharewise/`. While modules are still in it, the modulith runs next to the moved services, and every merge, here or in a service repository, must keep the whole app working (the e2e run here). The guide: `docs/moving/README.md`.

`backend/CLAUDE.md` and `frontend/CLAUDE.md` hold the rules for each side; `.claude/rules/` adds rules for specific file types (domain, tests, migrations, contract). How the whole setup is organised: `docs/devsetup/README.md`.

## Sources of truth, in this order
1. **The domain diagram** (`docs/domain/ShareWise_Domain_Model.drawio`, in this repository) decides the names of aggregates, entities, value objects, events and operations. A code name the diagram lacks is a defect in one of the two.
2. **`docs/api/openapi.yaml`** decides the HTTP interface. It changes first, in its own commit.
3. **`docs/conventions/`** decides everything else. If a rule is wrong, change the rule in the same commit as the code.
4. Business rules are numbered R1 to R18 and L1 to L6 (`docs/domain/ShareWise_Requirements.md`; its glossary is `docs/domain/Ubiquitous_Language.md`). Code and Javadoc cite them: `(R4)`.

@docs/conventions/README.md

## How we work
- **Explain the why.** This is a study project that gets presented and defended (P2 17.11, P3 15.12). For every design choice say briefly why and which concept it practises (aggregate rule, eventual consistency, outbox, ...). When a review or a plan has more than a handful of points, start with a short overview of what was built and how the parts fit, then the details.
- **Who decides what.** A choice that changes what a user sees, the shape of shared state (statuses, schemas, events, module dependencies, transaction boundaries) or that is hard to reverse goes to the user when it comes up, with the options and the cost if wrong. Cosmetic or easily undone choices may be taken without asking, but list them at the end as "(call)" so they can be overruled.
- **Never present an inference as a decision of the professor.** Say what comes from the slides and what is our choice.
- **Docs change with the code.** When behaviour changes, update `RUNNING.md`, the conventions, the design doc and the comments in the same commit, and grep for the old term.
- **Gates are not optional.** `.githooks/` checks every commit and push (enable once per clone: `git config core.hooksPath .githooks`). Never use `--no-verify`; if a gate is wrong or too slow, ask whether to change it.
- **Never write regexes or backslashes through shell heredocs or `node -e`.** Escapes get mangled. Use Write/Edit and prove each regex with a test.
- **Verify money with a script** before writing balances or examples into docs (the Mallorca numbers are checked that way).
- **Keep it simple.** One place per rule, no duplicated logic, no defence for a case that cannot happen, no new mechanism where an existing rule, lock or constraint does (`docs/conventions/03` section 7). Edge cases only when they can really happen in the app.
- **Keep line endings.** Edit with the edit tools, not `sed -i`; the repo mixes CRLF and LF and the gate refuses a flip. Check `git diff --stat` before committing.

## Workflow by stage
| Stage | Do |
|---|---|
| New feature (an exercise, a journey) | superpowers brainstorming → design doc `docs/specs/YYYY-MM-DD-<topic>/design.md` (always `design.md`, even for a small change; the plan goes next to it as `plan.md`, the same folder for everything of one feature; this overrides the superpowers default `docs/superpowers/`) → `/edge-case-probe` plan mode; `/design-review` when it touches statuses, money or several writers → plan |
| HTTP interface changes | `/contract-change` |
| New aggregate operation | `/backend:domain-operation` |
| Before merging a branch | `/review-branch` (conventions, duplication, diagram names, fresh reviewer), then `/review-doc` (the short jump-start guide `docs/review/<feature>/REVIEW.md` for the user's own review), then the pull request |
| Moving a module into its service | `docs/moving/README.md`: messages agreed in `messages.md` first, the module's code in its repository, then one pull request here for the modulith side, compose, gateway and `deploy/services/services.env`; reset production's app data after the merge |
| A module or exercise is done | `/edge-case-probe` attack mode, then `/hand-in exN` |
| End of an exercise, or something went badly | `/retro` (manual) |

Branches: `feature/`, `fix/`, `refactor/`, `chore/`. A branch reaches `main` only by pull request: Claude opens it with `gh pr create`, the CI pipeline (`.github/workflows/ci.yml`, required check `ci-passed`) must be green, and the user (GitHub) or Claude (`gh pr merge --merge`) merges it with a merge commit. No direct pushes to `main`, not even for the owner. Commits: `<type>(<scope>): <subject>`, one concern each, trailer `Co-Authored-By: Claude <model> <noreply@anthropic.com>` naming the model that did the work.

Commands: `RUNNING.md`. Docker Desktop must run for backend tests.
