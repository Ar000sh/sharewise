package de.hsh.favs.sharewise.account.application;

import de.hsh.favs.sharewise.account.api.UserProfile;
import de.hsh.favs.sharewise.shared.DomainException;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.web.authentication.preauth.PreAuthenticatedAuthenticationToken;
import org.springframework.stereotype.Component;

/**
 * Runs right after the resource server has validated a Keycloak access token: checks the
 * authorized party ({@code azp}) when configured, resolves (or on the first request
 * creates) the caller's account and makes its {@link UserProfile} the principal (C4).
 * Runs in the filter chain without a transaction; {@link AccountService#resolveOrCreate}
 * opens one only when a brand-new subject signs in.
 */
@Component
class JwtCallerConverter implements Converter<Jwt, AbstractAuthenticationToken> {

	private final AccountService accounts;

	private final Set<String> allowedClients;

	JwtCallerConverter(AccountService accounts,
			@Value("${sharewise.security.allowed-clients:}") List<String> allowedClients) {
		this.accounts = accounts;
		this.allowedClients = allowedClients == null ? Set.of() : Set.copyOf(allowedClients);
	}

	@Override
	public AbstractAuthenticationToken convert(Jwt jwt) {
		if (!allowedClients.isEmpty()) {
			String azp = jwt.getClaimAsString("azp");
			if (azp == null || !allowedClients.contains(azp)) {
				throw new InvalidBearerTokenException("Token was not issued for an allowed client");
			}
		}
		var claims = new IdentityClaims(jwt.getSubject(), jwt.getClaimAsString("email"), jwt.getClaimAsString("name"),
				jwt.getClaimAsString("preferred_username"));
		try {
			UserProfile caller = accounts.resolveOrCreate(claims);
			return new PreAuthenticatedAuthenticationToken(caller, jwt, List.of());
		}
		catch (DomainException refused) {
			// An authentication exception lets the resource server answer 401 through the
			// entry point instead of the DomainException escaping the filter chain as a
			// 500.
			throw new InvalidBearerTokenException(refused.getMessage(), refused);
		}
	}

}
