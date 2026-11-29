package de.hsh.favs.sharewise.expense.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.List;

/**
 * An active expense was soft-deleted (R8). Its status becomes {@code REMOVED} and the
 * settlement ledger reverses its original booking.
 */
public record ExpenseRemoved(ExpenseId expenseId, GroupId groupId, UserId paidBy, Money totalAmount,
		List<ExpenseShare> shares, UserId removedBy, Instant occurredAt) {

	public ExpenseRemoved {
		shares = List.copyOf(shares);
	}

}
