package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/**
 * The group was archived, either manually by an admin or automatically when all balances
 * reached zero ({@code archivedBy} is {@code null} for auto-archive, L4, L5).
 */
public record GroupArchived(GroupId groupId, UserId archivedBy, Instant occurredAt) {

}
