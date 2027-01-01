package de.hsh.favs.sharewise.group.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.AccountFixture;
import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import de.hsh.favs.sharewise.messaging.IncomingMessage;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Until group moves, the modulith's group answers settlement's question about a payment
 * or a waiver (design 2026-12-27-move-settlement, D2): the reply
 * {@code settlement.group-facts} goes to settlement's command queue with the payment's id
 * as correlation id, with the fields of messages.md.
 */
@ModuleIntegrationTest
class CheckPaymentHandlerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate transaction;

	@Autowired
	CheckPaymentHandler handler;

	@Autowired
	RabbitTemplate rabbit;

	GroupRequests groups;

	AccountFixture alice;

	AccountFixture bob;

	AccountFixture carol;

	@BeforeEach
	void setUp() {
		groups = new GroupRequests(mvc, json);
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		carol = AccountFixture.signUp(mvc, json, "Carol");
	}

	@Test
	void anOpenGroupNamesTheAskedPeopleWhoAreActiveMembers() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when Bob pays Carol, who is not in the group
		String payment = ask(group, "PAYMENT", bob, bob, carol);

		// then
		Map<String, Object> row = replyTo(payment);
		assertThat(row).containsEntry("exchange", "sharewise.commands").containsEntry("routing_key", "settlement");
		JsonNode body = json.readTree((String) row.get("payload"));
		assertThat(body.propertyNames()).containsExactlyInAnyOrder("groupId", "groupStatus", "activeMembers",
				"actorIsAdmin");
		assertThat(body.get("groupId").asString()).isEqualTo(group.toString());
		assertThat(body.get("groupStatus").asString()).isEqualTo("OPEN");
		assertThat(body.get("activeMembers")).extracting(JsonNode::asString).containsExactly(bob.idString());
		assertThat(body.get("actorIsAdmin").asBoolean()).isFalse();
	}

	@Test
	void aWaiverByTheAdminSaysSo() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when Alice waives Bob's debt
		String waiver = ask(group, "WAIVER", alice, bob, alice);

		// then
		JsonNode body = json.readTree((String) replyTo(waiver).get("payload"));
		assertThat(body.get("activeMembers")).extracting(JsonNode::asString)
			.containsExactlyInAnyOrder(alice.idString(), bob.idString());
		assertThat(body.get("actorIsAdmin").asBoolean()).isTrue();
	}

	@Test
	void aClosedGroupSaysItIsClosedForSettlement() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);
		groups.close(group, alice).andExpect(status().isOk());

		// when
		String payment = ask(group, "PAYMENT", bob, bob, alice);

		// then
		JsonNode body = json.readTree((String) replyTo(payment).get("payload"));
		assertThat(body.get("groupStatus").asString()).isEqualTo("CLOSED_FOR_SETTLEMENT");
	}

	@Test
	void anUnknownGroupIsNotFoundAndHasNoMembers() throws Exception {
		// when
		UUID unknown = UUID.randomUUID();
		String payment = ask(unknown, "PAYMENT", bob, bob, alice);

		// then
		JsonNode body = json.readTree((String) replyTo(payment).get("payload"));
		assertThat(body.get("groupId").asString()).isEqualTo(unknown.toString());
		assertThat(body.get("groupStatus").asString()).isEqualTo("NOT_FOUND");
		assertThat(body.get("activeMembers")).isEmpty();
		assertThat(body.get("actorIsAdmin").asBoolean()).isFalse();
	}

	@Test
	void aCheckAddressedToGroupReachesTheModulithThroughTheBroker() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);
		String paymentId = UUID.randomUUID().toString();
		String body = """
				{"groupId":"%s","change":"PAYMENT","actor":"%s","fromDebtor":"%s","toCreditor":"%s"}""".formatted(group,
				bob.idString(), bob.idString(), alice.idString());

		// when settlement sends the command to the routing key group (D3)
		rabbit.send("sharewise.commands", "group",
				MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
					.setContentType(MessageProperties.CONTENT_TYPE_JSON)
					.setHeader("message-id", UUID.randomUUID().toString())
					.setHeader("message-type", "group.check-payment")
					.setHeader("message-version", 1)
					.setHeader("occurred-at", Instant.now().toString())
					.setHeader("correlation-id", paymentId)
					.build());

		// then
		await().atMost(Duration.ofSeconds(15))
			.untilAsserted(() -> assertThat(jdbc.queryForObject(
					"SELECT count(*) FROM outbox WHERE type = 'settlement.group-facts' AND correlation_id = ?",
					Integer.class, paymentId))
				.isEqualTo(1));
	}

	/**
	 * Hands the handler a check, in a transaction as the library's receiver does; returns
	 * the payment id it carries as correlation id.
	 */
	private String ask(UUID group, String change, AccountFixture actor, AccountFixture debtor,
			AccountFixture creditor) {
		String paymentId = UUID.randomUUID().toString();
		String body = """
				{"groupId":"%s","change":"%s","actor":"%s","fromDebtor":"%s","toCreditor":"%s"}""".formatted(group,
				change, actor.idString(), debtor.idString(), creditor.idString());
		transaction.executeWithoutResult(status -> handler
			.handle(new IncomingMessage(UUID.randomUUID(), "group.check-payment", 1, Instant.now(), paymentId, body)));
		return paymentId;
	}

	private Map<String, Object> replyTo(String paymentId) {
		return jdbc.queryForMap(
				"SELECT exchange, routing_key, payload::text AS payload FROM outbox WHERE type = 'settlement.group-facts' AND correlation_id = ?",
				paymentId);
	}

}
