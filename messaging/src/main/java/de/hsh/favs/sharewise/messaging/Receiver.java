package de.hsh.favs.sharewise.messaging;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.ImmediateRequeueAmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageListener;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Receives the messages of the service's two queues (design, section 3). Per message:
 * read and check the headers and the body; then, in one transaction, claim the message id
 * and run the handler of its type. A message claimed before is acknowledged and skipped
 * (idempotent receiver).
 * <p>
 * A handler that throws is run again after each of the {@code retry-pauses}; after the
 * last one the message is rejected and RabbitMQ moves it to the queue's dead-letter
 * queue. A message that can never be handled (a header missing, a body that is not JSON,
 * no handler for its type and version) is rejected at once, without retry. The retry is
 * written out here on purpose instead of a retry library, so the whole rule fits on one
 * screen.
 */
class Receiver implements MessageListener {

	private static final Logger log = LoggerFactory.getLogger(Receiver.class);

	private final Map<String, MessageHandler> handlers = new HashMap<>();

	private static String key(String type, int version) {
		return type + "@v" + version;
	}

	private final ProcessedMessages processed;

	private final TransactionTemplate tx;

	private final List<Duration> retryPauses;

	Receiver(List<MessageHandler> handlers, ProcessedMessages processed, TransactionTemplate tx,
			List<Duration> retryPauses) {
		for (MessageHandler handler : handlers) {
			MessageHandler before = this.handlers.putIfAbsent(key(handler.type(), handler.version()), handler);
			if (before != null) {
				throw new IllegalStateException(
						"two handlers for message type " + key(handler.type(), handler.version()) + ": "
								+ before.getClass().getName() + " and " + handler.getClass().getName());
			}
		}
		this.processed = processed;
		this.tx = tx;
		this.retryPauses = List.copyOf(retryPauses);
	}

	@Override
	public void onMessage(Message amqp) {
		IncomingMessage message = read(amqp);
		MessageHandler handler = handlers.get(key(message.type(), message.version()));
		if (handler == null) {
			throw reject(amqp, "no handler for type " + key(message.type(), message.version()));
		}
		for (int attempt = 0;; attempt++) {
			try {
				tx.executeWithoutResult(status -> {
					if (processed.claim(message.messageId())) {
						handler.handle(message);
					}
				});
				return;
			}
			catch (RuntimeException ex) {
				if (attempt == retryPauses.size()) {
					log.warn("message {} ({}) failed {} times, to the dead-letter queue", message.messageId(),
							message.type(), attempt + 1, ex);
					throw new AmqpRejectAndDontRequeueException("handler failed", ex);
				}
				log.info("message {} ({}) failed, retry in {}: {}", message.messageId(), message.type(),
						retryPauses.get(attempt), ex.toString());
				pause(retryPauses.get(attempt));
			}
		}
	}

	private static IncomingMessage read(Message amqp) {
		Map<String, Object> headers = amqp.getMessageProperties().getHeaders();
		try {
			UUID messageId = UUID.fromString(required(headers, MessageHeaders.MESSAGE_ID));
			String type = required(headers, MessageHeaders.MESSAGE_TYPE);
			int version = Integer.parseInt(required(headers, MessageHeaders.MESSAGE_VERSION));
			Instant occurredAt = Instant.parse(required(headers, MessageHeaders.OCCURRED_AT));
			Object correlation = headers.get(MessageHeaders.CORRELATION_ID);
			String body = new String(amqp.getBody(), StandardCharsets.UTF_8);
			JsonMapper.shared().readTree(body);
			return new IncomingMessage(messageId, type, version, occurredAt,
					correlation == null ? null : correlation.toString(), body);
		}
		catch (RuntimeException ex) {
			throw reject(amqp, "unreadable: " + ex.getMessage());
		}
	}

	private static String required(Map<String, Object> headers, String name) {
		Object value = headers.get(name);
		if (value == null) {
			throw new IllegalArgumentException("header " + name + " missing");
		}
		return value.toString();
	}

	private static AmqpRejectAndDontRequeueException reject(Message amqp, String reason) {
		log.warn("message rejected to the dead-letter queue, {}: {}", reason, amqp.getMessageProperties());
		return new AmqpRejectAndDontRequeueException(reason);
	}

	private static void pause(Duration pause) {
		try {
			Thread.sleep(pause);
		}
		catch (InterruptedException ex) {
			// the service is stopping: give the message back to its queue, not to the
			// dead letters
			Thread.currentThread().interrupt();
			throw new ImmediateRequeueAmqpException("stopped while waiting to retry", ex);
		}
	}

}
