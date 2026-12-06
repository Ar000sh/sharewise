package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.List;

/**
 * An admin permanently deleted an unused group (no expenses and no settlement payments).
 * Carries the recipient user ids (members excluding the acting admin) because the group
 * row is removed when the event commits.
 */
public record GroupDeleted(GroupId groupId, UserId deletedBy, List<UserId> recipients, Instant occurredAt) {

	public GroupDeleted {
		recipients = List.copyOf(recipients);
	}

}
