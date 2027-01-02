package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.api.GroupClosedForSettlement;
import de.hsh.favs.sharewise.group.api.GroupCreated;
import de.hsh.favs.sharewise.group.api.GroupDirectory;
import de.hsh.favs.sharewise.group.api.GroupMembership;
import de.hsh.favs.sharewise.group.api.GroupReopened;
import de.hsh.favs.sharewise.group.api.InvitationDeclined;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.group.api.MemberLeft;
import de.hsh.favs.sharewise.group.api.MemberPromoted;
import de.hsh.favs.sharewise.group.api.MemberRemoved;
import de.hsh.favs.sharewise.messaging.Outbox;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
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
class GroupOutboxListener {

	private final Outbox outbox;

	private final GroupDirectory directory;

	private final GroupMembership membership;

	GroupOutboxListener(Outbox outbox, GroupDirectory directory, GroupMembership membership) {
		this.outbox = outbox;
		this.directory = directory;
		this.membership = membership;
	}

	@EventListener
	void on(GroupCreated event) {
		outbox.event("group.created", 1,
				new GroupCreatedBody(event.groupId().value(), name(event.groupId()), event.creator().value()));
	}

	@EventListener
	void on(MemberJoined event) {
		outbox.event("group.member-joined", 1, new MemberJoinedBody(event.groupId().value(), name(event.groupId()),
				event.userId().value(), event.role().name(), valueOrNull(event.invitedBy())));
	}

	@EventListener
	void on(InvitationDeclined event) {
		outbox.event("group.invitation-declined", 1,
				new InvitationDeclinedBody(event.groupId().value(), name(event.groupId()), event.invitationId().value(),
						event.invitee().value(), event.invitedBy().value()));
	}

	@EventListener
	void on(MemberPromoted event) {
		outbox.event("group.member-promoted", 1, new MemberPromotedBody(event.groupId().value(), name(event.groupId()),
				event.userId().value(), event.promotedBy().value()));
	}

	@EventListener
	void on(MemberRemoved event) {
		outbox.event("group.member-removed", 1, new MemberRemovedBody(event.groupId().value(), name(event.groupId()),
				event.userId().value(), event.removedBy().value()));
	}

	@EventListener
	void on(MemberLeft event) {
		outbox.event("group.member-left", 1,
				new MemberLeftBody(event.groupId().value(), name(event.groupId()), event.userId().value()));
	}

	@EventListener
	void on(GroupClosedForSettlement event) {
		outbox.event("group.closed-for-settlement", 1, new GroupClosedForSettlementBody(event.groupId().value(),
				name(event.groupId()), event.closedBy().value(), activeMembers(event.groupId())));
	}

	@EventListener
	void on(GroupReopened event) {
		outbox.event("group.reopened", 1, new GroupReopenedBody(event.groupId().value(), name(event.groupId()),
				event.reopenedBy().value(), activeMembers(event.groupId())));
	}

	@EventListener
	void on(GroupArchived event) {
		outbox.event("group.archived", 1, new GroupArchivedBody(event.groupId().value(), name(event.groupId()),
				valueOrNull(event.archivedBy()), activeMembers(event.groupId())));
	}

	private String name(GroupId group) {
		return directory.requireName(group);
	}

	private List<UUID> activeMembers(GroupId group) {
		return membership.members(group).stream().map(UserId::value).toList();
	}

	private static UUID valueOrNull(UserId user) {
		return user == null ? null : user.value();
	}

	private record GroupCreatedBody(UUID groupId, String groupName, UUID creator) {
	}

	private record MemberJoinedBody(UUID groupId, String groupName, UUID userId, String role, UUID invitedBy) {
	}

	private record InvitationDeclinedBody(UUID groupId, String groupName, UUID invitationId, UUID invitee,
			UUID invitedBy) {
	}

	private record MemberPromotedBody(UUID groupId, String groupName, UUID userId, UUID promotedBy) {
	}

	private record MemberRemovedBody(UUID groupId, String groupName, UUID userId, UUID removedBy) {
	}

	private record MemberLeftBody(UUID groupId, String groupName, UUID userId) {
	}

	private record GroupClosedForSettlementBody(UUID groupId, String groupName, UUID closedBy,
			List<UUID> activeMembers) {
	}

	private record GroupReopenedBody(UUID groupId, String groupName, UUID reopenedBy, List<UUID> activeMembers) {
	}

	private record GroupArchivedBody(UUID groupId, String groupName, UUID archivedBy, List<UUID> activeMembers) {
	}

}
