package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.UUID;

/**
 * An admin reopened a closed financial period back to OPEN with a mandatory audit reason,
 * preserving earlier closing statements untouched.
 */
public record GroupReopened(UUID entryId, GroupId groupId, UserId reopenedBy, String reason, Instant occurredAt) {

}
