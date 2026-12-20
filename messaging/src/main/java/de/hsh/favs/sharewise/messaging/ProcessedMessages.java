package de.hsh.favs.sharewise.messaging;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The claim of an idempotent receiver: RabbitMQ delivers at least once, so the receiver
 * claims each message id in {@code processed_messages} before the handler runs, and skips
 * a message claimed before. The same rule as {@code ProcessedMessages} in the modulith
 * ({@code docs/specs/2026-12-19-uniform-duplicate-rule/design.md}).
 * <p>
 * Deliberately not transactional: the claim joins the receiver's transaction, so it
 * commits with the handler's work or rolls back with it.
 */
public class ProcessedMessages {

	private static final String INSERT = """
			INSERT INTO processed_messages (message_id, processed_at) VALUES (?, ?)
			ON CONFLICT (message_id) DO NOTHING""";

	private final JdbcTemplate jdbc;

	ProcessedMessages(JdbcTemplate jdbc) {
		this.jdbc = jdbc;
	}

	/**
	 * Claims the message. A second claim of the same id waits for the first one's
	 * transaction and then finds it.
	 * @return true when this call claimed it and the work must run; false when it was
	 * processed before
	 */
	public boolean claim(UUID messageId) {
		return jdbc.update(INSERT, messageId, Timestamp.from(Instant.now())) == 1;
	}

}
