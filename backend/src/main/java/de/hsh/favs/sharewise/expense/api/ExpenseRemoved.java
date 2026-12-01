package de.hsh.favs.sharewise.expense.api;

import de.hsh.favs.sharewise.expense.api.ExpenseId;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Retains an expense's facts and reverses its ledger effect by the removal event. */
public record ExpenseRemoved(UUID reversalId, ExpenseId expenseId, GroupId groupId, UserId paidBy, Money totalAmount,
		List<ExpenseShare> shares, UserId removedBy, String reason, Instant occurredAt) {

	public ExpenseRemoved {
		shares = List.copyOf(shares);
	}
}
