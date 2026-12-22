package de.hsh.favs.sharewise.shared;

import de.hsh.favs.sharewise.messaging.IncomingMessage;
import de.hsh.favs.sharewise.messaging.MessageHandler;
import java.time.Instant;
import org.springframework.context.ApplicationEventPublisher;

/**
 * Hands a message from a service moved out of the modulith to the modules still in it, as
 * the Spring event it was (tooling design, section 3). The messaging library claims the
 * message id once for the whole modulith and runs {@link #handle} in that claim's
 * transaction; the event published there is saved by Spring Modulith's registry in the
 * same transaction, and every module's listener then claims it in its own
 * {@code ProcessedMessages} as today. So one message can reach several modules
 * ({@code expense.recorded} for settlement and another module) and each does its work
 * once.
 * <p>
 * A move adds one subclass per message type the modulith receives, in the moved module's
 * shell (its {@code api} with the event records, and {@code application} with these
 * handlers; conventions 01, section 5), and the type under
 * {@code sharewise.messaging.consumes} (docs/moving/README.md, step 7). One handler per
 * type, also when several modules listen to it.
 *
 * @param <P> the record the body of the message is read into
 */
public abstract class ModuleEventHandler<P> implements MessageHandler {

	private final String type;

	private final Class<P> payloadType;

	private final ApplicationEventPublisher events;

	protected ModuleEventHandler(String type, Class<P> payloadType, ApplicationEventPublisher events) {
		this.type = type;
		this.payloadType = payloadType;
		this.events = events;
	}

	@Override
	public String type() {
		return type;
	}

	@Override
	public void handle(IncomingMessage message) {
		events.publishEvent(
				toEvent(message.payload(payloadType), new MessageId(message.messageId()), message.occurredAt()));
	}

	/**
	 * The module event the message stands for, with the message's id as its
	 * {@link MessageId}, so the module listeners' claims see the same id the sender made,
	 * and the time from its header {@code occurred-at} as the event's {@code occurredAt}
	 * (messages carry both as headers, not in the body: messages.md).
	 */
	protected abstract Object toEvent(P payload, MessageId messageId, Instant occurredAt);

}
