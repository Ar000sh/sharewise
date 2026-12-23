package de.hsh.favs.sharewise.settlement.web;

import de.hsh.favs.sharewise.group.api.GroupMembership;
import de.hsh.favs.sharewise.settlement.api.Balances;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /groups/{groupId}/balances}: every member's balance, sorted by user id.
 * Display names are resolved by the client through {@code sharewise-account}.
 */
@RestController
class BalanceController {

	private final Balances balances;

	private final GroupMembership membership;

	BalanceController(Balances balances, GroupMembership membership) {
		this.balances = balances;
		this.membership = membership;
	}

	@GetMapping("/groups/{groupId}/balances")
	List<BalanceResponse> getBalances(@PathVariable UUID groupId, @AuthenticationPrincipal UserId caller) {
		var group = new GroupId(groupId);
		membership.requireMember(group, caller);
		return balances.of(group)
			.stream()
			.map(balance -> new BalanceResponse(balance.userId().value(),
					balance.netBalance().amount().toPlainString()))
			.sorted(Comparator.comparing(BalanceResponse::userId))
			.toList();
	}

}
