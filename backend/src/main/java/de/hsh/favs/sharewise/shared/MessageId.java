package de.hsh.favs.sharewise.shared;

import java.util.UUID;

/**
 * Identifies one message: made once when its event is made and kept when Spring Modulith
 * sends the event again, so a receiver can claim it and skip a second delivery (design
 * 2026-12-19).
 */
public record MessageId(UUID value) {

	/** A new message id, for an event that is being made. */
	public static MessageId random() {
		return new MessageId(UUID.randomUUID());
	}

}
