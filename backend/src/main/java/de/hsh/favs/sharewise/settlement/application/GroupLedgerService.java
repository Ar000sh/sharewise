package de.hsh.favs.sharewise.settlement.application;

import de.hsh.favs.sharewise.expense.api.ExpenseCorrected;
import de.hsh.favs.sharewise.expense.api.ExpenseRecorded;
import de.hsh.favs.sharewise.expense.api.ExpenseRemoved;
import de.hsh.favs.sharewise.settlement.api.DebtWaived;
import de.hsh.favs.sharewise.settlement.api.SettlementPaymentConfirmed;
import de.hsh.favs.sharewise.settlement.domain.GroupLedger;
import de.hsh.favs.sharewise.settlement.domain.LedgerEntry;
import de.hsh.favs.sharewise.settlement.persistence.GroupLedgerRepository;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import de.hsh.favs.sharewise.shared.events.AllBalancesSettled;
import de.hsh.favs.sharewise.shared.events.MemberBalanceStatusChanged;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Use cases of the ledger aggregate: book what the other contexts announce, and tell the
 * group whose balance became or stopped being zero after every booking, expenses included
 * (R11, D12).
 */
@Service
public class GroupLedgerService {

	private final GroupLedgerRepository ledgers;

	private final ApplicationEventPublisher events;

	private final Clock clock;

	private final EntityManager entityManager;

	@Autowired
	GroupLedgerService(GroupLedgerRepository ledgers, ApplicationEventPublisher events, Clock clock,
			EntityManager entityManager) {
		this.ledgers = ledgers;
		this.events = events;
		this.clock = clock;
		this.entityManager = entityManager;
	}

	GroupLedgerService(GroupLedgerRepository ledgers, ApplicationEventPublisher events, Clock clock) {
		this(ledgers, events, clock, null);
	}

	/**
	 * Books an expense in its group's ledger, creating the ledger on the first event.
	 * Applying the same event twice books it once: the event may be delivered more than
	 * once.
	 */
	@Transactional
	public void bookExpense(ExpenseRecorded expense) {
		book(expense.groupId(), () -> ledgers.isBooked(expense.groupId().value(), expense.expenseId().value()),
				(ledger, now) -> ledger.appendExpenseEntry(expense, now));
	}

	/**
	 * Reverses the original expense and books its replacement in one atomic ledger
	 * booking (R7, R14). Idempotent across redeliveries.
	 */
	@Transactional
	public void bookCorrection(ExpenseCorrected correction) {
		book(correction.groupId(),
				() -> ledgers.isReversalBooked(correction.groupId().value(), correction.oldExpenseId().value())
						&& ledgers.isBooked(correction.groupId().value(), correction.newExpenseId().value()),
				(ledger, now) -> ledger.appendCorrectionReversal(correction.oldExpenseId().value(),
						correction.oldPaidBy(), correction.oldTotalAmount(), correction.oldShares(),
						correction.newExpenseId().value(), correction.newPaidBy(), correction.newTotalAmount(),
						correction.newShares(), now));
	}

	/**
	 * Reverses a soft-deleted expense in its group's ledger (R8, R14). Idempotent.
	 */
	@Transactional
	public void bookRemoval(ExpenseRemoved removal) {
		book(removal.groupId(), () -> ledgers.isReversalBooked(removal.groupId().value(), removal.expenseId().value()),
				(ledger, now) -> ledger.appendRemovalReversal(removal, now));
	}

	/**
	 * Books a confirmed settlement payment in its group's ledger (R14, R16, design D8),
	 * creating the ledger if needed. Idempotent: the entries reference the payment id, so
	 * a second delivery finds them and books nothing.
	 */
	@Transactional
	public void bookSettlementPayment(SettlementPaymentConfirmed payment) {
		book(payment.groupId(), () -> ledgers.isBooked(payment.groupId().value(), payment.paymentId().value()),
				(ledger, now) -> ledger.appendSettlementPayment(payment, now));
	}

	/**
	 * Books a waived debt in its group's ledger (R14, R17, design D8); idempotent like
	 * {@link #bookSettlementPayment}.
	 */
	@Transactional
	public void bookDebtWaiver(DebtWaived waiver) {
		book(waiver.groupId(), () -> ledgers.isBooked(waiver.groupId().value(), waiver.paymentId().value()),
				(ledger, now) -> ledger.appendDebtWaiver(waiver, now));
	}

	/**
	 * Lock, check, append, persist; then compare every person's net balance before and
	 * after and publish the zero-state flips. New entries are persisted directly via
	 * {@link EntityManager} when available so Hibernate never loads the full ledger
	 * history just to append rows. A redelivery books nothing and so publishes nothing.
	 */
	private void book(GroupId groupId, java.util.function.BooleanSupplier alreadyBooked,
			BiFunction<GroupLedger, Instant, List<LedgerEntry>> append) {
		var group = groupId.value();
		ledgers.createIfAbsent(group);
		GroupLedger ledger = ledgers.findForUpdate(group).orElseThrow();
		if (alreadyBooked.getAsBoolean()) {
			return;
		}
		Map<UUID, BigDecimal> balancesBefore = netBalancesByPerson(group);
		Instant now = clock.instant();
		List<LedgerEntry> created = append.apply(ledger, now);
		if (entityManager != null) {
			created.forEach(entityManager::persist);
			entityManager.flush();
		}
		else {
			ledgers.save(ledger);
			ledgers.flush();
		}
		publishZeroStateFlips(groupId, balancesBefore, netBalancesByPerson(group), now);
	}

	/**
	 * One {@link MemberBalanceStatusChanged} per person whose zero-state flipped (a
	 * person without entries counts as zero), and {@link AllBalancesSettled} when
	 * everybody is zero now and somebody was not before. Sorted by user id, so the order
	 * is stable.
	 */
	private void publishZeroStateFlips(GroupId groupId, Map<UUID, BigDecimal> balancesBefore,
			Map<UUID, BigDecimal> balancesAfter, Instant now) {
		var people = new TreeSet<UUID>(balancesBefore.keySet());
		people.addAll(balancesAfter.keySet());
		for (UUID person : people) {
			boolean wasZero = isZero(balancesBefore.get(person));
			boolean isZeroNow = isZero(balancesAfter.get(person));
			if (wasZero != isZeroNow) {
				events.publishEvent(new MemberBalanceStatusChanged(groupId, new UserId(person), isZeroNow, now));
			}
		}
		boolean everybodyZeroNow = balancesAfter.values().stream().allMatch(GroupLedgerService::isZero);
		boolean somebodyWasNot = !balancesBefore.values().stream().allMatch(GroupLedgerService::isZero);
		if (everybodyZeroNow && somebodyWasNot) {
			events.publishEvent(new AllBalancesSettled(groupId, now));
		}
	}

	private Map<UUID, BigDecimal> netBalancesByPerson(UUID group) {
		return ledgers.balances(new GroupId(group))
			.stream()
			.collect(Collectors.toMap(balance -> balance.userId().value(), balance -> balance.netBalance().amount(),
					BigDecimal::add, HashMap::new));
	}

	private static boolean isZero(BigDecimal amount) {
		return amount == null || amount.signum() == 0;
	}

}
