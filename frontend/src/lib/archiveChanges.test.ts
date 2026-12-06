import { describe, expect, it } from "vitest";
import { archiveChanges, archiveName, type Archive } from "@/lib/archiveChanges";

const baseArchive = (version: number, expenses: Archive["snapshot"]["finances"]["expenses"]): Archive => ({
  version,
  closedBy: "u1",
  closedAt: "2026-12-01T10:00:00Z",
  snapshot: {
    schemaVersion: 2,
    groupId: "g1",
    name: "Alps 2027",
    currency: "EUR",
    members: [
      { userId: "u1", displayName: "Alice", role: "ADMIN", status: "ACTIVE" },
      { userId: "u2", displayName: "Bob", role: "MEMBER", status: "FORMER" },
    ],
    finances: {
      expenses,
      payments: [],
      balances: [
        { userId: "u1", netBalance: "0.00" },
        { userId: "u2", netBalance: "0.00" },
      ],
    },
  },
});

describe("archiveChanges", () => {
  it("resolvesActiveAndFormerMemberNames", () => {
    const a = baseArchive(1, []);
    expect(archiveName(a, "u1")).toBe("Alice");
    expect(archiveName(a, "u2")).toBe("Bob (left)");
  });

  it("classifiesOriginalEditedAddedAndRemovedAcrossRevisions", () => {
    const v1 = baseArchive(1, [
      {
        id: "e1",
        title: "Hotel",
        totalAmount: "100.00",
        date: "2026-11-01",
        paidBy: "u1",
        recordedBy: "u1",
        splitStrategy: "EQUAL",
        status: "ACTIVE",
        shares: [
          { participantId: "u1", owedShare: "50.00" },
          { participantId: "u2", owedShare: "50.00" },
        ],
        createdAt: "2026-11-01T10:00:00Z",
        revisions: [],
      },
      {
        id: "e2",
        title: "Wrong charge",
        totalAmount: "20.00",
        date: "2026-11-01",
        paidBy: "u1",
        recordedBy: "u1",
        splitStrategy: "EQUAL",
        status: "ACTIVE",
        shares: [{ participantId: "u1", owedShare: "20.00" }],
        createdAt: "2026-11-01T11:00:00Z",
        revisions: [],
      },
    ]);

    const v2 = baseArchive(2, [
      {
        id: "e1",
        title: "Hotel + Spa",
        totalAmount: "120.00",
        date: "2026-11-01",
        paidBy: "u1",
        recordedBy: "u1",
        splitStrategy: "EQUAL",
        status: "CORRECTED",
        shares: [
          { participantId: "u1", owedShare: "60.00" },
          { participantId: "u2", owedShare: "60.00" },
        ],
        createdAt: "2026-11-01T10:00:00Z",
        revisions: [
          {
            revisionNo: 1,
            previousTitle: "Hotel",
            previousTotalAmount: "100.00",
            previousDate: "2026-11-01",
            previousPaidBy: "u1",
            previousSplitStrategy: "EQUAL",
            previousShares: [
              { participantId: "u1", owedShare: "50.00" },
              { participantId: "u2", owedShare: "50.00" },
            ],
            correctedBy: "u1",
            correctedAt: "2026-11-02T10:00:00Z",
            reason: "Added spa",
          },
        ],
      },
      {
        id: "e2",
        title: "Wrong charge",
        totalAmount: "20.00",
        date: "2026-11-01",
        paidBy: "u1",
        recordedBy: "u1",
        splitStrategy: "EQUAL",
        status: "REMOVED",
        shares: [{ participantId: "u1", owedShare: "20.00" }],
        createdAt: "2026-11-01T11:00:00Z",
        revisions: [],
      },
      {
        id: "e3",
        title: "Taxi",
        totalAmount: "30.00",
        date: "2026-11-02",
        paidBy: "u2",
        recordedBy: "u1",
        splitStrategy: "EQUAL",
        status: "ACTIVE",
        shares: [
          { participantId: "u1", owedShare: "15.00" },
          { participantId: "u2", owedShare: "15.00" },
        ],
        createdAt: "2026-11-02T12:00:00Z",
        revisions: [],
      },
    ]);

    expect(archiveChanges(v1).map((c) => c.kind)).toEqual(["Original", "Original"]);
    const diff = archiveChanges(v2, v1);
    expect(diff.find((c) => c.id === "e1")?.kind).toBe("Edited");
    expect(diff.find((c) => c.id === "e1")?.fields.some((f) => f.label === "Amount")).toBe(true);
    expect(diff.find((c) => c.id === "e2")?.kind).toBe("Removed");
    expect(diff.find((c) => c.id === "e3")?.kind).toBe("Added");
  });
});
