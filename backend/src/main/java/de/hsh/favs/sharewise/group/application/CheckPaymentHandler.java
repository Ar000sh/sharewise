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
 * Answers settlement's question about a payment or a waiver with the group's facts
 * (messages.md: {@code group.check-payment} → {@code settlement.group-facts}). It only
 * reports; settlement applies its rules to the answer. Lives here until group moves into
 * its service (design 2026-12-27-move-settlement, D2). The library runs it in the
 * transaction of the message's claim, so the reply is written with the claim.
 */
@Component
class CheckPaymentHandler implements MessageHandler {

	private final GroupRepository groups;

	private final Outbox outbox;

	CheckPaymentHandler(GroupRepository groups, Outbox outbox) {
		this.groups = groups;
		this.outbox = outbox;
	}

	@Override
	public String type() {
		return "group.check-payment";
	}

	@Override
	public void handle(IncomingMessage message) {
		CheckPaymentBody check = message.payload(CheckPaymentBody.class);
		Optional<Group> group = groups.findById(check.groupId());
		String status = group.map(g -> g.status().name()).orElse("NOT_FOUND");
		Optional<GroupMembershipView> view = group.map(Group::membershipView);
		List<UUID> asked = List
			.copyOf(new LinkedHashSet<>(List.of(check.actor(), check.fromDebtor(), check.toCreditor())));
		List<UUID> activeMembers = view
			.map(v -> asked.stream().filter(user -> v.isActiveMember(new UserId(user))).toList())
			.orElse(List.of());
		boolean actorIsAdmin = view.map(v -> v.isAdmin(new UserId(check.actor()))).orElse(false);
		outbox.command("settlement", "settlement.group-facts", 1,
				new GroupFactsBody(check.groupId(), status, activeMembers, actorIsAdmin), message.correlationId());
	}

	private record CheckPaymentBody(UUID groupId, String change, UUID actor, UUID fromDebtor, UUID toCreditor) {
	}

	private record GroupFactsBody(UUID groupId, String groupStatus, List<UUID> activeMembers, boolean actorIsAdmin) {
	}

}
