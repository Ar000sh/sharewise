package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import de.hsh.favs.sharewise.group.persistence.GroupProcessedMessages;
import de.hsh.favs.sharewise.notification.persistence.NotificationProcessedMessages;
import de.hsh.favs.sharewise.settlement.persistence.SettlementProcessedMessages;
import de.hsh.favs.sharewise.shared.MessageId;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The claim of a message id against each receiving module's real table: the primary key
 * refuses a second claim, and a claim rolls back with the work of its transaction (design
 * 2026-12-19).
 */
@ModuleIntegrationTest
class ProcessedMessagesTest {

	@Autowired
	SettlementProcessedMessages settlement;

	@Autowired
	NotificationProcessedMessages notification;

	@Autowired
	GroupProcessedMessages group;

	@Autowired
	TransactionTemplate tx;

	@Test
	void aMessageIdIsClaimedOnceAndThenRefused() {
		// given
		var id = MessageId.random();

		// when
		Boolean first = tx.execute(s -> settlement.claim(id));
		Boolean second = tx.execute(s -> settlement.claim(id));

		// then
		assertThat(first).isTrue();
		assertThat(second).isFalse();
	}

	@Test
	void aClaimRolledBackWithItsWorkCanBeClaimedAgain() {
		// given a claim whose work fails in the same transaction
		var id = MessageId.random();
		assertThatThrownBy(() -> tx.executeWithoutResult(s -> {
			settlement.claim(id);
			throw new IllegalStateException("the booking failed");
		})).isInstanceOf(IllegalStateException.class);

		// when the message is delivered again
		Boolean claimed = tx.execute(s -> settlement.claim(id));

		// then the work runs this time
		assertThat(claimed).isTrue();
	}

	@Test
	void notificationClaimsInItsOwnTable() {
		// given settlement processed the message
		var id = MessageId.random();
		tx.execute(s -> settlement.claim(id));

		// when notification receives the same message
		Boolean claimed = tx.execute(s -> notification.claim(id));

		// then it still does its own work
		assertThat(claimed).isTrue();
	}

	@Test
	void groupClaimsInItsOwnTable() {
		// given settlement processed the message
		var id = MessageId.random();
		tx.execute(s -> settlement.claim(id));

		// when group receives the same message
		Boolean claimed = tx.execute(s -> group.claim(id));

		// then it still does its own work
		assertThat(claimed).isTrue();
	}

}
