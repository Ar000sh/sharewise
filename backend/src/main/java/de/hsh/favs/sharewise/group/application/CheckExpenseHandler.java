package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.group.api.GroupMembershipView;
import de.hsh.favs.sharewise.group.domain.Group;
import de.hsh.favs.sharewise.group.persistence.GroupRepository;
import de.hsh.favs.sharewise.messaging.IncomingMessage;
import de.hsh.favs.sharewise.messaging.MessageHandler;
import de.hsh.favs.sharewise.messaging.Outbox;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Answers expense's question about a staged expense, correction or removal with the
 * group's facts (messages.md: {@code group.check-expense} → {@code expense.group-facts}).
 * It reports facts only; expense applies its rules to the answer. Lives here until group
 * moves into its service (design 2026-12-28-move-expense, D4). The library runs it in the
 * transaction of the message's claim, so the reply is written with the claim.
 */
@Component
class CheckExpenseHandler implements MessageHandler {

	private final GroupRepository groups;

	private final Outbox outbox;

	CheckExpenseHandler(GroupRepository groups, Outbox outbox) {
		this.groups = groups;
		this.outbox = outbox;
	}

	@Override
	public String type() {
		return "group.check-expense";
	}

	@Override
	public void handle(IncomingMessage message) {
		CheckExpenseBody check = message.payload(CheckExpenseBody.class);
		Optional<Group> group = groups.findById(check.groupId());
		String status = group.map(g -> g.status().name()).orElse("NOT_FOUND");
		Optional<GroupMembershipView> view = group.map(Group::membershipView);
		var asked = new LinkedHashSet<UUID>();
		asked.add(check.actor());
		if (check.paidBy() != null) {
			asked.add(check.paidBy());
		}
		if (check.participants() != null) {
			asked.addAll(check.participants());
		}
		List<UUID> activeMembers = view
			.map(v -> asked.stream().filter(user -> v.isActiveMember(new UserId(user))).toList())
			.orElse(List.of());
		boolean actorIsAdmin = view.map(v -> v.isAdmin(new UserId(check.actor()))).orElse(false);
		outbox.command("expense", "expense.group-facts", 1,
				new GroupFactsBody(check.groupId(), status, activeMembers, actorIsAdmin), message.correlationId());
	}

	private record CheckExpenseBody(UUID groupId, UUID bookingReference, String change, UUID actor, UUID paidBy,
			List<UUID> participants) {
	}

	private record GroupFactsBody(UUID groupId, String groupStatus, List<UUID> activeMembers, boolean actorIsAdmin) {
	}

}
