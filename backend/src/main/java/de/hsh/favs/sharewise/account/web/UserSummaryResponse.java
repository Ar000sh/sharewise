package de.hsh.favs.sharewise.account.web;

import de.hsh.favs.sharewise.account.api.UserProfile;
import java.util.UUID;

/** A person as others see them: no email, no status. */
record UserSummaryResponse(UUID userId, String displayName, String username) {

	static UserSummaryResponse of(UserProfile profile) {
		return new UserSummaryResponse(profile.userId().value(), profile.displayName(), profile.username());
	}

}
