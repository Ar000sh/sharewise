package de.hsh.favs.sharewise.messaging;

import org.springframework.amqp.core.Declarables;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.PropertySource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * Wires the library into a Spring Boot service that has it on its class path: nothing to
 * declare in the service but {@code sharewise.messaging.service} (and the event types it
 * consumes).
 * <p>
 * {@code messaging-defaults.properties} switches on publisher confirms, which the relay
 * needs; it has the lowest precedence, so a service can still see and override it.
 */
@AutoConfiguration
@EnableConfigurationProperties(MessagingProperties.class)
@PropertySource("classpath:messaging-defaults.properties")
public class MessagingAutoConfiguration {

	@Bean
	Outbox outbox(JdbcTemplate jdbc, JsonMapper json) {
		return new Outbox(jdbc, json);
	}

	@Bean
	ProcessedMessages processedMessages(JdbcTemplate jdbc) {
		return new ProcessedMessages(jdbc);
	}

	@Bean
	Declarables sharewiseTopology(MessagingProperties properties) {
		return Topology.declarables(properties);
	}

	@Bean
	OutboxRelay outboxRelay(JdbcTemplate jdbc, TransactionTemplate tx, RabbitTemplate rabbit) {
		return new OutboxRelay(jdbc, tx, rabbit);
	}

	/**
	 * Runs the relay every {@code relay-interval}, unless {@code relay-enabled} is false.
	 */
	@Configuration(proxyBeanMethods = false)
	@EnableScheduling
	@ConditionalOnProperty(name = "sharewise.messaging.relay-enabled", matchIfMissing = true)
	static class RelaySchedule {

		private final OutboxRelay relay;

		RelaySchedule(OutboxRelay relay) {
			this.relay = relay;
		}

		@Scheduled(fixedDelayString = "${sharewise.messaging.relay-interval:1s}")
		void relay() {
			relay.relayOnce();
		}

	}

}
