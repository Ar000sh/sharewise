package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The Mallorca slice with every real bean and no stubs: sign up, create a group, invite,
 * accept, record equal-split expenses, read balances, then settle up with a confirmed
 * payment, a rejected one and a waiver, and a confirm after a later expense moved the
 * debts. Balances arrive through the {@code ExpenseRecorded},
 * {@code SettlementPaymentConfirmed} and {@code DebtWaived} events, so they are awaited.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class MallorcaSliceTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	/**
	 * User ids of four freshly signed-up users, and the Keycloak access token of each.
	 */
	String alice, bob, carol, david;

	final Map<String, String> tokens = new LinkedHashMap<>();

	final Map<String, String> usernames = new LinkedHashMap<>();

	@BeforeEach
	void signUpFourFriends() throws Exception {
		alice = signUp("Alice");
		bob = signUp("Bob");
		carol = signUp("Carol");
		david = signUp("David");
	}

	@Test
	void mallorcaBalancesAfterHotelAndDinner() throws Exception {
		// given Alice's group with Bob, Carol and David as members
		UUID group = groupWith(alice, bob, carol, david);
		List<String> everyone = List.of(alice, bob, carol, david);

		// when Alice pays the hotel and Bob the dinner, both split between all four
		recordExpense(group, alice, "Hotel", 90000, alice, everyone).andExpect(status().isCreated());
		recordExpense(group, bob, "Dinner", 18000, bob, everyone).andExpect(status().isCreated());

		// then the balances settle to the documented Mallorca figures and add up to zero
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice)).containsExactlyInAnyOrderEntriesOf(
					Map.of(alice, 63000L, bob, -9000L, carol, -27000L, david, -27000L)));
		assertThat(balances(group, alice).values().stream().mapToLong(Long::longValue).sum()).isZero();
	}

	@Test
	void carolPaysAliceAndAliceWaivesBobsDebtSoOnlyDavidStillOwes() throws Exception {
		// given the Mallorca balances after hotel and dinner
		UUID group = mallorcaAfterHotelAndDinner();

		// when Carol reports 270.00 to Alice and Alice confirms it (R16)
		UUID payment = recordPayment(group, carol, alice, "270.00");
		mvc.perform(post("/settlement-payments/" + payment + "/confirm").header("Authorization", auth(alice)))
			.andExpect(status().isOk());

		// then the confirmed payment is booked: Carol is settled, Alice is owed less
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 36000L, bob, -9000L, carol, 0L, david, -27000L)));

		// when Alice waives Bob's 90.00 (R17)
		waive(group, alice, bob, "90.00").andExpect(status().isCreated());

		// then Bob is settled too and the sum is still zero
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 27000L, bob, 0L, carol, 0L, david, -27000L)));
		assertThat(balances(group, alice).values().stream().mapToLong(Long::longValue).sum()).isZero();
	}

	@Test
	void aRejectedPaymentBooksNothingAndReleasesItsReservation() throws Exception {
		// given the Mallorca balances and a PENDING payment of 270.00 from David to Alice
		UUID group = mallorcaAfterHotelAndDinner();
		UUID payment = recordPayment(group, david, alice, "270.00");

		// when Alice rejects it
		JsonNode rejected = read(mvc
			.perform(post("/settlement-payments/" + payment + "/reject").header("Authorization", auth(alice))
				.contentType(APPLICATION_JSON)
				.content("{\"note\":\"Money has not arrived\"}"))
			.andExpect(status().isOk()));

		// then it is REJECTED, no balance moved, and David may report the full 270.00
		// again
		assertThat(rejected.get("status").asString()).isEqualTo("REJECTED");
		assertThat(balances(group, alice))
			.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 63000L, bob, -9000L, carol, -27000L, david, -27000L));
		recordPayment(group, david, alice, "270.00");
		assertThat(balances(group, alice))
			.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 63000L, bob, -9000L, carol, -27000L, david, -27000L));
	}

	@Test
	void aConfirmAfterALaterExpenseBooksTheFactAndNobodyIsRefused() throws Exception {
		// given (money flow, sections 8 and 9) Alice pays 100.00 for Alice and Bob
		UUID group = groupWith(alice, bob, carol);
		recordExpense(group, alice, "Hotel", 10000, alice, List.of(alice, bob)).andExpect(status().isCreated());
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 5000L, bob, -5000L, carol, 0L)));

		// and Bob reports 50.00 to Alice, which is PENDING and moves no balance (R16)
		UUID payment = recordPayment(group, bob, alice, "50.00");

		// and Carol then pays 50.00 that only Alice owes (Alice records it: the recorder
		// takes part, R18)
		recordExpense(group, alice, "Taxi", 5000, carol, List.of(alice)).andExpect(status().isCreated());
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 0L, bob, -5000L, carol, 5000L)));

		// when Alice confirms that Bob's money arrived
		mvc.perform(post("/settlement-payments/" + payment + "/confirm").header("Authorization", auth(alice)))
			.andExpect(status().isOk());

		// then the fact is booked: Alice now owes Carol, Bob is settled, the sum is zero
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, -5000L, bob, 0L, carol, 5000L)));
		assertThat(balances(group, alice).values().stream().mapToLong(Long::longValue).sum()).isZero();
	}

	@Test
	void responsesCarryExactlyTheFieldsOfTheContract() throws Exception {
		// given a group with one invited member and one expense
		UUID group = groupWith(alice, bob);

		// when the caller reads the endpoints
		JsonNode created = read(post("/groups").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"name\":\"Shape\"}"));
		JsonNode detail = read(get("/groups/" + group).header("Authorization", auth(alice)));
		JsonNode expense = read(recordExpense(group, alice, "Taxi", 1000, alice, List.of(alice, bob)));
		JsonNode invitation = read(post("/groups/" + group + "/invitations").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"identifier\":\"" + usernames.get(carol) + "\"}"));
		JsonNode pending = read(get("/invitations").header("Authorization", auth(carol)));
		JsonNode me = read(get("/me").header("Authorization", auth(alice)));

		// then the field names are the ones in docs/api/openapi.yaml
		assertThat(fields(created)).containsExactly("id", "memberCount", "name", "status");
		assertThat(fields(detail)).containsExactly("id", "memberCount", "members", "name", "status");
		assertThat(fields(detail.get("members").get(0))).containsExactly("displayName", "role", "userId");
		assertThat(fields(expense)).containsExactly("date", "id", "paidBy", "recordedBy", "shares", "splitStrategy",
				"status", "title", "totalAmount");
		assertThat(fields(expense.get("shares").get(0))).containsExactly("owedShare", "participantId");
		assertThat(fields(invitation)).containsExactly("expiresAt", "invitationId", "invitee");
		assertThat(fields(invitation.get("invitee"))).containsExactly("displayName", "userId", "username");
		assertThat(fields(pending.get(0))).containsExactly("expiresAt", "group", "invitationId", "invitedBy", "role");
		assertThat(fields(pending.get(0).get("group"))).containsExactly("id", "name");
		assertThat(fields(pending.get(0).get("invitedBy"))).containsExactly("displayName", "userId", "username");
		assertThat(fields(me)).containsExactly("displayName", "userId", "username");
		await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
			JsonNode balances = read(get("/groups/" + group + "/balances").header("Authorization", auth(alice)));
			assertThat(fields(balances.get(0))).containsExactly("displayName", "netBalance", "userId");
		});
	}

	@Test
	void lateJoinerIsListedAtZeroAndDoesNotShareEarlierExpenses() throws Exception {
		// given an expense between Alice and Bob before Carol joins
		UUID group = groupWith(alice, bob);
		recordExpense(group, alice, "Hotel", 10000, alice, List.of(alice, bob)).andExpect(status().isCreated());

		// when Carol joins afterwards
		join(group, alice, carol);

		// then she is listed with balance 0 and the sum is still 0
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, carol))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 5000L, bob, -5000L, carol, 0L)));
	}

	@Test
	void remainderCentsGoToTheFirstParticipantsAndTheSumStaysZero() throws Exception {
		// given three members and an amount that does not divide by three
		UUID group = groupWith(alice, bob, carol);

		// when Alice pays 100.00 split three ways
		recordExpense(group, alice, "Tapas", 10000, alice, List.of(alice, bob, carol)).andExpect(status().isCreated());

		// then the first participant carries the extra cent
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 6666L, bob, -3333L, carol, -3333L)));
	}

	@Test
	void exactFarewellDinnerBooksTheTypedAmounts() throws Exception {
		// given three members
		UUID group = groupWith(alice, bob, carol);

		// when Alice pays 250.00 and types 100.00, 100.00 and 50.00
		recordExpense(group, alice, "Farewell dinner", 25000, alice, List.of(alice, bob, carol), "EXACT",
				List.of("100.00", "100.00", "50.00"))
			.andExpect(status().isCreated());

		// then the balances follow the typed amounts
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 15000L, bob, -10000L, carol, -5000L)));
	}

	@Test
	void outsidersAndStrangersAreRefusedAndNothingIsBooked() throws Exception {
		// given a group of Alice and Bob; Carol is no member
		UUID group = groupWith(alice, bob);

		// then a non-member can neither read nor write
		mvc.perform(get("/groups/" + group + "/balances").header("Authorization", auth(carol)))
			.andExpect(status().isForbidden());
		mvc.perform(get("/groups/" + group + "/expenses").header("Authorization", auth(carol)))
			.andExpect(status().isForbidden());
		recordExpense(group, carol, "Sneaky", 100, carol, List.of(carol)).andExpect(status().isForbidden());
		// and a member cannot name an outsider as payer or participant (422)
		recordExpense(group, alice, "Wrong payer", 100, carol, List.of(alice))
			.andExpect(status().isUnprocessableContent());
		recordExpense(group, alice, "Wrong share", 100, alice, List.of(alice, carol))
			.andExpect(status().isUnprocessableContent());
		// and an unknown user is not authenticated
		mvc.perform(get("/groups/" + group).header("Authorization", "Bearer unknown"))
			.andExpect(status().isUnauthorized());

		// then no refused call left a booking behind: one valid expense afterwards is the
		// only thing booked
		recordExpense(group, alice, "Valid", 200, alice, List.of(alice, bob)).andExpect(status().isCreated());
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 100L, bob, -100L)));
		assertThat(read(get("/groups/" + group + "/expenses").header("Authorization", auth(alice)))).hasSize(1);
	}

	@Test
	void invitingAMemberAgainIsAConflictAndAnUnknownInvitationIsNotFound() throws Exception {
		UUID group = groupWith(alice, bob);

		mvc.perform(post("/groups/" + group + "/invitations").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"identifier\":\"" + usernames.get(bob) + "\"}")).andExpect(status().isConflict());
		mvc.perform(post("/invitations/" + UUID.randomUUID() + "/accept").header("Authorization", auth(carol)))
			.andExpect(status().isNotFound());
	}

	@Test
	void correctRemoveLifecycleAutoArchiveAndLeaveWorkEndToEnd() throws Exception {
		// given a group with Alice, Bob and Carol
		UUID group = groupWith(alice, bob, carol);
		List<String> everyone = List.of(alice, bob, carol);

		// Alice records 90.00 split 3 ways (Alice +60, Bob -30, Carol -30), then Bob
		// records duplicate 30.00
		String e1 = read(recordExpense(group, alice, "Dinner", 9000, alice, everyone).andExpect(status().isCreated()))
			.get("id")
			.asString();
		String e2 = read(recordExpense(group, bob, "Duplicate", 3000, bob, everyone).andExpect(status().isCreated()))
			.get("id")
			.asString();

		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 5000L, bob, -1000L, carol, -4000L)));

		// remove duplicate (J6) and correct Dinner from 90.00 to 120.00 (J5)
		mvc.perform(delete("/groups/" + group + "/expenses/" + e2).header("Authorization", auth(bob)))
			.andExpect(status().isNoContent());
		mvc.perform(put("/groups/" + group + "/expenses/" + e1).header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"title\":\"Dinner\",\"totalAmount\":\"120.00\",\"date\":\"2027-06-01\",\"paidBy\":\"" + alice
					+ "\",\"participants\":[{\"participantId\":\"" + alice + "\"},{\"participantId\":\"" + bob
					+ "\"},{\"participantId\":\"" + carol + "\"}],\"splitStrategy\":\"EQUAL\"}"))
			.andExpect(status().isOk());

		// Alice +80, Bob -40, Carol -40
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice))
				.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 8000L, bob, -4000L, carol, -4000L)));

		// Bob cannot leave while owing 40.00 (R11)
		mvc.perform(post("/groups/" + group + "/leave").header("Authorization", auth(bob)))
			.andExpect(status().isUnprocessableContent());

		// Bob pays Alice 40.00 and Alice confirms -> Bob is 0 and can leave
		UUID bobPay = recordPayment(group, bob, alice, "40.00");
		mvc.perform(post("/settlement-payments/" + bobPay + "/confirm").header("Authorization", auth(alice)))
			.andExpect(status().isOk());
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> mvc.perform(post("/groups/" + group + "/leave").header("Authorization", auth(bob)))
				.andExpect(status().isNoContent()));

		// Alice closes for settlement (J12), new expenses refused (L2)
		mvc.perform(post("/groups/" + group + "/close").header("Authorization", auth(alice)))
			.andExpect(status().isOk());
		recordExpense(group, alice, "Taxi", 1000, alice, List.of(alice, carol))
			.andExpect(status().isUnprocessableContent());

		// Carol pays final 40.00 and Alice confirms -> AllBalancesSettled triggers
		// auto-archive (L5, J13)
		UUID carolPay = recordPayment(group, carol, alice, "40.00");
		mvc.perform(post("/settlement-payments/" + carolPay + "/confirm").header("Authorization", auth(alice)))
			.andExpect(status().isOk());
		await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
			JsonNode detail = read(get("/groups/" + group).header("Authorization", auth(alice)));
			assertThat(detail.get("status").asString()).isEqualTo("ARCHIVED");
		});
	}

	// --- helpers
	// ---------------------------------------------------------------------------------------------

	private String signUp(String name) throws Exception {
		AccountFixture user = AccountFixture.signUp(mvc, json, name);
		tokens.put(user.idString(), user.bearer());
		usernames.put(user.idString(), user.username());
		return user.idString();
	}

	private String auth(String userId) {
		return tokens.get(userId);
	}

	private UUID groupWith(String admin, String... joiners) throws Exception {
		JsonNode group = read(post("/groups").header("Authorization", auth(admin))
			.contentType(APPLICATION_JSON)
			.content("{\"name\":\"Mallorca 2027\"}"));
		UUID id = UUID.fromString(group.get("id").asString());
		for (String joiner : joiners) {
			if (!joiner.equals(admin)) {
				join(id, admin, joiner);
			}
		}
		return id;
	}

	private void join(UUID group, String inviter, String joiner) throws Exception {
		mvc.perform(post("/invitations/" + invite(group, inviter, joiner) + "/accept").header("Authorization",
				auth(joiner)))
			.andExpect(status().isOk());
	}

	/** Invites the invitee by username and returns the invitation id. */
	private String invite(UUID group, String caller, String invitee) throws Exception {
		return read(post("/groups/" + group + "/invitations").header("Authorization", auth(caller))
			.contentType(APPLICATION_JSON)
			.content("{\"identifier\":\"" + usernames.get(invitee) + "\"}")).get("invitationId").asString();
	}

	private ResultActions recordExpense(UUID group, String caller, String title, long cents, String payer,
			List<String> participants) throws Exception {
		return recordExpense(group, caller, title, cents, payer, participants, "EQUAL", List.of());
	}

	/** Values pair with the participants in order; none for an EQUAL split. */
	private ResultActions recordExpense(UUID group, String caller, String title, long cents, String payer,
			List<String> participants, String strategy, List<String> values) throws Exception {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("title", title);
		body.put("totalAmount", java.math.BigDecimal.valueOf(cents, 2).toPlainString());
		body.put("date", "2027-06-01");
		body.put("paidBy", payer);
		List<Map<String, Object>> entries = new java.util.ArrayList<>();
		for (int i = 0; i < participants.size(); i++) {
			Map<String, Object> entry = new LinkedHashMap<>();
			entry.put("participantId", participants.get(i));
			if (!values.isEmpty()) {
				entry.put("value", values.get(i));
			}
			entries.add(entry);
		}
		body.put("participants", entries);
		body.put("splitStrategy", strategy);
		return mvc.perform(post("/groups/" + group + "/expenses").header("Authorization", auth(caller))
			.contentType(APPLICATION_JSON)
			.content(json.writeValueAsString(body)));
	}

	/**
	 * Alice's group of four after the hotel (Alice, 900.00) and the dinner (Bob, 180.00),
	 * once the balances have arrived, so the settlement plan has its three edges to
	 * Alice.
	 */
	private UUID mallorcaAfterHotelAndDinner() throws Exception {
		UUID group = groupWith(alice, bob, carol, david);
		List<String> everyone = List.of(alice, bob, carol, david);
		recordExpense(group, alice, "Hotel", 90000, alice, everyone).andExpect(status().isCreated());
		recordExpense(group, bob, "Dinner", 18000, bob, everyone).andExpect(status().isCreated());
		await().atMost(Duration.ofSeconds(10))
			.untilAsserted(() -> assertThat(balances(group, alice)).containsExactlyInAnyOrderEntriesOf(
					Map.of(alice, 63000L, bob, -9000L, carol, -27000L, david, -27000L)));
		return group;
	}

	/** The debtor reports a payment to the creditor (expects 201) and returns its id. */
	private UUID recordPayment(UUID group, String debtor, String creditor, String amount) throws Exception {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("toCreditor", creditor);
		body.put("amount", amount);
		body.put("note", "Bank transfer");
		JsonNode payment = read(mvc
			.perform(post("/groups/" + group + "/settlement-payments").header("Authorization", auth(debtor))
				.contentType(APPLICATION_JSON)
				.content(json.writeValueAsString(body)))
			.andExpect(status().isCreated()));
		return UUID.fromString(payment.get("id").asString());
	}

	private ResultActions waive(UUID group, String creditor, String debtor, String amount) throws Exception {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("fromDebtor", debtor);
		body.put("amount", amount);
		body.put("note", "A gift");
		return mvc.perform(post("/groups/" + group + "/debt-waivers").header("Authorization", auth(creditor))
			.contentType(APPLICATION_JSON)
			.content(json.writeValueAsString(body)));
	}

	private Map<String, Long> balances(UUID group, String caller) throws Exception {
		Map<String, Long> result = new LinkedHashMap<>();
		for (JsonNode b : read(get("/groups/" + group + "/balances").header("Authorization", auth(caller)))) {
			result.put(b.get("userId").asString(),
					new java.math.BigDecimal(b.get("netBalance").asString()).movePointRight(2).longValueExact());
		}
		return result;
	}

	private JsonNode read(org.springframework.test.web.servlet.RequestBuilder request) throws Exception {
		return json.readTree(mvc.perform(request).andReturn().getResponse().getContentAsString());
	}

	private JsonNode read(ResultActions result) throws Exception {
		return json.readTree(result.andReturn().getResponse().getContentAsString());
	}

	private static TreeSet<String> fields(JsonNode node) {
		TreeSet<String> names = new TreeSet<>();
		node.propertyNames().forEach(names::add);
		return names;
	}

}
