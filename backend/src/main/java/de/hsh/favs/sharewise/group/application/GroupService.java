package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.account.api.UserProfile;
import de.hsh.favs.sharewise.account.api.UserProfiles;
import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.GroupStatus;
import de.hsh.favs.sharewise.group.api.InvitationId;
import de.hsh.favs.sharewise.group.domain.Group;
import de.hsh.favs.sharewise.group.domain.GroupName;
import de.hsh.favs.sharewise.group.domain.Invitation;
import de.hsh.favs.sharewise.group.domain.Membership;
import de.hsh.favs.sharewise.group.persistence.GroupRepository;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Clock;
import java.time.Instant;
import java.util.Currency;
import java.util.List;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use cases of the group aggregate: load it, let it enforce the rules, save it, publish
 * the events it returned.
 */
@Service
public class GroupService {

	/** The currency of every group in Ex4. */
	static final Currency EUR = Currency.getInstance("EUR");

	/**
	 * A read snapshot taken inside the transaction, so callers never touch lazy state.
	 */
	public record GroupView(GroupId id, GroupName name, GroupStatus status, List<MembershipView> memberships,
			List<MembershipView> formerMemberships) {

		public int memberCount() {
			return memberships.size();
		}

		static GroupView of(Group group) {
			return new GroupView(group.groupId(), group.name(), group.status(),
					group.activeMemberships().stream().map(MembershipView::of).toList(),
					group.formerMemberships().stream().map(MembershipView::of).toList());
		}

	}

	public record MembershipView(UserId userId, GroupRole role) {

		static MembershipView of(Membership membership) {
			return new MembershipView(membership.userId(), membership.role());
		}

	}

	/** A new invitation: who it is for and when it stops working. */
	public record InvitationView(InvitationId id, UserProfile invitee, Instant expiresAt) {

		static InvitationView of(Invitation invitation, UserProfile invitee) {
			return new InvitationView(invitation.id(), invitee, invitation.expiresAt());
		}

	}

	/** An open invitation of the caller, with the name of the group it is for. */
	public record PendingInvitationView(InvitationId id, GroupId groupId, String groupName, UserId invitedBy,
			GroupRole role, Instant expiresAt) {

	}

	private final GroupRepository groups;

	private final UserProfiles profiles;

	private final ApplicationEventPublisher events;

	private final Clock clock;

	GroupService(GroupRepository groups, UserProfiles profiles, ApplicationEventPublisher events, Clock clock) {
		this.groups = groups;
		this.profiles = profiles;
		this.events = events;
		this.clock = clock;
	}

	/** Creates an OPEN group with the creator as its first ADMIN member. */
	@Transactional
	public GroupView createGroup(GroupName name, UserId creator) {
		Group.Creation creation = Group.createGroup(name, EUR, creator, clock.instant());
		groups.save(creation.group());
		events.publishEvent(creation.groupCreated());
		events.publishEvent(creation.creatorJoined());
		return GroupView.of(creation.group());
	}

	/** The groups the caller is an active member of, oldest first. */
	@Transactional(readOnly = true)
	public List<GroupView> listGroups(UserId caller) {
		return groups.findAllByActiveMember(caller.value()).stream().map(GroupView::of).toList();
	}

	/**
	 * One group with its members in a single query.
	 * @throws DomainException GROUP_NOT_FOUND, or NOT_A_MEMBER when the caller is not in
	 * the group
	 */
	@Transactional(readOnly = true)
	public GroupView getGroup(GroupId groupId, UserId caller) {
		Group group = groups.findByIdWithMemberships(groupId.value())
			.orElseThrow(() -> new DomainException(ErrorCode.GROUP_NOT_FOUND, "Group not found"));
		if (!group.hasActiveMember(caller)) {
			throw new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group");
		}
		return GroupView.of(group);
	}

