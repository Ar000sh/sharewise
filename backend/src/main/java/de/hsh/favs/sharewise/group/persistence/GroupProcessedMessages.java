package de.hsh.favs.sharewise.group.persistence;

import de.hsh.favs.sharewise.shared.ProcessedMessages;
import java.time.Clock;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The messages the group module has processed (table V208). */
@Component
public class GroupProcessedMessages extends ProcessedMessages {

	GroupProcessedMessages(JdbcTemplate jdbc, Clock clock) {
		super(jdbc, clock, "group_processed_messages");
	}

}
