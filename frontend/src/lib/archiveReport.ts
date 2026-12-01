import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { amountToCents, formatEuro } from "@/lib/money";
import { archiveChanges, archiveName, type Archive } from "./archiveChanges";
export { archiveName, type Archive } from "./archiveChanges";

/** Export always uses the complete snapshot, never the current list filters or live group data. */
export function archiveReport(archive: Archive, baseline?: Archive): TDocumentDefinitions {
  const { snapshot } = archive;
  const name = (id: string) => archiveName(archive, id);
  const money = (value: string) => formatEuro(amountToCents(value));
  const active = snapshot.finances.expenses.filter(e => e.status === "ACTIVE");
  const historical = snapshot.finances.expenses.filter(e => e.status !== "ACTIVE");
  const changes = archiveChanges(archive, baseline);
  const changed = changes.filter(c => ["Edited", "Added", "Removed"].includes(c.kind));
  const labels = new Map(changed.map(c => [c.expense.id, c.kind.toUpperCase()]));
  const heading = (text: string): Content => ({ text, style: "heading", tocItem: true });
  const table = (headers: string[], rows: Content[][], widths: (string | number)[]): Content => rows.length ? ({
    layout: "lightHorizontalLines", table: { headerRows: 1, widths, body: [headers.map(text => ({ text, bold: true, fillColor: "#e8eef4" })), ...rows] }, margin: [0, 6, 0, 14],
  }) : { text: "None.", margin: [0, 4, 0, 12] };
  const expenses = (rows: typeof active): Content => table(["Expense / date", "Payer / status", "Amount / shares"], rows.map(e => [
    { text: `${e.title}${labels.has(e.id) ? ` [${labels.get(e.id)}]` : ""}\n${e.date}\nReference: ${e.id}\nRecorded: ${e.createdAt}${e.correctedFrom ? `\nReplaces: ${e.correctedFrom}` : ""}`, id: `expense-${e.id}`, bold: labels.has(e.id) },
    `${name(e.paidBy)}\n${e.status}\nRecorded by: ${name(e.recordedBy)}`,
    `${money(e.totalAmount)}\n${e.shares.map(s => `${name(s.participantId)}: ${money(s.owedShare)}`).join("\n")}`,
  ]), ["*", "*", "*"]);
  return {
    pageSize: "A4", pageMargins: [36, 40, 36, 42],
    info: { title: `${snapshot.name} — Archive ${archive.version}`, author: "ShareWise" },
    defaultStyle: { font: "Roboto", fontSize: 9, color: "#243447" },
    styles: { heading: { fontSize: 14, bold: true, margin: [0, 14, 0, 5] } },
    footer: (page, count) => ({ text: `ShareWise · Archive ${archive.version} · Page ${page} of ${count}`, alignment: "center", fontSize: 8, margin: [0, 14, 0, 0] }),
    content: [
      { text: snapshot.name, fontSize: 24, bold: true },
      { text: `Archive ${archive.version} · ${snapshot.currency}`, fontSize: 13, margin: [0, 8, 0, 8] },
      { text: `Closed: ${archive.closedAt}\nClosed by: ${name(archive.closedBy)}\nGroup reference: ${snapshot.groupId}` },
      { text: "Immutable closure snapshot. Later corrections do not change this version. Timestamps include their timezone. Payments are reported and confirmed by members; no bank verification is implied.", margin: [0, 10, 0, 10] },
      { text: `${active.length} active expense records · ${formatEuro(active.reduce((total, e) => total + amountToCents(e.totalAmount), 0))} total expenses · ${snapshot.finances.payments.length} payment records`, bold: true },
      { toc: { title: { text: "Contents", style: "heading" } }, margin: [0, 12, 0, 12] },
      heading("Changes since the previous archive"),
      { text: baseline ? `Compared with archive ${baseline.version} (${baseline.closedAt}). ${changed.filter(c => c.kind === "Edited").length} edited, ${changed.filter(c => c.kind === "Added").length} added, ${changed.filter(c => c.kind === "Removed").length} removed.` : "First archive - no earlier archive baseline. Earlier expense revisions remain in the history appendix." },
      ...(baseline ? [table(["Expense (select to jump)", "Change", "Before / after"], changed.map(c => [
        { text: c.expense.title, bold: true, linkToDestination: `change-${c.id}`, color: "#146477" }, c.kind.toUpperCase(),
        c.fields.length ? c.fields.map(f => `${f.label}: ${f.before} -> ${f.after}`).join("\n") : c.kind === "Added" ? "Not present as active -> active" : "Active -> removed",
      ]), ["*", 65, "*"])] : []),
      ...changed.flatMap((c): Content[] => [
        { text: `${c.expense.title} [${c.kind.toUpperCase()}]`, id: `change-${c.id}`, bold: true, fontSize: 12, margin: [0, 10, 0, 5], tocItem: true,
          ...(snapshot.finances.expenses.some(e => e.id === c.expense.id) ? { linkToDestination: `expense-${c.expense.id}`, color: "#146477" } : {}) },
        { text: `Logical reference: ${c.id}\n${c.revisions.length} retained revisions. Revision recorded: ${c.expense.createdAt}; recorded by ${name(c.expense.recordedBy)}.` },
        table(["Field", "Before", "After"], c.fields.length ? c.fields.map(f => [f.label, f.before, f.after])
          : [["Active record", c.kind === "Added" ? "Not present" : "Present", c.kind === "Added" ? "Present" : "Removed"]], [65, "*", "*"]),
      ]),
      heading("Members"), table(["Member", "Role", "Reference"], snapshot.members.map(m => [name(m.userId), m.role, m.userId]), ["*", 60, "*"]),
      heading("Expenses at closure"), expenses(active),
      heading("Payment history"), table(["From / to", "Amount / status", "Dates / note"], snapshot.finances.payments.map(p => [
        `${name(p.fromDebtor)} to ${name(p.toCreditor)}\nReference: ${p.id}`, `${money(p.amount)}\n${p.status}`,
        `Reported: ${p.createdAt}\nResolved: ${p.resolvedAt ?? "—"}\n${p.note ?? ""}`,
      ]), ["*", 85, "*"]),
      heading("Balances at closure"), table(["Member", "Balance"], snapshot.finances.balances.map(b => [name(b.userId), money(b.netBalance)]), ["*", 100]),
      { text: "Appendix: earlier expense records", style: "heading", pageBreak: "before" },
      { text: "These replaced or removed records are retained for history and excluded from the expense total above." }, expenses(historical),
    ],
  };
}
