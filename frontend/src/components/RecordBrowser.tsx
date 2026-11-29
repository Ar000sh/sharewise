"use client";

import { useId, useState, type ReactNode } from "react";

export type BrowsableRecord = {
  id: string; title: string; personId: string; person: string;
  date: string; status: string; cents: number; searchText?: string;
};

/** Read-only browsing of an already authorized collection. Never changes the source array. */
export function RecordBrowser<T extends BrowsableRecord>({ records, label, personLabel = "Paid by", children }: {
  records: T[]; label: string; personLabel?: string; children: (visible: T[]) => ReactNode;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [sort, setSort] = useState("newest");
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(1);
  const people = [...new Map(records.map(r => [r.personId, r.person])).entries()];
  const statuses = [...new Set(records.map(r => r.status))].sort();
  const invalidDates = Boolean(from && until && from > until);
  const needle = query.trim().toLocaleLowerCase();
  const filtered = records.filter(r => !invalidDates &&
    (!needle || `${r.title} ${r.person} ${r.searchText ?? ""}`.toLocaleLowerCase().includes(needle)) &&
    (!person || r.personId === person) && (!status || r.status === status) &&
    (!from || r.date.slice(0, 10) >= from) && (!until || r.date.slice(0, 10) <= until)
  ).sort((a, b) => {
    const order = sort === "oldest" ? a.date.localeCompare(b.date) :
      sort === "title" ? a.title.localeCompare(b.title) :
      sort === "largest" ? b.cents - a.cents : sort === "smallest" ? a.cents - b.cents : b.date.localeCompare(a.date);
    // Modern engines keep a stable sort. For equal dates this retains the server's order,
    // which is the timeline order users already see in the expense list.
    return order;
  });
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  const field = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-foreground";
  function reset() {
    setQuery(""); setPerson(""); setStatus(""); setFrom(""); setUntil(""); setSort("newest"); setPage(1);
  }
  return <section aria-label={`${label} browser`}>
    <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-sm" htmlFor={`${id}-search`}>Search {label.toLowerCase()}
        <input id={`${id}-search`} type="search" className={field} placeholder="Title, person or note…" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} />
      </label>
      <label className="text-sm">{personLabel}<select className={field} value={person} onChange={e => { setPerson(e.target.value); setPage(1); }}>
        <option value="">Everyone</option>{people.map(([key, name]) => <option key={key} value={key}>{name}{people.filter(([, n]) => n === name).length > 1 ? ` (${key})` : ""}</option>)}
      </select></label>
      <label className="text-sm">Status<select className={field} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
        <option value="">All statuses</option>{statuses.map(s => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
      </select></label>
      <label className="text-sm">From date<input type="date" className={field} value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} /></label>
      <label className="text-sm">Through date<input type="date" className={field} value={until} onChange={e => { setUntil(e.target.value); setPage(1); }} /></label>
      <label className="text-sm">Sort by<select className={field} value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}>
        <option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option><option value="largest">Amount: highest first</option><option value="smallest">Amount: lowest first</option>
      </select></label>
      <button type="button" className="btn-secondary justify-self-start" onClick={reset}>Clear filters</button>
      {invalidDates && <p role="alert" className="text-sm">From date must be on or before through date.</p>}
    </div>
    <p role="status" className="px-4 py-3 text-sm text-muted">{filtered.length ? `${start + 1}–${Math.min(start + size, filtered.length)}` : "0"} of {filtered.length} matching records · {records.length} total</p>
    {filtered.length ? children(filtered.slice(start, start + size)) : <p className="p-5 text-sm">{records.length ? "No records match these filters. Try clearing them." : `No ${label.toLowerCase()} yet.`}</p>}
    <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-sm">
      <label>Rows per page <select className="rounded border border-line bg-surface p-2" value={size} onChange={e => { setSize(Number(e.target.value)); setPage(1); }}>{[10, 25, 50].map(n => <option key={n}>{n}</option>)}</select></label>
      <div className="flex items-center gap-3"><button type="button" className="btn-secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><span>Page {current} of {pages}</span><button type="button" className="btn-secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button></div>
    </nav>
  </section>;
}
