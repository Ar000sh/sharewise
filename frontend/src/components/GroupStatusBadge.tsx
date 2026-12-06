import type { components } from "@/api/schema";

type GroupStatus = components["schemas"]["Group"]["status"];

const STATUS_LABEL: Record<GroupStatus, string> = {
  OPEN: "Open",
  CLOSED_FOR_SETTLEMENT: "Expenses locked",
  CLOSED: "Period closed",
};

/** The financial status and optional workspace-archive badge shown across group headers and cards. */
export function GroupStatusBadge({ status, archived = false }: { status: GroupStatus; archived?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span
        className={`rounded-full border-2 px-3 py-0.5 text-sm font-bold ${
          status === "OPEN" ? "border-positive text-positive" : "border-muted text-muted"
        }`}
      >
        {STATUS_LABEL[status]}
      </span>
      {archived && (
        <span className="rounded-full border border-line bg-surface-2 px-3 py-0.5 text-sm font-bold text-muted">
          Archived
        </span>
      )}
    </span>
  );
}
