package de.hsh.favs.sharewise.expense.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.OutboxMessages;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.expense.web.ExpenseRequests;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What expense sends to the services for each change: exactly the bodies of messages.md
 * (docs/specs/2026-12-20-microservices-tooling).
 */
@ModuleIntegrationTest
class ExpenseOutboxListenerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	OutboxMessages outbox;

	AccountFixture alice;

	AccountFixture bob;

	UUID group;

	ExpenseRequests dinner;

	@BeforeEach
	void setUp() throws Exception {
		outbox = new OutboxMessages(jdbc, json);
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		group = new GroupRequests(mvc, json).groupWith(alice, "Mallorca 2027", bob);
		dinner = new ExpenseRequests(mvc, json).inGroup(group)
			.withTitle("Dinner")
			.withTotalAmount("40.00")
			.paidBy(bob)
			.splitBetween(alice, bob);
	}

	@Test
	void aRecordedExpenseIsSentWithAmountsAsStrings() throws Exception {
		// when
		UUID expense = dinner.recorded(alice);

		// then
		JsonNode body = outbox.only("expense.recorded", group, "expenseId", "groupId", "groupName", "paidBy",
				"recordedBy", "totalAmount", "shares");
		assertThat(body.get("expenseId").asString()).isEqualTo(expense.toString());
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("paidBy").asString()).isEqualTo(bob.idString());
		assertThat(body.get("recordedBy").asString()).isEqualTo(alice.idString());
		assertThat(body.get("totalAmount")).isEqualTo(json.readTree("{\"amount\":\"40.00\",\"currency\":\"EUR\"}"));
		assertThat(body.get("shares").valueStream()).containsExactlyInAnyOrder(share(alice, "20.00"),
				share(bob, "20.00"));
	}

	@Test
	void aCorrectionIsSentWithBothVersions() throws Exception {
		// given
		UUID expense = dinner.recorded(bob);

		// when it was Alice who paid, and 50.00
		dinner.withTotalAmount("50.00")
			.paidBy(alice)
			.splitBetween(alice, bob)
			.correct(expense, bob, "wrong payer")
			.andExpect(status().isOk());

		// then
		JsonNode body = outbox.only("expense.corrected", group, "expenseId", "groupId", "groupName", "revisionId",
				"correctedBy", "previousPaidBy", "previousTotalAmount", "previousShares", "paidBy", "totalAmount",
				"shares");
		assertThat(body.get("expenseId").asString()).isEqualTo(expense.toString());
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(UUID.fromString(body.get("revisionId").asString())).isNotEqualTo(expense);
		assertThat(body.get("correctedBy").asString()).isEqualTo(bob.idString());
		assertThat(body.get("previousPaidBy").asString()).isEqualTo(bob.idString());
		assertThat(body.get("previousTotalAmount").get("amount").asString()).isEqualTo("40.00");
		assertThat(body.get("previousShares").valueStream()).containsExactlyInAnyOrder(share(alice, "20.00"),
				share(bob, "20.00"));
		assertThat(body.get("paidBy").asString()).isEqualTo(alice.idString());
		assertThat(body.get("totalAmount").get("amount").asString()).isEqualTo("50.00");
		assertThat(body.get("shares").valueStream()).containsExactlyInAnyOrder(share(alice, "25.00"),
				share(bob, "25.00"));
	}

	@Test
	void aRemovalIsSentWithTheRemovedVersion() throws Exception {
		// given
		UUID expense = dinner.recorded(bob);

		// when
		dinner.remove(expense, bob).andExpect(status().is2xxSuccessful());

		// then
		JsonNode body = outbox.only("expense.removed", group, "expenseId", "groupId", "groupName", "removalId",
				"removedBy", "paidBy", "totalAmount", "shares");
		assertThat(body.get("expenseId").asString()).isEqualTo(expense.toString());
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(UUID.fromString(body.get("removalId").asString())).isNotEqualTo(expense);
		assertThat(body.get("removedBy").asString()).isEqualTo(bob.idString());
		assertThat(body.get("paidBy").asString()).isEqualTo(bob.idString());
		assertThat(body.get("totalAmount").get("amount").asString()).isEqualTo("40.00");
		assertThat(body.get("shares")).hasSize(2);
	}

	private JsonNode share(AccountFixture participant, String amount) {
		return json.readTree("""
				{"participantId": "%s", "owedShare": {"amount": "%s", "currency": "EUR"}}"""
			.formatted(participant.idString(), amount));
	}

}
