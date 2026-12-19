package de.hsh.favs.sharewise.group.application;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import de.hsh.favs.sharewise.MutableClock;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.group.persistence.GroupProcessedMessages;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.MessageId;
import de.hsh.favs.sharewise.shared.events.MemberBalanceStatusChanged;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * The listener claims each message and hands a fresh balance status to the group service;
 * the claim itself is proved in {@code ProcessedMessagesTest}.
 */
@ExtendWith(MockitoExtension.class)
class BalanceStatusListenerTest {

	@Mock
	GroupService groups;

	@Mock
	GroupProcessedMessages messages;

	MemberBalanceStatusChanged event = new MemberBalanceStatusChanged(MessageId.random(),
			new GroupId(UUID.randomUUID()), AccountFixture.bob().userId(), false, MutableClock.START);

	@Test
	void aBalanceStatusChangeIsHandedToTheGroupService() {
		// given
		when(messages.claim(event.messageId())).thenReturn(true);

		// when
		new BalanceStatusListener(groups, messages).on(event);

		// then
		verify(groups).updateBalanceStatus(event.groupId(), event.userId(), false, MutableClock.START);
	}

	@Test
	void anAlreadyProcessedMessageIsNotHandedToTheGroupService() {
		// given
		when(messages.claim(event.messageId())).thenReturn(false);

		// when
		new BalanceStatusListener(groups, messages).on(event);

		// then
		verifyNoInteractions(groups);
	}

}
