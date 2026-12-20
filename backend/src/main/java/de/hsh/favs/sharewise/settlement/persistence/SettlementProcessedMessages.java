package de.hsh.favs.sharewise.settlement.persistence;

import de.hsh.favs.sharewise.shared.ProcessedMessages;
import java.time.Clock;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The messages the settlement module has processed (table V404). */
@Component
public class SettlementProcessedMessages extends ProcessedMessages {

	SettlementProcessedMessages(JdbcTemplate jdbc, Clock clock) {
		super(jdbc, clock, "settlement_processed_messages");
	}

}
