package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Dependency-inverted financial port owned by group and implemented by settlement.
 * Callers hold the group lock before invoking capture, review, or deletionUsage.
 */
public interface GroupFinancialHistory {

	/**
	 * Returns booked financial history or rejects closure if processing or payments
	 * remain.
	 */
	Snapshot capture(GroupId group);

	/** Advisory closure readiness check under the caller's group lock. */
	Review review(GroupId group);

	/**
	 * Counts whether any expense or settlement payment exists for restricted group
	 * deletion.
	 */
	DeletionUsage deletionUsage(GroupId group);

	record DeletionUsage(int expenseCount, int paymentCount) {

		public boolean isUnused() {
			return expenseCount == 0 && paymentCount == 0;
		}

	}

	record Review(Snapshot snapshot, int pendingPayments, boolean processingPending) {

	}

	record Snapshot(List<Expense> expenses, List<Payment> payments, List<Balance> balances) {

	}

	record Expense(UUID id, String title, String totalAmount, LocalDate date, UUID paidBy, UUID recordedBy,
			String splitStrategy, String status, List<Share> shares, Instant createdAt, List<Revision> revisions) {

	}

	record Revision(int revisionNo, String previousTitle, String previousTotalAmount, LocalDate previousDate,
			UUID previousPaidBy, String previousSplitStrategy, List<Share> previousShares, UUID correctedBy,
			Instant correctedAt, String reason) {

	}

	record Share(UUID participantId, String owedShare) {

	}

	record Payment(UUID id, UUID fromDebtor, UUID toCreditor, String amount, String status, String note,
			Instant createdAt, Instant resolvedAt) {

	}

	record Balance(UUID userId, String netBalance) {

	}

}
