package de.hsh.favs.sharewise.group;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import de.hsh.favs.sharewise.AccountFixture;
import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.group.domain.Membership;
import de.hsh.favs.sharewise.group.persistence.GroupRepository;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code Membership.hasZeroBalance} follows the settlement service's ledger (R11, D12):
 * the service sends the transitional {@code settlement.member-balance-status-changed}
 * (design 2026-12-27-move-settlement, D1), the settlement shell hands it to the group as
 * {@code MemberBalanceStatusChanged}, and the group reacts asynchronously, so every
 * assertion waits. The messages go through the real broker; the flag is read through the
 * repository because no public API exposes it.
 */
@ModuleIntegrationTest
class GroupBalanceStatusTest {

	private static final Instant TEN = Instant.parse("2027-06-01T10:00:00Z");

	@Autowired
	GroupRepository groups;

	@Autowired
	PlatformTransactionManager transactions;

	@Autowired
	RabbitTemplate rabbit;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	AccountFixture alice;

	AccountFixture bob;

	UUID trip;

	@BeforeEach
	void setUp() throws Exception {
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		trip = new GroupRequests(mvc, json).groupWith(alice, "Trip " + UUID.randomUUID(), bob);
	}

	@Test
	void aBalanceThatIsNoLongerZeroClearsTheFlag() {
		// when settlement says Bob's balance is not zero any more
		deliver(bob, false, TEN);

		// then
		assertThat(hasZeroBalance(bob)).isFalse();
		assertThat(hasZeroBalance(alice)).isTrue();
	}

	@Test
	void aBalanceBackAtZeroSetsTheFlagAgain() {
		// given
		deliver(bob, false, TEN);

		// when Bob's payment is confirmed a minute later
		deliver(bob, true, TEN.plusSeconds(60));

		// then
		assertThat(hasZeroBalance(bob)).isTrue();
	}

	@Test
	void anOlderMessageArrivingLateDoesNotUndoANewerOne() {
		// given Bob is back at zero at 10:01
		deliver(bob, true, TEN.plusSeconds(60));

		// when the message from 10:00 arrives afterwards
		deliver(bob, false, TEN);

		// then the newer state stays
		assertThat(hasZeroBalance(bob)).isTrue();
	}

	/**
	 * Sends the message as the settlement service does and waits until it is processed.
	 */
	private void deliver(AccountFixture user, boolean hasZeroBalance, Instant occurredAt) {
		UUID id = UUID.randomUUID();
		String body = """
				{"groupId":"%s","userId":"%s","hasZeroBalance":%s}""".formatted(trip, user.idString(), hasZeroBalance);
		rabbit.send("sharewise.events", "settlement.member-balance-status-changed",
				MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
					.setContentType(MessageProperties.CONTENT_TYPE_JSON)
					.setHeader("message-id", id.toString())
					.setHeader("message-type", "settlement.member-balance-status-changed")
					.setHeader("message-version", 1)
					.setHeader("occurred-at", occurredAt.toString())
					.build());
		// the group's listener runs after the library's claim, so wait for its own claim
		await().atMost(Duration.ofSeconds(15))
			.untilAsserted(() -> assertThat(jdbc.queryForObject(
					"SELECT count(*) FROM group_processed_messages WHERE message_id = ?", Integer.class, id))
				.isEqualTo(1));
	}

	private boolean hasZeroBalance(AccountFixture user) {
		return new TransactionTemplate(transactions).execute(status -> groups.findById(trip)
			.orElseThrow()
			.memberships()
			.stream()
			.filter(m -> m.userId().equals(user.userId()))
			.findFirst()
			.map(Membership::hasZeroBalance)
			.orElseThrow());
	}

}
