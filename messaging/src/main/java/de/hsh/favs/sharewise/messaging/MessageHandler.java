package de.hsh.favs.sharewise.messaging;

/**
 * Does a service's work for one message type. A service registers its handlers as Spring
 * beans; the receiver calls the one whose {@link #type()} and {@link #version()} match
 * the message, inside the transaction that also holds the claim, so the work commits once
 * or not at all. Two handlers for one type and version fail the start of the service.
 */
public interface MessageHandler {

	/** The message type this handler does the work for, e.g. {@code expense.recorded}. */
	String type();

	/**
	 * The version of the body's shape this handler reads. A breaking change of a message
	 * is a new version; while the sender sends both, a service can have one handler per
	 * version. A message of a version no handler reads goes to the dead-letter queue.
	 */
	default int version() {
		return 1;
	}

	/**
	 * Does the work. Throwing rolls the work and the claim back; the message is retried
	 * and, after the last retry, goes to the dead-letter queue.
	 */
	void handle(IncomingMessage message);

}
