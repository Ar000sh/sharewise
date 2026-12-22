package de.hsh.favs.sharewise.expense.application;

import de.hsh.favs.sharewise.expense.api.ExpenseCorrected;
import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.expense.api.ExpenseShare;
import de.hsh.favs.sharewise.group.api.GroupDirectory;
import de.hsh.favs.sharewise.messaging.Outbox;
import de.hsh.favs.sharewise.shared.MoneyBody;
import java.util.List;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Sends the events of this context to the services, with the bodies of messages.md
 * (docs/specs/2026-12-20-microservices-tooling). A plain {@link EventListener}: it runs
 * inside the transaction of the change, so the change and its message are saved together
 * or not at all.
 */
@Component
class ExpenseOutboxListener {

	private final Outbox outbox;

	private final GroupDirectory groups;

	ExpenseOutboxListener(Outbox outbox, GroupDirectory groups) {
		this.outbox = outbox;
		this.groups = groups;
	}

	@EventListener
	void on(ExpenseRecorded event) {
		outbox.event("expense.recorded", 1,
				new ExpenseRecordedBody(event.expenseId().value(), event.groupId().value(),
						groups.requireName(event.groupId()), event.paidBy().value(), event.recordedBy().value(),
						MoneyBody.of(event.totalAmount()), shares(event.shares())));
	}

	@EventListener
	void on(ExpenseCorrected event) {
		outbox.event("expense.corrected", 1,
				new ExpenseCorrectedBody(event.expenseId().value(), event.groupId().value(),
						groups.requireName(event.groupId()), event.revisionId(), event.correctedBy().value(),
						event.previousPaidBy().value(), MoneyBody.of(event.previousTotalAmount()),
						shares(event.previousShares()), event.paidBy().value(), MoneyBody.of(event.totalAmount()),
						shares(event.shares())));
	}

	@EventListener
	void on(ExpenseRemoved event) {
		outbox.event("expense.removed", 1,
				new ExpenseRemovedBody(event.expenseId().value(), event.groupId().value(),
						groups.requireName(event.groupId()), event.removalId(), event.removedBy().value(),
						event.paidBy().value(), MoneyBody.of(event.totalAmount()), shares(event.shares())));
	}

	private static List<ShareBody> shares(List<ExpenseShare> shares) {
		return shares.stream()
			.map(share -> new ShareBody(share.participantId().value(), MoneyBody.of(share.owedShare())))
			.toList();
	}

	private record ShareBody(UUID participantId, MoneyBody owedShare) {
	}

	private record ExpenseRecordedBody(UUID expenseId, UUID groupId, String groupName, UUID paidBy, UUID recordedBy,
			MoneyBody totalAmount, List<ShareBody> shares) {
	}

	private record ExpenseCorrectedBody(UUID expenseId, UUID groupId, String groupName, UUID revisionId,
			UUID correctedBy, UUID previousPaidBy, MoneyBody previousTotalAmount, List<ShareBody> previousShares,
			UUID paidBy, MoneyBody totalAmount, List<ShareBody> shares) {
	}

	private record ExpenseRemovedBody(UUID expenseId, UUID groupId, String groupName, UUID removalId, UUID removedBy,
			UUID paidBy, MoneyBody totalAmount, List<ShareBody> shares) {
	}

}
