"use client";

import { useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { api } from "@/lib/api";

/** Soft-removes an active expense; the original record remains for archive history. */
export function RemoveExpenseForm({
  groupId,
  expense,
  onRemoved,
}: {
  groupId: string;
  expense: components["schemas"]["Expense"];
  onRemoved: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await api(`/groups/${groupId}/expenses/${expense.id}/remove`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: trimmed }),
      });
      setError(undefined);
      setRemoving(false);
      onRemoved();
    } catch (err) {
      setError(err);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!removing) {
    return (
      <button
        type="button"
        className="link-action self-start text-sm"
        onClick={() => setRemoving(true)}
      >
        Remove expense
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
      <p className="text-sm text-muted">
        The expense stays in history as removed and its ledger effect is
        reversed.
      </p>
      <label className="flex flex-col gap-1">
        Removal reason
        <input
          className="field"
          value={reason}
          maxLength={500}
          required
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <ErrorBanner error={error} />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !reason.trim()}
          className="btn-danger"
        >
          Confirm removal
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setRemoving(false)}
          className="btn-secondary"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
