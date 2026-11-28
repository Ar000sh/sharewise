"use client";

import { useCallback, useRef, useState } from "react";
import type { components } from "@/api/schema";
import { ErrorBanner } from "@/components/ErrorBanner";
import { Toast } from "@/components/Toast";
import { WaiveDebtForm, payableCents } from "@/components/WaiveDebtForm";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/lib/currentUser";
import { messageFor } from "@/lib/errors";
import {
  amountToCents,
  centsToAmount,
  eurosToCents,
  formatEuro,
} from "@/lib/money";
import { useApi } from "@/lib/useApi";
import { useGroupChange } from "@/lib/useGroupChange";
import { useLookAgain } from "@/lib/useLookAgain";

type PlanEdge = components["schemas"]["SettlementPlanEdge"];
type SettlementPayment = components["schemas"]["SettlementPayment"];

function PendingAmountNote({ edge }: { edge: PlanEdge }) {
  const pending = amountToCents(edge.pendingAmount);
  if (pending <= 0) return null;
  return (
    <p className="text-sm text-foreground/70">
      {formatEuro(pending)} awaiting confirmation
    </p>
  );
}

/** The inline form of one "You owe" row. The amount starts at what the server accepts right now (`payableAmount`) and can only go down. */
function PaymentForm({
  groupId,
  edge,
  onPaid,
}: {
  groupId: string;
  edge: PlanEdge;
  onPaid: () => void;
}) {
  const payableNow = payableCents(edge);
  const [amount, setAmount] = useState(centsToAmount(payableNow));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // State updates are not visible to a second submit in the same tick; the ref is.
  const sending = useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    const cents = eurosToCents(amount);
    if (cents === null)
      return setError("Please enter a valid amount, e.g. 19,99.");
    if (cents > payableNow)
      return setError(`You can only pay up to ${formatEuro(payableNow)} here.`);
    sending.current = true;
    setBusy(true);
    try {
      await api(`/groups/${groupId}/settlement-payments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          toCreditor: edge.toCreditor,
          amount: centsToAmount(cents),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setError(undefined);
      onPaid();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 flex flex-col gap-2 rounded border p-3"
    >
      <label className="flex flex-col gap-1">
        Amount (€)
        <input
          className="rounded border px-2 py-2"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        Note (optional)
        <input
          className="rounded border px-2 py-2"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded bg-foreground px-3 py-2 text-background disabled:opacity-50"
      >
        Send payment
      </button>
    </form>
  );
}

function OweRow({
  groupId,
  edge,
  onPaid,
}: {
  groupId: string;
  edge: PlanEdge;
  onPaid: () => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  return (
    <li className="px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span>{`${formatEuro(amountToCents(edge.amount))} to ${edge.toCreditorName}`}</span>
        {payableCents(edge) > 0 && !formOpen && (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="rounded border px-3 py-1"
          >
            I paid
          </button>
        )}
      </div>
      <PendingAmountNote edge={edge} />
      {payableCents(edge) <= 0 && amountToCents(edge.pendingAmount) <= 0 && (
        <p className="text-sm text-foreground/70">
          Not payable right now: payments that wait for an answer use up this
          amount.
        </p>
      )}
      {formOpen && (
        <PaymentForm
          groupId={groupId}
          edge={edge}
          onPaid={() => {
            setFormOpen(false);
            onPaid();
          }}
        />
      )}
    </li>
  );
}

/** One "Owed to you" row: "Waive" opens the waiver form right here, with this debtor and what can be waived now. */
function OwedRow({
  groupId,
  edge,
  onWaived,
}: {
  groupId: string;
  edge: PlanEdge;
  onWaived: () => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  return (
    <li className="px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span>{`${edge.fromDebtorName} owes ${formatEuro(amountToCents(edge.amount))}`}</span>
        {payableCents(edge) > 0 && !formOpen && (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="rounded border px-3 py-1"
          >
            Waive
          </button>
        )}
      </div>
      <PendingAmountNote edge={edge} />
      {formOpen && (
        <WaiveDebtForm
          groupId={groupId}
          waivableEdges={[edge]}
          onWaived={() => {
            setFormOpen(false);
            onWaived();
          }}
        />
      )}
    </li>
  );
}

/** One payment waiting for the creditor's answer. */
function IncomingPaymentRow({
  payment,
  onAnswered,
}: {
  payment: SettlementPayment;
  onAnswered: (message: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submitting = useRef(false);

  async function confirm() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      setError(undefined);
      await api(`/settlement-payments/${payment.id}/confirm`, {
        method: "POST",
      });
      onAnswered("Payment confirmed.");
    } catch (err) {
      setError(messageFor(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function reject(event: React.FormEvent) {
    event.preventDefault();
    const note = reason.trim();
    if (!note || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await api(`/settlement-payments/${payment.id}/reject`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note }),
      });
      setRejecting(false);
      setReason("");
      onAnswered("Payment rejected.");
    } catch (err) {
      setError(messageFor(err));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 px-3 py-3">
      <span>{`${payment.fromDebtorName} marked ${formatEuro(amountToCents(payment.amount))} as paid`}</span>
      {payment.note && (
        <span className="text-sm text-foreground/70">{payment.note}</span>
      )}
      {error && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {!rejecting ? (
        <span className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className="button-primary px-3 py-2"
          >
            Confirm
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="button-secondary px-3 py-2"
          >
            Reject
          </button>
        </span>
      ) : (
        <form
          onSubmit={(event) => void reject(event)}
          className="flex flex-col gap-2"
        >
          <label className="flex flex-col gap-1">
            Rejection reason
            <input
              className="field"
              value={reason}
              maxLength={200}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <span className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !reason.trim()}
              className="button-primary px-3 py-2"
            >
              Send rejection
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejecting(false)}
              className="button-secondary px-3 py-2"
            >
              Cancel
            </button>
          </span>
        </form>
      )}
    </li>
  );
}

function Section({
  title,
  quiet,
  children,
}: {
  title: string;
  quiet?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-1 ${quiet ? "text-sm text-foreground/70" : ""}`}
    >
      <h2 className="font-medium">{title}</h2>
      <ul className="divide-y rounded border">{children}</ul>
    </section>
  );
}

