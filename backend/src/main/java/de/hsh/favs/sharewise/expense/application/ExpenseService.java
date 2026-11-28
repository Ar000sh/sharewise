package de.hsh.favs.sharewise.expense.application;

import de.hsh.favs.sharewise.expense.domain.EqualSplit;
import de.hsh.favs.sharewise.expense.domain.Expense;
import de.hsh.favs.sharewise.expense.domain.SplitStrategy;
import de.hsh.favs.sharewise.expense.persistence.ExpenseRepository;
import de.hsh.favs.sharewise.group.api.GroupMembership;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Clock;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use cases of the expense aggregate. Facts about the group (who is in it, is it open)
 * come from the group module's {@link GroupMembership} port as a fresh snapshot, so the
 * expense never keeps its own copy.
 */
@Service
public class ExpenseService {

	private final GroupMembership groups;

	private final ExpenseRepository expenses;

	private final ApplicationEventPublisher events;

	private final Clock clock;

	ExpenseService(GroupMembership groups, ExpenseRepository expenses, ApplicationEventPublisher events, Clock clock) {
		this.groups = groups;
		this.expenses = expenses;
		this.events = events;
		this.clock = clock;
	}

	/**
	 * Records an expense split equally. The order of the checks: the caller is a member
	 * of the group (GROUP_NOT_FOUND, NOT_A_MEMBER), the split is supported
	 * (SPLIT_NOT_SUPPORTED), then the rules of the aggregate.
	 * @throws DomainException with one of the codes above, or those of
	 * {@link Expense#record}
	 */
	@Transactional
	public Expense recordExpense(RecordExpenseCommand command) {
		groups.lockOpen(command.groupId());
		groups.requireMember(command.groupId(), command.caller());
		if (command.splitStrategy() != SplitStrategy.EQUAL) {
			throw new DomainException(ErrorCode.SPLIT_NOT_SUPPORTED, "Only the EQUAL split is supported");
		}
		var view = groups.view(command.groupId());
		var shares = EqualSplit.split(command.totalAmount(), command.participants());
		var recorded = Expense.record(view, command.title(), command.paidBy(), command.caller(), command.totalAmount(),
				command.date(), shares, command.splitStrategy(), clock.instant());
		expenses.save(recorded.expense());
		events.publishEvent(recorded.event());
		return recorded.expense();
	}

	/** Preserves the original expense and books a reversal plus replacement (R5-R7). */
	@Transactional
	public Expense correctExpense(GroupId group, de.hsh.favs.sharewise.expense.api.ExpenseId id, UserId caller,
			de.hsh.favs.sharewise.expense.domain.ExpenseTitle title, de.hsh.favs.sharewise.shared.Money amount) {
		groups.lockOpen(group);
		groups.requireMember(group, caller);
		Expense original = expenses.findById(id.value())
			.filter(e -> e.groupId().equals(group))
			.orElseThrow(() -> new DomainException(ErrorCode.EXPENSE_NOT_FOUND, "Expense not found"));
		var corrected = original.correct(groups.view(group), caller, title, amount, clock.instant());
		expenses.save(original);
		expenses.save(corrected.replacement());
		events.publishEvent(corrected.reversal());
		return corrected.replacement();
	}

	/** The group's expenses, newest first: by date, then by creation time. */
	@Transactional(readOnly = true)
	public List<Expense> listExpenses(GroupId groupId, UserId caller) {
		groups.requireMember(groupId, caller);
		return expenses.findByGroupIdOrderByDateDescCreatedAtDesc(groupId.value());
	}

	/**
	 * Removes an active expense by retaining the row and publishing an authoritative
	 * reversal.
	 */
	@Transactional
	public Expense removeExpense(GroupId groupId, de.hsh.favs.sharewise.expense.api.ExpenseId id, UserId caller,
			String reason) {
		groups.lockOpen(groupId);
		groups.requireMember(groupId, caller);
		Expense original = expenses.findById(id.value())
			.filter(e -> e.groupId().equals(groupId))
			.orElseThrow(() -> new DomainException(ErrorCode.EXPENSE_NOT_FOUND, "Expense not found"));
		var removal = original.remove(groups.view(groupId), caller, reason, clock.instant());
		expenses.save(original);
		events.publishEvent(removal.event());
		return original;
	}

}
