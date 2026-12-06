package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.UUID;

/**
 * An admin closed the financial period at zero and wrote an immutable closing statement
 * snapshot.
 */
public record GroupClosed(UUID entryId, GroupId groupId, UserId closedBy, int archiveVersion, Instant occurredAt) {

}
