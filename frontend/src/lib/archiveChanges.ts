import type { components } from "@/api/schema";
import { amountToCents, formatEuro } from "@/lib/money";

export type Archive = components["schemas"]["GroupArchive"];
export type ArchiveExpense = Archive["snapshot"]["finances"]["expenses"][number];
export type ChangeKind = "Edited" | "Added" | "Removed" | "Unchanged" | "Original";
export type ExpenseChange = {
  id: string; kind: ChangeKind; expense: ArchiveExpense; before?: ArchiveExpense;
  revisions: ArchiveExpense[]; fields: { label: string; before: string; after: string }[];
};

/** Labels come from the chosen historical snapshot, never today's account profile. */
export function archiveName(archive: Archive, id: string): string {
  const members = archive.snapshot.members;
  const member = members.find(m => m.userId === id);
  if (!member) return `Former member (${id})`;
  return members.filter(m => m.displayName === member.displayName).length > 1
    ? `${member.displayName} (member ${members.indexOf(member) + 1})` : member.displayName;
}

/** Compare logical expense chains, not titles or dates; all intermediate versions remain available. */
export function archiveChanges(archive: Archive, baseline?: Archive): ExpenseChange[] {
  if (baseline && (baseline.snapshot.groupId !== archive.snapshot.groupId || baseline.version >= archive.version)) {
    throw new Error("The comparison must use an earlier archive of this group.");
  }
  const all = new Map([...baseline?.snapshot.finances.expenses ?? [], ...archive.snapshot.finances.expenses].map(e => [e.id, e]));
  function root(expense: ArchiveExpense): string {
    const seen = new Set<string>();
    let id = expense.id;
    while (all.get(id)?.correctedFrom) {
      if (seen.has(id)) throw new Error("The expense revision chain contains a cycle.");
      seen.add(id); id = all.get(id)!.correctedFrom!;
    }
    return id;
  }
  function groups(source?: Archive) {
    const result = new Map<string, ArchiveExpense[]>();
    for (const expense of source?.snapshot.finances.expenses ?? []) {
      const key = root(expense);
      result.set(key, [...result.get(key) ?? [], expense]);
    }
    for (const rows of result.values()) {
      // Depth in the predecessor chain is authoritative even when timestamps tie.
      const depth = (e: ArchiveExpense) => {
        let count = 0, id: string | null = e.correctedFrom;
        while (id && all.has(id)) { count++; id = all.get(id)!.correctedFrom; }
        return count;
      };
      rows.sort((a, b) => depth(a) - depth(b) || a.id.localeCompare(b.id));
      if (rows.filter(e => e.status === "ACTIVE").length > 1) throw new Error("Multiple active revisions for one expense.");
    }
    return result;
  }
  const current = groups(archive), previous = groups(baseline);
  const money = (s: string) => formatEuro(amountToCents(s));
  const splitKey = (e: ArchiveExpense) => JSON.stringify([...e.shares].sort((a, b) => a.participantId.localeCompare(b.participantId)).map(s => [s.participantId, amountToCents(s.owedShare)]));
  const splitText = (a: Archive, e: ArchiveExpense) => [...e.shares].sort((x, y) => x.participantId.localeCompare(y.participantId)).map(s => `${archiveName(a, s.participantId)}: ${money(s.owedShare)}`).join("; ");
  return [...new Set([...current.keys(), ...previous.keys()])].map(id => {
    const revisions = current.get(id) ?? [];
    const before = previous.get(id)?.at(-1);
    const after = revisions.at(-1);
    const expense = after ?? before!;
    const fields: ExpenseChange["fields"] = [];
    if (before && after && baseline) {
      const add = (label: string, oldKey: unknown, newKey: unknown, oldText: string, newText: string) => {
        if (oldKey !== newKey) fields.push({ label, before: oldText, after: newText });
      };
      add("Title", before.title, after.title, before.title, after.title);
      add("Amount", amountToCents(before.totalAmount), amountToCents(after.totalAmount), money(before.totalAmount), money(after.totalAmount));
      add("Date", before.date, after.date, before.date, after.date);
      add("Paid by", before.paidBy, after.paidBy, archiveName(baseline, before.paidBy), archiveName(archive, after.paidBy));
      add("Split", splitKey(before), splitKey(after), splitText(baseline, before), splitText(archive, after));
      add("Status", before.status === "REMOVED", after.status === "REMOVED", before.status, after.status);
    }
    const kind: ChangeKind = !baseline ? "Original" : before?.status !== "ACTIVE" && after?.status === "ACTIVE" ? "Added"
      : before?.status === "ACTIVE" && (!after || after.status === "REMOVED") ? "Removed"
      : fields.length ? "Edited" : "Unchanged";
    return { id, kind, expense, before, revisions, fields };
  }).sort((a, b) => b.expense.date.localeCompare(a.expense.date) || a.id.localeCompare(b.id));
}