	/**
	 * Invites the account that {@code identifier} (exact username or email) names, to
	 * join with {@code role}. The group row is locked, so two admins inviting the same
	 * person together are serialized and the second gets ALREADY_INVITED. The inviter's
	 * role is checked before the account is looked up, so a non-member learns nothing
	 * about which accounts exist.
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN,
	 * ACCOUNT_NOT_FOUND, ALREADY_MEMBER or ALREADY_INVITED
	 */
	@Transactional
	public InvitationView inviteMember(GroupId groupId, UserId inviter, String identifier, GroupRole role) {
		Group group = lockedGroup(groupId.value());
		group.requireAdmin(inviter);
		UserProfile invitee = profiles.findByIdentifier(identifier)
			.orElseThrow(() -> new DomainException(ErrorCode.ACCOUNT_NOT_FOUND, "No account found"));
		Group.Invited invited = group.inviteMember(invitee.userId(), inviter, role, clock.instant());
		events.publishEvent(invited.event());
		return InvitationView.of(invited.invitation(), invitee);
	}

	/**
	 * Makes {@code user} an admin. The group row is locked, so two admins promoting the
	 * same person together are serialized and the second gets ALREADY_ADMIN.
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN,
	 * MEMBER_NOT_FOUND or ALREADY_ADMIN
	 */
	@Transactional
	public MembershipView promoteToAdmin(GroupId groupId, UserId caller, UserId user) {
		Group group = lockedGroup(groupId.value());
		var promoted = group.promoteToAdmin(user, caller, clock.instant());
		events.publishEvent(promoted);
		return new MembershipView(user, GroupRole.ADMIN);
	}

	/**
	 * The caller leaves the group (J10). The group row is locked, so the balance flag and
	 * the admin count cannot change between the checks and the save (R11, R12).
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, BALANCE_NOT_ZERO or
	 * LAST_ADMIN
	 */
	@Transactional
	public void leaveGroup(GroupId groupId, UserId caller) {
		Group group = lockedGroup(groupId.value());
		var left = group.leaveGroup(caller, clock.instant());
		events.publishEvent(left);
	}

	/**
	 * An admin removes another member (J11). The group row is locked, so two admins
	 * removing the same member are serialized and the second gets MEMBER_NOT_FOUND.
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN,
	 * CANNOT_REMOVE_YOURSELF, MEMBER_NOT_FOUND or BALANCE_NOT_ZERO
	 */
	@Transactional
	public void removeMember(GroupId groupId, UserId caller, UserId member) {
		Group group = lockedGroup(groupId.value());
		var removed = group.removeMember(member, caller, clock.instant());
		events.publishEvent(removed);
	}

	/**
	 * An admin closes the group for settlement (J12). The group row is locked, so a
	 * member joining or an admin reopening at the same moment is serialized with it.
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN, GROUP_ARCHIVED
	 * or GROUP_NOT_OPEN
	 */
	@Transactional
	public GroupView closeForSettlement(GroupId groupId, UserId caller) {
		Group group = lockedGroup(groupId.value());
		var closed = group.closeForSettlement(caller, clock.instant());
		events.publishEvent(closed);
		return GroupView.of(group);
	}

	/**
	 * An admin reopens a closed group (J12b).
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN, GROUP_ARCHIVED
	 * or GROUP_NOT_CLOSED
	 */
	@Transactional
	public GroupView reopenGroup(GroupId groupId, UserId caller) {
		Group group = lockedGroup(groupId.value());
		var reopened = group.reopenGroup(caller, clock.instant());
		events.publishEvent(reopened);
		return GroupView.of(group);
	}

	/**
	 * An admin archives a closed group whose balances are all 0 (J13). The group row is
	 * locked, so the balance flags cannot change between the check and the save.
	 * @throws DomainException GROUP_NOT_FOUND, NOT_A_MEMBER, NOT_AN_ADMIN,
	 * GROUP_ARCHIVED, GROUP_NOT_CLOSED or BALANCE_NOT_ZERO
	 */
	@Transactional
	public GroupView archiveGroup(GroupId groupId, UserId caller) {
		Group group = lockedGroup(groupId.value());
		var archived = group.archiveGroup(caller, clock.instant());
		events.publishEvent(archived);
		return GroupView.of(group);
	}

