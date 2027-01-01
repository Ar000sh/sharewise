package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import de.hsh.favs.sharewise.group.persistence.GroupProcessedMessages;
import de.hsh.favs.sharewise.shared.MessageId;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The claim of a message id against the receiving module's real table (group, the only
 * module left that receives events): the primary key refuses a second claim, and a claim
 * rolls back with the work of its transaction (design 2026-12-19).
 */
@ModuleIntegrationTest
class ProcessedMessagesTest {

	@Autowired
	GroupProcessedMessages group;

	@Autowired
	TransactionTemplate tx;

	@Test
	void aMessageIdIsClaimedOnceAndThenRefused() {
		// given
		var id = MessageId.random();

		// when
		Boolean first = tx.execute(s -> group.claim(id));
		Boolean second = tx.execute(s -> group.claim(id));

		// then
		assertThat(first).isTrue();
		assertThat(second).isFalse();
	}

	@Test
	void aClaimRolledBackWithItsWorkCanBeClaimedAgain() {
		// given a claim whose work fails in the same transaction
		var id = MessageId.random();
		assertThatThrownBy(() -> tx.executeWithoutResult(s -> {
			group.claim(id);
			throw new IllegalStateException("the work failed");
		})).isInstanceOf(IllegalStateException.class);

		// when the message is delivered again
		Boolean claimed = tx.execute(s -> group.claim(id));

		// then the work runs this time
		assertThat(claimed).isTrue();
	}

}
