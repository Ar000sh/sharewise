package de.hsh.favs.sharewise.settlement.persistence;

import de.hsh.favs.sharewise.settlement.api.MemberBalance;
import de.hsh.favs.sharewise.settlement.domain.GroupLedger;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.Money;
import de.hsh.favs.sharewise.shared.UserId;
import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface GroupLedgerRepository extends JpaRepository<GroupLedger, UUID> {

	/** Locked, so two events for the same group are applied one after the other. */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select l from GroupLedger l where l.groupId = :groupId")
	Optional<GroupLedger> findForUpdate(@Param("groupId") UUID groupId);

	/**
	 * Race-free "create on first event": two first events cannot both insert the same
	 * ledger.
	 */
	@Modifying
	@Query(value = "INSERT INTO settlement_ledgers (group_id) VALUES (:groupId) ON CONFLICT DO NOTHING",
			nativeQuery = true)
	void createIfAbsent(@Param("groupId") UUID groupId);

	/**
	 * Whether anything with this reference id (expense, payment or waiver) is already
	 * booked; asked after the lock is taken.
	 */
	@Query("select count(e) > 0 from LedgerEntry e where e.ledger.groupId = :groupId and e.referenceId = :referenceId")
	boolean isBooked(@Param("groupId") UUID groupId, @Param("referenceId") UUID referenceId);

	/**
	 * Whether an expense reversal for {@code expenseId} is already booked.
	 */
	@Query("""
			select count(e) > 0 from LedgerEntry e
			where e.ledger.groupId = :groupId and e.referenceId = :expenseId
			and e.type in (
				de.hsh.favs.sharewise.settlement.domain.LedgerEntryType.EXPENSE_REVERSAL_PAID,
				de.hsh.favs.sharewise.settlement.domain.LedgerEntryType.EXPENSE_REVERSAL_OWED)""")
	boolean isReversalBooked(@Param("groupId") UUID groupId, @Param("expenseId") UUID expenseId);

	/**
	 * The balance of every person that has entries, summed by the database instead of
	 * loading all entries.
	 */
	@Query("select e.userId as userId, sum(e.deltaAmount) as amount from LedgerEntry e "
			+ "where e.ledger.groupId = :groupId group by e.userId")
	List<UserTotal> totals(@Param("groupId") UUID groupId);

	/**
	 * The booked balance of every person that has entries, in EUR: {@link #totals} as
	 * {@link MemberBalance}s. The one place that turns the database sums into balances;
	 * the open debt, the plan and the {@code Balances} port all read through it.
	 */
	default List<MemberBalance> balances(GroupId group) {
		return totals(group.value()).stream()
			.map(total -> new MemberBalance(new UserId(total.getUserId()), Money.eur(total.getAmount())))
			.toList();
	}

	interface UserTotal {

		UUID getUserId();

		BigDecimal getAmount();

	}

}
