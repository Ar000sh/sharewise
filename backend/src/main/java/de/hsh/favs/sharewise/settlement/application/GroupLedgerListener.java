package de.hsh.favs.sharewise.settlement.application;

import de.hsh.favs.sharewise.expense.api.ExpenseCorrected;
import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.persistence.SettlementProcessedMessages;
import org.springframework.modulith.events.ApplicationModuleListener;
import org.springframework.stereotype.Component;

/**
 * The events that change the ledger, each handed to the ledger service: an expense, its
 * correction and its removal of the expense context, and a confirmed settlement payment
 * and a waived debt of this context (R14, R16, R17, design D7). Every method is
 * asynchronous, runs after the commit in its own transaction and has its own entry in the
 * event publication registry. It first claims the message in that transaction and skips
 * one processed before (design 2026-12-19); the ledger's booked-once check stays behind
 * it as the rule that a fact is booked once (R14).
 */
@Component
class GroupLedgerListener {

	private final GroupLedgerService ledgers;

	private final SettlementProcessedMessages messages;

	GroupLedgerListener(GroupLedgerService ledgers, SettlementProcessedMessages messages) {
		this.ledgers = ledgers;
		this.messages = messages;
	}

	@ApplicationModuleListener
	void on(ExpenseRecorded event) {
		if (messages.claim(event.messageId())) {
			ledgers.bookExpense(event);
		}
	}

	@ApplicationModuleListener
	void on(ExpenseCorrected event) {
		if (messages.claim(event.messageId())) {
			ledgers.bookCorrection(event);
		}
	}

	@ApplicationModuleListener
	void on(ExpenseRemoved event) {
		if (messages.claim(event.messageId())) {
			ledgers.bookRemoval(event);
		}
	}

	@ApplicationModuleListener
	void on(SettlementPaymentConfirmed event) {
		if (messages.claim(event.messageId())) {
			ledgers.bookSettlementPayment(event);
		}
	}

	@ApplicationModuleListener
	void on(DebtWaived event) {
		if (messages.claim(event.messageId())) {
			ledgers.bookDebtWaiver(event);
		}
	}

}
