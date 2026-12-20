package de.hsh.favs.sharewise.template.application;

import de.hsh.favs.sharewise.messaging.IncomingMessage;
import de.hsh.favs.sharewise.messaging.MessageHandler;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.stereotype.Component;

/**
 * Example, delete when a module moves in: how a service receives. The library has already
 * claimed the message id when {@link #handle} runs, in the same transaction, so a
 * redelivered ping is not counted twice.
 */
@Component
public class PingHandler implements MessageHandler {

	private final AtomicInteger count = new AtomicInteger();

	@Override
	public String type() {
		return "template.pinged";
	}

	@Override
	public void handle(IncomingMessage message) {
		count.incrementAndGet();
	}

	/** How many pings were handled since the start. */
	public int count() {
		return count.get();
	}

}
