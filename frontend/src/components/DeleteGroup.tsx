"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { components } from "@/api/schema";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { api } from "@/lib/api";
import { useApi } from "@/lib/useApi";

type Lifecycle = components["schemas"]["Lifecycle"];

/**
 * Restricted group deletion shown only to active admins inside the Members tab.
 * Enabled strictly when the group has zero expenses and zero settlement payments.
 */
export function DeleteGroup({ groupId, groupName }: { groupId: string; groupName: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { data: lifecycle } = useApi<Lifecycle>(`/groups/${groupId}/lifecycle`, { poll: true });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const canDelete = lifecycle?.canDelete ?? false;
  const blockedReason = lifecycle?.deleteBlockedReason;

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/groups/${groupId}`, { method: "DELETE" });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["/groups"] }),
        client.invalidateQueries({ queryKey: ["/inbox"] }),
      ]);
      router.push("/");
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={lifecycle !== undefined && !canDelete}
        onClick={() => setOpen(true)}
        className="btn-danger self-start disabled:opacity-50"
      >
        Delete group
      </button>
      {blockedReason && <p className="text-sm text-muted">{blockedReason}</p>}
      {open && (
        <Dialog title={`Delete ${groupName}?`} onClose={() => { setOpen(false); setError(undefined); }}>
          <p>
            This permanently deletes this empty group and all pending invitations. Only groups with zero expenses and
            zero payments can be deleted.
          </p>
          <ErrorBanner error={error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => void remove()} className="btn-danger">
              {busy ? "Deleting…" : "Delete group"}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
