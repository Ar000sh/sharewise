package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;

/**
 * Long retry pauses on purpose: the message reaches the dead-letter queue within 3 s only
 * if it was not retried at all.
 */
@SpringBootTest(
		properties = { "sharewise.messaging.receiver-enabled=true", "sharewise.messaging.retry-pauses=10s,10s,10s" })
@Import({ Containers.class, ReceiverTest.Handlers.class })
@DirtiesContext
class UnreadableMessageTest {

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	AmqpAdmin admin;

	@Test
	void anUnreadableMessageGoesToTheDeadLetterWithoutRetry() {
		admin.purgeQueue("test.events.dlq");

		rabbit.send(Outbox.EVENTS, "test.happened",
				TestMessages.message(UUID.randomUUID(), "test.happened", "not json"));

		assertThat(rabbit.receive("test.events.dlq", 3_000)).isNotNull();
	}

	@Test
	void aMessageOfAVersionNoHandlerKnowsGoesToTheDeadLetterWithoutRetry() {
		admin.purgeQueue("test.events.dlq");
		Message version2 = TestMessages.message(UUID.randomUUID(), "test.happened", "{}");
		version2.getMessageProperties().setHeader(MessageHeaders.MESSAGE_VERSION, 2);

		rabbit.send(Outbox.EVENTS, "test.happened", version2);

		assertThat(rabbit.receive("test.events.dlq", 3_000)).isNotNull();
	}

}
