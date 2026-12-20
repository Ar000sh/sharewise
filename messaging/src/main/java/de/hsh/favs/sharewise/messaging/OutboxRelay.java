package de.hsh.favs.sharewise.messaging;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Sends the outbox to RabbitMQ (design, section 3). One call takes up to {@value #BATCH}
 * unsent rows in the order they were added, sends each with its headers, waits for the
 * broker's confirm and marks it sent. The first row the broker does not confirm ends the
 * call; it and the rows after it stay unsent and are tried again on the next call, so the
 * order holds and nothing is lost.
 * <p>
 * The rows are locked with {@code FOR UPDATE SKIP LOCKED}, so two relays (two instances
 * of a service) never send the same row at the same time. A crash after a send and before
 * the mark sends the row again with the same message id; the receiver's claim skips it.
 */
public class OutboxRelay {

	static final int BATCH = 100;

	private static final Logger log = LoggerFactory.getLogger(OutboxRelay.class);

	private static final long CONFIRM_TIMEOUT_SECONDS = 5;

	private static final String SELECT = """
			SELECT message_id, exchange, routing_key, type, version, correlation_id, payload::text AS payload, occurred_at
			FROM outbox WHERE sent_at IS NULL ORDER BY position LIMIT ? FOR UPDATE SKIP LOCKED""";

	private final JdbcTemplate jdbc;

	private final TransactionTemplate tx;

	private final RabbitTemplate rabbit;

	OutboxRelay(JdbcTemplate jdbc, TransactionTemplate tx, RabbitTemplate rabbit) {
		this.jdbc = jdbc;
		this.tx = tx;
		this.rabbit = rabbit;
	}

	/**
	 * Sends what is waiting, once.
	 * @return the number of rows sent and marked
	 */
	public int relayOnce() {
		Integer sent = tx.execute(status -> {
			int count = 0;
			for (Row row : jdbc.query(SELECT,
					(rs, n) -> new Row(rs.getObject("message_id", UUID.class), rs.getString("exchange"),
							rs.getString("routing_key"), rs.getString("type"), rs.getInt("version"),
							rs.getString("correlation_id"), rs.getString("payload"),
							rs.getTimestamp("occurred_at").toInstant()),
					BATCH)) {
				if (!send(row)) {
					break;
				}
				jdbc.update("UPDATE outbox SET sent_at = ? WHERE message_id = ?", Timestamp.from(Instant.now()),
						row.messageId());
				count++;
			}
			return count;
		});
		return sent == null ? 0 : sent;
	}

	private boolean send(Row row) {
		CorrelationData confirm = new CorrelationData(row.messageId().toString());
		try {
			rabbit.send(row.exchange(), row.routingKey(), row.toMessage(), confirm);
			boolean acked = confirm.getFuture().get(CONFIRM_TIMEOUT_SECONDS, TimeUnit.SECONDS).ack();
			if (!acked) {
				log.warn("broker did not confirm message {} ({}), will try again", row.messageId(), row.type());
			}
			return acked;
		}
		catch (Exception ex) {
			if (ex instanceof InterruptedException) {
				Thread.currentThread().interrupt();
			}
			log.warn("could not send message {} ({}), will try again: {}", row.messageId(), row.type(), ex.toString());
			return false;
		}
	}

	private record Row(UUID messageId, String exchange, String routingKey, String type, int version,
			String correlationId, String payload, Instant occurredAt) {

		Message toMessage() {
			Message message = MessageBuilder.withBody(payload.getBytes(StandardCharsets.UTF_8))
				.setContentType(MessageProperties.CONTENT_TYPE_JSON)
				.setMessageId(messageId.toString())
				.setHeader(MessageHeaders.MESSAGE_ID, messageId.toString())
				.setHeader(MessageHeaders.MESSAGE_TYPE, type)
				.setHeader(MessageHeaders.MESSAGE_VERSION, version)
				.setHeader(MessageHeaders.OCCURRED_AT, occurredAt.toString())
				.build();
			if (correlationId != null) {
				message.getMessageProperties().setHeader(MessageHeaders.CORRELATION_ID, correlationId);
			}
			return message;
		}

	}

}
