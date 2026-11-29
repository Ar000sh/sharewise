package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** The group was closed for settlement; expenses are now frozen (L1-L4). */
public record GroupClosedForSettlement(GroupId groupId, UserId closedBy, Instant occurredAt) {

}
