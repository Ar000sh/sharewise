package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** An admin removed a member at a zero balance. */
public record MemberRemoved(GroupId groupId, UserId member, UserId removedBy, Instant occurredAt) {
}
