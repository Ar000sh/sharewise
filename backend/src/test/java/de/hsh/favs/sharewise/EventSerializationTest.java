package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;

import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.MessageId;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.modulith.events.core.EventSerializer;

/**
 * Spring Modulith stores an event as JSON in event_publication and restores it when it
 * sends the event again; the restored event must carry the same message id, or the claim
 * could not recognise the second delivery (design 2026-12-19).
 */
@ModuleIntegrationTest
class EventSerializationTest {

	@Autowired
	EventSerializer serializer;

	@Test
	void aRestoredEventCarriesTheSameMessageId() {
		// given
		var event = new MemberJoined(MessageId.random(), new GroupId(UUID.randomUUID()), new UserId(UUID.randomUUID()),
				GroupRole.MEMBER, new UserId(UUID.randomUUID()), MutableClock.START);

		// when
		Object stored = serializer.serialize(event);
		MemberJoined restored = serializer.deserialize(stored, MemberJoined.class);

		// then
		assertThat(restored).isEqualTo(event);
	}

}
