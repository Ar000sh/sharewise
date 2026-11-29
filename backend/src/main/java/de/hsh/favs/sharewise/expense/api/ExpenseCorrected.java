package de.hsh.favs.sharewise.expense.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.List;

/**
 * An active expense was corrected (R7). The old expense is marked {@code CORRECTED} and a
 * new {@code ACTIVE} expense takes its place. Carries both versions so the ledger can
 * reverse the old booking and book the new one in one step.
 */
public record ExpenseCorrected(ExpenseId oldExpenseId, ExpenseId newExpenseId, GroupId groupId, UserId oldPaidBy,
		Money oldTotalAmount, List<ExpenseShare> oldShares, UserId newPaidBy, UserId correctedBy, Money newTotalAmount,
		List<ExpenseShare> newShares, Instant occurredAt) {

	public ExpenseCorrected {
		oldShares = List.copyOf(oldShares);
		newShares = List.copyOf(newShares);
	}

}
