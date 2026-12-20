package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(properties = "sharewise.messaging.receiver-enabled=true")
@Import({ Containers.class, ReceiverTest.Handlers.class })
@DirtiesContext
class ReceiverTest {

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	AmqpAdmin admin;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate tx;

	@Autowired
	Outbox outbox;

	@Autowired
	OutboxRelay relay;

	@Autowired
	HappenedHandler happened;

	@Autowired
	ReplyHandler reply;

	@BeforeEach
	void reset() {
		for (String queue : new String[] { "test.events", "test.events.dlq", "test.commands", "test.commands.dlq" }) {
			admin.purgeQueue(queue);
		}
		jdbc.update("DELETE FROM test_work");
		jdbc.update("DELETE FROM outbox");
		happened.reset();
	}

	@Test
	void theSameMessageDeliveredTwiceIsHandledOnce() {
		UUID id = UUID.randomUUID();

		rabbit.send(Outbox.EVENTS, "test.happened", TestMessages.message(id, "test.happened", "{}"));
		rabbit.send(Outbox.EVENTS, "test.happened", TestMessages.message(id, "test.happened", "{}"));

		await().until(() -> happened.calls.get() == 1);
		await().during(Duration.ofSeconds(1)).until(() -> happened.calls.get() == 1);
	}

	@Test
	void aHandlerThatAlwaysFailsEndsInTheDeadLetterAfterThreeRetries() {
		happened.failures.set(Integer.MAX_VALUE);

		rabbit.send(Outbox.EVENTS, "test.happened", TestMessages.message(UUID.randomUUID(), "test.happened", "{}"));

		assertThat(rabbit.receive("test.events.dlq", 10_000)).isNotNull();
		assertThat(happened.calls.get()).isEqualTo(4);
	}

	@Test
	void aFailingHandlerLeavesNeitherItsWorkNorItsClaim() {
		happened.failures.set(1);
		UUID id = UUID.randomUUID();

		rabbit.send(Outbox.EVENTS, "test.happened", TestMessages.message(id, "test.happened", "{}"));

		await().until(() -> happened.calls.get() == 2);
		await().until(() -> jdbc.queryForObject("SELECT count(*) FROM processed_messages WHERE message_id = ?",
				Integer.class, id) == 1);
		assertThat(jdbc.queryForObject("SELECT count(*) FROM test_work", Integer.class)).isEqualTo(1);
	}

	@Test
	void aMessageWithoutHandlerGoesToTheDeadLetter() {
		rabbit.send(Outbox.COMMANDS, "test", TestMessages.message(UUID.randomUUID(), "nobody.listens", "{}"));

		assertThat(rabbit.receive("test.commands.dlq", 10_000)).isNotNull();
	}

	@Test
	void aReplyArrivesWithItsCorrelationId() {
		tx.executeWithoutResult(status -> outbox.command("test", "test.reply", 1, Map.of(), "e-7"));

		relay.relayOnce();

		await().until(() -> "e-7".equals(reply.correlationId.get()));
	}

	@TestConfiguration(proxyBeanMethods = false)
	static class Handlers {

		@Bean
		HappenedHandler happenedHandler(JdbcTemplate jdbc) {
			return new HappenedHandler(jdbc);
		}

		@Bean
		ReplyHandler replyHandler() {
			return new ReplyHandler();
		}

	}

	/** Writes a row of work, then fails as often as {@link #failures} says. */
	static class HappenedHandler implements MessageHandler {

		final AtomicInteger calls = new AtomicInteger();

		final AtomicInteger failures = new AtomicInteger();

		private final JdbcTemplate jdbc;

		HappenedHandler(JdbcTemplate jdbc) {
			this.jdbc = jdbc;
		}

		void reset() {
			calls.set(0);
			failures.set(0);
		}

		@Override
		public String type() {
			return "test.happened";
		}

		@Override
		public void handle(IncomingMessage message) {
			calls.incrementAndGet();
			jdbc.update("INSERT INTO test_work (content) VALUES (?)", message.messageId().toString());
			if (failures.getAndDecrement() > 0) {
				throw new IllegalStateException("handler fails on purpose");
			}
		}

	}

	static class ReplyHandler implements MessageHandler {

		final AtomicReference<String> correlationId = new AtomicReference<>();

		@Override
		public String type() {
			return "test.reply";
		}

		@Override
		public void handle(IncomingMessage message) {
			correlationId.set(message.correlationId());
		}

	}

}
