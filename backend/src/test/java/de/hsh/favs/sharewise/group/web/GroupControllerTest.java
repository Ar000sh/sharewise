package de.hsh.favs.sharewise.group.web;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.expense.web.ExpenseRequests;
import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.api.GroupClosed;
import de.hsh.favs.sharewise.group.api.GroupCreated;
import de.hsh.favs.sharewise.group.api.GroupDeleted;
import de.hsh.favs.sharewise.group.api.GroupLocked;
import de.hsh.favs.sharewise.group.api.GroupReopened;
import de.hsh.favs.sharewise.group.api.GroupUnarchived;
import de.hsh.favs.sharewise.group.api.GroupUnlocked;
import de.hsh.favs.sharewise.group.api.MemberJoined;
import de.hsh.favs.sharewise.group.api.MemberLeft;
import de.hsh.favs.sharewise.group.api.MemberPromoted;
import de.hsh.favs.sharewise.group.api.MemberRemoved;
import de.hsh.favs.sharewise.group.api.GroupRole;
import de.hsh.favs.sharewise.shared.GroupId;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

/** API contract of the group endpoints through the whole stack down to Postgres. */
@ModuleIntegrationTest
class GroupControllerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	ApplicationEvents events;

	@Autowired
	JsonMapper json;

	GroupRequests groups;

	AccountFixture alice;

	AccountFixture bob;

	AccountFixture carol;

	@BeforeEach
	void setUp() throws Exception {
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		carol = AccountFixture.signUp(mvc, json, "Carol");
		groups = new GroupRequests(mvc, json);
	}

	@Test
	void postCreatesTheGroupWithTheCallerAsAdminAndPublishesBothEvents() throws Exception {
		// when
		String body = groups.body(groups.create(alice, "Mallorca 2027")
			.andExpect(status().isCreated())
			.andExpect(content().contentTypeCompatibleWith(APPLICATION_JSON))
			.andExpect(jsonPath("$.name").value("Mallorca 2027"))
			.andExpect(jsonPath("$.status").value("OPEN"))
			.andExpect(jsonPath("$.memberCount").value(1)));

		// then
		GroupId id = new GroupId(UUID.fromString(json.readTree(body).get("id").asString()));
		assertThat(events.stream(GroupCreated.class).filter(e -> e.groupId().equals(id))).singleElement()
			.satisfies(e -> assertThat(e.creator()).isEqualTo(alice.userId()));
		assertThat(events.stream(MemberJoined.class).filter(e -> e.groupId().equals(id))).singleElement()
			.satisfies(e -> {
				assertThat(e.userId()).isEqualTo(alice.userId());
				assertThat(e.role()).isEqualTo(GroupRole.ADMIN);
				assertThat(e.invitedBy()).isNull();
			});
		groups.detail(id.value(), alice)
			.andExpect(jsonPath("$.members[0].userId").value(alice.idString()))
			.andExpect(jsonPath("$.members[0].displayName").value(alice.displayName()))
			.andExpect(jsonPath("$.members[0].role").value("ADMIN"));
	}

	@ParameterizedTest
	@ValueSource(strings = { "", "   ", "{not json" })
	void postWithBlankNameOrBrokenJsonIs400(String name) throws Exception {
		// "{not json" is sent as the raw body, the others as the name
		var request = post("/groups").header("Authorization", alice.bearer()).contentType(APPLICATION_JSON);
		request = name.startsWith("{") ? request.content(name) : request.content("{\"name\":\"" + name + "\"}");

		mvc.perform(request)
			.andExpect(status().isBadRequest())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void postWithMissingNameOrNameOver100CharactersIs400() throws Exception {
		mvc.perform(post("/groups").header("Authorization", alice.bearer()).contentType(APPLICATION_JSON).content("{}"))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
		groups.create(alice, "x".repeat(101)).andExpect(status().isBadRequest());
		groups.create(alice, "x".repeat(100)).andExpect(status().isCreated());
	}

	@Test
	void getListsOnlyTheGroupsTheCallerIsMemberOf() throws Exception {
		// given
		String joined = "Joined " + UUID.randomUUID();
		String foreign = "Foreign " + UUID.randomUUID();
		groups.groupWith(alice, joined, bob);
		groups.createGroup(carol, foreign);

		// when / then
		groups.list(bob)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[?(@.name=='" + joined + "')].memberCount").value(2))
			.andExpect(jsonPath("$[?(@.name=='" + foreign + "')]", hasSize(0)));
	}

	@Test
	void getDetailListsMembersWithNamesAndRoles() throws Exception {
		// given
		UUID id = groups.groupWith(alice, "Trip", bob);

		// when / then
		groups.detail(id, bob)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.memberCount").value(2))
			.andExpect(jsonPath("$.members[?(@.userId=='" + alice.idString() + "')].displayName")
				.value(alice.displayName()))
			.andExpect(jsonPath("$.members[?(@.userId=='" + alice.idString() + "')].role").value("ADMIN"))
			.andExpect(
					jsonPath("$.members[?(@.userId=='" + bob.idString() + "')].displayName").value(bob.displayName()))
			.andExpect(jsonPath("$.members[?(@.userId=='" + bob.idString() + "')].role").value("MEMBER"));
	}

	@Test
	void getDetailAsNonMemberIs403() throws Exception {
		UUID id = groups.createGroup(alice, "Private");

		groups.detail(id, bob).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("NOT_A_MEMBER"));
	}

	@Test
	void getDetailOfAnUnknownGroupIs404() throws Exception {
		groups.detail(UUID.randomUUID(), alice)
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("GROUP_NOT_FOUND"));
	}

	@Test
	void promoteMakesTheMemberAnAdminAndPublishesMemberPromoted() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Promotion", bob);

		// when
		groups.promote(group, alice, bob)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.userId").value(bob.idString()))
			.andExpect(jsonPath("$.displayName").value(bob.displayName()))
			.andExpect(jsonPath("$.role").value("ADMIN"));

		// then
		groups.detail(group, bob)
			.andExpect(jsonPath("$.members[?(@.userId=='" + bob.idString() + "')].role").value("ADMIN"));
		assertThat(events.stream(MemberPromoted.class).filter(e -> e.groupId().value().equals(group))).singleElement()
			.satisfies(e -> {
				assertThat(e.userId()).isEqualTo(bob.userId());
				assertThat(e.promotedBy()).isEqualTo(alice.userId());
			});
	}

	@Test
	void promoteAsAMemberWhoIsNotAdminIs403NotAnAdminAndChangesNothing() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Only admins promote", bob, carol);

		// when / then
		groups.promote(group, bob, carol)
			.andExpect(status().isForbidden())
			.andExpect(jsonPath("$.code").value("NOT_AN_ADMIN"));
		groups.detail(group, alice)
			.andExpect(jsonPath("$.members[?(@.userId=='" + carol.idString() + "')].role").value("MEMBER"));
		assertThat(events.stream(MemberPromoted.class).filter(e -> e.groupId().value().equals(group))).isEmpty();
	}

	@Test
	void leavingIs204PublishesMemberLeftAndTheGroupListsThePersonAsFormerMember() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Leave me", bob);

		// when
		groups.leave(group, bob).andExpect(status().isNoContent());

		// then Bob is no longer in the group, but its detail still names him (R13)
		groups.detail(group, alice)
			.andExpect(jsonPath("$.memberCount").value(1))
			.andExpect(jsonPath("$.members[*].userId").value(contains(alice.idString())))
			.andExpect(jsonPath("$.formerMembers[0].userId").value(bob.idString()))
			.andExpect(jsonPath("$.formerMembers[0].displayName").value(bob.displayName()));
		groups.detail(group, bob).andExpect(status().isForbidden());
		assertThat(events.stream(MemberLeft.class).filter(e -> e.groupId().value().equals(group))).singleElement()
			.satisfies(e -> assertThat(e.userId()).isEqualTo(bob.userId()));
	}

	@Test
	void theLastAdminLeavingIs409LastAdminAndNothingChanges() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Who stays in charge", bob);

		// when / then
		groups.leave(group, alice).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("LAST_ADMIN"));
		groups.detail(group, alice).andExpect(jsonPath("$.memberCount").value(2));
		assertThat(events.stream(MemberLeft.class).filter(e -> e.groupId().value().equals(group))).isEmpty();
	}

	@Test
	void anAdminRemovingAMemberIs204AndPublishesMemberRemoved() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Remove one", bob);

		// when
		groups.remove(group, alice, bob).andExpect(status().isNoContent());

		// then
		groups.detail(group, alice).andExpect(jsonPath("$.formerMembers[0].userId").value(bob.idString()));
		assertThat(events.stream(MemberRemoved.class).filter(e -> e.groupId().value().equals(group))).singleElement()
			.satisfies(e -> {
				assertThat(e.userId()).isEqualTo(bob.userId());
				assertThat(e.removedBy()).isEqualTo(alice.userId());
			});
	}

	@Test
	void removingAsAMemberWhoIsNotAdminIs403AndRemovingYourselfIs422() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Who may remove", bob, carol);

		// when / then
		groups.remove(group, bob, carol)
			.andExpect(status().isForbidden())
			.andExpect(jsonPath("$.code").value("NOT_AN_ADMIN"));
		groups.remove(group, alice, alice)
			.andExpect(status().isUnprocessableContent())
			.andExpect(jsonPath("$.code").value("CANNOT_REMOVE_YOURSELF"));
		groups.detail(group, alice).andExpect(jsonPath("$.memberCount").value(3));
		assertThat(events.stream(MemberRemoved.class).filter(e -> e.groupId().value().equals(group))).isEmpty();
	}

	@Test
	void aRemovedPersonWhoIsInvitedAgainAndAcceptsIsAMemberAgain() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Come back", bob);
		groups.remove(group, alice, bob).andExpect(status().isNoContent());

		// when
		groups.accept(groups.invite(group, alice, bob), bob).andExpect(status().isOk());

		// then
		groups.detail(group, bob)
			.andExpect(jsonPath("$.memberCount").value(2))
			.andExpect(jsonPath("$.formerMembers").isEmpty());
	}

	@Test
	void lockingExpensesIs200ClosedPublishesTheEventAndNobodyCanBeInvitedAnyMore() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Lock me", bob);

		// when
		groups.lock(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("CLOSED_FOR_SETTLEMENT"));

		// then
		groups.createInvitation(group, alice, carol.username())
			.andExpect(status().isUnprocessableContent())
			.andExpect(jsonPath("$.code").value("GROUP_NOT_OPEN"));
		assertThat(events.stream(GroupLocked.class).filter(e -> e.groupId().value().equals(group))).singleElement()
			.satisfies(e -> assertThat(e.lockedBy()).isEqualTo(alice.userId()));
	}

	@Test
	void lockingAsAMemberWhoIsNotAdminIs403AndTheGroupStaysOpen() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Only admins lock", bob);

		// when / then
		groups.lock(group, bob).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("NOT_AN_ADMIN"));
		groups.detail(group, alice).andExpect(jsonPath("$.status").value("OPEN"));
	}

	@Test
	void unlockingALockedGroupIs200OpenAndUnlockingAnOpenOneIs409() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Unlock me", bob);
		groups.lock(group, alice).andExpect(status().isOk());

		// when / then
		groups.unlock(group, alice).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("OPEN"));
		groups.unlock(group, alice)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("GROUP_NOT_CLOSED"));
		assertThat(events.stream(GroupUnlocked.class).filter(e -> e.groupId().value().equals(group))).hasSize(1);
	}

	@Test
	void archivingWorksOnOpenGroupAndUnarchivingRestoresIt() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Archive shelf", bob);

		// when
		groups.archive(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("OPEN"))
			.andExpect(jsonPath("$.archived").value(true));

		// then writes are blocked while archived
		groups.lock(group, alice)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("GROUP_ARCHIVED"));
		groups.leave(group, bob).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("GROUP_ARCHIVED"));
		assertThat(events.stream(GroupArchived.class).filter(e -> e.groupId().value().equals(group))).singleElement()
			.satisfies(e -> assertThat(e.archivedBy()).isEqualTo(alice.userId()));

		// and unarchiving restores the active state
		groups.unarchive(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("OPEN"))
			.andExpect(jsonPath("$.archived").value(false));
		assertThat(events.stream(GroupUnarchived.class).filter(e -> e.groupId().value().equals(group))).hasSize(1);
	}

	@Test
	void closingPeriodCreatesVersionedSnapshotAndReopenPreservesIt() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Audit close", bob);
		groups.readiness(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.canClose").value(true))
			.andExpect(jsonPath("$.revision").value(0));

		// when closing v1
		groups.close(group, alice, 0, false)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("CLOSED"))
			.andExpect(jsonPath("$.revision").value(1))
			.andExpect(jsonPath("$.archiveCount").value(1));
		assertThat(events.stream(GroupClosed.class).filter(e -> e.groupId().value().equals(group))).hasSize(1);

		// then statement v1 exists and stale revision is rejected
		groups.archiveSummaries(group, alice).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
		groups.archiveVersion(group, alice, 1)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.version").value(1))
			.andExpect(jsonPath("$.snapshot.schemaVersion").value(2));

		// and reopening preserves v1 while returning to OPEN
		groups.reopen(group, alice, 1, "Forgot taxi")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("OPEN"))
			.andExpect(jsonPath("$.revision").value(2))
			.andExpect(jsonPath("$.archiveCount").value(1));
		assertThat(events.stream(GroupReopened.class).filter(e -> e.groupId().value().equals(group))).hasSize(1);
		groups.archiveSummaries(group, alice).andExpect(status().isOk()).andExpect(jsonPath("$", hasSize(1)));
	}

	@Test
	void unusedGroupCanBeDeletedWhileGroupWithExpensesCannotBeDeleted() throws Exception {
		// given an unused group
		UUID empty = groups.groupWith(alice, "Empty accidental group", bob);

		// when deleted
		groups.deleteGroup(empty, alice).andExpect(status().isNoContent());

		// then it is gone and remaining members got a notification event
		groups.detail(empty, alice).andExpect(status().isNotFound());
		assertThat(events.stream(GroupDeleted.class).filter(e -> e.groupId().equals(new GroupId(empty))))
			.singleElement()
			.satisfies(e -> assertThat(e.recipients()).containsExactly(bob.userId()));

		// given a group with an expense
		UUID used = groups.groupWith(alice, "Real trip", bob);
		new ExpenseRequests(mvc, json).inGroup(used)
			.withTotalAmount("20.00")
			.paidBy(alice)
			.splitBetween(alice, bob)
			.recorded(alice);

		// when / then deletion is refused
		groups.lifecycle(used, alice).andExpect(status().isOk()).andExpect(jsonPath("$.canDelete").value(false));
		groups.deleteGroup(used, alice)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("GROUP_HAS_FINANCIAL_HISTORY"));
	}

	@Test
	void promoteAsANonMemberIs403NotAMember() throws Exception {
		UUID group = groups.createGroup(alice, "Closed circle");

		groups.promote(group, bob, alice)
			.andExpect(status().isForbidden())
			.andExpect(jsonPath("$.code").value("NOT_A_MEMBER"));
	}

	@Test
	void promoteSomebodyWhoIsNotInTheGroupIs404MemberNotFound() throws Exception {
		UUID group = groups.createGroup(alice, "Outsider");

		groups.promote(group, alice, bob)
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("MEMBER_NOT_FOUND"));
	}

	@Test
	void promoteAnAdminIs409AlreadyAdmin() throws Exception {
		UUID group = groups.groupWith(alice, "Twice", bob);
		groups.promote(group, alice, bob).andExpect(status().isOk());

		groups.promote(group, alice, bob)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("ALREADY_ADMIN"));
		groups.promote(group, alice, alice)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("ALREADY_ADMIN"));
	}

	@Test
	void promoteInAnUnknownGroupIs404() throws Exception {
		groups.promote(UUID.randomUUID(), alice, bob)
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("GROUP_NOT_FOUND"));
	}

	@Test
	void getDetailWithAMalformedIdIs400() throws Exception {
		mvc.perform(get("/groups/not-a-uuid").header("Authorization", alice.bearer()))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void everyGroupEndpointNeedsAKnownUser() throws Exception {
		mvc.perform(get("/groups"))
			.andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
		mvc.perform(post("/groups").contentType(APPLICATION_JSON).content("{\"name\":\"x\"}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(get("/groups/" + UUID.randomUUID())).andExpect(status().isUnauthorized());
	}

}
