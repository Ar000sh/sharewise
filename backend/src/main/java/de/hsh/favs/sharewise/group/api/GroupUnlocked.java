package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/**
 * An admin unlocked expenses back to OPEN so expenses can be recorded and corrected
 * again.
 */
public record GroupUnlocked(GroupId groupId, UserId unlockedBy, Instant occurredAt) {

}
