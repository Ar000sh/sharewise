package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.GroupStatus;
import de.hsh.favs.sharewise.group.application.GroupService.GroupView;
import de.hsh.favs.sharewise.group.application.GroupService.MembershipView;
import java.util.List;
import java.util.UUID;

record GroupDetailResponse(UUID id, String name, GroupStatus status, int memberCount, List<MemberResponse> members,
		List<MemberResponse> formerMembers) {

	/** One member as the API shows it: who they are and their role. */
	record MemberResponse(UUID userId, GroupRole role) {

	}

	static GroupDetailResponse of(GroupView group) {
		return new GroupDetailResponse(group.id().value(), group.name().value(), group.status(), group.memberCount(),
				members(group.memberships()), members(group.formerMemberships()));
	}

	private static List<MemberResponse> members(List<MembershipView> memberships) {
		return memberships.stream().map(m -> new MemberResponse(m.userId().value(), m.role())).toList();
	}

}
