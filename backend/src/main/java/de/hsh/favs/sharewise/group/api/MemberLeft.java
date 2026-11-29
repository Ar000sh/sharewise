package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** A member ended their own membership. */
public record MemberLeft(GroupId groupId, UserId member, Instant occurredAt) {
}
