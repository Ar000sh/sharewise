package de.hsh.favs.sharewise.settlement.application;

import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.MessageId;
import de.hsh.favs.sharewise.shared.ModuleEventHandler;
import de.hsh.favs.sharewise.shared.UserId;
import de.hsh.favs.sharewise.shared.events.MemberBalanceStatusChanged;
import java.time.Instant;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

/**
 * Hands the settlement service's {@code settlement.member-balance-status-changed} to the
 * group as the {@link MemberBalanceStatusChanged} it listens to (R11, D12). Transitional
 * (messages.md, 27.12): deleted when group moves and the leave rule is asked of the
 * ledger instead.
 */
@Component
class MemberBalanceStatusChangedHandler extends ModuleEventHandler<MemberBalanceStatusChangedHandler.Body> {

	MemberBalanceStatusChangedHandler(ApplicationEventPublisher events) {
		super("settlement.member-balance-status-changed", Body.class, events);
	}

	@Override
	protected Object toEvent(Body payload, MessageId messageId, Instant occurredAt) {
		return new MemberBalanceStatusChanged(messageId, new GroupId(payload.groupId()), new UserId(payload.userId()),
				payload.hasZeroBalance(), occurredAt);
	}

	/** The body of the message (messages.md). */
	record Body(UUID groupId, UUID userId, boolean hasZeroBalance) {
	}

}
