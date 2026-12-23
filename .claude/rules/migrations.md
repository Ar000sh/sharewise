---
paths:
  - "backend/src/main/resources/db/**"
---

# Flyway migrations

- **Never edit a migration that is on `main`** (the guard hook blocks it). Add a new file with the next free version of the module's range: shared `V0xx`, group `V2xx`, expense `V3xx`, settlement `V4xx` (`V1xx` belongs to `sharewise-account` and stays in the modulith untouched until the modulith is deleted; `V5xx` was notification's and stays unused), in `db/migration/<module>/`. Check the other open branches (`git ls-tree -r --name-only <branch> backend/src/main/resources/db/migration`) so two branches never use the same version: Flyway refuses to start with two files of one version after the merge.
- `out-of-order: true` is on, so module ranges may interleave; never renumber.
- Tables plural `snake_case`; ids `UUID`; money `NUMERIC(19,2)`; instants `TIMESTAMPTZ` named `<what>_at`; enumerations as `VARCHAR` of the constant name.
- No foreign keys across modules: a column that references another module holds a plain `UUID`.
- Every non-obvious column, index and constraint gets a one-line SQL comment saying why (`-- one ledger per group (GroupLedger is the aggregate root)`).
- `ddl-auto=validate`: an entity change without its migration fails at start-up. Run the module's database tests after adding one.
- A schema change is shared state: say what it changes before writing it (root CLAUDE.md, "Who decides what").
