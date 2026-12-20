package de.hsh.favs.sharewise.messaging;

/**
 * The headers every ShareWise message carries next to its JSON body. Type and version
 * tell a receiver how to read the body; never a Java class name, so sender and receiver
 * share no code (architecture design, section 6).
 */
public final class MessageHeaders {

	/** The message's id, made once with the message; the receiver claims it. */
	public static final String MESSAGE_ID = "message-id";

	/** What happened or what is asked, e.g. {@code expense.recorded}. */
	public static final String MESSAGE_TYPE = "message-type";

	/** The version of the body's shape, an integer starting at 1. */
	public static final String MESSAGE_VERSION = "message-version";

	/** When the sender added the message to its outbox (ISO-8601). */
	public static final String OCCURRED_AT = "occurred-at";

	/** The expense, payment or saga a command or reply belongs to. */
	public static final String CORRELATION_ID = "correlation-id";

	private MessageHeaders() {
	}

}
