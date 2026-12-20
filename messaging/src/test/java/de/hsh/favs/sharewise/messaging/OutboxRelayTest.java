package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.ServerSocket;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.connection.CachingConnectionFactory;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * The relay against a real broker. No receiver runs here (the test settings switch it
 * off), so the tests read the queue themselves.
 */
@SpringBootTest
@Import(Containers.class)
class OutboxRelayTest {

	@Autowired
	Outbox outbox;

	@Autowired
	OutboxRelay relay;

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	AmqpAdmin admin;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate tx;

	@Autowired
	JsonMapper json;

	@BeforeEach
	void emptyOutboxAndQueue() {
		jdbc.update("DELETE FROM outbox");
		admin.purgeQueue("test.events");
	}

	@Test
	void anUnsentRowIsSentWithItsHeadersAndMarked() {
		// given
		UUID id = tx.execute(status -> outbox.event("test.happened", 1, Map.of("a", 1)));

		// when
		assertThat(relay.relayOnce()).isEqualTo(1);

		// then
		Message message = rabbit.receive("test.events", 5_000);
		assertThat(message).isNotNull();
		Map<String, Object> headers = message.getMessageProperties().getHeaders();
		assertThat(headers).containsEntry(MessageHeaders.MESSAGE_ID, id.toString())
			.containsEntry(MessageHeaders.MESSAGE_TYPE, "test.happened")
			.containsEntry(MessageHeaders.MESSAGE_VERSION, 1)
			.containsKey(MessageHeaders.OCCURRED_AT);
		assertThat(json.readTree(message.getBody())).isEqualTo(json.readTree("{\"a\":1}"));
		assertThat(
				jdbc.queryForObject("SELECT sent_at IS NOT NULL FROM outbox WHERE message_id = ?", Boolean.class, id))
			.isTrue();
	}

	@Test
	void aRowSentButNotMarkedIsSentAgainWithTheSameId() {
		// given
		UUID id = tx.execute(status -> outbox.event("test.happened", 1, Map.of("a", 1)));
		relay.relayOnce();
		jdbc.update("UPDATE outbox SET sent_at = NULL WHERE message_id = ?", id);

		// when
		relay.relayOnce();

		// then
		Message first = rabbit.receive("test.events", 5_000);
		Message second = rabbit.receive("test.events", 5_000);
		assertThat(first.getMessageProperties().getHeaders()).containsEntry(MessageHeaders.MESSAGE_ID, id.toString());
		assertThat(second.getMessageProperties().getHeaders()).containsEntry(MessageHeaders.MESSAGE_ID, id.toString());
	}

	@Test
	void rowsAreSentInTheOrderTheyWereAdded() {
		// given
		List<String> added = new ArrayList<>();
		for (int i = 0; i < 3; i++) {
			int n = i;
			added.add(tx.execute(status -> outbox.event("test.happened", 1, Map.of("n", n))).toString());
		}

		// when
		relay.relayOnce();

		// then
		List<Object> received = new ArrayList<>();
		for (int i = 0; i < 3; i++) {
			received.add(rabbit.receive("test.events", 5_000)
				.getMessageProperties()
				.getHeaders()
				.get(MessageHeaders.MESSAGE_ID));
		}
		assertThat(received).containsExactlyElementsOf(added);
	}

	@Test
	void rowsWaitWhileRabbitIsDownAndAreSentWhenItIsBack() throws Exception {
		// given
		UUID id = tx.execute(status -> outbox.event("test.happened", 1, Map.of("a", 1)));
		int closedPort;
		try (ServerSocket socket = new ServerSocket(0)) {
			closedPort = socket.getLocalPort();
		}
		CachingConnectionFactory down = new CachingConnectionFactory("localhost", closedPort);
		OutboxRelay relayWhileDown = new OutboxRelay(jdbc, tx, new RabbitTemplate(down));

		// when / then: while RabbitMQ is unreachable the row waits
		assertThat(relayWhileDown.relayOnce()).isZero();
		assertThat(jdbc.queryForObject("SELECT sent_at IS NULL FROM outbox WHERE message_id = ?", Boolean.class, id))
			.isTrue();

		// when / then: once it is reachable the row is sent
		assertThat(relay.relayOnce()).isEqualTo(1);
		assertThat(rabbit.receive("test.events", 5_000)).isNotNull();
		down.destroy();
	}

	@Test
	void aRowTheBrokerDidNotConfirmStaysUnsent() {
		// given
		UUID id = UUID.randomUUID();
		jdbc.update("""
				INSERT INTO outbox (message_id, exchange, routing_key, type, version, payload, occurred_at)
				VALUES (?, 'missing', 'x', 'test.happened', 1, '{}'::jsonb, now())""", id);

		// when
		assertThat(relay.relayOnce()).isZero();

		// then
		assertThat(jdbc.queryForObject("SELECT sent_at IS NULL FROM outbox WHERE message_id = ?", Boolean.class, id))
			.isTrue();
	}

}
