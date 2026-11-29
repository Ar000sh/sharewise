package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.shared.events.AllBalancesSettled;
import de.hsh.favs.sharewise.shared.events.MemberBalanceStatusChanged;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;

/**
 * Turns the ledger's balance status into calls on the group service (R11, L5, D12).
 * Asynchronous, after the commit.
 */
@Component
class BalanceStatusListener {

	private final GroupService groups;

	BalanceStatusListener(GroupService groups) {
		this.groups = groups;
	}

	@ApplicationModuleListener
	void on(MemberBalanceStatusChanged event) {
		groups.updateBalanceStatus(event.groupId(), event.userId(), event.hasZeroBalance(), event.occurredAt());
	}

	@ApplicationModuleListener
	void on(AllBalancesSettled event) {
		groups.autoArchiveIfSettled(event.groupId(), event.occurredAt());
	}

}
