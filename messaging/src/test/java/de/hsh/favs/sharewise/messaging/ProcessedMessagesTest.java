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
		UUID id = UUID.randomUUID();

		Boolean first = tx.execute(status -> messages.claim(id));
		Boolean second = tx.execute(status -> messages.claim(id));

		assertThat(first).isTrue();
		assertThat(second).isFalse();
	}

	@Test
	void aClaimRolledBackWithItsWorkCanBeClaimedAgain() {
		UUID id = UUID.randomUUID();

		tx.executeWithoutResult(status -> {
			messages.claim(id);
			status.setRollbackOnly();
		});
		Boolean again = tx.execute(status -> messages.claim(id));

		assertThat(again).isTrue();
	}

}
