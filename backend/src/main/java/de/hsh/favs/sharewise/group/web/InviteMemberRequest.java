package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.group.api.GroupRole;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;

/**
 * Body of {@code POST /groups/{groupId}/invitations}: the invitee's user id (resolved by
 * the client through {@code sharewise-account}) and optionally the role the invitee gets
 * (MEMBER when omitted).
 */
record InviteMemberRequest(@NotNull UUID userId, GroupRole role) {

	GroupRole roleOrDefault() {
		return role == null ? GroupRole.MEMBER : role;
	}

}
