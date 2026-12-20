package de.hsh.favs.sharewise.notification.application;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import de.hsh.favs.sharewise.MutableClock;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.notification.persistence.NotificationProcessedMessages;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.MessageId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * The listener claims each message and hands a fresh one to the notification service; the
 * claim itself is proved in {@code ProcessedMessagesTest}.
 */
@ExtendWith(MockitoExtension.class)
class NotificationListenerTest {

	@Mock
	NotificationService notifications;

	@Mock
	NotificationProcessedMessages messages;

	MemberJoined event = new MemberJoined(MessageId.random(), new GroupId(UUID.randomUUID()),
			AccountFixture.bob().userId(), GroupRole.MEMBER, AccountFixture.alice().userId(), MutableClock.START);

	@Test
	void aClaimedMemberJoinedIsHandedToTheService() {
		// given
		when(messages.claim(event.messageId())).thenReturn(true);

		// when
		new NotificationListener(notifications, messages).on(event);

		// then
		verify(notifications).recordMemberJoined(event);
	}

	@Test
	void anAlreadyProcessedMessageIsNotHandedToTheService() {
		// given
		when(messages.claim(event.messageId())).thenReturn(false);

		// when
		new NotificationListener(notifications, messages).on(event);

		// then
		verifyNoInteractions(notifications);
	}

}
