import { expect, it } from "vitest";
import { archiveChanges, type Archive, type ArchiveExpense } from "./archiveChanges";
import { archiveReport } from "./archiveReport";

const original: ArchiveExpense = { id: "original", title: "Dinner", totalAmount: "40.00", paidBy: "a", recordedBy: "a", date: "2026-11-20", status: "ACTIVE", createdAt: "2026-11-20T10:00:00Z", correctedFrom: null, reversalId: null, shares: [{ participantId: "a", owedShare: "40.00" }] };
function snapshot(version: number, expenses: ArchiveExpense[]): Archive {
  return { version, closedBy: "a", closedAt: "2026-11-25T12:00:00Z", snapshot: { schemaVersion: 1, groupId: "g", name: "Trip", currency: "EUR", members: [{ userId: "a", displayName: "Alice", role: "ADMIN" }], finances: { expenses, payments: [], balances: [] } } };
}

it("links renamed revisions, compares splits by participant and exports linked edited entries", () => {
  const before = snapshot(1, [original]);
  const revision = { ...original, id: "revision", correctedFrom: original.id, title: "Dinner corrected", totalAmount: "44.00", shares: [{ participantId: "a", owedShare: "44.00" }] };
  const after = snapshot(2, [{ ...original, status: "CORRECTED" }, revision]);
  const changes = archiveChanges(after, before);
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ id: "original", kind: "Edited" });
  expect(changes[0].fields.map(f => f.label)).toEqual(["Title", "Amount", "Split"]);
  const pdf = JSON.stringify(archiveReport(after, before));
  expect(pdf).toContain("Dinner corrected [EDITED]");
  expect(pdf).toContain('"linkToDestination":"change-original"');
  expect(pdf).toContain('"id":"change-original"');
  expect(pdf).toContain('"tocItem":true');
  expect(pdf).toContain("44,00");
  expect(before.snapshot.finances.expenses[0].status).toBe("ACTIVE");
});

it("keeps intermediate revisions without falsely marking equal endpoints edited", () => {
  const middle = { ...original, id: "middle", correctedFrom: original.id, totalAmount: "44.00", status: "CORRECTED" };
  const last = { ...original, id: "last", correctedFrom: middle.id };
  const changes = archiveChanges(snapshot(2, [last, middle, { ...original, status: "CORRECTED" }]), snapshot(1, [original]));
  expect(changes[0].kind).toBe("Unchanged");
  expect(changes[0].revisions.map(e => e.id)).toEqual(["original", "middle", "last"]);
});

it("distinguishes added, removed and first-archive records, even with duplicate titles", () => {
  const after = snapshot(2, [{ ...original, status: "REMOVED" }, { ...original, id: "another" }]);
  expect(archiveChanges(after, snapshot(1, [original])).map(c => c.kind).sort()).toEqual(["Added", "Removed"]);
  expect(archiveChanges(after).every(c => c.kind === "Original")).toBe(true);
});

it("refuses cyclic history and a baseline from another group", () => {
  const cyclic = snapshot(2, [{ ...original, correctedFrom: original.id }]);
  expect(() => archiveChanges(cyclic)).toThrow("cycle");
  const wrong = snapshot(1, [original]); wrong.snapshot.groupId = "other";
  expect(() => archiveChanges(snapshot(2, [original]), wrong)).toThrow("earlier archive of this group");
});
