package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeSet;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The Mallorca slice of the modulith with every real bean and no stubs: sign up, create a
 * group, invite, accept and read group/invitation contracts. Expenses live in
 * sharewise-expense and balances/settling live in sharewise-settlement; their own tests
 * and the e2e run cover them.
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
		// given a group with one invited member
		UUID group = groupWith(alice, bob);

		// when the caller reads the endpoints
		JsonNode created = read(post("/groups").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"name\":\"Shape\"}"));
		JsonNode detail = read(get("/groups/" + group).header("Authorization", auth(alice)));
		JsonNode invitation = read(post("/groups/" + group + "/invitations").header("Authorization", auth(alice))
			.contentType(APPLICATION_JSON)
			.content("{\"userId\":\"" + carol + "\"}"));
		JsonNode pending = read(get("/invitations").header("Authorization", auth(carol)));

		// then the field names are the ones in docs/api/openapi.yaml
		assertThat(fields(created)).containsExactly("id", "memberCount", "name", "status");
		assertThat(fields(detail)).containsExactly("formerMembers", "id", "memberCount", "members", "name", "status");
		assertThat(fields(detail.get("members").get(0))).containsExactly("role", "userId");
		assertThat(fields(invitation)).containsExactly("expiresAt", "invitationId", "inviteeId");
		assertThat(fields(pending.get(0))).containsExactly("expiresAt", "group", "invitationId", "invitedBy", "role");
		assertThat(fields(pending.get(0).get("group"))).containsExactly("id", "name");
		assertThat(pending.get(0).get("invitedBy").asString()).isEqualTo(alice);
	}

	@Test
	void outsidersAndStrangersAreRefused() throws Exception {
		// given a group of Alice and Bob; Carol is no member
		UUID group = groupWith(alice, bob);

		// then a non-member cannot read the group
		mvc.perform(get("/groups/" + group).header("Authorization", auth(carol))).andExpect(status().isForbidden());
		// and an unknown user is not authenticated
		mvc.perform(get("/groups/" + group).header("Authorization", "Bearer unknown"))
			.andExpect(status().isUnauthorized());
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

	private JsonNode read(org.springframework.test.web.servlet.RequestBuilder request) throws Exception {
		return json.readTree(mvc.perform(request).andReturn().getResponse().getContentAsString());
	}

	private static TreeSet<String> fields(JsonNode node) {
		TreeSet<String> names = new TreeSet<>();
		node.propertyNames().forEach(names::add);
		return names;
	}

}
