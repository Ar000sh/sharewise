package de.hsh.favs.sharewise;

import de.hsh.favs.sharewise.shared.UserId;
import java.util.List;
import java.util.UUID;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.web.authentication.preauth.PreAuthenticatedAuthenticationToken;
import org.springframework.stereotype.Component;

/**
 * Turns a validated Keycloak access token into the caller's {@link UserId} principal
 * without touching the database. Accounts live in {@code sharewise-account}; the modulith
 * trusts the signed token's {@code sub} claim.
 */
@Component
class JwtCallerConverter implements Converter<Jwt, AbstractAuthenticationToken> {

	@Override
	public AbstractAuthenticationToken convert(Jwt jwt) {
		String subject = jwt.getSubject();
		if (subject == null || subject.isBlank()) {
			throw new InvalidBearerTokenException("Token has no subject");
		}
		try {
			return new PreAuthenticatedAuthenticationToken(new UserId(UUID.fromString(subject)), jwt, List.of());
		}
		catch (IllegalArgumentException notUuid) {
			throw new InvalidBearerTokenException("Token subject is not a UUID", notUuid);
		}
	}

}
