package de.hsh.favs.sharewise.group.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.OutboxMessages;
import de.hsh.favs.sharewise.AccountFixture;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What group sends to the services for each change: exactly the bodies of messages.md
 * (docs/specs/2026-12-20-microservices-tooling).
 */
@ModuleIntegrationTest
class GroupOutboxListenerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	OutboxMessages outbox;

	GroupRequests groups;

	AccountFixture alice;

	AccountFixture bob;

	@BeforeEach
	void setUp() throws Exception {
		outbox = new OutboxMessages(jdbc, json);
		groups = new GroupRequests(mvc, json);
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
	}

	@Test
	void theCreatorsJoinHasNoInviterAndAnInvitedJoinHasOne() throws Exception {
		// when
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// then
		JsonNode created = outbox.only("group.created", group, "groupId", "groupName", "creator");
		assertThat(created.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(created.get("creator").asString()).isEqualTo(alice.idString());

		List<JsonNode> joins = outbox.of("group.member-joined", group);
		assertThat(joins).hasSize(2).allSatisfy(join -> {
			assertThat(join.propertyNames()).containsExactlyInAnyOrder("groupId", "groupName", "userId", "role",
					"invitedBy");
			assertThat(join.get("groupName").asString()).isEqualTo("Mallorca 2027");
		});
		assertThat(joins.get(0).get("userId").asString()).isEqualTo(alice.idString());
		assertThat(joins.get(0).get("role").asString()).isEqualTo("ADMIN");
		assertThat(joins.get(0).get("invitedBy").isNull()).isTrue();
		assertThat(joins.get(1).get("userId").asString()).isEqualTo(bob.idString());
		assertThat(joins.get(1).get("role").asString()).isEqualTo("MEMBER");
		assertThat(joins.get(1).get("invitedBy").asString()).isEqualTo(alice.idString());
	}

	@Test
	void aDeclineNamesTheInvitationAndBothPeople() throws Exception {
		// given
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		UUID invitation = groups.invite(group, alice, bob);

		// when
		groups.decline(invitation, bob).andExpect(status().isNoContent());

		// then
		JsonNode body = outbox.only("group.invitation-declined", group, "groupId", "groupName", "invitationId",
				"invitee", "invitedBy");
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("invitationId").asString()).isEqualTo(invitation.toString());
		assertThat(body.get("invitee").asString()).isEqualTo(bob.idString());
		assertThat(body.get("invitedBy").asString()).isEqualTo(alice.idString());
	}

	@Test
	void aPromotionNamesThePromotedAndThePromoter() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.promote(group, alice, bob).andExpect(status().isOk());

		// then
		JsonNode body = outbox.only("group.member-promoted", group, "groupId", "groupName", "userId", "promotedBy");
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("userId").asString()).isEqualTo(bob.idString());
		assertThat(body.get("promotedBy").asString()).isEqualTo(alice.idString());
	}

	@Test
	void aRemovalNamesTheRemovedAndTheAdmin() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.remove(group, alice, bob).andExpect(status().isNoContent());

		// then
		JsonNode body = outbox.only("group.member-removed", group, "groupId", "groupName", "userId", "removedBy");
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("userId").asString()).isEqualTo(bob.idString());
		assertThat(body.get("removedBy").asString()).isEqualTo(alice.idString());
	}

	@Test
	void leavingNamesThePersonWhoLeft() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.leave(group, bob).andExpect(status().is2xxSuccessful());

		// then
		JsonNode body = outbox.only("group.member-left", group, "groupId", "groupName", "userId");
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get("userId").asString()).isEqualTo(bob.idString());
	}

	@Test
	void closingReopeningAndArchivingListEveryActiveMemberIncludingTheAdmin() throws Exception {
		// given Carol was a member and has left
		AccountFixture carol = AccountFixture.signUp(mvc, json, "Carol");
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob, carol);
		groups.leave(group, carol).andExpect(status().is2xxSuccessful());

		// when
		groups.close(group, alice).andExpect(status().isOk());
		groups.reopen(group, alice).andExpect(status().isOk());
		groups.close(group, alice).andExpect(status().isOk());
		groups.archive(group, alice).andExpect(status().isOk());

		// then
		assertThat(outbox.of("group.closed-for-settlement", group)).hasSize(2)
			.allSatisfy(body -> isAboutBothMembers(body, "closedBy"));
		assertThat(outbox.of("group.reopened", group)).singleElement()
			.satisfies(body -> isAboutBothMembers(body, "reopenedBy"));
		assertThat(outbox.of("group.archived", group)).singleElement()
			.satisfies(body -> isAboutBothMembers(body, "archivedBy"));
	}

	@Test
	void aRefusedCloseSendsNothing() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when Bob, who is no admin, tries
		groups.close(group, bob).andExpect(status().isForbidden());

		// then
		assertThat(outbox.of("group.closed-for-settlement", group)).isEmpty();
	}

	private void isAboutBothMembers(JsonNode body, String actorField) {
		assertThat(body.propertyNames()).containsExactlyInAnyOrder("groupId", "groupName", actorField, "activeMembers");
		assertThat(body.get("groupName").asString()).isEqualTo("Mallorca 2027");
		assertThat(body.get(actorField).asString()).isEqualTo(alice.idString());
		assertThat(body.get("activeMembers").valueStream().map(JsonNode::asString))
			.containsExactlyInAnyOrder(alice.idString(), bob.idString());
	}

}
