package de.hsh.favs.sharewise.settlement.web;

import de.hsh.favs.sharewise.settlement.application.SettlementPlanService;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.UserId;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /groups/{groupId}/settlement-plan}: who pays whom to settle the group (R15),
 * with the amount already reserved on each pair and the amount payable now.
 */
@RestController
class SettlementPlanController {

	private final SettlementPlanService plans;

	private final SettlementResponseMapper mapper;

	SettlementPlanController(SettlementPlanService plans, SettlementResponseMapper mapper) {
		this.plans = plans;
		this.mapper = mapper;
	}

	@GetMapping("/groups/{groupId}/settlement-plan")
	List<SettlementPlanEntryResponse> getSettlementPlan(@PathVariable UUID groupId,
			@AuthenticationPrincipal UserId caller) {
		return mapper.toPlanResponses(plans.listPlanEntries(new GroupId(groupId), caller));
	}

}
