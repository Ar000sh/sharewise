package de.hsh.favs.sharewise.group.application;

import de.hsh.favs.sharewise.account.api.UserProfiles;
import de.hsh.favs.sharewise.group.api.GroupFinancialHistory;
import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.GroupStatus;
import de.hsh.favs.sharewise.group.domain.Group;
import de.hsh.favs.sharewise.group.persistence.ArchiveSummaryRow;
import de.hsh.favs.sharewise.group.persistence.GroupRepository;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.json.JsonMapper;

/**
 * Coordinates period closure, immutable closing statement snapshots, lifecycle audit
 * history, and restricted unused-group deletion.
 */
@Service
public class GroupArchiveService {

	public record Member(UUID userId, String displayName, GroupRole role, String status) {

		public Member {
			status = status == null || status.isBlank() ? "ACTIVE" : status;
		}

	}

	public record Snapshot(UUID groupId, String name, String currency, List<Member> members,
			GroupFinancialHistory.Snapshot finances, Integer schemaVersion) {

		public Snapshot {
			schemaVersion = schemaVersion == null ? 2 : schemaVersion;
			if (schemaVersion != 1 && schemaVersion != 2) {
				throw new IllegalArgumentException("Unsupported archive schema version: " + schemaVersion);
			}
		}

	}

	public record Readiness(long revision, boolean canClose, int pendingPayments, boolean processingPending,
			List<ErrorCode> blockers) {

	}

	public record Archive(int version, UUID closedBy, Instant closedAt, Snapshot snapshot) {

	}

	public record Entry(UUID id, String action, UUID actor, String reason, Instant occurredAt) {

	}

	public record Lifecycle(GroupStatus status, boolean archived, Instant archivedAt, long revision, int archiveCount,
			boolean canDelete, String deleteBlockedReason, List<Entry> history) {

	}

	private final GroupRepository groups;

	private final GroupFinancialHistory finances;

	private final UserProfiles profiles;

	private final JsonMapper json;

	private final Clock clock;

	private final ApplicationEventPublisher events;

	private final MeterRegistry metrics;

	public GroupArchiveService(GroupRepository groups, GroupFinancialHistory finances, UserProfiles profiles,
			JsonMapper json, Clock clock, ApplicationEventPublisher events, ObjectProvider<MeterRegistry> metrics) {
		this.groups = groups;
		this.finances = finances;
		this.profiles = profiles;
		this.json = json;
		this.clock = clock;
		this.events = events;
		this.metrics = metrics.getIfAvailable();
	}

	@Transactional
	public Lifecycle closeGroup(GroupId id, UserId caller, long expected, boolean alsoArchive) {
		observe("close");
		Group group = locked(id);
		group.requireCloseable(caller, expected);
		var financial = finances.capture(id);
		Map<UUID, String> names = new HashMap<>();
		Set<UserId> people = new HashSet<>();
		group.memberships().forEach(m -> people.add(m.userId()));
		financial.balances().forEach(b -> people.add(new UserId(b.userId())));
		financial.expenses().forEach(e -> {
			people.add(new UserId(e.paidBy()));
			people.add(new UserId(e.recordedBy()));
			e.shares().forEach(s -> people.add(new UserId(s.participantId())));
		});
		profiles.findProfiles(people).forEach(p -> names.put(p.userId().value(), p.displayName()));
		var members = group.memberships()
			.stream()
			.map(m -> new Member(m.userId().value(),
					names.getOrDefault(m.userId().value(), m.isActiveMember() ? "Member" : "Former member"), m.role(),
					m.isActiveMember() ? "ACTIVE" : "FORMER"))
			.toList();
		var snapshot = new Snapshot(id.value(), group.name().value(), group.currency().getCurrencyCode(), members,
				financial, 2);
		boolean zero = financial.balances().stream().allMatch(b -> new BigDecimal(b.netBalance()).signum() == 0);
		Instant now = clock.instant();
		var result = group.closeGroup(caller, expected, zero, json.writeValueAsString(snapshot), alsoArchive, now);
		groups.saveAndFlush(group);
		events.publishEvent(result.closed());
		if (result.archived() != null) {
			events.publishEvent(result.archived());
		}
		return view(group, caller);
	}

	@Transactional
	public Lifecycle reopenGroup(GroupId id, UserId caller, long expected, String reason) {
		observe("reopen");
		Group group = locked(id);
		var event = group.reopenGroup(caller, expected, reason, clock.instant());
		groups.saveAndFlush(group);
		events.publishEvent(event);
		return view(group, caller);
	}

