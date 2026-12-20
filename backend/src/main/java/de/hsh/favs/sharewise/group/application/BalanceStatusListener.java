package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.group.persistence.GroupProcessedMessages;
import de.hsh.favs.sharewise.shared.events.MemberBalanceStatusChanged;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;

/**
 * Turns the ledger's balance event into a call on the group service: one member's balance
 * flag (R11, D12). Asynchronous, after the commit. It first claims the message in its
 * transaction and skips one processed before, the duplicate rule of every listener
 * (design 2026-12-19); newest-wins in {@code Membership.updateBalanceStatus} stays for
 * events that arrive out of order. {@code AllBalancesSettled} is not acted on: a closed
 * group is archived only by an admin (L5 changed 02.12.26).
 */
@Component
class BalanceStatusListener {

	private final GroupService groups;

	private final GroupProcessedMessages messages;

	BalanceStatusListener(GroupService groups, GroupProcessedMessages messages) {
		this.groups = groups;
		this.messages = messages;
	}

	@ApplicationModuleListener
	void on(MemberBalanceStatusChanged event) {
		if (messages.claim(event.messageId())) {
			groups.updateBalanceStatus(event.groupId(), event.userId(), event.hasZeroBalance(), event.occurredAt());
		}
	}

}
