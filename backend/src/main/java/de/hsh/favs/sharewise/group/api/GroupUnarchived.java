package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/**
 * An admin restored an archived group back to the active workspace while preserving its
 * financial status.
 */
public record GroupUnarchived(GroupId groupId, UserId unarchivedBy, Instant occurredAt) {

}
