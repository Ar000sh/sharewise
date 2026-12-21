package de.hsh.favs.sharewise.shared;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import de.hsh.favs.sharewise.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.test.annotation.DirtiesContext;

/**
 * A message from a moved service reaches the modulith's modules as the Spring event it
 * was: the library claims it once for the modulith, the module listener sees the event
 * with the message's id (tooling design, section 3).
 */
@SpringBootTest(properties = "sharewise.messaging.consumes=modulith.test-happened")
@Import({ TestcontainersConfiguration.class, ModuleEventHandlerTest.TestWiring.class })
@DirtiesContext
class ModuleEventHandlerTest {

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	HappenedListener listener;

	@BeforeEach
	void reset() {
		listener.clear();
	}

	@Test
	void aReceivedMessageReachesTheModuleListenerAsItsEvent() {
		// given
		UUID id = UUID.randomUUID();
		Instant occurredAt = Instant.parse("2026-12-21T10:15:30Z");

		// when
		rabbit.send("sharewise.events", "modulith.test-happened", message(id, occurredAt, "{\"text\":\"hello\"}"));

		// then
		await().until(() -> listener.received().size() == 1);
		assertThat(listener.received().get(0)).isEqualTo(new TestHappened(new MessageId(id), "hello", occurredAt));
	}

	@Test
	void aMessageDeliveredTwiceReachesTheListenerOnce() {
		// given
		UUID id = UUID.randomUUID();

		// when
		rabbit.send("sharewise.events", "modulith.test-happened", message(id, Instant.now(), "{\"text\":\"once\"}"));
		rabbit.send("sharewise.events", "modulith.test-happened", message(id, Instant.now(), "{\"text\":\"once\"}"));

		// then
		await().until(() -> listener.received().size() == 1);
		await().during(Duration.ofSeconds(1)).until(() -> listener.received().size() == 1);
	}

	private static Message message(UUID id, Instant occurredAt, String body) {
		return MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
			.setContentType(MessageProperties.CONTENT_TYPE_JSON)
			.setHeader("message-id", id.toString())
			.setHeader("message-type", "modulith.test-happened")
			.setHeader("message-version", 1)
			.setHeader("occurred-at", occurredAt.toString())
			.build();
	}

	/** The event a module would know: its message id first, the time it happened last. */
	record TestHappened(MessageId messageId, String text, Instant occurredAt) {
	}

	/** The body as the sending service writes it. */
	record HappenedPayload(String text) {
	}

	/** What a move adds in the modulith: one handler per received message type. */
	static class TestHappenedHandler extends ModuleEventHandler<HappenedPayload> {

		TestHappenedHandler(ApplicationEventPublisher events) {
			super("modulith.test-happened", HappenedPayload.class, events);
		}

		@Override
		protected Object toEvent(HappenedPayload payload, MessageId messageId, Instant occurredAt) {
			return new TestHappened(messageId, payload.text(), occurredAt);
		}

	}

	/**
	 * Stands for a module's listener, asynchronous after commit like every listener here.
	 */
	static class HappenedListener {

		// Spring proxies the listener (asynchronous, transactional), so the test reads it
		// through methods: a field read on the proxy would see the proxy's own empty
		// field.
		private final List<TestHappened> received = new CopyOnWriteArrayList<>();

		@ApplicationModuleListener
		void on(TestHappened event) {
			received.add(event);
		}

		List<TestHappened> received() {
			return received;
		}

		void clear() {
			received.clear();
		}

	}

	@TestConfiguration(proxyBeanMethods = false)
	static class TestWiring {

		@Bean
		TestHappenedHandler testHappenedHandler(ApplicationEventPublisher events) {
			return new TestHappenedHandler(events);
		}

		@Bean
		HappenedListener happenedListener() {
			return new HappenedListener();
		}

	}

}
