package de.hsh.favs.sharewise.group.persistence;

import java.time.Instant;
import java.util.UUID;

/** Metadata projection deliberately excludes the potentially large snapshot JSON. */
public record ArchiveSummaryRow(int version, UUID closedBy, Instant closedAt) {

}
