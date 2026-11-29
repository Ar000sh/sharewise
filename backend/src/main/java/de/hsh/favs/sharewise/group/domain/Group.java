package de.hsh.favs.sharewise.group.domain;

import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.api.GroupClosedForSettlement;
import de.hsh.favs.sharewise.group.api.GroupCreated;
import de.hsh.favs.sharewise.group.api.GroupMembershipView;
import de.hsh.favs.sharewise.group.api.GroupReopened;
import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.GroupStatus;
import de.hsh.favs.sharewise.group.api.InvitationDeclined;
import de.hsh.favs.sharewise.group.api.InvitationId;
import de.hsh.favs.sharewise.group.api.MemberInvited;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.group.api.MemberLeft;
import de.hsh.favs.sharewise.group.api.MemberPromoted;
import de.hsh.favs.sharewise.group.api.MemberRemoved;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * A group of people who share expenses. Aggregate root of the group context: it owns its
 * {@link Membership}s and {@link Invitation}s, and every rule about who may join goes
 * through its operations. Each operation returns the domain event it produced; the caller
 * publishes it.
 */
@Entity
@Table(name = "groups")
public class Group {

	/** The group together with the events of its creation. */
	public record Creation(Group group, GroupCreated groupCreated, MemberJoined creatorJoined) {

	}

	/** The invitation together with the event that announces it. */
	public record Invited(Invitation invitation, MemberInvited event) {

	}

	@Id
	private UUID id;

	@Column(nullable = false)
	private String name;

	@Enumerated(EnumType.STRING)
	@Column(nullable = false)
	private GroupStatus status;

	@Column(nullable = false, length = 3)
	private String currency;

	@Column(name = "created_at", nullable = false)
	private Instant createdAt;

	@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
	@JoinColumn(name = "group_id", nullable = false)
	@OrderBy("joinedAt ASC, userId ASC")
	private List<Membership> memberships = new ArrayList<>();

	@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
	@JoinColumn(name = "group_id", nullable = false)
	private List<Invitation> invitations = new ArrayList<>();

	protected Group() {
	}

	/** Creates an OPEN group whose creator is its first member, with the ADMIN role. */
	public static Creation createGroup(GroupName name, Currency currency, UserId creator, Instant now) {
		Group group = new Group();
		group.id = UUID.randomUUID();
		group.name = name.value();
		group.status = GroupStatus.OPEN;
		group.currency = currency.getCurrencyCode();
		group.createdAt = now;
		group.memberships.add(new Membership(creator, GroupRole.ADMIN, now));
		return new Creation(group, new GroupCreated(group.groupId(), creator, now),
				new MemberJoined(group.groupId(), creator, GroupRole.ADMIN, null, now));
	}

