package de.hsh.favs.sharewise.template;

import static org.assertj.core.api.Assertions.assertThat;

import de.hsh.favs.sharewise.messaging.Outbox;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The guarantee of the transactional outbox in a real service: the service saves its data
 * with JPA, the library writes the outbox row with JDBC, and both land in the same
 * transaction. If the outbox row were written on a connection of its own, a rolled-back
 * save would still send its message.
 */
@SpringBootTest
@Import(Containers.class)
class OutboxInTheJpaTransactionTest {

	@Autowired
	TestNotes notes;

	@Autowired
	Outbox outbox;

	@Autowired
	TransactionTemplate tx;

	@Autowired
	JdbcTemplate jdbc;

	@Test
	void aRolledBackSaveLeavesNoMessageBehind() {
		// given
		UUID noteId = UUID.randomUUID();

		// when
		UUID messageId = tx.execute(status -> {
			notes.saveAndFlush(new TestNote(noteId, "the data the message is about"));
			UUID added = outbox.event("template.noted", 1, Map.of("noteId", noteId.toString()));
			status.setRollbackOnly();
			return added;
		});

		// then
		assertThat(notes.findById(noteId)).isEmpty();
		assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox WHERE message_id = ?", Integer.class, messageId))
			.isZero();
	}

	@Test
	void aCommittedSaveKeepsItsMessage() {
		// given
		UUID noteId = UUID.randomUUID();

		// when
		UUID messageId = tx.execute(status -> {
			notes.save(new TestNote(noteId, "the data the message is about"));
			return outbox.event("template.noted", 1, Map.of("noteId", noteId.toString()));
		});

		// then
		assertThat(notes.findById(noteId)).isPresent();
		assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox WHERE message_id = ?", Integer.class, messageId))
			.isEqualTo(1);
	}

}
