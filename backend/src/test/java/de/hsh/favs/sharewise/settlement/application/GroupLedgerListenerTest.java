package de.hsh.favs.sharewise.settlement.application;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import de.hsh.favs.sharewise.MutableClock;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.settlement.ExpenseRecordedFixture;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentId;
import de.hsh.favs.sharewise.settlement.persistence.SettlementProcessedMessages;
import de.hsh.favs.sharewise.shared.MessageId;
import de.hsh.favs.sharewise.shared.Money;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * The listener claims each message and hands a fresh one to the ledger service; the
 * expense event is proved end to end in {@link ExpenseRecordedEventTest}, the claim
 * itself in {@code ProcessedMessagesTest}.
 */
@ExtendWith(MockitoExtension.class)
class GroupLedgerListenerTest {

	@Mock
	GroupLedgerService ledgers;

	@Mock
	SettlementProcessedMessages messages;

	@Test
	void aConfirmedPaymentIsHandedToTheLedgerService() {
		// given
		var event = confirmedPayment();
		when(messages.claim(event.messageId())).thenReturn(true);

		// when
		new GroupLedgerListener(ledgers, messages).on(event);

		// then
		verify(ledgers).bookSettlementPayment(event);
	}

	@Test
	void aWaivedDebtIsHandedToTheLedgerService() {
		// given
		var event = new DebtWaived(MessageId.random(), new SettlementPaymentId(UUID.randomUUID()),
				ExpenseRecordedFixture.GROUP, AccountFixture.bob().userId(), AccountFixture.alice().userId(),
				Money.eur("10.00"), MutableClock.START);
		when(messages.claim(event.messageId())).thenReturn(true);

		// when
		new GroupLedgerListener(ledgers, messages).on(event);

		// then
		verify(ledgers).bookDebtWaiver(event);
	}

	@Test
	void anAlreadyProcessedMessageIsNotHandedToTheLedgerService() {
		// given
		var event = confirmedPayment();
		when(messages.claim(event.messageId())).thenReturn(false);

		// when
		new GroupLedgerListener(ledgers, messages).on(event);

		// then
		verifyNoInteractions(ledgers);
	}

	private static SettlementPaymentConfirmed confirmedPayment() {
		return new SettlementPaymentConfirmed(MessageId.random(), new SettlementPaymentId(UUID.randomUUID()),
				ExpenseRecordedFixture.GROUP, AccountFixture.bob().userId(), AccountFixture.alice().userId(),
				Money.eur("10.00"), MutableClock.START);
	}

}
