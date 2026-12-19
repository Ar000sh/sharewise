package de.hsh.favs.sharewise.notification.persistence;

import de.hsh.favs.sharewise.notification.domain.Notification;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Stores the inbox entries and answers the queries of one recipient's inbox.
 */
public interface NotificationRepository extends JpaRepository<Notification, UUID> {

	/** The recipient's entries, newest first; only the unread ones when asked. */
	@Query("""
			select n from Notification n
			where n.recipientId = :recipient and (:unreadOnly = false or n.readAt is null)
			order by n.occurredAt desc, n.id desc""")
	List<Notification> findInbox(@Param("recipient") UUID recipient, @Param("unreadOnly") boolean unreadOnly,
			Pageable page);

	long countByRecipientIdAndReadAtIsNull(UUID recipientId);

	/** An entry, but only when it belongs to the recipient. */
	Optional<Notification> findByIdAndRecipientId(UUID id, UUID recipientId);

	@Modifying(clearAutomatically = true)
	@Query("update Notification n set n.readAt = :now where n.recipientId = :recipient and n.readAt is null")
	int markAllRead(@Param("recipient") UUID recipient, @Param("now") Instant now);

}
