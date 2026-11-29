package de.hsh.favs.sharewise.account.application;

import de.hsh.favs.sharewise.account.api.UserProfile;
import de.hsh.favs.sharewise.account.domain.Account;
import de.hsh.favs.sharewise.account.domain.DisplayName;
import de.hsh.favs.sharewise.account.domain.Username;
import de.hsh.favs.sharewise.account.persistence.AccountRepository;
import de.hsh.favs.sharewise.shared.DomainException;
import de.hsh.favs.sharewise.shared.Email;
import de.hsh.favs.sharewise.shared.ErrorCode;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Clock;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Use cases of the account aggregate: creating an account on the first request of a new
 * Keycloak subject (D4) and updating account profile fields owned by ShareWise.
 */
@Service
public class AccountService {

	private static final Logger log = LoggerFactory.getLogger(AccountService.class);

	private final AccountRepository accounts;

	private final Clock clock;

	private final TransactionTemplate writeTransaction;

	@Autowired
	AccountService(AccountRepository accounts, Clock clock, PlatformTransactionManager transactions) {
		this.accounts = accounts;
		this.clock = clock;
		this.writeTransaction = new TransactionTemplate(transactions);
	}

	AccountService(AccountRepository accounts, Clock clock) {
		this.accounts = accounts;
		this.clock = clock;
		this.writeTransaction = null;
	}

	/**
	 * The profile of the account the token's subject belongs to. Existing accounts are
	 * read in a read-only lookup without opening a write transaction on every request;
	 * only an unknown subject opens a write transaction to insert the account once (F1,
	 * C4). A known account is never updated from the token (D10, C2).
	 * @throws DomainException UNAUTHENTICATED for a subject that is not a UUID, a missing
	 * or malformed email (F9), an email that already belongs to another account (F3) or
	 * an account that is not active (C3, F11); nothing is saved then
	 */
	public UserProfile resolveOrCreate(IdentityClaims claims) {
		UUID id = parseSubject(claims.subject());
		Optional<Account> known = accounts.findById(id);
		if (known.isPresent()) {
			return requireActive(known.get());
		}
		return writeTransaction != null ? writeTransaction.execute(status -> provision(id, claims))
				: provision(id, claims);
	}

	private UserProfile provision(UUID id, IdentityClaims claims) {
		Account created = Account.registerFromIdentityProvider(new UserId(id), parseEmail(claims.email()),
				parseUsername(claims.preferredUsername()),
				DisplayName.derive(claims.name(), claims.preferredUsername(), claims.email()), clock.instant());
		if (accounts.insertIfAbsent(created)) {
			return toProfile(created);
		}
		// Lost the race against a concurrent first request (its row is committed and
		// visible now), or the email belongs to an account with another id.
		return accounts.findById(id).map(AccountService::requireActive).orElseThrow(() -> {
			log.warn("Refused first login of subject {}: its email or username belongs to another account", id);
			return unauthenticated();
		});
	}

	/**
	 * Changes the caller's display name. The new name is owned by ShareWise and will not
	 * be overwritten by future identity provider tokens (D10, C2).
	 * @throws DomainException ACCOUNT_NOT_FOUND when no account exists for {@code userId}
	 */
	@Transactional
	public UserProfile changeDisplayName(UserId userId, DisplayName displayName) {
		Account account = accounts.findById(userId.value())
			.orElseThrow(() -> new DomainException(ErrorCode.ACCOUNT_NOT_FOUND, "Account not found"));
		account.changeDisplayName(displayName);
		accounts.save(account);
		return toProfile(account);
	}

	static UserProfile toProfile(Account account) {
		return new UserProfile(account.userId(), account.displayName().value(), account.username().value(),
				account.isActive());
	}

	private static UserProfile requireActive(Account account) {
		if (!account.isActive()) {
			throw unauthenticated();
		}
		return toProfile(account);
	}

	private static UUID parseSubject(String subject) {
		if (subject == null) {
			throw unauthenticated();
		}
		try {
			return UUID.fromString(subject);
		}
		catch (IllegalArgumentException notAUuid) {
			throw unauthenticated();
		}
	}

	private static Email parseEmail(String email) {
		try {
			return new Email(email);
		}
		catch (DomainException malformed) {
			throw unauthenticated();
		}
	}

	private static Username parseUsername(String username) {
		try {
			return new Username(username);
		}
		catch (DomainException malformed) {
			// The realm only lets valid usernames register; anything else is refused
			// instead of repaired.
			throw unauthenticated();
		}
	}

	private static DomainException unauthenticated() {
		return new DomainException(ErrorCode.UNAUTHENTICATED, "Missing or invalid token");
	}

}
