import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { amountToCents, formatEuro } from "@/lib/money";
import { archiveChanges, archiveName, type Archive } from "./archiveChanges";
export { archiveName, type Archive } from "./archiveChanges";

/** Builds a complete A4 PDF closing statement purely from immutable snapshot data. */
export function archiveReport(archive: Archive, baseline?: Archive): TDocumentDefinitions {
  const { snapshot } = archive;
  const name = (id: string) => archiveName(archive, id);
  const money = (value: string) => formatEuro(amountToCents(value));
  const counted = snapshot.finances.expenses.filter((e) => e.status !== "REMOVED");
  const removed = snapshot.finances.expenses.filter((e) => e.status === "REMOVED");
  const changes = archiveChanges(archive, baseline);
  const changed = changes.filter((c) => ["Edited", "Added", "Removed"].includes(c.kind));
  const labels = new Map(changed.map((c) => [c.expense.id, c.kind.toUpperCase()]));

  const heading = (text: string): Content => ({ text, style: "heading", tocItem: true });
  const table = (headers: string[], rows: Content[][], widths: (string | number)[]): Content =>
    rows.length
      ? {
          layout: "lightHorizontalLines",
          table: {
            headerRows: 1,
            widths,
            body: [headers.map((text) => ({ text, bold: true, fillColor: "#e8eef4" })), ...rows],
          },
          margin: [0, 6, 0, 14],
        }
      : { text: "None.", margin: [0, 4, 0, 12] };

  const expenseTable = (rows: typeof counted): Content =>
    table(
      ["Expense / date", "Payer / status", "Amount / shares"],
      rows.map((e) => [
        {
          text: `${e.title}${labels.has(e.id) ? ` [${labels.get(e.id)}]` : ""}\n${e.date}\nReference: ${e.id}\nRecorded: ${e.createdAt}`,
          id: `expense-${e.id}`,
          bold: labels.has(e.id),
        },
        `${name(e.paidBy)}\n${e.status} (${e.splitStrategy})\nRecorded by: ${name(e.recordedBy)}\nRevisions: ${e.revisions.length}`,
        `${money(e.totalAmount)}\n${e.shares.map((s) => `${name(s.participantId)}: ${money(s.owedShare)}`).join("\n")}`,
      ]),
      ["*", "*", "*"],
    );

  return {
    pageSize: "A4",
    pageMargins: [36, 40, 36, 42],
    info: { title: `${snapshot.name} — Closing statement v${archive.version}`, author: "ShareWise" },
    defaultStyle: { font: "Roboto", fontSize: 9, color: "#243447" },
    styles: { heading: { fontSize: 14, bold: true, margin: [0, 14, 0, 5] } },
    footer: (page, count) => ({
      text: `ShareWise · Closing statement v${archive.version} · Page ${page} of ${count}`,
      alignment: "center",
      fontSize: 8,
      margin: [0, 14, 0, 0],
    }),
    content: [
      { text: snapshot.name, fontSize: 24, bold: true },
      { text: `Closing statement v${archive.version} · ${snapshot.currency}`, fontSize: 13, margin: [0, 8, 0, 8] },
      {
        text: `Closed: ${archive.closedAt}\nClosed by: ${name(archive.closedBy)}\nGroup reference: ${snapshot.groupId}`,
      },
      {
        text: "Immutable period closing snapshot. Reopening later preserves this statement untouched. Settlement payments are reported and confirmed by members.",
        margin: [0, 10, 0, 10],
      },
      {
        text: `${counted.length} counted expense records · ${formatEuro(counted.reduce((total, e) => total + amountToCents(e.totalAmount), 0))} total expenses · ${snapshot.finances.payments.length} payment records`,
        bold: true,
      },
      { toc: { title: { text: "Contents", style: "heading" } }, margin: [0, 12, 0, 12] },
      heading("Changes since previous closing statement"),
      {
        text: baseline
          ? `Compared with closing statement v${baseline.version} (${baseline.closedAt}). ${changed.filter((c) => c.kind === "Edited").length} edited, ${changed.filter((c) => c.kind === "Added").length} added, ${changed.filter((c) => c.kind === "Removed").length} removed.`
          : "First closing statement — no previous baseline to compare.",
      },
      ...(baseline
        ? [
            table(
              ["Expense", "Change", "Summary"],
              changed.map((c) => [
                { text: c.expense.title, bold: true, linkToDestination: `change-${c.id}`, color: "#146477" },
                c.kind.toUpperCase(),
                c.fields.length
                  ? c.fields.map((f) => `${f.label}: ${f.before} -> ${f.after}`).join("\n")
                  : c.kind === "Added"
                    ? "Not counted before -> counted"
                    : c.kind === "Removed"
                      ? "Counted -> removed"
                      : `${c.intermediateCorrections} intermediate revision(s)`,
              ]),
              ["*", 65, "*"],
            ),
          ]
        : []),
      ...changed.flatMap((c): Content[] => [
        {
          text: `${c.expense.title} [${c.kind.toUpperCase()}]`,
          id: `change-${c.id}`,
          bold: true,
          fontSize: 12,
          margin: [0, 10, 0, 5],
          tocItem: true,
          ...(snapshot.finances.expenses.some((e) => e.id === c.expense.id)
            ? { linkToDestination: `expense-${c.expense.id}`, color: "#146477" }
            : {}),
        },
        {
          text: `Expense reference: ${c.id} · Recorded revisions: ${c.expense.revisions.length}`,
        },
        table(
          ["Field", "Before", "After"],
          c.fields.length
            ? c.fields.map((f) => [f.label, f.before, f.after])
            : [["Record state", c.kind === "Added" ? "Excluded" : "Counted", c.kind === "Added" ? "Counted" : "Removed"]],
          [75, "*", "*"],
        ),
      ]),
      heading("Members"),
      table(
        ["Member", "Role", "Status", "Reference"],
        snapshot.members.map((m) => [name(m.userId), m.role, m.status, m.userId]),
        ["*", 55, 55, "*"],
      ),
      heading("Counted expenses at closure"),
      expenseTable(counted),
      heading("Payment history"),
      table(
        ["From / to", "Amount / status", "Dates / note"],
        snapshot.finances.payments.map((p) => [
          `${name(p.fromDebtor)} to ${name(p.toCreditor)}\nReference: ${p.id}`,
          `${money(p.amount)}\n${p.status}`,
          `Reported: ${p.createdAt}\nResolved: ${p.resolvedAt ?? "—"}\n${p.note ?? ""}`,
        ]),
        ["*", 85, "*"],
      ),
      heading("Balances at closure"),
      table(
        ["Member", "Balance"],
        snapshot.finances.balances.map((b) => [name(b.userId), money(b.netBalance)]),
        ["*", 100],
      ),
      { text: "Appendix: removed expenses & revision trail", style: "heading", pageBreak: "before" },
      { text: "Removed expenses do not count toward balances. Revision history preserves every edited version." },
      expenseTable(removed),
    ],
  };
}
