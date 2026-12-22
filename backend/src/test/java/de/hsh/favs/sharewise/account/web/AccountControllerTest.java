package de.hsh.favs.sharewise.account.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * API contract of /me with real Keycloak tokens, through the whole stack down to
 * Postgres.
 */
@ModuleIntegrationTest
class AccountControllerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Test
	void meReturnsTheProfileOfTheTokensAccount() throws Exception {
		// given
		AccountFixture dana = AccountFixture.signUp(mvc, json, "Dana");

		// when / then
		mvc.perform(get("/me").header("Authorization", dana.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.userId").value(dana.idString()))
			// the token's name claim: first name plus the test user's last name (C7)
			.andExpect(jsonPath("$.displayName").value("Dana Tester"));
	}

	@Test
	void meReturnsTheUsername() throws Exception {
		// given
		AccountFixture jana = AccountFixture.signUp(mvc, json, "Jana");

		// when / then
		mvc.perform(get("/me").header("Authorization", jana.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.username").value(jana.username()));
	}

	@Test
	void meWithoutATokenIs401Unauthenticated() throws Exception {
		mvc.perform(get("/me"))
			.andExpect(status().isUnauthorized())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"))
			.andExpect(jsonPath("$.status").value(401));
	}

	@ParameterizedTest
	@ValueSource(strings = { "Bearer not-a-token", "Bearer ", "Basic abc" })
	void anInvalidAuthorizationHeaderIs401(String header) throws Exception {
		mvc.perform(get("/me").header("Authorization", header))
			.andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
	}

	@Test
	void aUserIdInTheOldStubHeaderProvesNothing() throws Exception {
		// given
		AccountFixture carol = AccountFixture.signUp(mvc, json, "Carol");

		// when / then
		mvc.perform(get("/me").header("X-User-Id", carol.idString())).andExpect(status().isUnauthorized());
	}

	@Test
	void actuatorNeedsNoCredentials() throws Exception {
		mvc.perform(get("/actuator/health")).andExpect(status().isOk());
	}

	@Test
	void patchMeChangesTheDisplayNameAndPersistsIt() throws Exception {
		// given
		AccountFixture lena = AccountFixture.signUp(mvc, json, "Lena");

		// when
		mvc.perform(
				patch("/me").header("Authorization", lena.bearer()).contentType(MediaType.APPLICATION_JSON).content("""
						{"displayName": "  Lena M.  "}"""))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.userId").value(lena.idString()))
			.andExpect(jsonPath("$.displayName").value("Lena M."))
			.andExpect(jsonPath("$.username").value(lena.username()));

		// then: subsequent GET /me keeps the changed name (never overwritten by token)
		mvc.perform(get("/me").header("Authorization", lena.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.displayName").value("Lena M."));
	}

	@Test
	void patchMeWithBlankDisplayNameIs400BadRequest() throws Exception {
		// given
		AccountFixture nina = AccountFixture.signUp(mvc, json, "Nina");

		// when / then
		mvc.perform(
				patch("/me").header("Authorization", nina.bearer()).contentType(MediaType.APPLICATION_JSON).content("""
						{"displayName": "   "}"""))
			.andExpect(status().isBadRequest())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void patchMeWithTooLongDisplayNameIs400BadRequest() throws Exception {
		// given
		AccountFixture paul = AccountFixture.signUp(mvc, json, "Paul");
		String tooLong = "a".repeat(101);

		// when / then
		mvc.perform(patch("/me").header("Authorization", paul.bearer())
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"displayName\": \"" + tooLong + "\"}"))
			.andExpect(status().isBadRequest())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void patchMeWithoutATokenIs401Unauthenticated() throws Exception {
		mvc.perform(patch("/me").contentType(MediaType.APPLICATION_JSON).content("""
				{"displayName": "Alice"}"""))
			.andExpect(status().isUnauthorized())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
	}

	@Test
	void usersReturnsTheNamesOfTheGivenIds() throws Exception {
		// given
		AccountFixture alice = AccountFixture.signUp(mvc, json, "Alice");
		AccountFixture bob = AccountFixture.signUp(mvc, json, "Bob");

		// when
		JsonNode people = json.readTree(users(alice, alice.idString() + "," + bob.idString()).andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsString());

		// then
		assertThat(people).hasSize(2);
		JsonNode foundBob = people.valueStream()
			.filter(person -> person.get("userId").asString().equals(bob.idString()))
			.findFirst()
			.orElseThrow();
		assertThat(foundBob.propertyNames()).containsExactlyInAnyOrder("userId", "displayName", "username");
		assertThat(foundBob.get("displayName").asString()).isEqualTo(bob.displayName());
		assertThat(foundBob.get("username").asString()).isEqualTo(bob.username());
	}

	@Test
	void usersLeavesAnUnknownIdOut() throws Exception {
		// given
		AccountFixture alice = AccountFixture.signUp(mvc, json, "Alice");

		// when / then
		users(alice, UUID.randomUUID() + "," + alice.idString()).andExpect(status().isOk())
			.andExpect(jsonPath("$.length()").value(1))
			.andExpect(jsonPath("$[0].userId").value(alice.idString()));
	}

	@Test
	void usersAnswersUpToFiftyIds() throws Exception {
		// given
		AccountFixture alice = AccountFixture.signUp(mvc, json, "Alice");

		// when / then
		users(alice, randomIds(50)).andExpect(status().isOk());
		users(alice, randomIds(51)).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "", "not-a-uuid" })
	void usersWithoutOrWithMalformedIdsIs400(String ids) throws Exception {
		// given
		AccountFixture alice = AccountFixture.signUp(mvc, json, "Alice");

		// when / then
		users(alice, ids).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void usersWithoutTheParameterIs400() throws Exception {
		// given
		AccountFixture alice = AccountFixture.signUp(mvc, json, "Alice");

		// when / then
		mvc.perform(get("/users").header("Authorization", alice.bearer()))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void usersWithoutATokenIs401() throws Exception {
		mvc.perform(get("/users").param("ids", UUID.randomUUID().toString())).andExpect(status().isUnauthorized());
	}

	private ResultActions users(AccountFixture caller, String ids) throws Exception {
		return mvc.perform(get("/users").param("ids", ids).header("Authorization", caller.bearer()));
	}

	private static String randomIds(int count) {
		return Stream.generate(() -> UUID.randomUUID().toString()).limit(count).collect(Collectors.joining(","));
	}

}
