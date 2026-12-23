package de.hsh.favs.sharewise;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.shared.UserId;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Verifies root security after moving {@code account} out: requests without a valid token
 * get 401 UNAUTHENTICATED, {@code /actuator/health} stays open, and
 * {@link JwtCallerConverter} extracts the caller's {@link UserId} from {@code sub}
 * without any DB access.
 */
@ModuleIntegrationTest
class SecurityTest {

	@Autowired
	MockMvc mvc;

	private final JwtCallerConverter converter = new JwtCallerConverter();

	@Test
	void missingOrInvalidTokenIs401Unauthenticated() throws Exception {
		mvc.perform(get("/groups"))
			.andExpect(status().isUnauthorized())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));

		mvc.perform(get("/groups").header("Authorization", "Bearer not-a-jwt"))
			.andExpect(status().isUnauthorized())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
	}

	@Test
	void actuatorHealthIsPublic() throws Exception {
		mvc.perform(get("/actuator/health")).andExpect(status().isOk());
	}

	@Test
	void jwtCallerConverterParsesUuidSubjectAndRefusesMissingOrMalformedSubject() {
		UUID id = UUID.randomUUID();
		Jwt valid = jwtWithSub(id.toString());
		assertThat(converter.convert(valid).getPrincipal()).isEqualTo(new UserId(id));

		assertThatThrownBy(() -> converter.convert(jwtWithSub(null))).isInstanceOf(InvalidBearerTokenException.class);
		assertThatThrownBy(() -> converter.convert(jwtWithSub("not-a-uuid")))
			.isInstanceOf(InvalidBearerTokenException.class);
	}

	private static Jwt jwtWithSub(String subject) {
		Map<String, Object> claims = subject == null ? Map.of("scope", "openid") : Map.of("sub", subject);
		return new Jwt("token", Instant.now(), Instant.now().plusSeconds(60), Map.of("alg", "none"), claims);
	}

}
