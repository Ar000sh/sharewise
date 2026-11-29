"use client";

import { useCallback, useState } from "react";
import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { Dialog } from "@/components/Dialog";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Toast } from "@/components/Toast";
import { api } from "@/lib/api";
import { amountToCents, formatSignedEuro } from "@/lib/money";

type Member = components["schemas"]["Member"];
type Balance = components["schemas"]["Balance"];
type GroupStatus = components["schemas"]["GroupDetail"]["status"];

type MemberDialog =
  | { kind: "promote"; member: Member }
  | { kind: "remove"; member: Member }
  | { kind: "leave" };

type Props = {
  members: Member[];
  currentUserId?: string;
  /** Each member's balance, shown next to the name (board B-09); absent while it loads. */
  balances?: Balance[];
  groupId?: string;
  groupStatus?: GroupStatus;
  isAdmin?: boolean;
  /** Set only for an admin: then every member who is not an admin yet gets a "Make admin" button. */
  promote?: { groupId: string; onPromoted: () => void };
  onChanged?: () => void;
  onLeft?: () => void;
};

export function MemberList({
  members,
  currentUserId,
  balances,
  groupId,
  groupStatus,
  isAdmin = false,
  promote,
  onChanged,
  onLeft,
}: Props) {
  const [dialog, setDialog] = useState<MemberDialog>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<string>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);

  const resolvedGroupId = groupId ?? promote?.groupId;
  const mutable = groupStatus !== "ARCHIVED";

  function openDialog(next: MemberDialog) {
    setError(undefined);
    setDialog(next);
  }

  async function confirmDialog() {
    if (!dialog || !resolvedGroupId || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (dialog.kind === "promote") {
        await api(`/groups/${resolvedGroupId}/members/${dialog.member.userId}/promote`, { method: "POST" });
        setDialog(undefined);
        promote?.onPromoted();
        onChanged?.();
        setNotice(`${dialog.member.displayName} is now an admin.`);
      } else if (dialog.kind === "remove") {
        await api(`/groups/${resolvedGroupId}/members/${dialog.member.userId}`, { method: "DELETE" });
        setDialog(undefined);
        onChanged?.();
        setNotice(`${dialog.member.displayName} was removed from the group.`);
      } else {
        await api(`/groups/${resolvedGroupId}/leave`, { method: "POST" });
        setDialog(undefined);
        onLeft?.();
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Members" className="flex flex-col gap-3">
      <h2 className="text-2xl">Members</h2>
      <ul className="card divide-y">
        {members.map((m) => {
          const balance = balances?.find((b) => b.userId === m.userId);
          const cents = balance ? amountToCents(balance.netBalance) : undefined;
          const isSelf = m.userId === currentUserId;
          return (
            <li key={m.userId} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <Avatar userId={m.userId} name={m.displayName} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-bold">
                  {m.displayName}
                  {isSelf && <span className="font-normal text-muted"> (you)</span>}
                </span>
                <span className="text-sm text-muted">{m.role === "ADMIN" ? "Admin" : "Member"}</span>
              </div>
              {cents !== undefined && (
                <span className={`font-bold tabular-nums ${cents > 0 ? "text-positive" : cents < 0 ? "text-negative" : "text-muted"}`}>
                  {formatSignedEuro(cents)}
                </span>
              )}
              <div className="flex flex-wrap gap-2">
                {promote && mutable && m.role !== "ADMIN" && (
                  <button
                    type="button"
                    onClick={() => openDialog({ kind: "promote", member: m })}
                    aria-label={`Make ${m.displayName} an admin`}
                    className="btn-secondary"
                  >
                    Make admin
                  </button>
                )}
                {resolvedGroupId && mutable && isAdmin && !isSelf && (
                  <button
                    type="button"
                    onClick={() => openDialog({ kind: "remove", member: m })}
                    aria-label={`Remove ${m.displayName}`}
                    className="btn-secondary"
                  >
                    Remove
                  </button>
                )}
                {resolvedGroupId && mutable && isSelf && (
                  <button
                    type="button"
                    onClick={() => openDialog({ kind: "leave" })}
                    aria-label="Leave group"
                    className="btn-secondary"
                  >
                    Leave group
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {dialog && (
        <Dialog
          title={
            dialog.kind === "promote"
              ? `Make ${dialog.member.displayName} an admin?`
              : dialog.kind === "remove"
                ? `Remove ${dialog.member.displayName}?`
                : "Leave group?"
          }
          onClose={() => !busy && setDialog(undefined)}
        >
          <p className="text-muted">
            {dialog.kind === "promote"
              ? `${dialog.member.displayName} will be able to invite or remove members and manage the group lifecycle.`
              : dialog.kind === "remove"
                ? "Members can only be removed once their net balance in this group is zero."
                : "You can only leave once your net balance in this group is zero."}
          </p>
          <ErrorBanner error={error} />
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => void confirmDialog()} disabled={busy} className="btn-primary">
              {dialog.kind === "promote" ? "Confirm promotion" : dialog.kind === "remove" ? "Confirm removal" : "Confirm leave"}
            </button>
            <button type="button" onClick={() => setDialog(undefined)} disabled={busy} className="btn-secondary">
              Cancel
            </button>
          </div>
        </Dialog>
      )}
      {notice && <Toast message={notice} onDismiss={dismissNotice} />}
    </section>
  );
}
