package de.hsh.favs.sharewise.expense.domain;

import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.ArrayList;
import java.util.List;

/**
 * The EQUAL split strategy (R4): the total divided by the number of participants, with
 * the leftover smallest units (cents) given one each to the payer first (when they take
 * part) and then to the earliest participants in the order given, so the shares always
 * add up to the total exactly.
 */
public final class EqualSplit {

	private EqualSplit() {
	}

	/**
	 * @throws DomainException AMOUNT_NOT_POSITIVE when the total is zero or negative
	 */
	public static List<ExpenseShare> split(Money total, List<UserId> participants) {
		return split(total, participants, null);
	}

	/**
	 * Divides {@code total} equally among {@code participants}, assigning any leftover
	 * minor units to {@code paidBy} first (if present among participants) and then by
	 * list order.
	 * @throws DomainException AMOUNT_NOT_POSITIVE when the total is zero or negative
	 */
	public static List<ExpenseShare> split(Money total, List<UserId> participants, UserId paidBy) {
		if (!total.isPositive()) {
			throw new DomainException(ErrorCode.AMOUNT_NOT_POSITIVE, "Amount must be greater than zero");
		}
		if (participants.isEmpty()) {
			return List.of();
		}
		int count = participants.size();
		long base = total.minorUnits() / count;
		long remainder = total.minorUnits() % count;
		long[] units = new long[count];
		java.util.Arrays.fill(units, base);
		if (remainder > 0) {
			int payerIndex = paidBy == null ? -1 : participants.indexOf(paidBy);
			long left = remainder;
			if (payerIndex >= 0) {
				units[payerIndex] += 1;
				left--;
			}
			for (int i = 0; i < count && left > 0; i++) {
				if (i == payerIndex) {
					continue;
				}
				units[i] += 1;
				left--;
			}
		}
		var shares = new ArrayList<ExpenseShare>(count);
		for (int i = 0; i < count; i++) {
			shares.add(new ExpenseShare(participants.get(i), Money.ofMinorUnits(units[i], total.currency())));
		}
		return List.copyOf(shares);
	}

}
