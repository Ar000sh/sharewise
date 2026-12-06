package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/**
 * An admin locked expenses for settlement (J12): expenses are frozen, settlement payments
 * remain possible (L2, L3).
 */
public record GroupLocked(GroupId groupId, UserId lockedBy, Instant occurredAt) {

}
