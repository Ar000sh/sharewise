package de.hsh.favs.sharewise.settlement.domain;

import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.MemberBalance;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Persistence;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The append-only ledger of one group; aggregate root of the settlement context (core
 * subdomain). Every recorded expense books entries (the payer credited what they paid,
 * every participant debited their share, R14), and so does every confirmed settlement
 * payment or waived debt (R16, R17); a person's balance is the sum of their entries, and
 * the balances of a group always add up to zero. Booking an expense twice is prevented by
 * the service and, as a last line of defence, by a unique constraint.
 */
@Entity
@Table(name = "settlement_ledgers")
public class GroupLedger {

	@Id
	@Column(name = "group_id")
	private UUID groupId;

	@OneToMany(mappedBy = "ledger", cascade = CascadeType.ALL, orphanRemoval = true)
	private List<LedgerEntry> entries = new ArrayList<>();

	protected GroupLedger() {
	}

	public GroupLedger(GroupId groupId) {
		this.groupId = groupId.value();
	}

	/**
	 * Books the expense: the payer is credited the total, every participant debited their
	 * share (R14). Returns the newly created entries so the application service can
	 * persist them without initializing the lazy history collection.
	 */
	public List<LedgerEntry> appendExpenseEntry(ExpenseRecorded expense, Instant occurredAt) {
		return appendExpense(expense.expenseId().value(), expense.paidBy(), expense.totalAmount(), expense.shares(),
				occurredAt);
	}

	/**
	 * Reverses a soft-deleted expense: debits the original payer and credits every
	 * original participant so its net impact returns to zero (R8, R14).
	 */
	public List<LedgerEntry> appendRemovalReversal(ExpenseRemoved expense, Instant occurredAt) {
		return appendReversal(expense.expenseId().value(), expense.paidBy(), expense.totalAmount(), expense.shares(),
				occurredAt);
	}

	/**
	 * Reverses the old expense and books the replacement expense in one step (R7, R14).
	 */
	public List<LedgerEntry> appendCorrectionReversal(UUID oldExpenseId, UserId oldPaidBy, Money oldTotalAmount,
			List<ExpenseShare> oldShares, UUID newExpenseId, UserId newPaidBy, Money newTotalAmount,
			List<ExpenseShare> newShares, Instant occurredAt) {
		List<LedgerEntry> created = new ArrayList<>();
		created.addAll(buildReversal(oldExpenseId, oldPaidBy, oldTotalAmount, oldShares, occurredAt));
		created.addAll(buildExpense(newExpenseId, newPaidBy, newTotalAmount, newShares, occurredAt));
		return recordCreated(created);
	}

	private List<LedgerEntry> appendExpense(UUID expenseId, UserId paidBy, Money totalAmount, List<ExpenseShare> shares,
			Instant occurredAt) {
		return recordCreated(buildExpense(expenseId, paidBy, totalAmount, shares, occurredAt));
	}

	private List<LedgerEntry> appendReversal(UUID expenseId, UserId paidBy, Money totalAmount,
			List<ExpenseShare> shares, Instant occurredAt) {
		return recordCreated(buildReversal(expenseId, paidBy, totalAmount, shares, occurredAt));
	}

	private List<LedgerEntry> buildExpense(UUID expenseId, UserId paidBy, Money totalAmount, List<ExpenseShare> shares,
			Instant occurredAt) {
		List<LedgerEntry> created = new ArrayList<>(1 + shares.size());
		created.add(new LedgerEntry(this, paidBy, totalAmount, LedgerEntryType.EXPENSE_PAID, expenseId, occurredAt));
		for (var share : shares) {
			created.add(new LedgerEntry(this, share.participantId(), share.owedShare().negate(),
					LedgerEntryType.EXPENSE_OWED, expenseId, occurredAt));
		}
		return created;
	}

	private List<LedgerEntry> buildReversal(UUID expenseId, UserId paidBy, Money totalAmount, List<ExpenseShare> shares,
			Instant occurredAt) {
		List<LedgerEntry> created = new ArrayList<>(1 + shares.size());
		created.add(new LedgerEntry(this, paidBy, totalAmount.negate(), LedgerEntryType.EXPENSE_REVERSAL_PAID,
				expenseId, occurredAt));
		for (var share : shares) {
			created.add(new LedgerEntry(this, share.participantId(), share.owedShare(),
					LedgerEntryType.EXPENSE_REVERSAL_OWED, expenseId, occurredAt));
		}
		return created;
	}

	/**
	 * Books a confirmed settlement payment: the debtor's balance rises by the amount
	 * ({@code PAYMENT_SENT}), the creditor's falls by it ({@code PAYMENT_RECEIVED}), so
	 * the sum stays zero. Both entries reference the payment id (R14, R16, design D8).
	 */
	public List<LedgerEntry> appendSettlementPayment(SettlementPaymentConfirmed event, Instant now) {
		return recordCreated(List.of(
				new LedgerEntry(this, event.fromDebtor(), event.amount(), LedgerEntryType.PAYMENT_SENT,
						event.paymentId().value(), now),
				new LedgerEntry(this, event.toCreditor(), event.amount().negate(), LedgerEntryType.PAYMENT_RECEIVED,
						event.paymentId().value(), now)));
	}

	/**
	 * Books a waived debt: the debtor's balance rises by the amount, the creditor's falls
	 * by it, both as {@code DEBT_WAIVED} referencing the payment id (R14, R17, design
	 * D8).
	 */
	public List<LedgerEntry> appendDebtWaiver(DebtWaived event, Instant now) {
		return recordCreated(List.of(
				new LedgerEntry(this, event.fromDebtor(), event.amount(), LedgerEntryType.DEBT_WAIVED,
						event.paymentId().value(), now),
				new LedgerEntry(this, event.toCreditor(), event.amount().negate(), LedgerEntryType.DEBT_WAIVED,
						event.paymentId().value(), now)));
	}

	private List<LedgerEntry> recordCreated(List<LedgerEntry> created) {
		// Only mutate the collection when already initialized (e.g. unit tests) so JPA
		// never fetches the entire historical ledger just to insert new rows.
		if (Persistence.getPersistenceUtil().isLoaded(this, "entries")) {
			entries.addAll(created);
		}
		return List.copyOf(created);
	}

	/**
	 * The balance of every person that has entries, in the order they first appear; the
	 * sum is always zero. This is the definition of a balance. It loads every entry, so
	 * the application reads balances with a database query instead (see
	 * {@code GroupLedgerRepository#totals}).
	 */
	public List<MemberBalance> projectBalances() {
		Map<UserId, Money> balances = new LinkedHashMap<>();
		for (var entry : entries) {
			balances.merge(entry.userId(), entry.deltaAmount(), Money::plus);
		}
		return balances.entrySet().stream().map(e -> new MemberBalance(e.getKey(), e.getValue())).toList();
	}

	/**
	 * The fewest payments that bring every balance to zero (R15), computed from
	 * {@link #projectBalances()}. The ledger itself does not change.
	 */
	public SettlementPlan projectSimplifiedPlan() {
		return SettlementPlan.of(projectBalances());
	}

	public GroupId groupId() {
		return new GroupId(groupId);
	}

	public List<LedgerEntry> entries() {
		return List.copyOf(entries);
	}

}
