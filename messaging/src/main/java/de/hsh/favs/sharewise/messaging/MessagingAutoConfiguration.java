package de.hsh.favs.sharewise.messaging;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Wires the library into a Spring Boot service that has it on its class path: nothing to
 * declare in the service but {@code sharewise.messaging.service} (and the event types it
 * consumes).
 */
@AutoConfiguration
@EnableConfigurationProperties(MessagingProperties.class)
public class MessagingAutoConfiguration {

	@Bean
	Outbox outbox(JdbcTemplate jdbc, JsonMapper json) {
		return new Outbox(jdbc, json);
	}

	@Bean
	ProcessedMessages processedMessages(JdbcTemplate jdbc) {
		return new ProcessedMessages(jdbc);
	}

}
