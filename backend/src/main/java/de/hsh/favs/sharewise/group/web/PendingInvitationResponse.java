package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.application.GroupService.PendingInvitationView;
import java.time.Instant;
import java.util.UUID;

/** One open invitation of the caller. */
record PendingInvitationResponse(UUID invitationId, GroupRefResponse group, UUID invitedBy, GroupRole role,
		Instant expiresAt) {

	static PendingInvitationResponse of(PendingInvitationView invitation) {
		return new PendingInvitationResponse(invitation.id().value(),
				new GroupRefResponse(invitation.groupId().value(), invitation.groupName()),
				invitation.invitedBy().value(), invitation.role(), invitation.expiresAt());
	}

}
