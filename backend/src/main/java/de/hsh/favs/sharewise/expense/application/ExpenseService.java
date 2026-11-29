package de.hsh.favs.sharewise.expense.application;

import de.hsh.favs.sharewise.expense.api.ExpenseId;
import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.expense.domain.EqualSplit;
import de.hsh.favs.sharewise.expense.domain.ExactSplit;
import de.hsh.favs.sharewise.expense.domain.Expense;
import de.hsh.favs.sharewise.expense.domain.PercentageSplit;
import de.hsh.favs.sharewise.expense.domain.SplitEntry;
import de.hsh.favs.sharewise.expense.domain.SplitStrategy;
import de.hsh.favs.sharewise.expense.persistence.ExpenseRepository;
import de.hsh.favs.sharewise.group.api.GroupMembership;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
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
	 * Records an expense, split by the command's strategy (EQUAL, EXACT or PERCENTAGE).
	 * The order of the checks: the caller is a member of the group (GROUP_NOT_FOUND,
	 * NOT_A_MEMBER), then the split turns the typed values into shares
	 * (PERCENTAGES_NOT_100 and the rules of the split), then the rules of the aggregate.
	 * @throws DomainException with one of the codes above, or those of
	 * {@link Expense#record}
	 */
	@Transactional
	public Expense recordExpense(RecordExpenseCommand command) {
		var view = groups.view(command.groupId());
		if (!view.isActiveMember(command.caller())) {
			throw new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group");
		}
		var shares = splitShares(command.splitStrategy(), command.totalAmount(), command.participants());
		var recorded = Expense.record(view, command.title(), command.paidBy(), command.caller(), command.totalAmount(),
				command.date(), shares, command.splitStrategy(), clock.instant());
		expenses.save(recorded.expense());
		events.publishEvent(recorded.event());
		return recorded.expense();
	}

	/**
	 * Corrects an active expense: marks the old version CORRECTED, stores a new ACTIVE
	 * expense and publishes {@code ExpenseCorrected} (R5-R7, R18).
	 */
	@Transactional
	public Expense correctExpense(CorrectExpenseCommand command) {
		var view = groups.view(command.groupId());
		if (!view.isActiveMember(command.caller())) {
			throw new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group");
		}
		Expense expense = expenses.findByIdAndGroupIdForUpdate(command.expenseId().value(), command.groupId().value())
			.orElseThrow(() -> new DomainException(ErrorCode.EXPENSE_NOT_FOUND, "Expense not found"));
		var shares = splitShares(command.splitStrategy(), command.totalAmount(), command.participants());
		var corrected = expense.correct(view, command.title(), command.paidBy(), command.caller(),
				command.totalAmount(), command.date(), shares, command.splitStrategy(), clock.instant());
		expenses.save(corrected.original());
		expenses.save(corrected.replacement());
		events.publishEvent(corrected.event());
		return corrected.replacement();
	}

	/**
	 * Soft-deletes an active expense: marks it REMOVED and publishes
	 * {@code ExpenseRemoved} (R5, R6, R8).
	 */
	@Transactional
	public void removeExpense(GroupId groupId, ExpenseId expenseId, UserId caller) {
		var view = groups.view(groupId);
		if (!view.isActiveMember(caller)) {
			throw new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group");
		}
		Expense expense = expenses.findByIdAndGroupIdForUpdate(expenseId.value(), groupId.value())
			.orElseThrow(() -> new DomainException(ErrorCode.EXPENSE_NOT_FOUND, "Expense not found"));
		var removed = expense.remove(view, caller, clock.instant());
		expenses.save(expense);
		events.publishEvent(removed);
	}

	private static List<ExpenseShare> splitShares(SplitStrategy strategy, Money total, List<SplitEntry> entries) {
		return switch (strategy) {
			case EQUAL -> EqualSplit.split(total, entries.stream().map(SplitEntry::participantId).toList());
			case EXACT -> ExactSplit.split(total, entries);
			case PERCENTAGE -> PercentageSplit.split(total, entries);
		};
	}

	/** The group's expenses, newest first: by date, then by creation time. */
	@Transactional(readOnly = true)
	public List<Expense> listExpenses(GroupId groupId, UserId caller) {
		groups.requireMember(groupId, caller);
		return expenses.findByGroupIdOrderByDateDescCreatedAtDesc(groupId.value());
	}

}
