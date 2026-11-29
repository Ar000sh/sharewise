package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** A member left the group at zero balance (R11, J10). */
public record MemberLeft(GroupId groupId, UserId userId, Instant occurredAt) {

}
