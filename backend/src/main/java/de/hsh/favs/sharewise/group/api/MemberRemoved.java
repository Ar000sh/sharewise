package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** An admin removed a member at zero balance (R11, J11). */
public record MemberRemoved(GroupId groupId, UserId userId, UserId removedBy, Instant occurredAt) {

}
