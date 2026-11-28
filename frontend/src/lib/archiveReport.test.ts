import { expect, it } from "vitest";
import { archiveName, archiveReport, type Archive } from "./archiveReport";

export const archive: Archive = {
  version: 1, closedBy: "a", closedAt: "2026-11-23T12:00:00Z",
  snapshot: { schemaVersion: 1, groupId: "trip", name: "Hannover <trip>", currency: "EUR",
    members: [{ userId: "a", displayName: "Tai Vinh", role: "ADMIN" }, { userId: "b", displayName: "Tai Vinh", role: "MEMBER" }],
    finances: {
      expenses: Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, title: `Dinner ${i}`, date: "2026-11-23", paidBy: "a", recordedBy: "a", totalAmount: "5.00", status: i ? "ACTIVE" : "CORRECTED", shares: [{ participantId: "a", owedShare: "2.50" }, { participantId: "b", owedShare: "2.50" }], createdAt: "2026-11-23T11:00:00Z", reversalId: null, correctedFrom: i === 1 ? "e0" : null })),
      payments: [{ id: "p", fromDebtor: "b", toCreditor: "a", amount: "2.50", status: "CONFIRMED", note: "Received", createdAt: "2026-11-23T11:00:00Z", resolvedAt: "2026-11-23T12:00:00Z" }],
      balances: [{ userId: "a", netBalance: "0.00" }, { userId: "b", netBalance: "0.00" }],
    },
  },
};

it("exports every record with history separated and excluded from the active total", () => {
  const before = JSON.stringify(archive);
  const document = JSON.stringify(archiveReport(archive));
  expect(document).toContain("199 active expense records");
  expect(document).toContain("995,00");
  expect(document).toContain("Dinner 199");
  expect(document).toContain("Dinner 0");
  expect(document).toContain("Replaces: e0");
  expect(document).toContain("Received");
  expect(document).toContain('"headerRows":1');
  expect(JSON.stringify(archive)).toBe(before);
  expect(archiveName(archive, "a")).not.toBe(archiveName(archive, "b"));
});
