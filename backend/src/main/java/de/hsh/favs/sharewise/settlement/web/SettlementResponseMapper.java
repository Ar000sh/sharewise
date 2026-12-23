package de.hsh.favs.sharewise.settlement.web;

import de.hsh.favs.sharewise.settlement.application.SettlementPlanService.PlanEntry;
import de.hsh.favs.sharewise.settlement.domain.SettlementPayment;
import java.util.Collection;
import java.util.List;
import org.springframework.stereotype.Component;

/**
 * Turns settlement payments and plan entries into responses. Display names are resolved
 * by the client through {@code sharewise-account}.
 */
@Component
class SettlementResponseMapper {

	SettlementPaymentResponse toResponse(SettlementPayment payment) {
		return toResponses(List.of(payment)).get(0);
	}

	List<SettlementPaymentResponse> toResponses(Collection<SettlementPayment> payments) {
		return payments.stream()
			.map(payment -> new SettlementPaymentResponse(payment.paymentId().value(), payment.groupId().value(),
					payment.fromDebtor().value(), payment.toCreditor().value(),
					payment.amount().amount().toPlainString(), payment.status(), payment.note(), payment.createdAt(),
					payment.resolvedAt()))
			.toList();
	}

	List<SettlementPlanEntryResponse> toPlanResponses(List<PlanEntry> entries) {
		return entries.stream()
			.map(entry -> new SettlementPlanEntryResponse(entry.fromDebtor().value(), entry.toCreditor().value(),
					entry.amount().amount().toPlainString(), entry.pendingAmount().amount().toPlainString(),
					entry.payableAmount().amount().toPlainString()))
			.toList();
	}

}
