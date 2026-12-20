package de.hsh.favs.sharewise.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import(Containers.class)
class ProcessedMessagesTest {

	@Autowired
	ProcessedMessages messages;

	@Autowired
	TransactionTemplate tx;

	@Test
	void aMessageIdIsClaimedOnceAndThenRefused() {
		// given
		UUID id = UUID.randomUUID();

		// when
		Boolean first = tx.execute(status -> messages.claim(id));
		Boolean second = tx.execute(status -> messages.claim(id));

		// then
		assertThat(first).isTrue();
		assertThat(second).isFalse();
	}

	@Test
	void aClaimRolledBackWithItsWorkCanBeClaimedAgain() {
		// given
		UUID id = UUID.randomUUID();

		// when
		tx.executeWithoutResult(status -> {
			messages.claim(id);
			status.setRollbackOnly();
		});
		Boolean again = tx.execute(status -> messages.claim(id));

		// then
		assertThat(again).isTrue();
	}

}
