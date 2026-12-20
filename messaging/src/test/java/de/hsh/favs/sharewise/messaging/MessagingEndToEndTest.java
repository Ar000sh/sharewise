package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The parts together, as a service runs them: the scheduled relay and the receiver are
 * on, nothing is called by hand.
 */
@SpringBootTest(properties = { "sharewise.messaging.receiver-enabled=true", "sharewise.messaging.relay-enabled=true",
		"sharewise.messaging.relay-interval=100ms" })
@Import({ Containers.class, ReceiverTest.Handlers.class })
@DirtiesContext
class MessagingEndToEndTest {

	@Autowired
	Outbox outbox;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate tx;

	@Autowired
	ReceiverTest.HappenedHandler handler;

	@BeforeEach
	void reset() {
		handler.reset();
	}

	@Test
	void aSavedEventReachesItsHandlerOnce() {
		// when
		UUID id = tx.execute(status -> {
			jdbc.update("INSERT INTO test_work (content) VALUES ('the data the event is about')");
			return outbox.event("test.happened", 1, Map.of("a", 1));
		});

		// then
		await().until(() -> handler.calls.get() == 1);
		assertThat(
				jdbc.queryForObject("SELECT count(*) FROM processed_messages WHERE message_id = ?", Integer.class, id))
			.isEqualTo(1);
		assertThat(
				jdbc.queryForObject("SELECT sent_at IS NOT NULL FROM outbox WHERE message_id = ?", Boolean.class, id))
			.isTrue();
		await().during(Duration.ofSeconds(1)).until(() -> handler.calls.get() == 1);
	}

	@Test
	void nothingIsSentWhenTheTransactionRollsBack() {
		// when
		UUID id = tx.execute(status -> {
			UUID added = outbox.event("test.happened", 1, Map.of("a", 1));
			status.setRollbackOnly();
			return added;
		});

		// then
		await().during(Duration.ofSeconds(1)).until(() -> handler.calls.get() == 0);
		assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox WHERE message_id = ?", Integer.class, id)).isZero();
	}

}
