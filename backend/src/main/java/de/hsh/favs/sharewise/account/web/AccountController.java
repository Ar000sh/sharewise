package de.hsh.favs.sharewise.account.web;

import de.hsh.favs.sharewise.account.api.CurrentUser;
import de.hsh.favs.sharewise.account.api.UserProfiles;
import de.hsh.favs.sharewise.account.application.AccountService;
import de.hsh.favs.sharewise.account.domain.DisplayName;
import de.hsh.favs.sharewise.shared.UserId;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Current account endpoints ({@code /me}) and the names of other people ({@code /users}).
 * Sign-up and sign-in happen at Keycloak; the first call of {@code /me} after a login
 * also creates the account (D4).
 */
@RestController
class AccountController {

	private final CurrentUser currentUser;

	private final AccountService accounts;

	private final UserProfiles profiles;

	AccountController(CurrentUser currentUser, AccountService accounts, UserProfiles profiles) {
		this.currentUser = currentUser;
		this.accounts = accounts;
		this.profiles = profiles;
	}

	@GetMapping("/me")
	UserResponse me() {
		return UserResponse.of(currentUser.get());
	}

	@PatchMapping("/me")
	UserResponse changeDisplayName(@Valid @RequestBody ChangeDisplayNameRequest request) {
		return UserResponse
			.of(accounts.changeDisplayName(currentUser.get().userId(), new DisplayName(request.displayName())));
	}

	/**
	 * The names of the given people; an id without an account is left out. The services
	 * send ids only, so the page asks here for the names it shows.
	 */
	@GetMapping("/users")
	List<UserSummaryResponse> users(@RequestParam @Size(min = 1, max = 50) Set<UUID> ids) {
		return profiles.findProfiles(ids.stream().map(UserId::new).collect(Collectors.toSet()))
			.stream()
			.map(UserSummaryResponse::of)
			.toList();
	}

}
