package de.hsh.favs.sharewise.settlement.application;

import de.hsh.favs.sharewise.group.api.GroupDirectory;
import de.hsh.favs.sharewise.messaging.Outbox;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentId;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentRejected;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.MoneyBody;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * Sends the events of this context to the services, with the bodies of messages.md
 * (docs/specs/2026-12-20-microservices-tooling). A plain {@link EventListener}: it runs
 * inside the transaction of the change, so the change and its message are saved together
 * or not at all. It claims no message id: the ledger listens to two of these events too
 * and needs the claim for its booking.
 */
@Component
class SettlementOutboxListener {

	private final Outbox outbox;

	private final GroupDirectory groups;

	SettlementOutboxListener(Outbox outbox, GroupDirectory groups) {
		this.outbox = outbox;
		this.groups = groups;
	}

	@EventListener
	void on(SettlementPaymentConfirmed event) {
		outbox.event("settlement.payment-confirmed", 1,
				body(event.paymentId(), event.groupId(), event.fromDebtor(), event.toCreditor(), event.amount()));
	}

	@EventListener
	void on(SettlementPaymentRejected event) {
		outbox.event("settlement.payment-rejected", 1,
				body(event.paymentId(), event.groupId(), event.fromDebtor(), event.toCreditor(), event.amount()));
	}

	@EventListener
	void on(DebtWaived event) {
		outbox.event("settlement.debt-waived", 1,
				body(event.paymentId(), event.groupId(), event.fromDebtor(), event.toCreditor(), event.amount()));
	}

	private PaymentBody body(SettlementPaymentId payment, GroupId group, UserId debtor, UserId creditor, Money amount) {
		return new PaymentBody(payment.value(), group.value(), groups.requireName(group), debtor.value(),
				creditor.value(), MoneyBody.of(amount));
	}

	private record PaymentBody(UUID paymentId, UUID groupId, String groupName, UUID fromDebtor, UUID toCreditor,
			MoneyBody amount) {
	}

}
