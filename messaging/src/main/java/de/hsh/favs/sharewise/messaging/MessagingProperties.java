package de.hsh.favs.sharewise.messaging;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * The settings of a service that uses the library ({@code sharewise.messaging.*}).
 *
 * @param service the service's name; names its queues ({@code <service>.events},
 * {@code <service>.commands}) and is the routing key of commands sent to it
 * @param consumes the event types the service receives, e.g. {@code expense.recorded}
 * @param relayInterval how often the relay sends the outbox
 * @param relayEnabled false switches the scheduled relay off (tests call it themselves)
 * @param receiverEnabled false switches the receiver off (a service that only sends, or a
 * test that reads the queues itself)
 * @param retryPauses the pauses before each retry of a failing handler; after the last
 * one the message goes to the dead-letter queue
 */
@ConfigurationProperties("sharewise.messaging")
public record MessagingProperties(String service, @DefaultValue List<String> consumes,
		@DefaultValue("1s") Duration relayInterval, @DefaultValue("true") boolean relayEnabled,
		@DefaultValue("true") boolean receiverEnabled, @DefaultValue( {
				"1s", "5s", "30s" }) List<Duration> retryPauses){

	/**
	 * Fails the start of the service when {@code sharewise.messaging.service} is missing.
	 */
	public MessagingProperties {
		if (service == null || service.isBlank()) {
			throw new IllegalStateException("sharewise.messaging.service must name the service");
		}
	}

}
