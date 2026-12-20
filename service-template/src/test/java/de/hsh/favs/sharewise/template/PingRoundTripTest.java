package de.hsh.favs.sharewise.template;

import static org.awaitility.Awaitility.await;

import de.hsh.favs.sharewise.template.application.PingHandler;
import de.hsh.favs.sharewise.template.application.PingService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

/**
 * The proof that a service built from the template can use the messaging library: a
 * message added to the outbox goes through the relay and RabbitMQ and comes back to the
 * service's own handler. Delete it together with the ping example.
 */
@SpringBootTest
@Import(Containers.class)
class PingRoundTripTest {

	@Autowired
	PingService pings;

	@Autowired
	PingHandler handler;

	@Test
	void aPingSentThroughTheOutboxReachesItsHandler() {
		// when
		pings.ping();

		// then
		await().until(() -> handler.count() == 1);
	}

}
