package de.hsh.favs.sharewise.shared;

import java.sql.Timestamp;
import java.time.Clock;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The claim of an idempotent receiver (design 2026-12-19): delivery is at least once, so
 * every listener claims the event's {@link MessageId} in its module's table before it
 * does its work, and skips a message that was claimed before. Each receiving module has
 * one subclass that names its table.
 * <p>
 * Deliberately not transactional: the claim must join the listener's transaction, so it
 * commits together with the work or rolls back with it. A claim committed on its own
 * would hide a failed work from the next delivery. This class is the seed of the shared
 * messaging library of the services.
 */
public class ProcessedMessages {

	private final JdbcTemplate jdbc;

	private final Clock clock;

	private final String insert;

	protected ProcessedMessages(JdbcTemplate jdbc, Clock clock, String table) {
		this.jdbc = jdbc;
		this.clock = clock;
		this.insert = "INSERT INTO " + table
				+ " (message_id, processed_at) VALUES (?, ?) ON CONFLICT (message_id) DO NOTHING";
	}

	/**
	 * Claims the message for this module. A second claim of the same id waits for the
	 * first one's transaction and then finds it.
	 * @return true when this call claimed it and the work must run; false when the
	 * message was processed before
	 */
	public boolean claim(MessageId messageId) {
		return jdbc.update(insert, messageId.value(), Timestamp.from(clock.instant())) == 1;
	}

}
