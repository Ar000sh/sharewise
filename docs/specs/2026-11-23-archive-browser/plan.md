# Implementation plan

1. Document scope and ownership.
2. Add reusable read-only search/filter/pagination controls.
3. Integrate expense and archive lists; select archive version and lazy-load details.
4. Add full-snapshot PDF export and verify a multi-page example.
5. Test combined filtering, pagination, empty results and complete export; run frontend checks.

## Completed validation

- Frontend lint, typecheck and production build passed.
- Full frontend suite: 251 tests across 32 files passed. Existing jsdom navigation warning remains.
- Generated and rendered a PDF with 200 expense records and 200 payment records; verified final records, accented names, repeated table headings, page numbering and correction appendix. Replaced records are excluded from the active expense total.
- Cross-platform package-lock entries preserved; whitespace checks passed.

Implementation remains uncommitted on `feature/archive-expense-browser` for review. No backend API, financial rules, deployment automation or other task owners' functionality changed in this follow-up. PDF uses bundled Roboto; arbitrary scripts outside its glyph coverage require a future font-extension decision.
