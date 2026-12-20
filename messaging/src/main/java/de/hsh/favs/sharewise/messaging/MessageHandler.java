package de.hsh.favs.sharewise.messaging;

/**
 * Does a service's work for one message type. A service registers its handlers as Spring
 * beans; the receiver calls the one whose {@link #type()} matches the message, inside the
 * transaction that also holds the claim, so the work commits once or not at all. Two
 * handlers for one type fail the start of the service.
 */
public interface MessageHandler {

	/** The message type this handler does the work for, e.g. {@code expense.recorded}. */
	String type();

	/**
	 * Does the work. Throwing rolls the work and the claim back; the message is retried
	 * and, after the last retry, goes to the dead-letter queue.
	 */
	void handle(IncomingMessage message);

}
