import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArchiveBrowser } from "@/components/ArchiveBrowser";
import { api } from "@/lib/api";
import { renderWithQueryClient } from "@/lib/renderWithQueryClient";

vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: vi.fn() }));
const apiMock = vi.mocked(api);
afterEach(() => vi.resetAllMocks());

describe("ArchiveBrowser", () => {
  it("loadsLatestClosingStatementAndComparesWithBaseline", async () => {
    const snapshotFor = (v: number, total: string) => ({
      version: v,
      closedBy: "u1",
      closedAt: `2026-12-0${v}T10:00:00Z`,
      snapshot: {
        schemaVersion: 2,
        groupId: "g1",
        name: "Mallorca 2027",
        currency: "EUR",
        members: [{ userId: "u1", displayName: "Alice", role: "ADMIN", status: "ACTIVE" }],
        finances: {
          expenses: [
            {
              id: "e1",
              title: "Dinner",
              totalAmount: total,
              date: "2026-11-01",
              paidBy: "u1",
              recordedBy: "u1",
              splitStrategy: "EQUAL",
              status: v === 1 ? "ACTIVE" : "CORRECTED",
              shares: [{ participantId: "u1", owedShare: total }],
              createdAt: "2026-11-01T10:00:00Z",
              revisions:
                v === 1
                  ? []
                  : [
                      {
                        revisionNo: 1,
                        previousTitle: "Dinner",
                        previousTotalAmount: "50.00",
                        previousDate: "2026-11-01",
                        previousPaidBy: "u1",
                        previousSplitStrategy: "EQUAL",
                        previousShares: [{ participantId: "u1", owedShare: "50.00" }],
                        correctedBy: "u1",
                        correctedAt: "2026-11-02T10:00:00Z",
                        reason: "Added drinks",
                      },
                    ],
            },
          ],
          payments: [],
          balances: [{ userId: "u1", netBalance: "0.00" }],
        },
      },
    });

    apiMock.mockImplementation(async (path: string) => {
      if (path === "/groups/g1/archive-summaries") {
        return [
          { version: 1, closedBy: "u1", closedAt: "2026-12-01T10:00:00Z" },
          { version: 2, closedBy: "u1", closedAt: "2026-12-02T10:00:00Z" },
        ];
      }
      if (path === "/groups/g1/archives/2") return snapshotFor(2, "75.00");
      if (path === "/groups/g1/archives/1") return snapshotFor(1, "50.00");
      throw new Error(`unexpected ${path}`);
    });

    renderWithQueryClient(<ArchiveBrowser groupId="g1" />);

    expect(await screen.findByRole("heading", { name: "Mallorca 2027 · Statement v2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Changes & revisions" }));
    expect(await screen.findByText(/Compared with closing statement v1/i)).toBeInTheDocument();
    expect(screen.getByText("Before: 50,00 €")).toBeInTheDocument();
    expect(screen.getByText("After: 75,00 €")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Members & balances" }));
    expect(await screen.findByText("Admin · Active")).toBeInTheDocument();
    expect(screen.queryByText("u1")).not.toBeInTheDocument();
  });
});
