package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import(Containers.class)
class OutboxTest {

	@Autowired
	Outbox outbox;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate tx;

	@BeforeEach
	void emptyOutbox() {
		jdbc.update("DELETE FROM outbox");
	}

	@Test
	void anEventAddedOutsideATransactionIsRefused() {
		assertThatThrownBy(() -> outbox.event("test.happened", 1, Map.of("a", 1)))
			.isInstanceOf(IllegalTransactionStateException.class);
		assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox", Integer.class)).isZero();
	}

	@Test
	void anAddedEventWaitsUnsentWithItsRouting() {
		// when
		UUID id = tx.execute(status -> outbox.event("test.happened", 1, Map.of("a", 1)));

		// then
		Map<String, Object> row = jdbc.queryForMap(
				"SELECT exchange, routing_key, type, version, payload->>'a' AS a, sent_at FROM outbox WHERE message_id = ?",
				id);
		assertThat(row).containsEntry("exchange", "sharewise.events")
			.containsEntry("routing_key", "test.happened")
			.containsEntry("type", "test.happened")
			.containsEntry("version", 1)
			.containsEntry("a", "1")
			.containsEntry("sent_at", null);
	}

	@Test
	void aCommandIsRoutedToItsService() {
		// when
		UUID id = tx.execute(status -> outbox.command("group", "expense.check", 1, Map.of(), "e-1"));

		// then
		Map<String, Object> row = jdbc
			.queryForMap("SELECT exchange, routing_key, correlation_id FROM outbox WHERE message_id = ?", id);
		assertThat(row).containsEntry("exchange", "sharewise.commands")
			.containsEntry("routing_key", "group")
			.containsEntry("correlation_id", "e-1");
	}

}
