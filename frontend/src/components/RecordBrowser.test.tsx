import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { RecordBrowser, type BrowsableRecord } from "./RecordBrowser";

const records: BrowsableRecord[] = Array.from({ length: 26 }, (_, i) => ({
  id: String(i).padStart(2, "0"), title: `Receipt ${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  personId: i % 2 ? "bob" : "alice", person: i % 2 ? "Bob" : "Alice", status: i % 2 ? "CORRECTED" : "ACTIVE", cents: i * 100,
}));
function browser(rows = records) {
  return <RecordBrowser label="Expenses" records={rows}>{visible => <ul>{visible.map(r => <li key={r.id}>{r.title}</li>)}</ul>}</RecordBrowser>;
}

it("paginates, combines filters and resets the page when a filter changes", async () => {
  const user = userEvent.setup(); render(browser());
  expect(screen.getAllByRole("listitem")).toHaveLength(10);
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("Paid by"), "alice");
  expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  await user.type(screen.getByRole("searchbox"), "Receipt 2");
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  await user.selectOptions(screen.getByLabelText("Status"), "CORRECTED");
  expect(screen.getByText(/No records match/)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(10);
});

it("sorts by integer-cent amount and clamps a page after data shrinks", async () => {
  const user = userEvent.setup(); const view = render(browser());
  await user.selectOptions(screen.getByLabelText("Sort by"), "smallest");
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("Receipt 0");
  await user.selectOptions(screen.getByLabelText("Rows per page"), "25");
  await user.click(screen.getByRole("button", { name: "Next" }));
  view.rerender(browser(records.slice(0, 2)));
  expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
});

it("applies inclusive dates and explains an inverted range", async () => {
  const user = userEvent.setup(); render(browser());
  await user.type(screen.getByLabelText("From date"), "2026-11-05");
  await user.type(screen.getByLabelText("Through date"), "2026-11-05");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  await user.clear(screen.getByLabelText("From date"));
  await user.type(screen.getByLabelText("From date"), "2026-11-06");
  expect(screen.getByRole("alert")).toHaveTextContent("From date must be on or before");
});