	/**
	 * Archives a closed group once the ledger reports that every balance is 0 (L5). Does
	 * nothing for a group that is not closed or that is unknown: the event cannot be
	 * acted on and redelivering it would not help.
	 */
	@Transactional
	public void archiveWhenAllBalancesSettled(GroupId groupId) {
		groups.findByIdForUpdate(groupId.value())
			.flatMap(group -> group.archiveWhenAllBalancesSettled(clock.instant()))
			.ifPresent(events::publishEvent);
	}

	/**
	 * Joins the caller to the group the invitation belongs to. The group row is locked
	 * while the rules run, so two simultaneous answers to the same invitation cannot both
	 * pass.
	 * @throws DomainException INVITATION_NOT_FOUND (also for somebody else's invitation),
	 * INVITATION_EXPIRED or ALREADY_MEMBER
	 */
	@Transactional
	public GroupView acceptInvitation(InvitationId invitationId, UserId caller) {
		Group group = lockedGroupOfInvitation(invitationId);
		var joined = group.acceptInvitation(invitationId, caller, clock.instant());
		groups.saveAndFlush(group);
		events.publishEvent(joined);
		return GroupView.of(group);
	}

	/**
	 * Follows the ledger's balance status of one member (R11, D12). The group row is
	 * locked, so two status events for the same member cannot both pass the "is it newer"
	 * check. An unknown group is ignored: the event cannot be acted on and redelivering
	 * it would not help.
	 */
	@Transactional
	public void updateBalanceStatus(GroupId groupId, UserId member, boolean hasZeroBalance, Instant occurredAt) {
		groups.findByIdForUpdate(groupId.value()).ifPresent(group -> {
			group.updateBalanceStatus(member, hasZeroBalance, occurredAt);
			groups.save(group);
		});
	}

	/**
	 * Turns the caller's invitation down.
	 * @throws DomainException INVITATION_NOT_FOUND (also for somebody else's invitation),
	 * INVITATION_EXPIRED
	 */
	@Transactional
	public void declineInvitation(InvitationId invitationId, UserId caller) {
		Group group = lockedGroupOfInvitation(invitationId);
		var declined = group.declineInvitation(invitationId, caller, clock.instant());
		groups.saveAndFlush(group);
		events.publishEvent(declined);
	}

	/**
	 * Persists the EXPIRED status on every stored PENDING invitation whose 7-day validity
	 * has passed (R9). Each affected group is locked so a concurrent accept or decline is
	 * serialized cleanly.
	 * @return how many invitations changed from PENDING to EXPIRED
	 */
	@Transactional
	public int expirePendingInvitations() {
		if (!groups.tryAcquireExpiryLock()) {
			return 0;
		}
		Instant now = clock.instant();
		int expired = 0;
		for (UUID groupId : groups.findIdsWithExpiredPendingInvitations(now)) {
			Group group = groups.findByIdForUpdate(groupId).orElse(null);
			if (group != null) {
				expired += group.expirePendingInvitations(now);
			}
		}
		return expired;
	}

	/**
	 * The caller's open invitations, newest first. A read use case: one query that
	 * returns plain rows, so no group is loaded and no lazy collection is touched.
	 */
	@Transactional(readOnly = true)
	public List<PendingInvitationView> listPendingInvitations(UserId caller) {
		return groups.findPendingInvitationsFor(caller.value(), clock.instant())
			.stream()
			.map(row -> new PendingInvitationView(new InvitationId(row.invitationId()), new GroupId(row.groupId()),
					row.groupName(), new UserId(row.invitedBy()), row.role(), row.expiresAt()))
			.toList();
	}

	private Group lockedGroup(UUID groupId) {
		return groups.findByIdForUpdate(groupId)
			.orElseThrow(() -> new DomainException(ErrorCode.GROUP_NOT_FOUND, "Group not found"));
	}

	private Group lockedGroupOfInvitation(InvitationId invitationId) {
		UUID groupId = groups.findIdByInvitationId(invitationId.value())
			.orElseThrow(() -> new DomainException(ErrorCode.INVITATION_NOT_FOUND, "Invitation not found"));
		return lockedGroup(groupId);
	}

}
