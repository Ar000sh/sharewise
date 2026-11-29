# Archive and expense browsing

## Ownership
Group lifecycle owns closure/reopening, immutable archive presentation and PDF export. This change also adds explicitly requested read-only browsing to the existing expense list.

Expense correction/removal, version creation and notifications belong to the expense-task owner. Payment requests and confirmation UI belong to settlement; identity/name changes to account; membership exit and invitations to their owners. No rules in those areas change here. The earlier title/amount correction implementation is existing integration work for the expense owner to review, not a second correction feature. Tags and deployment consolidation are deferred.

## Design
Use native labelled search/select/date controls with existing styles. Search title/person/note, filter payer/status/inclusive dates, sort by date/title/amount and paginate 10/25/50 records. Filtering precedes pagination and changing filters resets the page. A shrinking collection clamps the visible page. No matches differs from no records. Counts describe records, including historical corrections, not logical expenses.

Archives select one version at a time and expose expense/payment browsing independently. Exports include the entire selected immutable snapshot regardless of filters. PDF is generated in the browser with bundled fonts and no third-party transfer of financial data. Tables repeat headings and pages carry archive version and page number. Only active expense versions contribute to expense totals; repayments are not added to spending. Existing member-only archive authorization is reused. Downloaded files remain with their recipient.

The 26 November quality update loads archive metadata first, then only the selected snapshot and its immediate predecessor on opening. Immutable versions are cached during browsing. Client-side pagination limits rendered rows, not the record payload within a snapshot. Suitable for the requested 100–200 records, not a claim of unbounded scale. Server pagination within snapshots would need a separate contract change.

Changes and revisions groups correction chains into logical expenses, compares archive endpoints, and retains intermediate revisions. PDF exports include bold change labels, before/after comparisons, a clickable change index and contents. See [implementation and ownership boundaries](../2026-11-25-lifecycle-quality-review/implementation.md).
