package de.hsh.favs.sharewise.group.api;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;

/** A closed group was reopened; expenses may be recorded again (L1, L6). */
public record GroupReopened(GroupId groupId, UserId reopenedBy, Instant occurredAt) {

}
