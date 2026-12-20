package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;

/**
 * Messages that can never be handled go to the dead-letter queue at once. The retry
 * pauses are long on purpose: a message reaches the dead-letter queue within 3 s only if
 * it was not retried at all.
 */
@SpringBootTest(
		properties = { "sharewise.messaging.receiver-enabled=true", "sharewise.messaging.retry-pauses=10s,10s,10s" })
@Import({ Containers.class, ReceiverTest.Handlers.class })
@DirtiesContext
class RejectedWithoutRetryTest {

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	AmqpAdmin admin;

	@BeforeEach
	void emptyDeadLetterQueue() {
		admin.purgeQueue("test.events.dlq");
	}

	@Test
	void anUnreadableMessageGoesToTheDeadLetterWithoutRetry() {
		// when
		rabbit.send(Outbox.EVENTS, "test.happened",
				TestMessages.message(UUID.randomUUID(), "test.happened", "not json"));

		// then
		assertThat(rabbit.receive("test.events.dlq", 3_000)).isNotNull();
	}

	@Test
	void aMessageOfAVersionNoHandlerReadsGoesToTheDeadLetterWithoutRetry() {
		// given: the handler of test.happened reads version 1
		Message version2 = TestMessages.message(UUID.randomUUID(), "test.happened", "{}");
		version2.getMessageProperties().setHeader(MessageHeaders.MESSAGE_VERSION, 2);

		// when
		rabbit.send(Outbox.EVENTS, "test.happened", version2);

		// then
		assertThat(rabbit.receive("test.events.dlq", 3_000)).isNotNull();
	}

}
