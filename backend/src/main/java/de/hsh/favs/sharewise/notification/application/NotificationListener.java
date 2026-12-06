package de.hsh.favs.sharewise.notification.application;

import de.hsh.favs.sharewise.expense.api.ExpenseCorrected;
import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.api.GroupClosed;
import de.hsh.favs.sharewise.group.api.GroupDeleted;
import de.hsh.favs.sharewise.group.api.GroupLocked;
import de.hsh.favs.sharewise.group.api.GroupReopened;
import de.hsh.favs.sharewise.group.api.GroupUnarchived;
import de.hsh.favs.sharewise.group.api.GroupUnlocked;
import de.hsh.favs.sharewise.group.api.InvitationDeclined;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.group.api.MemberPromoted;
import de.hsh.favs.sharewise.group.api.MemberRemoved;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentRejected;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;

/**
 * The events of the group, expense and settlement contexts that create an inbox entry
 * (I2), each handed to the notification service. Every method is asynchronous, runs after
 * the commit in its own transaction, has its own entry in the event publication registry,
 * takes everything from the event and uses no request state.
 */
@Component
class NotificationListener {

	private final NotificationService notifications;

	NotificationListener(NotificationService notifications) {
		this.notifications = notifications;
	}

	@ApplicationModuleListener
	void on(MemberJoined event) {
		notifications.recordMemberJoined(event);
	}

	@ApplicationModuleListener
	void on(ExpenseRecorded event) {
		notifications.recordExpenseRecorded(event);
	}

	@ApplicationModuleListener
	void on(ExpenseCorrected event) {
		notifications.recordExpenseCorrected(event);
	}

	@ApplicationModuleListener
	void on(ExpenseRemoved event) {
		notifications.recordExpenseRemoved(event);
	}

	@ApplicationModuleListener
	void on(InvitationDeclined event) {
		notifications.recordInvitationDeclined(event);
	}

	@ApplicationModuleListener
	void on(MemberPromoted event) {
		notifications.recordMemberPromoted(event);
	}

	@ApplicationModuleListener
	void on(MemberRemoved event) {
		notifications.recordMemberRemoved(event);
	}

	@ApplicationModuleListener
	void on(GroupLocked event) {
		notifications.recordGroupLocked(event);
	}

	@ApplicationModuleListener
	void on(GroupUnlocked event) {
		notifications.recordGroupUnlocked(event);
	}

	@ApplicationModuleListener
	void on(GroupClosed event) {
		notifications.recordGroupClosed(event);
	}

	@ApplicationModuleListener
	void on(GroupReopened event) {
		notifications.recordGroupReopened(event);
	}

	@ApplicationModuleListener
	void on(GroupArchived event) {
		notifications.recordGroupArchived(event);
	}

	@ApplicationModuleListener
	void on(GroupUnarchived event) {
		notifications.recordGroupUnarchived(event);
	}

	@ApplicationModuleListener
	void on(GroupDeleted event) {
		notifications.recordGroupDeleted(event);
	}

	@ApplicationModuleListener
	void on(SettlementPaymentConfirmed event) {
		notifications.recordPaymentConfirmed(event);
	}

	@ApplicationModuleListener
	void on(SettlementPaymentRejected event) {
		notifications.recordPaymentRejected(event);
	}

	@ApplicationModuleListener
	void on(DebtWaived event) {
		notifications.recordDebtWaived(event);
	}

}
