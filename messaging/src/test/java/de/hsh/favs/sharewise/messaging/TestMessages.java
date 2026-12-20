package de.hsh.favs.sharewise.messaging;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;

/** Builds a message as another service's relay would send it. */
final class TestMessages {

	private TestMessages() {
	}

	static Message message(UUID messageId, String type, String body) {
		return MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
			.setContentType(MessageProperties.CONTENT_TYPE_JSON)
			.setHeader(MessageHeaders.MESSAGE_ID, messageId.toString())
			.setHeader(MessageHeaders.MESSAGE_TYPE, type)
			.setHeader(MessageHeaders.MESSAGE_VERSION, 1)
			.setHeader(MessageHeaders.OCCURRED_AT, Instant.now().toString())
			.build();
	}

}