	/**
	 * Fails unless {@code user} is an active admin. The service calls it before it looks
	 * up the person to invite, so a non-member learns nothing about which accounts exist.
	 * @throws DomainException NOT_A_MEMBER when the user is not in the group,
	 * NOT_AN_ADMIN when they are in it as a plain member
	 */
	public void requireAdmin(UserId user) {
		Membership membership = activeMemberships().stream()
			.filter(m -> m.userId().equals(user))
			.findFirst()
			.orElseThrow(() -> new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group"));
		if (membership.role() != GroupRole.ADMIN) {
			throw new DomainException(ErrorCode.NOT_AN_ADMIN, "Only an admin can do this");
		}
	}

	/**
	 * Invites an existing account to join with {@code role}; valid for 7 days (R9). Only
	 * an admin may invite, and only while the group is OPEN. An earlier invitation of the
	 * same person that is still open blocks it, one that expired or was answered does
	 * not.
	 * <p>
	 * The inviter is <em>not</em> checked here: the service calls {@link #requireAdmin}
	 * first, as its own step, before it looks up the invitee.
	 * @return the invitation and the {@link MemberInvited} event
	 * @throws DomainException GROUP_NOT_OPEN when the group is closed or archived,
	 * ALREADY_MEMBER when the invitee already is a member, ALREADY_INVITED when the
	 * invitee has an open invitation to this group
	 */
	public Invited inviteMember(UserId invitee, UserId inviter, GroupRole role, Instant now) {
		if (status != GroupStatus.OPEN) {
			throw new DomainException(ErrorCode.GROUP_NOT_OPEN, "The group is not open for invitations");
		}
		if (hasActiveMember(invitee)) {
			throw new DomainException(ErrorCode.ALREADY_MEMBER, "This person is already a member of this group");
		}
		if (!pendingInvitationsFor(invitee, now).isEmpty()) {
			throw new DomainException(ErrorCode.ALREADY_INVITED, "This person already has an open invitation");
		}
		Invitation invitation = Invitation.issue(invitee, role, inviter, now);
		invitations.add(invitation);
		return new Invited(invitation, new MemberInvited(groupId(), invitation.id(), invitee, inviter, role, now));
	}

	/**
	 * Makes an active member an admin; one way, nobody is demoted. Only an admin may
	 * promote (J10). The checks run in this order: the promoter is an admin
	 * (NOT_A_MEMBER, NOT_AN_ADMIN), the group is not archived (GROUP_ARCHIVED), the user
	 * is an active member (MEMBER_NOT_FOUND), the user is not an admin yet
	 * (ALREADY_ADMIN).
	 * @return the {@link MemberPromoted} event
	 */
	public MemberPromoted promoteToAdmin(UserId user, UserId promotedBy, Instant now) {
		requireAdmin(promotedBy);
		if (status == GroupStatus.ARCHIVED) {
			throw new DomainException(ErrorCode.GROUP_ARCHIVED, "This group is archived");
		}
		Membership membership = activeMemberships().stream()
			.filter(m -> m.userId().equals(user))
			.findFirst()
			.orElseThrow(
					() -> new DomainException(ErrorCode.MEMBER_NOT_FOUND, "This person is not a member of this group"));
		if (membership.role() == GroupRole.ADMIN) {
			throw new DomainException(ErrorCode.ALREADY_ADMIN, "This member is already an admin");
		}
		membership.promoteToAdmin();
		return new MemberPromoted(groupId(), user, promotedBy, now);
	}

	/**
	 * Joins the user with the role the invitation carries (R9). If the person is a former
	 * member, their membership is reactivated cleanly instead of inserting a duplicate.
	 * The checks run in this order: the invitation exists, is for this user and still
	 * pending (INVITATION_NOT_FOUND), is not expired (INVITATION_EXPIRED), the group is
	 * OPEN (GROUP_NOT_OPEN), and the user is not a member yet (ALREADY_MEMBER).
	 * @return the {@link MemberJoined} event, carrying who invited the user
	 */
	public MemberJoined acceptInvitation(InvitationId invitationId, UserId user, Instant now) {
		Invitation invitation = invitation(invitationId);
		invitation.requireAnswerableBy(user, now);
		if (status != GroupStatus.OPEN) {
			throw new DomainException(ErrorCode.GROUP_NOT_OPEN, "The group is not open");
		}
		if (hasActiveMember(user)) {
			throw new DomainException(ErrorCode.ALREADY_MEMBER, "You are already a member of this group");
		}
		invitation.accept();
		Optional<Membership> existing = memberships.stream().filter(m -> m.userId().equals(user)).findFirst();
		if (existing.isPresent()) {
			existing.get().rejoin(invitation.role(), now);
		}
		else {
			memberships.add(new Membership(user, invitation.role(), now));
		}
		return new MemberJoined(groupId(), user, invitation.role(), invitation.createdBy(), now);
	}

	/**
	 * Turns an invitation down; nobody joins. The same checks as accepting, except that
	 * membership is irrelevant.
	 * @return the {@link InvitationDeclined} event, carrying who invited the user
	 * @throws DomainException INVITATION_NOT_FOUND, INVITATION_EXPIRED
	 */
	public InvitationDeclined declineInvitation(InvitationId invitationId, UserId user, Instant now) {
		Invitation invitation = invitation(invitationId);
		invitation.requireAnswerableBy(user, now);
		invitation.decline();
		return new InvitationDeclined(groupId(), invitation.id(), user, invitation.createdBy(), now);
	}

	/**
	 * Flips every stored PENDING invitation whose 7-day validity has passed to EXPIRED
	 * (R9). Idempotent; returns how many invitations changed status. Produces no event
	 * (the diagram draws none for expiry).
	 */
	public int expirePendingInvitations(Instant now) {
		int expired = 0;
		for (Invitation invitation : invitations) {
			if (invitation.expire(now)) {
				expired++;
			}
		}
		return expired;
	}

	/**
	 * The invitations of this group that are open for {@code user} at {@code now}: stored
	 * PENDING and not expired.
	 */
	public List<Invitation> pendingInvitationsFor(UserId user, Instant now) {
		return invitations.stream()
			.filter(i -> i.invitee().equals(user) && i.statusAt(now) == InvitationStatus.PENDING)
			.toList();
	}

	private Invitation invitation(InvitationId invitationId) {
		return invitations.stream()
			.filter(candidate -> candidate.id().equals(invitationId))
			.findFirst()
			.orElseThrow(() -> new DomainException(ErrorCode.INVITATION_NOT_FOUND, "Invitation not found"));
	}

	/**
	 * Records whether a member's balance in this group is zero, as the settlement ledger
	 * reports it (R11: a member may only leave at balance 0; D12). Idempotent; a status
	 * older than the one stored is ignored, because the ledger's events may arrive out of
	 * order. A user who is not an active member is ignored without error (the event may
	 * arrive after they left). Returns no event: the diagram draws none for it.
	 * @param occurredAt when the ledger booking that changed the balance happened
	 */
	public void updateBalanceStatus(UserId member, boolean hasZeroBalance, Instant occurredAt) {
		memberships.stream()
			.filter(m -> m.isActiveMember() && m.userId().equals(member))
			.findFirst()
			.ifPresent(m -> m.updateBalanceStatus(hasZeroBalance, occurredAt));
	}

	public boolean hasActiveMember(UserId user) {
		return activeMemberships().stream().anyMatch(m -> m.userId().equals(user));
	}

	/** The memberships of people who are currently in the group. */
	public List<Membership> activeMemberships() {
		return memberships.stream().filter(Membership::isActiveMember).toList();
	}

	/**
	 * Closes an OPEN group for settlement so expenses are frozen while settlement
	 * payments can continue (L1-L4, J12).
	 * @return the {@link GroupClosedForSettlement} event
	 * @throws DomainException NOT_A_MEMBER, NOT_AN_ADMIN, or GROUP_NOT_OPEN
	 */
	public GroupClosedForSettlement closeForSettlement(UserId caller, Instant now) {
		requireAdmin(caller);
		if (status != GroupStatus.OPEN) {
			throw new DomainException(ErrorCode.GROUP_NOT_OPEN, "The group is not open");
		}
		this.status = GroupStatus.CLOSED_FOR_SETTLEMENT;
		return new GroupClosedForSettlement(groupId(), caller, now);
	}

	/**
	 * Reopens a CLOSED_FOR_SETTLEMENT group so expenses can be recorded again (L1, L6,
	 * J12b). ARCHIVED groups cannot be reopened.
	 * @return the {@link GroupReopened} event
	 * @throws DomainException NOT_A_MEMBER, NOT_AN_ADMIN, GROUP_ARCHIVED, or
	 * GROUP_NOT_CLOSED
	 */
	public GroupReopened reopenGroup(UserId caller, Instant now) {
		requireAdmin(caller);
		if (status == GroupStatus.ARCHIVED) {
			throw new DomainException(ErrorCode.GROUP_ARCHIVED, "This group is archived");
		}
		if (status != GroupStatus.CLOSED_FOR_SETTLEMENT) {
			throw new DomainException(ErrorCode.GROUP_NOT_CLOSED, "The group is not closed for settlement");
		}
		this.status = GroupStatus.OPEN;
		return new GroupReopened(groupId(), caller, now);
	}

	/**
	 * Archives the group manually; requires every active member to have a zero balance
	 * (L1, L4, L5, J13).
	 * @return the {@link GroupArchived} event
	 * @throws DomainException NOT_A_MEMBER, NOT_AN_ADMIN, GROUP_ARCHIVED, or
	 * BALANCES_NOT_ZERO
	 */
	public GroupArchived archiveGroup(UserId caller, Instant now) {
		requireAdmin(caller);
		if (status == GroupStatus.ARCHIVED) {
			throw new DomainException(ErrorCode.GROUP_ARCHIVED, "This group is already archived");
		}
		if (!allBalancesZero()) {
			throw new DomainException(ErrorCode.BALANCES_NOT_ZERO, "All balances must be zero before archiving");
		}
		this.status = GroupStatus.ARCHIVED;
		return new GroupArchived(groupId(), caller, now);
	}

	/**
	 * Automatically archives a CLOSED_FOR_SETTLEMENT group once the settlement ledger
	 * reports all balances settled (L5, J13). Updates any lagging member balance flags at
	 * {@code occurredAt} so concurrent {@code MemberBalanceStatusChanged} and
	 * {@code AllBalancesSettled} delivery never misses an archive; ignores stale events
	 * if a newer booking already made someone non-zero.
	 */
	public Optional<GroupArchived> autoArchiveIfSettled(Instant occurredAt) {
		if (status != GroupStatus.CLOSED_FOR_SETTLEMENT) {
			return Optional.empty();
		}
		for (Membership membership : activeMemberships()) {
			if (membership.balanceStatusAt() == null || !membership.balanceStatusAt().isAfter(occurredAt)) {
				membership.updateBalanceStatus(true, occurredAt);
			}
		}
		if (!allBalancesZero()) {
			return Optional.empty();
		}
		this.status = GroupStatus.ARCHIVED;
		return Optional.of(new GroupArchived(groupId(), null, occurredAt));
	}

	/**
	 * Removes the caller from the group as a former member; requires a zero balance (R11)
	 * and refuses if the caller is the last admin while other members remain (R12).
	 * @return the {@link MemberLeft} event
	 * @throws DomainException NOT_A_MEMBER, GROUP_ARCHIVED, BALANCES_NOT_ZERO, or
	 * LAST_ADMIN
	 */
	public MemberLeft leaveGroup(UserId caller, Instant now) {
		Membership membership = activeMemberships().stream()
			.filter(m -> m.userId().equals(caller))
			.findFirst()
			.orElseThrow(() -> new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group"));
		if (status == GroupStatus.ARCHIVED) {
			throw new DomainException(ErrorCode.GROUP_ARCHIVED, "This group is archived");
		}
		if (!membership.hasZeroBalance()) {
			throw new DomainException(ErrorCode.BALANCES_NOT_ZERO, "You must settle your balance first");
		}
		if (isLastAdminWithOtherMembers(membership)) {
			throw new DomainException(ErrorCode.LAST_ADMIN, "Promote another admin first");
		}
		membership.markFormer();
		return new MemberLeft(groupId(), caller, now);
	}

	/**
	 * Admin-only removal of an active member at zero balance (R11, R12, J11).
	 * @return the {@link MemberRemoved} event
	 * @throws DomainException NOT_A_MEMBER, NOT_AN_ADMIN, MEMBER_NOT_FOUND,
	 * GROUP_ARCHIVED, BALANCES_NOT_ZERO, or LAST_ADMIN
	 */
	public MemberRemoved removeMember(UserId target, UserId removedBy, Instant now) {
		requireAdmin(removedBy);
		if (status == GroupStatus.ARCHIVED) {
			throw new DomainException(ErrorCode.GROUP_ARCHIVED, "This group is archived");
		}
		Membership membership = activeMemberships().stream()
			.filter(m -> m.userId().equals(target))
			.findFirst()
			.orElseThrow(
					() -> new DomainException(ErrorCode.MEMBER_NOT_FOUND, "This person is not a member of this group"));
		if (!membership.hasZeroBalance()) {
			throw new DomainException(ErrorCode.BALANCES_NOT_ZERO, "This member still has an open balance");
		}
		if (isLastAdminWithOtherMembers(membership)) {
			throw new DomainException(ErrorCode.LAST_ADMIN, "Promote another admin first");
		}
		membership.markFormer();
		return new MemberRemoved(groupId(), target, removedBy, now);
	}

	private boolean allBalancesZero() {
		return activeMemberships().stream().allMatch(Membership::hasZeroBalance);
	}

	private boolean isLastAdminWithOtherMembers(Membership target) {
		if (target.role() != GroupRole.ADMIN) {
			return false;
		}
		List<Membership> active = activeMemberships();
		return active.size() > 1
				&& active.stream().filter(m -> m != target).noneMatch(m -> m.role() == GroupRole.ADMIN);
	}

	/**
	 * A snapshot of who is in the group and its lifecycle status, for other contexts'
	 * rules.
	 */
	public GroupMembershipView membershipView() {
		Set<UserId> active = activeMemberships().stream().map(Membership::userId).collect(Collectors.toSet());
		Set<UserId> admins = activeMemberships().stream()
			.filter(m -> m.role() == GroupRole.ADMIN)
			.map(Membership::userId)
			.collect(Collectors.toSet());
		return new GroupMembershipView(groupId(), status, active, admins);
	}

	public GroupId groupId() {
		return new GroupId(id);
	}

	public GroupName name() {
		return new GroupName(name);
	}

	public GroupStatus status() {
		return status;
	}

	public Currency currency() {
		return Currency.getInstance(currency);
	}

	public List<Membership> memberships() {
		return List.copyOf(memberships);
	}

	public int memberCount() {
		return activeMemberships().size();
	}

}
