package de.hsh.favs.sharewise.settlement.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.OutboxMessages;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import de.hsh.favs.sharewise.settlement.web.SettlementRequests;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What settlement sends to the services for each answer of the creditor: exactly the
 * bodies of messages.md (docs/specs/2026-12-20-microservices-tooling). Two of the events
 * have a second listener, the ledger, which claims the message id: sending must not take
 * that claim away, or the payment would be sent but never booked.
 */
@ModuleIntegrationTest
class SettlementOutboxListenerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	GroupLedgerService ledgers;

	OutboxMessages outbox;

	SettlementRequests settlement;

	AccountFixture alice;

	AccountFixture bob;

	UUID group;

	@BeforeEach
	void bobOwesAlice() throws Exception {
		outbox = new OutboxMessages(jdbc, json);
		settlement = new SettlementRequests(mvc, json);
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		group = new GroupRequests(mvc, json).groupWith(alice, "Mallorca 2027", bob);
		SettlementRequests.bookDebt(ledgers, group, alice, bob, "50.00");
	}

	@Test
	void aConfirmedPaymentIsBookedAndSent() throws Exception {
		// given
		UUID payment = settlement.recordedPayment(group, bob, alice, "50.00");

		// when
		settlement.confirm(payment, alice).andExpect(status().isOk());

		// then
		isSent("settlement.payment-confirmed", payment, "50.00");
		isBooked(payment);
	}

	@Test
	void aRejectedPaymentIsSent() throws Exception {
		// given
		UUID payment = settlement.recordedPayment(group, bob, alice, "50.00");

		// when
		settlement.reject(payment, alice, "Money has not arrived").andExpect(status().isOk());

		// then
		isSent("settlement.payment-rejected", payment, "50.00");
	}

	@Test
	void aWaivedDebtIsBookedAndSent() throws Exception {
		// when
		UUID payment = settlement
			.idOf(settlement.waive(group, alice, bob, "20.00", "a gift").andExpect(status().is2xxSuccessful()));

		// then
		isSent("settlement.debt-waived", payment, "20.00");
		isBooked(payment);
	}

	private void isSent(String type, UUID payment, String amount) {
		JsonNode body = outbox.only(type, group, "paymentId", "groupId", "groupName", "fromDebtor", "toCreditor",
				"amount");
		assertThat(body.get("paymentId").asString()).isEqualTo(payment.toString());
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("fromDebtor").asString()).isEqualTo(bob.idString());
		assertThat(body.get("toCreditor").asString()).isEqualTo(alice.idString());
		assertThat(body.get("amount")).isEqualTo(json.readTree("{\"amount\":\"" + amount + "\",\"currency\":\"EUR\"}"));
	}

	private void isBooked(UUID payment) {
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(jdbc.queryForObject(
					"SELECT count(*) FROM settlement_ledger_entries WHERE reference_id = ?", Integer.class, payment))
				.isEqualTo(2));
	}

}
