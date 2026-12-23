package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.group.api.InvitationId;
import de.hsh.favs.sharewise.group.application.GroupService;
import de.hsh.favs.sharewise.group.domain.GroupName;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Groups, their members and invitations by user id. */
@RestController
class GroupController {

	private final GroupService groups;

	GroupController(GroupService groups) {
		this.groups = groups;
	}

	@PostMapping("/groups")
	@ResponseStatus(HttpStatus.CREATED)
	GroupResponse createGroup(@Valid @RequestBody CreateGroupRequest request, @AuthenticationPrincipal UserId caller) {
		return GroupResponse.of(groups.createGroup(new GroupName(request.name()), caller));
	}

	@GetMapping("/groups")
	List<GroupResponse> listGroups(@AuthenticationPrincipal UserId caller) {
		return groups.listGroups(caller).stream().map(GroupResponse::of).toList();
	}

	@GetMapping("/groups/{groupId}")
	GroupDetailResponse getGroup(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		return GroupDetailResponse.of(groups.getGroup(new GroupId(groupId), caller));
	}

	@PostMapping("/groups/{groupId}/invitations")
	@ResponseStatus(HttpStatus.CREATED)
	InvitationResponse inviteMember(@PathVariable UUID groupId, @Valid @RequestBody InviteMemberRequest request,
			@AuthenticationPrincipal UserId caller) {
		return InvitationResponse.of(groups.inviteMember(new GroupId(groupId), caller, new UserId(request.userId()),
				request.roleOrDefault()));
	}

	@PostMapping("/groups/{groupId}/members/{userId}/promote")
	GroupDetailResponse.MemberResponse promoteToAdmin(@PathVariable UUID groupId, @PathVariable UUID userId,
			@AuthenticationPrincipal UserId caller) {
		GroupService.MembershipView promoted = groups.promoteToAdmin(new GroupId(groupId), caller, new UserId(userId));
		return new GroupDetailResponse.MemberResponse(userId, promoted.role());
	}

	@PostMapping("/groups/{groupId}/leave")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void leaveGroup(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		groups.leaveGroup(new GroupId(groupId), caller);
	}

	@PostMapping("/groups/{groupId}/close")
	GroupResponse closeForSettlement(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		return GroupResponse.of(groups.closeForSettlement(new GroupId(groupId), caller));
	}

	@PostMapping("/groups/{groupId}/reopen")
	GroupResponse reopenGroup(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		return GroupResponse.of(groups.reopenGroup(new GroupId(groupId), caller));
	}

	@PostMapping("/groups/{groupId}/archive")
	GroupResponse archiveGroup(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		return GroupResponse.of(groups.archiveGroup(new GroupId(groupId), caller));
	}

	@DeleteMapping("/groups/{groupId}/members/{userId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removeMember(@PathVariable UUID groupId, @PathVariable UUID userId, @AuthenticationPrincipal UserId caller) {
		groups.removeMember(new GroupId(groupId), caller, new UserId(userId));
	}

	@GetMapping("/invitations")
	List<PendingInvitationResponse> listPendingInvitations(@AuthenticationPrincipal UserId caller) {
		return groups.listPendingInvitations(caller).stream().map(PendingInvitationResponse::of).toList();
	}

	@PostMapping("/invitations/{invitationId}/accept")
	GroupResponse acceptInvitation(@PathVariable UUID invitationId, @AuthenticationPrincipal UserId caller) {
		return GroupResponse.of(groups.acceptInvitation(new InvitationId(invitationId), caller));
	}

	@PostMapping("/invitations/{invitationId}/decline")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void declineInvitation(@PathVariable UUID invitationId, @AuthenticationPrincipal UserId caller) {
		groups.declineInvitation(new InvitationId(invitationId), caller);
	}

}
