package de.hsh.favs.sharewise;

import java.util.UUID;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;
import de.hsh.favs.sharewise.shared.UserId;

/**
 * Test data for callers. Defaults to Alice; {@link #bob()}, {@link #carol()},
 * {@link #david()} and {@link #eve()} have fixed ids in memory, which is enough for unit
 * and service tests. Integration tests call {@link #signUp(MockMvc, JsonMapper, String)}
 * (or {@link #signUp(String)}) to get a real Keycloak user with a real access token; the
 * modulith trusts the signed token's {@code sub} claim without querying accounts.
 */
public class AccountFixture {

	private UUID id = seededId(1);

	private String displayName = "Alice";

	private String username = "alice";

	private String email = "alice@example.com";

	private String token;

	public static AccountFixture alice() {
		return new AccountFixture();
	}

	public static AccountFixture bob() {
		return new AccountFixture().withId(seededId(2))
			.withDisplayName("Bob")
			.withUsername("bob")
			.withEmail("bob@example.com");
	}

	public static AccountFixture carol() {
		return new AccountFixture().withId(seededId(3))
			.withDisplayName("Carol")
			.withUsername("carol")
			.withEmail("carol@example.com");
	}

	public static AccountFixture david() {
		return new AccountFixture().withId(seededId(4))
			.withDisplayName("David")
			.withUsername("david")
			.withEmail("david@example.com");
	}

	/** The late joiner of the Mallorca example (R10). */
	public static AccountFixture eve() {
		return new AccountFixture().withId(seededId(5))
			.withDisplayName("Eve")
			.withUsername("eve")
			.withEmail("eve@example.com");
	}

	/** A well-formed id that belongs to no account. */
	public static UUID unknownId() {
		return seededId(255);
	}

	/**
	 * Creates a new user in the test Keycloak and returns it with id (the Keycloak
	 * subject), email, username and access token.
	 */
	public static AccountFixture signUp(String displayName) {
		KeycloakUsers.Login login = KeycloakUsers.create(displayName);
		return new AccountFixture().withId(UUID.fromString(login.subject()))
			.withDisplayName(displayName)
			.withUsername(login.username())
			.withEmail(login.email())
			.withToken(login.accessToken());
	}

	/**
	 * Compatibility overload for integration tests that previously called {@code GET /me}
	 * through {@code MockMvc}. Now only creates the Keycloak user.
	 */
	public static AccountFixture signUp(MockMvc mvc, JsonMapper json, String displayName) {
		return signUp(displayName);
	}

	public AccountFixture withId(UUID id) {
		this.id = id;
		return this;
	}

	public AccountFixture withDisplayName(String displayName) {
		this.displayName = displayName;
		return this;
	}

	public AccountFixture withUsername(String username) {
		this.username = username;
		return this;
	}

	public AccountFixture withEmail(String email) {
		this.email = email;
		return this;
	}

	public AccountFixture withToken(String token) {
		this.token = token;
		return this;
	}

	public UUID id() {
		return id;
	}

	public String idString() {
		return id.toString();
	}

	public UserId userId() {
		return new UserId(id);
	}

	public String displayName() {
		return displayName;
	}

	public String username() {
		return username;
	}

	public String email() {
		return email;
	}

	/**
	 * Value of the Authorization header; only for accounts created with {@code signUp}.
	 */
	public String bearer() {
		return "Bearer " + token;
	}

	private static UUID seededId(int n) {
		return UUID.fromString("aaaaaaaa-0000-0000-0000-%012d".formatted(n));
	}

}
