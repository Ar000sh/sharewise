package de.hsh.favs.sharewise.expense.application;

import de.hsh.favs.sharewise.expense.api.ExpenseHistory;
import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.expense.persistence.ExpenseRepository;
import de.hsh.favs.sharewise.group.api.GroupFinancialHistory;
import de.hsh.favs.sharewise.shared.GroupId;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ExpenseHistoryImpl implements ExpenseHistory {

	private final ExpenseRepository expenses;

	ExpenseHistoryImpl(ExpenseRepository expenses) {
		this.expenses = expenses;
	}

	@Override
	@Transactional(readOnly = true)
	public List<GroupFinancialHistory.Expense> of(GroupId group) {
		return expenses.findByGroupIdOrderByDateDescCreatedAtDesc(group.value())
			.stream()
			.map(e -> new GroupFinancialHistory.Expense(e.expenseId().value(), e.title().value(),
					e.totalAmount().amount().toPlainString(), e.date(), e.paidBy().value(), e.recordedBy().value(),
					e.splitStrategy().name(), e.status().name(), shares(e.shares()), e.createdAt(),
					e.revisions()
						.stream()
						.map(r -> new GroupFinancialHistory.Revision(r.revisionNo(), r.previousTitle().value(),
								r.previousTotalAmount().amount().toPlainString(), r.previousDate(),
								r.previousPaidBy().value(), r.previousSplitStrategy().name(),
								shares(r.previousShares()), r.correctedBy().value(), r.correctedAt(),
								r.reason().orElse(null)))
						.toList()))
			.toList();
	}

	@Override
	@Transactional(readOnly = true)
	public int countForGroup(GroupId group) {
		return expenses.countByGroupId(group.value());
	}

	private static List<GroupFinancialHistory.Share> shares(List<ExpenseShare> shares) {
		return shares.stream()
			.map(s -> new GroupFinancialHistory.Share(s.participantId().value(),
					s.owedShare().amount().toPlainString()))
			.toList();
	}

}
