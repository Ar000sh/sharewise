package de.hsh.favs.sharewise.notification.persistence;

import de.hsh.favs.sharewise.shared.ProcessedMessages;
import java.time.Clock;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The messages the notification module has processed (table V503). */
@Component
public class NotificationProcessedMessages extends ProcessedMessages {

	NotificationProcessedMessages(JdbcTemplate jdbc, Clock clock) {
		super(jdbc, clock, "notification_processed_messages");
	}

}
