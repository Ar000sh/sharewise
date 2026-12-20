package de.hsh.favs.sharewise.messaging;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * The transactional outbox (slides): a message is written to the service's {@code outbox}
 * table in the same transaction as the data it is about, and the {@link OutboxRelay}
 * sends it afterwards. So data and message are saved together or not at all, and RabbitMQ
 * being down loses nothing.
 * <p>
 * Both methods require a running transaction and fail without one: a message added on its
 * own would be sent even when the data it reports is rolled back.
 */
public class Outbox {

	static final String EVENTS = "sharewise.events";

	static final String COMMANDS = "sharewise.commands";

	private static final String INSERT = """
			INSERT INTO outbox (message_id, exchange, routing_key, type, version, correlation_id, payload, occurred_at)
			VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?)""";

	private final JdbcTemplate jdbc;

	private final JsonMapper json;

	Outbox(JdbcTemplate jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	/**
	 * Adds an event: something that happened, told to every service that consumes its
	 * type.
	 * @param type the event type, also its routing key, e.g. {@code expense.recorded}
	 * @param version the version of the payload's shape
	 * @param payload the body, written as JSON
	 * @return the message id the receivers will claim
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public UUID event(String type, int version, Object payload) {
		return add(EVENTS, type, type, version, payload, null);
	}

	/**
	 * Adds a command for one service, or a reply: a reply is a command to the service
	 * that asked, with the same correlation id.
	 * @param toService the receiving service's name
	 * @param type the command type, e.g. {@code expense.check}
	 * @param version the version of the payload's shape
	 * @param payload the body, written as JSON
	 * @param correlationId the expense, payment or saga the command belongs to
	 * @return the message id the receiver will claim
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public UUID command(String toService, String type, int version, Object payload, String correlationId) {
		return add(COMMANDS, toService, type, version, payload, correlationId);
	}

	private UUID add(String exchange, String routingKey, String type, int version, Object payload,
			String correlationId) {
		UUID messageId = UUID.randomUUID();
		jdbc.update(INSERT, messageId, exchange, routingKey, type, version, correlationId,
				json.writeValueAsString(payload), Timestamp.from(Instant.now()));
		return messageId;
	}

}