	/**
	 * Permanently deletes an unused group (0 expenses, 0 settlement payments) while it is
	 * active (unarchived).
	 */
	@Transactional
	public void deleteGroup(GroupId id, UserId caller) {
		observe("delete");
		Group group = locked(id);
		group.requireAdmin(caller);
		group.requireNotArchived();
		var usage = finances.deletionUsage(id);
		var event = group.prepareDeletion(caller, usage.isUnused(), clock.instant());
		groups.delete(group);
		groups.flush();
		events.publishEvent(event);
	}

	@Transactional(readOnly = true)
	public Lifecycle getLifecycle(GroupId id, UserId caller) {
		return view(readable(id, caller), caller);
	}

	@Transactional
	public Readiness readiness(GroupId id, UserId caller) {
		Group group = locked(id);
		requireReadable(group, caller);
		List<ErrorCode> blockers = new ArrayList<>();
		if (group.activeMemberships()
			.stream()
			.noneMatch(m -> m.userId().equals(caller) && m.role() == GroupRole.ADMIN)) {
			blockers.add(ErrorCode.NOT_AN_ADMIN);
		}
		if (group.isArchived()) {
			blockers.add(ErrorCode.GROUP_ARCHIVED);
		}
		if (group.status() == GroupStatus.CLOSED) {
			blockers.add(ErrorCode.GROUP_NOT_OPEN);
			return new Readiness(group.lifecycleRevision(), false, 0, false, List.copyOf(blockers));
		}
		var review = finances.review(id);
		if (review.pendingPayments() > 0) {
			blockers.add(ErrorCode.PAYMENTS_PENDING);
		}
		if (review.processingPending()) {
			blockers.add(ErrorCode.FINANCIAL_PROCESSING_PENDING);
		}
		else if (review.snapshot().balances().stream().anyMatch(b -> new BigDecimal(b.netBalance()).signum() != 0)) {
			blockers.add(ErrorCode.BALANCES_NOT_ZERO);
		}
		return new Readiness(group.lifecycleRevision(), blockers.isEmpty(), review.pendingPayments(),
				review.processingPending(), List.copyOf(blockers));
	}

	@Transactional(readOnly = true)
	public List<ArchiveSummaryRow> summaries(GroupId id, UserId caller) {
		readable(id, caller);
		return groups.archiveSummaries(id.value());
	}

	@Transactional(readOnly = true)
	public Archive archive(GroupId id, UserId caller, int version) {
		readable(id, caller);
		var archive = groups.archive(id.value(), version)
			.orElseThrow(() -> new DomainException(ErrorCode.ARCHIVE_NOT_FOUND, "Closing statement not found"));
		return new Archive(archive.version(), archive.closedBy(), archive.closedAt(),
				json.readValue(archive.snapshot(), Snapshot.class));
	}

	private void observe(String operation) {
		if (metrics == null || !TransactionSynchronizationManager.isSynchronizationActive()) {
			return;
		}
		var sample = Timer.start(metrics);
		TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
			@Override
			public void afterCompletion(int status) {
				sample.stop(Timer.builder("sharewise.group.lifecycle")
					.tag("operation", operation)
					.tag("outcome", status == STATUS_COMMITTED ? "committed" : "rolled_back")
					.register(metrics));
			}
		});
	}

	private Group locked(GroupId id) {
		return groups.findByIdForUpdate(id.value())
			.orElseThrow(() -> new DomainException(ErrorCode.GROUP_NOT_FOUND, "Group not found"));
	}

	private Group readable(GroupId id, UserId caller) {
		Group group = groups.findById(id.value())
			.orElseThrow(() -> new DomainException(ErrorCode.GROUP_NOT_FOUND, "Group not found"));
		requireReadable(group, caller);
		return group;
	}

	private static void requireReadable(Group group, UserId caller) {
		if (!group.hasActiveMember(caller)) {
			throw new DomainException(ErrorCode.NOT_A_MEMBER, "You are not a member of this group");
		}
	}

	private Lifecycle view(Group g, UserId caller) {
		boolean isAdmin = g.activeMemberships()
			.stream()
			.anyMatch(m -> m.userId().equals(caller) && m.role() == GroupRole.ADMIN);
		var usage = finances.deletionUsage(g.groupId());
		String blocked = null;
		boolean canDelete = false;
		if (!isAdmin) {
			blocked = "Only an admin can delete a group.";
		}
		else if (g.isArchived()) {
			blocked = "Unarchive the group first before deleting.";
		}
		else if (!usage.isUnused()) {
			blocked = "Groups with expenses or payments cannot be deleted. Leave or archive the group instead.";
		}
		else {
			canDelete = true;
		}
		return new Lifecycle(g.status(), g.isArchived(), g.archivedAt(), g.lifecycleRevision(),
				groups.countArchives(g.groupId().value()), canDelete, blocked,
				g.lifecycleEntries()
					.stream()
					.map(e -> new Entry(e.id(), e.action(), e.actor(), e.reason(), e.occurredAt()))
					.toList());
	}

}
