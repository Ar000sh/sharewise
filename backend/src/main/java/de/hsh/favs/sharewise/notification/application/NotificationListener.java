package de.hsh.favs.sharewise.notification.application;

import de.hsh.favs.sharewise.expense.api.ExpenseCorrected;
import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.api.GroupClosedForSettlement;
import de.hsh.favs.sharewise.group.api.GroupReopened;
import de.hsh.favs.sharewise.group.api.InvitationDeclined;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.group.api.MemberPromoted;
import de.hsh.favs.sharewise.group.api.MemberRemoved;
import de.hsh.favs.sharewise.notification.persistence.NotificationProcessedMessages;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentRejected;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;

/**
 * The events of the group, expense and settlement contexts that create an inbox entry
 * (I2), each handed to the notification service. Every method is asynchronous, runs after
 * the commit in its own transaction, has its own entry in the event publication registry,
 * takes everything from the event and uses no request state. It first claims the message
 * in that transaction and skips one processed before (design 2026-12-19).
 */
@Component
class NotificationListener {

	private final NotificationService notifications;

	private final NotificationProcessedMessages messages;

	NotificationListener(NotificationService notifications, NotificationProcessedMessages messages) {
		this.notifications = notifications;
		this.messages = messages;
	}

	@ApplicationModuleListener
	void on(MemberJoined event) {
		if (messages.claim(event.messageId())) {
			notifications.recordMemberJoined(event);
		}
	}

	@ApplicationModuleListener
	void on(ExpenseRecorded event) {
		if (messages.claim(event.messageId())) {
			notifications.recordExpenseRecorded(event);
		}
	}

	@ApplicationModuleListener
	void on(ExpenseCorrected event) {
		if (messages.claim(event.messageId())) {
			notifications.recordExpenseCorrected(event);
		}
	}

	@ApplicationModuleListener
	void on(ExpenseRemoved event) {
		if (messages.claim(event.messageId())) {
			notifications.recordExpenseRemoved(event);
		}
	}

	@ApplicationModuleListener
	void on(InvitationDeclined event) {
		if (messages.claim(event.messageId())) {
			notifications.recordInvitationDeclined(event);
		}
	}

	@ApplicationModuleListener
	void on(MemberPromoted event) {
		if (messages.claim(event.messageId())) {
			notifications.recordMemberPromoted(event);
		}
	}

	@ApplicationModuleListener
	void on(MemberRemoved event) {
		if (messages.claim(event.messageId())) {
			notifications.recordMemberRemoved(event);
		}
	}

	@ApplicationModuleListener
	void on(GroupClosedForSettlement event) {
		if (messages.claim(event.messageId())) {
			notifications.recordGroupClosed(event);
		}
	}

	@ApplicationModuleListener
	void on(GroupReopened event) {
		if (messages.claim(event.messageId())) {
			notifications.recordGroupReopened(event);
		}
	}

	@ApplicationModuleListener
	void on(GroupArchived event) {
		if (messages.claim(event.messageId())) {
			notifications.recordGroupArchived(event);
		}
	}

	@ApplicationModuleListener
	void on(SettlementPaymentConfirmed event) {
		if (messages.claim(event.messageId())) {
			notifications.recordPaymentConfirmed(event);
		}
	}

	@ApplicationModuleListener
	void on(SettlementPaymentRejected event) {
		if (messages.claim(event.messageId())) {
			notifications.recordPaymentRejected(event);
		}
	}

	@ApplicationModuleListener
	void on(DebtWaived event) {
		if (messages.claim(event.messageId())) {
			notifications.recordDebtWaived(event);
		}
	}

}