/**
 * The settle-up plan of a group (R15 to R17): who pays whom how much. Everybody sees the whole plan; the rows that
 * involve the current user come first. "I paid" reports a payment, which the creditor still has to confirm.
 */
export function SettleUpTab({ groupId }: { groupId: string }) {
  const me = useCurrentUser();
  const {
    data: plan,
    error,
    reload,
  } = useApi<PlanEdge[]>(`/groups/${groupId}/settlement-plan`, { poll: true });
  const {
    data: pendingPayments,
    error: pendingError,
    reload: reloadPending,
  } = useApi<SettlementPayment[]>("/me/settlement-payments", { poll: true });
  const { lastChangedAt, markChanged } = useGroupChange(groupId);
  const [notice, setNotice] = useState<string>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);

  useLookAgain(lastChangedAt, reload);

  if (error && !plan) return <ErrorBanner error={error} />;
  if (!plan || !me) return <p>Loading…</p>;

  const afterWaive = () => {
    markChanged();
    setNotice("Debt waived.");
  };

  const owedByMe = plan.filter((edge) => edge.fromDebtor === me.userId);
  const owedToMe = plan.filter((edge) => edge.toCreditor === me.userId);
  const waivable = owedToMe.filter((edge) => payableCents(edge) > 0);
  const others = plan.filter(
    (edge) => edge.fromDebtor !== me.userId && edge.toCreditor !== me.userId,
  );

  return (
    <div className="flex flex-col gap-4">
      <ErrorBanner error={error} />
      <ErrorBanner error={pendingError} />
      {pendingPayments &&
        pendingPayments.filter(
          (payment) =>
            payment.groupId === groupId && payment.status === "PENDING",
        ).length > 0 && (
          <Section title="Payments waiting for your answer">
            {pendingPayments
              .filter(
                (payment) =>
                  payment.groupId === groupId && payment.status === "PENDING",
              )
              .map((payment) => (
                <IncomingPaymentRow
                  key={payment.id}
                  payment={payment}
                  onAnswered={(message) => {
                    markChanged();
                    void reloadPending();
                    setNotice(message);
                  }}
                />
              ))}
          </Section>
        )}
      {plan.length === 0 && <p>Everybody is settled.</p>}
      {owedByMe.length > 0 && (
        <Section title="You owe">
          {owedByMe.map((edge) => (
            <OweRow
              key={edge.toCreditor}
              groupId={groupId}
              edge={edge}
              onPaid={() => {
                markChanged();
                setNotice("Payment reported. It counts once it is confirmed.");
              }}
            />
          ))}
        </Section>
      )}
      {owedToMe.length > 0 && (
        <Section title="Owed to you">
          {owedToMe.map((edge) => (
            <OwedRow
              key={edge.fromDebtor}
              groupId={groupId}
              edge={edge}
              onWaived={afterWaive}
            />
          ))}
        </Section>
      )}
      {others.length > 0 && (
        <Section title="Others" quiet>
          {others.map((edge) => (
            <li
              key={`${edge.fromDebtor}-${edge.toCreditor}`}
              className="px-3 py-2"
            >
              {`${edge.fromDebtorName} owes ${edge.toCreditorName} ${formatEuro(amountToCents(edge.amount))}`}
            </li>
          ))}
        </Section>
      )}
      {waivable.length > 0 && (
        <section aria-label="Waive manually" className="flex flex-col gap-1">
          <h2 className="font-medium">Waive manually</h2>
          <WaiveDebtForm
            groupId={groupId}
            waivableEdges={waivable}
            onWaived={afterWaive}
          />
        </section>
      )}
      {notice && <Toast message={notice} onDismiss={dismissNotice} />}
    </div>
  );
}
