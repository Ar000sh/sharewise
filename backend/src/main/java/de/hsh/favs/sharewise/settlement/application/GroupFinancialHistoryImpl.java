package de.hsh.favs.sharewise.settlement.application;

import de.hsh.favs.sharewise.expense.api.ExpenseHistory;
import de.hsh.favs.sharewise.group.api.GroupFinancialHistory;
import de.hsh.favs.sharewise.group.api.GroupMembership;
import de.hsh.favs.sharewise.settlement.domain.PaymentStatus;
import de.hsh.favs.sharewise.settlement.persistence.GroupLedgerRepository;
import de.hsh.favs.sharewise.settlement.persistence.SettlementPaymentRepository;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Dependency inversion: Group owns the closure read contract, Settlement supplies booked
 * financial facts and checks both ledger bookings and Spring Modulith's outbox table.
 */
@Service
class GroupFinancialHistoryImpl implements GroupFinancialHistory {

	private final ExpenseHistory expenses;

	private final SettlementPaymentRepository payments;

	private final GroupLedgerRepository ledgers;

	private final GroupMembership groups;

	private final JdbcTemplate jdbc;

	GroupFinancialHistoryImpl(ExpenseHistory expenses, SettlementPaymentRepository payments,
			GroupLedgerRepository ledgers, GroupMembership groups, JdbcTemplate jdbc) {
		this.expenses = expenses;
		this.payments = payments;
		this.ledgers = ledgers;
		this.groups = groups;
		this.jdbc = jdbc;
	}

	@Override
	@Transactional(propagation = Propagation.MANDATORY)
	public Snapshot capture(GroupId group) {
		var review = review(group);
		if (review.pendingPayments() > 0) {
			throw new DomainException(ErrorCode.PAYMENTS_PENDING, "Answer all pending payments before closing.");
		}
		if (review.processingPending()) {
			throw new DomainException(ErrorCode.FINANCIAL_PROCESSING_PENDING,
					"Financial updates are still processing. Try again shortly.");
		}
		return review.snapshot();
	}

	@Override
	@Transactional(propagation = Propagation.MANDATORY)
	public Review review(GroupId group) {
		ledgers.findForUpdate(group.value());
		var expenseRows = expenses.of(group);
		var paymentRows = payments.findByGroupIdOrderByCreatedAtDesc(group.value());
		int pending = (int) paymentRows.stream().filter(p -> p.status() == PaymentStatus.PENDING).count();
		boolean processing = hasUncompletedFinancialPublications(group);
		for (var expense : expenseRows) {
			processing |= !ledgers.isBooked(group.value(), expense.id());
		}
		for (var payment : paymentRows) {
			if (payment.status() == PaymentStatus.CONFIRMED || payment.status() == PaymentStatus.WAIVED) {
				processing |= !ledgers.isBooked(group.value(), payment.paymentId().value());
			}
		}
		Map<UUID, String> balances = new TreeMap<>();
		groups.members(group).forEach(m -> balances.put(m.value(), "0.00"));
		if (!processing) {
			ledgers.balances(group)
				.forEach(b -> balances.put(b.userId().value(), b.netBalance().amount().toPlainString()));
		}
		var snapshot = new Snapshot(expenseRows, paymentRows.stream()
			.map(p -> new Payment(p.paymentId().value(), p.fromDebtor().value(), p.toCreditor().value(),
					p.amount().amount().toPlainString(), p.status().name(), p.note(), p.createdAt(), p.resolvedAt()))
			.toList(), balances.entrySet().stream().map(b -> new Balance(b.getKey(), b.getValue())).toList());
		return new Review(snapshot, pending, processing);
	}

	@Override
	@Transactional(readOnly = true)
	public DeletionUsage deletionUsage(GroupId group) {
		return new DeletionUsage(expenses.countForGroup(group), payments.countByGroupId(group.value()));
	}

	private boolean hasUncompletedFinancialPublications(GroupId group) {
		Integer count = jdbc.queryForObject("""
				SELECT COUNT(*) FROM event_publication
				WHERE completion_date IS NULL
				  AND event_type IN (
				    'de.hsh.favs.sharewise.expense.api.ExpenseRecorded',
				    'de.hsh.favs.sharewise.expense.api.ExpenseCorrected',
				    'de.hsh.favs.sharewise.expense.api.ExpenseRemoved',
				    'de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed',
				    'de.hsh.favs.sharewise.settlement.api.DebtWaived'
				  )
				  AND POSITION(? IN serialized_event) > 0
				""", Integer.class, group.value().toString());
		return count != null && count > 0;
	}

}
