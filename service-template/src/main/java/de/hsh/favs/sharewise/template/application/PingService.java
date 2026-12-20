package de.hsh.favs.sharewise.template.application;

import de.hsh.favs.sharewise.messaging.Outbox;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Example, delete when a module moves in: how a service sends. The message is added to
 * the outbox inside the service's transaction; a real service writes its data in the same
 * transaction.
 */
@Service
public class PingService {

	private final Outbox outbox;

	PingService(Outbox outbox) {
		this.outbox = outbox;
	}

	/** Sends one {@code template.pinged} event; returns its message id. */
	@Transactional
	public UUID ping() {
		return outbox.event("template.pinged", 1, Map.of("at", Instant.now().toString()));
	}

}
