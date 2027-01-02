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
import java.util.List;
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
 * Until group moves, the modulith's group answers expense's question about a staged
 * expense, correction or removal (design 2026-12-28-move-expense, D4): the reply
 * {@code expense.group-facts} goes to expense's command queue with the booking reference
 * as correlation id, with the fields of messages.md.
 */
@ModuleIntegrationTest
class CheckExpenseHandlerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	@Autowired
	TransactionTemplate transaction;

	@Autowired
	CheckExpenseHandler handler;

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
	void anOpenGroupReportsOnlyAskedPeopleWhoAreActiveMembers() throws Exception {
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// Bob asks about himself and outsider Carol
		String bookingRef = ask(group, "RECORD", bob, bob, List.of(bob, carol));

		Map<String, Object> row = replyTo(bookingRef);
		assertThat(row).containsEntry("exchange", "sharewise.commands").containsEntry("routing_key", "expense");
		JsonNode body = json.readTree((String) row.get("payload"));
		assertThat(body.propertyNames()).containsExactlyInAnyOrder("groupId", "groupStatus", "activeMembers",
				"actorIsAdmin");
		assertThat(body.get("groupId").asString()).isEqualTo(group.toString());
		assertThat(body.get("groupStatus").asString()).isEqualTo("OPEN");
		assertThat(body.get("activeMembers")).extracting(JsonNode::asString).containsExactly(bob.idString());
		assertThat(body.get("actorIsAdmin").asBoolean()).isFalse();
	}

	@Test
	void aCheckByAnAdminReportsActorIsAdminTrue() throws Exception {
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		String bookingRef = ask(group, "CORRECT", alice, bob, List.of(alice, bob));

		JsonNode body = json.readTree((String) replyTo(bookingRef).get("payload"));
		assertThat(body.get("activeMembers")).extracting(JsonNode::asString)
			.containsExactlyInAnyOrder(alice.idString(), bob.idString());
		assertThat(body.get("actorIsAdmin").asBoolean()).isTrue();
	}

	@Test
	void aClosedGroupReportsClosedForSettlement() throws Exception {
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);
		groups.close(group, alice).andExpect(status().isOk());

		String bookingRef = ask(group, "RECORD", bob, bob, List.of(alice, bob));

		JsonNode body = json.readTree((String) replyTo(bookingRef).get("payload"));
		assertThat(body.get("groupStatus").asString()).isEqualTo("CLOSED_FOR_SETTLEMENT");
	}

	@Test
	void anUnknownGroupReportsNotFoundAndNoMembers() {
		UUID unknown = UUID.randomUUID();

		String bookingRef = ask(unknown, "RECORD", bob, bob, List.of(alice, bob));

		JsonNode body = json.readTree((String) replyTo(bookingRef).get("payload"));
		assertThat(body.get("groupId").asString()).isEqualTo(unknown.toString());
		assertThat(body.get("groupStatus").asString()).isEqualTo("NOT_FOUND");
		assertThat(body.get("activeMembers")).isEmpty();
		assertThat(body.get("actorIsAdmin").asBoolean()).isFalse();
	}

	@Test
	void aCheckAddressedToGroupReachesTheModulithThroughTheBroker() throws Exception {
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);
		UUID bookingRef = UUID.randomUUID();
		String body = json.writeValueAsString(Map.of("groupId", group, "bookingReference", bookingRef, "change",
				"RECORD", "actor", bob.userId().value(), "paidBy", bob.userId().value(), "participants",
				List.of(alice.userId().value(), bob.userId().value())));

		rabbit.send("sharewise.commands", "group",
				MessageBuilder.withBody(body.getBytes(StandardCharsets.UTF_8))
					.setContentType(MessageProperties.CONTENT_TYPE_JSON)
					.setHeader("message-id", UUID.randomUUID().toString())
					.setHeader("message-type", "group.check-expense")
					.setHeader("message-version", 1)
					.setHeader("occurred-at", Instant.now().toString())
					.setHeader("correlation-id", bookingRef.toString())
					.build());

		await().atMost(Duration.ofSeconds(15))
			.untilAsserted(() -> assertThat(jdbc.queryForObject(
					"SELECT count(*) FROM outbox WHERE type = 'expense.group-facts' AND correlation_id = ?",
					Integer.class, bookingRef.toString()))
				.isEqualTo(1));
	}

	private String ask(UUID group, String change, AccountFixture actor, AccountFixture paidBy,
			List<AccountFixture> participants) {
		UUID bookingRef = UUID.randomUUID();
		String body = json.writeValueAsString(Map.of("groupId", group, "bookingReference", bookingRef, "change", change,
				"actor", actor.userId().value(), "paidBy", paidBy.userId().value(), "participants",
				participants.stream().map(p -> p.userId().value()).toList()));
		transaction.executeWithoutResult(status -> handler.handle(new IncomingMessage(UUID.randomUUID(),
				"group.check-expense", 1, Instant.now(), bookingRef.toString(), body)));
		return bookingRef.toString();
	}

	private Map<String, Object> replyTo(String bookingRef) {
		return jdbc.queryForMap(
				"SELECT exchange, routing_key, payload::text AS payload FROM outbox WHERE type = 'expense.group-facts' AND correlation_id = ?",
				bookingRef);
	}

}
