import type { components } from "@/api/schema";
import { amountToCents, formatEuro } from "@/lib/money";

export type Archive = components["schemas"]["GroupArchive"];
export type ArchiveExpense = Archive["snapshot"]["finances"]["expenses"][number];
export type ArchiveExpenseRevision = ArchiveExpense["revisions"][number];
export type ChangeKind = "Edited" | "Added" | "Removed" | "Unchanged" | "Original";

export type ExpenseChange = {
  id: string;
  kind: ChangeKind;
  expense: ArchiveExpense;
  before?: ArchiveExpense;
  fields: { label: string; before: string; after: string }[];
  intermediateCorrections: number;
};

/** Display name resolved from the historical snapshot (including members who later left). */
export function archiveName(archive: Archive, id: string): string {
  const members = archive.snapshot.members;
  const member = members.find((m) => m.userId === id);
  if (!member) return `Former member (${id})`;
  const disambiguated =
    members.filter((m) => m.displayName === member.displayName).length > 1
      ? `${member.displayName} (member ${members.indexOf(member) + 1})`
      : member.displayName;
  return member.status === "FORMER" ? `${disambiguated} (left)` : disambiguated;
}

function money(value: string): string {
  return formatEuro(amountToCents(value));
}

function splitKey(expense: ArchiveExpense): string {
  return JSON.stringify(
    [...expense.shares]
      .sort((a, b) => a.participantId.localeCompare(b.participantId))
      .map((s) => [s.participantId, amountToCents(s.owedShare)]),
  );
}

function splitText(archive: Archive, expense: ArchiveExpense): string {
  return [...expense.shares]
    .sort((a, b) => a.participantId.localeCompare(b.participantId))
    .map((s) => `${archiveName(archive, s.participantId)}: ${money(s.owedShare)}`)
    .join("; ");
}

/**
 * Compares two immutable closing statement snapshots by logical expense id and surfaces
 * endpoint diffs alongside revision-history counts.
 */
export function archiveChanges(archive: Archive, baseline?: Archive): ExpenseChange[] {
  if (baseline && (baseline.snapshot.groupId !== archive.snapshot.groupId || baseline.version >= archive.version)) {
    throw new Error("The comparison must use an earlier closing statement of this group.");
  }
  const current = new Map(archive.snapshot.finances.expenses.map((e) => [e.id, e]));
  const previous = new Map((baseline?.snapshot.finances.expenses ?? []).map((e) => [e.id, e]));

  return [...new Set([...current.keys(), ...previous.keys()])]
    .map((id) => {
      const after = current.get(id);
      const before = previous.get(id);
      const expense = after ?? before!;
      const fields: ExpenseChange["fields"] = [];
      let intermediateCorrections = 0;

      if (baseline && before && after) {
        const add = (label: string, oldKey: unknown, newKey: unknown, oldText: string, newText: string) => {
          if (oldKey !== newKey) fields.push({ label, before: oldText, after: newText });
        };
        add("Title", before.title, after.title, before.title, after.title);
        add("Amount", amountToCents(before.totalAmount), amountToCents(after.totalAmount), money(before.totalAmount), money(after.totalAmount));
        add("Date", before.date, after.date, before.date, after.date);
        add("Paid by", before.paidBy, after.paidBy, archiveName(baseline, before.paidBy), archiveName(archive, after.paidBy));
        add("Split strategy", before.splitStrategy, after.splitStrategy, before.splitStrategy, after.splitStrategy);
        add("Split", splitKey(before), splitKey(after), splitText(baseline, before), splitText(archive, after));
        add("Status", before.status === "REMOVED", after.status === "REMOVED", before.status, after.status);
        intermediateCorrections = Math.max(0, after.revisions.length - before.revisions.length);
      }

      const wasCounted = before !== undefined && before.status !== "REMOVED";
      const isCounted = after !== undefined && after.status !== "REMOVED";
      const kind: ChangeKind = !baseline
        ? "Original"
        : !wasCounted && isCounted
          ? "Added"
          : wasCounted && !isCounted
            ? "Removed"
            : fields.length > 0 || intermediateCorrections > 0
              ? "Edited"
              : "Unchanged";

      return { id, kind, expense, before, fields, intermediateCorrections };
    })
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date) || a.id.localeCompare(b.id));
}
