package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.account.api.CurrentUser;
import de.hsh.favs.sharewise.group.application.GroupArchiveService;
import de.hsh.favs.sharewise.group.persistence.ArchiveSummaryRow;
import de.hsh.favs.sharewise.shared.GroupId;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Period closure, reopening audit trail, closing statement snapshots, and restricted
 * deletion.
 */
@RestController
@RequestMapping("/groups/{groupId}")
class GroupLifecycleController {

	record CloseRequest(@NotNull @PositiveOrZero Long expectedRevision, Boolean alsoArchive) {

		boolean alsoArchiveOrFalse() {
			return Boolean.TRUE.equals(alsoArchive);
		}

	}

	record ReopenRequest(@NotNull @PositiveOrZero Long expectedRevision, @NotBlank @Size(max = 500) String reason) {

	}

	private final GroupArchiveService service;

	private final CurrentUser user;

	GroupLifecycleController(GroupArchiveService service, CurrentUser user) {
		this.service = service;
		this.user = user;
	}

	@DeleteMapping
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void deleteGroup(@PathVariable UUID groupId) {
		service.deleteGroup(new GroupId(groupId), user.get().userId());
	}

	@GetMapping("/lifecycle")
	GroupArchiveService.Lifecycle get(@PathVariable UUID groupId) {
		return service.getLifecycle(new GroupId(groupId), user.get().userId());
	}

	@GetMapping("/closure-readiness")
	GroupArchiveService.Readiness readiness(@PathVariable UUID groupId, HttpServletResponse response) {
		response.setHeader("Cache-Control", "private, no-store");
		return service.readiness(new GroupId(groupId), user.get().userId());
	}

	@GetMapping("/archive-summaries")
	List<ArchiveSummaryRow> summaries(@PathVariable UUID groupId, HttpServletResponse response) {
		response.setHeader("Cache-Control", "private, no-store");
		return service.summaries(new GroupId(groupId), user.get().userId());
	}

	@GetMapping("/archives/{version}")
	GroupArchiveService.Archive archive(@PathVariable UUID groupId, @PathVariable @Min(1) int version,
			HttpServletResponse response) {
		response.setHeader("Cache-Control", "private, no-store");
		return service.archive(new GroupId(groupId), user.get().userId(), version);
	}

	@PostMapping("/close")
	GroupArchiveService.Lifecycle close(@PathVariable UUID groupId, @Valid @RequestBody CloseRequest request) {
		return service.closeGroup(new GroupId(groupId), user.get().userId(), request.expectedRevision(),
				request.alsoArchiveOrFalse());
	}

	@PostMapping("/reopen")
	GroupArchiveService.Lifecycle reopen(@PathVariable UUID groupId, @Valid @RequestBody ReopenRequest request) {
		return service.reopenGroup(new GroupId(groupId), user.get().userId(), request.expectedRevision(),
				request.reason());
	}

}
