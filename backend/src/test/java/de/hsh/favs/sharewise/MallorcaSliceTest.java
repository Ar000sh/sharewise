package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import de.hsh.favs.sharewise.AccountFixture;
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
 * accept, record expenses and read their shares. Balances and settling up live in the
 * settlement service since its move (27.12); its own tests and the e2e run cover them.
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

	@BeforeEach
	void signUpFourFriends() throws Exception {
		alice = signUp("Alice");
		bob = signUp("Bob");
		carol = signUp("Carol");
		david = signUp("David");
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
			.content("{\"userId\":\"" + carol + "\"}"));
		JsonNode pending = read(get("/invitations").header("Authorization", auth(carol)));

		// then the field names are the ones in docs/api/openapi.yaml
		assertThat(fields(created)).containsExactly("id", "memberCount", "name", "status");
		assertThat(fields(detail)).containsExactly("formerMembers", "id", "memberCount", "members", "name", "status");
		assertThat(fields(detail.get("members").get(0))).containsExactly("role", "userId");
		assertThat(fields(expense)).containsExactly("date", "id", "paidBy", "recordedBy", "revisions", "shares",
				"splitStrategy", "status", "title", "totalAmount");
		assertThat(fields(expense.get("shares").get(0))).containsExactly("owedShare", "participantId");
		assertThat(fields(invitation)).containsExactly("expiresAt", "invitationId", "inviteeId");
		assertThat(fields(pending.get(0))).containsExactly("expiresAt", "group", "invitationId", "invitedBy", "role");
		assertThat(fields(pending.get(0).get("group"))).containsExactly("id", "name");
		assertThat(pending.get(0).get("invitedBy").asString()).isEqualTo(alice);
	}

	@Test
	void remainderCentsGoToTheFirstParticipants() throws Exception {
		// given three members and an amount that does not divide by three
		UUID group = groupWith(alice, bob, carol);

		// when Alice pays 100.00 split three ways
		recordExpense(group, alice, "Tapas", 10000, alice, List.of(alice, bob, carol)).andExpect(status().isCreated());

		// then the first participant carries the extra cent
		JsonNode expense = read(get("/groups/" + group + "/expenses").header("Authorization", auth(alice))).get(0);
		assertThat(owedShares(expense))
			.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 3334L, bob, 3333L, carol, 3333L));
	}

	@Test
	void exactFarewellDinnerSplitsTheTypedAmounts() throws Exception {
		// given three members
		UUID group = groupWith(alice, bob, carol);

		// when Alice pays 250.00 and types 100.00, 100.00 and 50.00
		JsonNode expense = read(recordExpense(group, alice, "Farewell dinner", 25000, alice, List.of(alice, bob, carol),
				"EXACT", List.of("100.00", "100.00", "50.00"))
			.andExpect(status().isCreated()));

		// then the shares are the typed amounts
		assertThat(owedShares(expense))
			.containsExactlyInAnyOrderEntriesOf(Map.of(alice, 10000L, bob, 10000L, carol, 5000L));
	}

	@Test
	void outsidersAndStrangersAreRefusedAndNothingIsRecorded() throws Exception {
		// given a group of Alice and Bob; Carol is no member
		UUID group = groupWith(alice, bob);

		// then a non-member can neither read nor write
		mvc.perform(get("/groups/" + group + "/expenses").header("Authorization", auth(carol)))
			.andExpect(status().isForbidden());
		recordExpense(group, carol, "Sneaky", 100, carol, List.of(carol)).andExpect(status().isForbidden());
		// and a member cannot name an outsider as payer or participant (422)
		recordExpense(group, alice, "Wrong payer", 100, carol, List.of(alice))
			.andExpect(status().isUnprocessableEntity());
		recordExpense(group, alice, "Wrong share", 100, alice, List.of(alice, carol))
			.andExpect(status().isUnprocessableEntity());
		// and an unknown user is not authenticated
		mvc.perform(get("/groups/" + group).header("Authorization", "Bearer unknown"))
			.andExpect(status().isUnauthorized());

		// then no refused call left an expense behind: one valid expense afterwards is
		// the
		// only one
		recordExpense(group, alice, "Valid", 200, alice, List.of(alice, bob)).andExpect(status().isCreated());
		assertThat(read(get("/groups/" + group + "/expenses").header("Authorization", auth(alice)))).hasSize(1);
	}

	@Test
	void invitingAMemberAgainIsAConflictAndAnUnknownInvitationIsNotFound() throws Exception {
		UUID group = groupWith(alice, bob);

		mvc.perform(post("/groups/" + group + "/invitations").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"userId\":\"" + bob + "\"}")).andExpect(status().isConflict());
		mvc.perform(post("/invitations/" + UUID.randomUUID() + "/accept").header("Authorization", auth(carol)))
			.andExpect(status().isNotFound());
	}

	// --- helpers
	// ---------------------------------------------------------------------------------------------

	private String signUp(String name) throws Exception {
		AccountFixture user = AccountFixture.signUp(mvc, json, name);
		tokens.put(user.idString(), user.bearer());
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

	/** Invites the invitee by user id and returns the invitation id. */
	private String invite(UUID group, String caller, String invitee) throws Exception {
		return read(post("/groups/" + group + "/invitations").header("Authorization", auth(caller))
			.contentType(APPLICATION_JSON)
			.content("{\"userId\":\"" + invitee + "\"}")).get("invitationId").asString();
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

	/** Each participant's owed share of an expense, in cents. */
	private static Map<String, Long> owedShares(JsonNode expense) {
		Map<String, Long> result = new LinkedHashMap<>();
		for (JsonNode share : expense.get("shares")) {
			result.put(share.get("participantId").asString(),
					new java.math.BigDecimal(share.get("owedShare").asString()).movePointRight(2).longValueExact());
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
