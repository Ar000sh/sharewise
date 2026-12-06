"use client";

import { useId, useState, type ReactNode } from "react";

export type BrowsableRecord = {
  id: string;
  title: string;
  personId: string;
  person: string;
  date: string;
  status: string;
  cents: number;
  searchText?: string;
};

/**
 * Progressive-disclosure record browser for immutable snapshots: keeps small statements clean
 * while giving full search, filter, date range, sort, and pagination controls on demand.
 */
export function RecordBrowser<T extends BrowsableRecord>({
  records,
  label,
  personLabel = "Paid by",
  children,
}: {
  records: T[];
  label: string;
  personLabel?: string;
  children: (visible: T[]) => ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [sort, setSort] = useState("newest");
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);

  const people = [...new Map(records.map((r) => [r.personId, r.person])).entries()];
  const statuses = [...new Set(records.map((r) => r.status))].sort();
  const invalidDates = Boolean(from && until && from > until);
  const needle = query.trim().toLocaleLowerCase();
  const activeFilters =
    Number(Boolean(needle)) +
    Number(Boolean(person)) +
    Number(Boolean(status)) +
    Number(Boolean(from)) +
    Number(Boolean(until)) +
    Number(sort !== "newest");

  const filtered = records
    .filter(
      (r) =>
        !invalidDates &&
        (!needle || `${r.title} ${r.person} ${r.searchText ?? ""}`.toLocaleLowerCase().includes(needle)) &&
        (!person || r.personId === person) &&
        (!status || r.status === status) &&
        (!from || r.date.slice(0, 10) >= from) &&
        (!until || r.date.slice(0, 10) <= until),
    )
    .sort((a, b) => {
      if (sort === "oldest") return a.date.localeCompare(b.date);
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "largest") return b.cents - a.cents;
      if (sort === "smallest") return a.cents - b.cents;
      return b.date.localeCompare(a.date);
    });

  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;

  function reset() {
    setQuery("");
    setPerson("");
    setStatus("");
    setFrom("");
    setUntil("");
    setSort("newest");
    setPage(1);
  }

  return (
    <section aria-label={`${label} browser`} className="flex flex-col">
      {records.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <p role="status" className="text-sm text-muted">
            {filtered.length ? `${start + 1}–${Math.min(start + size, filtered.length)}` : "0"} of {filtered.length} matching records ·{" "}
            {records.length} total
          </p>
          {(records.length > 5 || activeFilters > 0) && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
              className="chip"
            >
              {activeFilters > 0 ? `Filter & sort (${activeFilters})` : "Filter & sort"}
            </button>
          )}
        </div>
      )}

      {expanded && (
        <div className="grid gap-3 border-b border-line bg-surface-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-bold" htmlFor={`${id}-search`}>
            Search {label.toLowerCase()}
            <input
              id={`${id}-search`}
              type="search"
              className="w-full font-normal"
              placeholder="Title, person or note…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            {personLabel}
            <select
              className="w-full font-normal"
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Everyone</option>
              {people.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                  {people.filter(([, n]) => n === name).length > 1 ? ` (${key})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            Status
            <select
              className="w-full font-normal"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            From date
            <input
              type="date"
              className="w-full font-normal"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            Through date
            <input
              type="date"
              className="w-full font-normal"
              value={until}
              onChange={(e) => {
                setUntil(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            Sort by
            <select
              className="w-full font-normal"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="title">Title A–Z</option>
              <option value="largest">Amount: highest first</option>
              <option value="smallest">Amount: lowest first</option>
            </select>
          </label>
          {activeFilters > 0 && (
            <button type="button" className="btn-secondary justify-self-start" onClick={reset}>
              Clear filters
            </button>
          )}
          {invalidDates && (
            <p role="alert" className="text-sm text-negative">
              From date must be on or before through date.
            </p>
          )}
        </div>
      )}

      {filtered.length ? (
        children(filtered.slice(start, start + size))
      ) : (
        <p className="p-5 text-sm text-muted">
          {records.length ? "No records match these filters. Try clearing them." : `No ${label.toLowerCase()} recorded.`}
        </p>
      )}

      {(filtered.length > size || size !== 10) && (
        <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-sm">
          <label className="flex items-center gap-2">
            Rows per page
            <select
              className="w-auto px-2 py-1"
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[10, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-3">
            <button type="button" className="btn-secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>
              Previous
            </button>
            <span>
              Page {current} of {pages}
            </span>
            <button type="button" className="btn-secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>
              Next
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
