package de.hsh.favs.sharewise.messaging;

import java.time.Instant;
import java.util.UUID;
import tools.jackson.databind.json.JsonMapper;

/**
 * A received message as a handler sees it: the headers, read and checked, and the JSON
 * body.
 *
 * @param messageId the id the receiver claimed
 * @param type the message type
 * @param version the version of the body's shape; a handler that knows only version 1
 * reads the fields it knows (receivers ignore fields added later)
 * @param occurredAt when the sender added the message to its outbox
 * @param correlationId the expense, payment or saga of a command or reply; null for an
 * event
 * @param payloadJson the body as sent
 */
public record IncomingMessage(UUID messageId, String type, int version, Instant occurredAt, String correlationId,
		String payloadJson) {

	/** Reads the body into the handler's own record of it. */
	public <T> T payload(Class<T> as) {
		return JsonMapper.shared().readValue(payloadJson, as);
	}

}
