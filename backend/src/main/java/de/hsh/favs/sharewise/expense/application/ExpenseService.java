package de.hsh.favs.sharewise.expense.application;

import de.hsh.favs.sharewise.expense.api.ExpenseId;
import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.expense.domain.EqualSplit;
import de.hsh.favs.sharewise.expense.domain.ExactSplit;
import de.hsh.favs.sharewise.expense.domain.Expense;
import de.hsh.favs.sharewise.expense.domain.ExpenseTitle;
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
		groups.requireMember(command.groupId(), command.caller());
		groups.lockOpen(command.groupId());
		var view = groups.view(command.groupId());
		var shares = shares(command.totalAmount(), command.participants(), command.splitStrategy());
		var recorded = Expense.record(view, command.title(), command.paidBy(), command.caller(), command.totalAmount(),
				command.date(), shares, command.splitStrategy(), clock.instant());
		expenses.save(recorded.expense());
		events.publishEvent(recorded.event());
		return recorded.expense();
	}

	/** Preserves the original expense and books a reversal plus replacement (R5-R7). */
	@Transactional
	public Expense correctExpense(GroupId group, ExpenseId id, UserId caller, ExpenseTitle title, Money amount) {
		groups.requireMember(group, caller);
		groups.lockOpen(group);
		Expense original = lockedExpense(group, id);
		var corrected = original.correct(groups.view(group), caller, title, amount, clock.instant());
		expenses.save(original);
		expenses.save(corrected.replacement());
		events.publishEvent(corrected.reversal());
		return corrected.replacement();
	}

	/**
	 * Removes an active expense by retaining the row and publishing an authoritative
	 * reversal.
	 */
	@Transactional
	public Expense removeExpense(GroupId groupId, ExpenseId id, UserId caller, String reason) {
		groups.requireMember(groupId, caller);
		groups.lockOpen(groupId);
		Expense original = lockedExpense(groupId, id);
		var removal = original.remove(groups.view(groupId), caller, reason, clock.instant());
		expenses.save(original);
		events.publishEvent(removal.event());
		return original;
	}

	/** The group's expenses, newest first: by date, then by creation time. */
	@Transactional(readOnly = true)
	public List<Expense> listExpenses(GroupId groupId, UserId caller) {
		groups.requireMember(groupId, caller);
		return expenses.findByGroupIdOrderByDateDescCreatedAtDesc(groupId.value());
	}

	private Expense lockedExpense(GroupId groupId, ExpenseId expenseId) {
		return expenses.findInGroupForUpdate(groupId.value(), expenseId.value())
			.orElseThrow(() -> new DomainException(ErrorCode.EXPENSE_NOT_FOUND, "Expense not found"));
	}

	/** Turns the typed values into shares with the chosen split (R4). */
	private static List<ExpenseShare> shares(Money total, List<SplitEntry> entries, SplitStrategy strategy) {
		return switch (strategy) {
			case EQUAL -> EqualSplit.split(total, entries.stream().map(SplitEntry::participantId).toList());
			case EXACT -> ExactSplit.split(total, entries);
			case PERCENTAGE -> PercentageSplit.split(total, entries);
		};
	}

}
