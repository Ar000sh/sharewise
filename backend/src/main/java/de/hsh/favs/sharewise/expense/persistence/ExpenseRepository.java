package de.hsh.favs.sharewise.expense.persistence;

import de.hsh.favs.sharewise.expense.domain.Expense;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** The only repository of the module, because Expense is the aggregate root. */
public interface ExpenseRepository extends JpaRepository<Expense, UUID> {

	/** Newest first: by date, then creation time, fetching shares in one query. */
	@EntityGraph(attributePaths = "shares")
	List<Expense> findByGroupIdOrderByDateDescCreatedAtDesc(UUID groupId);

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select e from Expense e where e.id = :id and e.groupId = :groupId")
	Optional<Expense> findByIdAndGroupIdForUpdate(@Param("id") UUID id, @Param("groupId") UUID groupId);

}
