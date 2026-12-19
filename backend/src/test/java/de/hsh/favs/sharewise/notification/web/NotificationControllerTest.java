package de.hsh.favs.sharewise.notification.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.MutableClock;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.expense.web.ExpenseRequests;
import de.hsh.favs.sharewise.group.api.GroupArchived;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import de.hsh.favs.sharewise.notification.application.NotificationService;
import de.hsh.favs.sharewise.notification.domain.Notification;
import de.hsh.favs.sharewise.notification.domain.NotificationType;
import de.hsh.favs.sharewise.settlement.application.GroupLedgerService;
import de.hsh.favs.sharewise.settlement.web.SettlementRequests;
import de.hsh.favs.sharewise.shared.GroupId;
import de.hsh.favs.sharewise.shared.MessageId;
import de.hsh.favs.sharewise.shared.UserId;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * API contract of the inbox, driven by the real flow: an invitation is answered, the
 * group publishes the event, the notification module writes the entry asynchronously.
 */
@ModuleIntegrationTest
class NotificationControllerTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	MutableClock clock;

	@Autowired
	NotificationService notifications;

	@Autowired
	GroupLedgerService ledgers;

	GroupRequests groups;

	AccountFixture alice;

	AccountFixture bob;

	AccountFixture carol;

	@BeforeEach
	void setUp() throws Exception {
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		carol = AccountFixture.signUp(mvc, json, "Carol");
		clock.reset();
		groups = new GroupRequests(mvc, json);
	}

	@Test
	void anAcceptedInvitationShowsAJoinedEntryWithActorGroupAndUnreadCount() throws Exception {
		// given
		UUID group = groups.createGroup(alice, "Mallorca 2027");

		// when
		groups.accept(groups.invite(group, alice, bob), bob).andExpect(status().isOk());

		// then
		JsonNode inbox = awaitEntries(alice, 1);
		assertThat(inbox.get("unreadCount").asInt()).isEqualTo(1);
		JsonNode entry = inbox.get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("MEMBER_JOINED");
		assertThat(entry.get("readAt").isNull()).isTrue();
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(bob.idString());
		assertThat(entry.get("actor").get("username").asString()).isEqualTo(bob.username());
		assertThat(entry.get("actor").get("displayName").asString()).isEqualTo(bob.displayName());
		assertThat(entry.get("group").get("id").asString()).isEqualTo(group.toString());
		assertThat(entry.get("group").get("name").asString()).isEqualTo("Mallorca 2027");
		assertThat(entry.get("reference").asString()).isEqualTo(bob.idString());
	}

	@Test
	void aDeclinedInvitationShowsADeclinedEntryPointingAtTheInvitation() throws Exception {
		// given
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		UUID invitation = groups.invite(group, alice, bob);

		// when
		groups.decline(invitation, bob).andExpect(status().isNoContent());

		// then
		JsonNode entry = awaitEntries(alice, 1).get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("INVITATION_DECLINED");
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(bob.idString());
		assertThat(entry.get("reference").asString()).isEqualTo(invitation.toString());
	}

	@Test
	void aConfirmedPaymentShowsAConfirmedEntryForTheDebtorPointingAtThePayment() throws Exception {
		// given bob owes alice 50.00 and reports the payment
		var settlement = new SettlementRequests(mvc, json);
		UUID group = groups.groupWith(alice, "Trip", bob);
		SettlementRequests.bookDebt(ledgers, group, alice, bob, "50.00");
		UUID payment = settlement.recordedPayment(group, bob, alice, "50.00");

		// when
		settlement.confirm(payment, alice).andExpect(status().isOk());

		// then the entry arrives through the settlement event (I2)
		JsonNode entry = awaitEntries(bob, 1).get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("PAYMENT_CONFIRMED");
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(alice.idString());
		assertThat(entry.get("group").get("id").asString()).isEqualTo(group.toString());
		assertThat(entry.get("reference").asString()).isEqualTo(payment.toString());
	}

	@Test
	void aRecordedExpenseShowsAnEntryForEveryoneInvolvedButNotForTheRecorder() throws Exception {
		// given a group of three
		UUID group = groups.groupWith(alice, "Trip", bob, carol);

		// when alice records the hotel, pays it and shares it with both
		new ExpenseRequests(mvc, json).inGroup(group)
			.paidBy(alice)
			.splitBetween(alice, bob, carol)
			.record(alice)
			.andExpect(status().isCreated());

		// then bob and carol hear about it through the expense event, naming alice
		for (AccountFixture other : new AccountFixture[] { bob, carol }) {
			JsonNode entry = awaitEntries(other, 1).get("items").get(0);
			assertThat(entry.get("type").asString()).isEqualTo("EXPENSE_RECORDED");
			assertThat(entry.get("actor").get("userId").asString()).isEqualTo(alice.idString());
			assertThat(entry.get("group").get("id").asString()).isEqualTo(group.toString());
		}
		// and alice, who recorded it, has only the entries for the two people who joined
		inbox(alice, "").andExpect(jsonPath("$.items[?(@.type=='EXPENSE_RECORDED')]").isEmpty());
	}

	@Test
	void aPromotionShowsAPromotedEntryToThePromotedPersonOnly() throws Exception {
		// given Bob joined Alice's group
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.promote(group, alice, bob).andExpect(status().isOk());

		// then Bob's only entry is the promotion; Alice's only entry is still Bob's join
		JsonNode entry = awaitEntries(bob, 1).get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("MEMBER_PROMOTED");
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(alice.idString());
		assertThat(entry.get("group").get("id").asString()).isEqualTo(group.toString());
		assertThat(entry.get("reference").asString()).isEqualTo(bob.idString());
		JsonNode alicesEntries = awaitEntries(alice, 1).get("items");
		assertThat(alicesEntries).hasSize(1);
		assertThat(alicesEntries.get(0).get("type").asString()).isEqualTo("MEMBER_JOINED");
	}

	@Test
	void aRemovalShowsARemovedEntryToTheRemovedPerson() throws Exception {
		// given Bob joined Alice's group
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.remove(group, alice, bob).andExpect(status().isNoContent());

		// then
		JsonNode entry = awaitEntries(bob, 1).get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("MEMBER_REMOVED");
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(alice.idString());
		assertThat(entry.get("group").get("id").asString()).isEqualTo(group.toString());
		assertThat(entry.get("reference").asString()).isEqualTo(bob.idString());
	}

	@Test
	void closingAGroupShowsAClosedEntryToEveryMemberButTheAdmin() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when
		groups.close(group, alice).andExpect(status().isOk());

		// then Bob reads it; Alice, who closed it, has only Bob's join
		JsonNode entry = awaitEntries(bob, 1).get("items").get(0);
		assertThat(entry.get("type").asString()).isEqualTo("GROUP_CLOSED");
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(alice.idString());
		assertThat(entry.get("reference").asString()).isEqualTo(group.toString());
		assertThat(awaitEntries(alice, 1).get("items").get(0).get("type").asString()).isEqualTo("MEMBER_JOINED");
	}

	@Test
	void anAutomaticArchiveShowsAnEntryWithoutActorToEveryMember() throws Exception {
		// given
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);

		// when the group archived itself (no admin did it)
		notifications
			.recordGroupArchived(new GroupArchived(MessageId.random(), new GroupId(group), null, MutableClock.START));

		// then both read it, without an actor; Alice also still has Bob's join
		for (AccountFixture member : List.of(alice, bob)) {
			JsonNode items = json.readTree(inbox(member, "").andReturn().getResponse().getContentAsString())
				.get("items");
			assertThat(items.valueStream().filter(i -> i.get("type").asString().equals("GROUP_ARCHIVED")))
				.singleElement()
				.satisfies(archived -> assertThat(archived.get("actor").isNull()).isTrue());
		}
	}

	@Test
	void aCorrectionShowsACorrectedEntryToEverybodyInvolvedButTheCorrector() throws Exception {
		// given bob recorded a dinner that alice and he share
		UUID group = groups.groupWith(alice, "Mallorca 2027", bob);
		ExpenseRequests dinner = new ExpenseRequests(mvc, json).inGroup(group)
			.withTotalAmount("40.00")
			.paidBy(bob)
			.splitBetween(alice, bob);
		UUID expense = dinner.recorded(bob);
		awaitEntries(alice, 2);

		// when bob corrects it
		dinner.withTotalAmount("50.00").correct(expense, bob, null).andExpect(status().isOk());

		// then alice reads it (R7); bob, who corrected it, gets nothing (a frozen clock
		// gives
		// every entry the same time, so the entry is found by its type)
		JsonNode entry = awaitEntries(alice, 3).get("items")
			.valueStream()
			.filter(i -> i.get("type").asString().equals("EXPENSE_CORRECTED"))
			.findFirst()
			.orElseThrow();
		assertThat(entry.get("actor").get("userId").asString()).isEqualTo(bob.idString());
		assertThat(entry.get("reference").asString()).isEqualTo(expense.toString());
		inbox(bob, "").andExpect(jsonPath("$.items[?(@.type=='EXPENSE_CORRECTED')]").isEmpty());
	}

	@Test
	void theCreatorsOwnGroupCreationAndAnInviteWithoutAnAnswerShowNothing() throws Exception {
		// given
		UUID group = groups.createGroup(alice, "Quiet");
		groups.invite(group, alice, bob);

		// when / then Bob has a pending invitation but no inbox entry, Alice has none
		// either
		inbox(bob, "").andExpect(jsonPath("$.unreadCount").value(0)).andExpect(jsonPath("$.items.length()").value(0));
		inbox(alice, "").andExpect(jsonPath("$.unreadCount").value(0)).andExpect(jsonPath("$.items.length()").value(0));
	}

	@Test
	void theUnreadFilterListsOnlyUnreadEntriesAndReadMarksOneAndTheCountDrops() throws Exception {
		// given two entries for Alice
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		groups.accept(groups.invite(group, alice, bob), bob).andExpect(status().isOk());
		groups.accept(groups.invite(group, alice, carol), carol).andExpect(status().isOk());
		JsonNode both = awaitEntries(alice, 2);
		String first = both.get("items").get(0).get("id").asString();
		String second = both.get("items").get(1).get("id").asString();

		// when she reads one
		mvc.perform(post("/notifications/" + first + "/read").header("Authorization", alice.bearer()))
			.andExpect(status().isNoContent());

		// then
		inbox(alice, "?unread=true").andExpect(jsonPath("$.unreadCount").value(1))
			.andExpect(jsonPath("$.items.length()").value(1))
			.andExpect(jsonPath("$.items[0].id").value(second));
		inbox(alice, "").andExpect(jsonPath("$.items.length()").value(2));
	}

	@Test
	void readAllMarksOnlyTheCallersEntries() throws Exception {
		// given an entry for Alice (Bob joined) and one for Bob (Carol joined through
		// Bob, who can invite because Alice invited him as an admin)
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		String invited = groups
			.body(groups.createInvitation(group, alice, bob.username(), "ADMIN").andExpect(status().isCreated()));
		groups.accept(UUID.fromString(json.readTree(invited).get("invitationId").asString()), bob)
			.andExpect(status().isOk());
		groups.accept(groups.invite(group, bob, carol), carol).andExpect(status().isOk());
		awaitEntries(alice, 1);
		awaitEntries(bob, 1);

		// when
		mvc.perform(post("/notifications/read-all").header("Authorization", alice.bearer()))
			.andExpect(status().isNoContent());

		// then
		inbox(alice, "").andExpect(jsonPath("$.unreadCount").value(0));
		inbox(bob, "").andExpect(jsonPath("$.unreadCount").value(1));
	}

	@Test
	void anotherPersonsEntryIs404NotificationNotFoundOnRead() throws Exception {
		// given an entry of Alice
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		groups.accept(groups.invite(group, alice, bob), bob).andExpect(status().isOk());
		String id = awaitEntries(alice, 1).get("items").get(0).get("id").asString();

		// when / then Bob cannot touch it, and it stays unread
		mvc.perform(post("/notifications/" + id + "/read").header("Authorization", bob.bearer()))
			.andExpect(status().isNotFound())
			.andExpect(content().contentTypeCompatibleWith("application/problem+json"))
			.andExpect(jsonPath("$.code").value("NOTIFICATION_NOT_FOUND"));
		mvc.perform(post("/notifications/" + UUID.randomUUID() + "/read").header("Authorization", bob.bearer()))
			.andExpect(status().isNotFound());
		inbox(alice, "").andExpect(jsonPath("$.unreadCount").value(1));
	}

	@Test
	void anEntryWhoseActorAndGroupCannotBeResolvedHasNullActorAndGroup() throws Exception {
		// given an entry that points at an account and a group that do not exist
		notifications.record(Notification.notify(alice.userId(), NotificationType.MEMBER_JOINED,
				new GroupId(UUID.randomUUID()), new UserId(UUID.randomUUID()), UUID.randomUUID(), clock.instant()));

		// when / then
		inbox(alice, "").andExpect(status().isOk())
			.andExpect(jsonPath("$.items[0].actor").doesNotExist())
			.andExpect(jsonPath("$.items[0].group").doesNotExist());
	}

	@ParameterizedTest
	@ValueSource(strings = { "0", "51", "-1", "abc" })
	void aLimitOutsideOneToFiftyIs400(String limit) throws Exception {
		inbox(alice, "?limit=" + limit).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.code").value("BAD_REQUEST"));
	}

	@Test
	void theLimitCapsTheListButNotTheUnreadCount() throws Exception {
		// given two entries
		UUID group = groups.createGroup(alice, "Mallorca 2027");
		groups.accept(groups.invite(group, alice, bob), bob).andExpect(status().isOk());
		groups.accept(groups.invite(group, alice, carol), carol).andExpect(status().isOk());
		awaitEntries(alice, 2);

		// when / then
		inbox(alice, "?limit=1").andExpect(jsonPath("$.items.length()").value(1))
			.andExpect(jsonPath("$.unreadCount").value(2));
	}

	@Test
	void everyNotificationEndpointWithoutATokenIs401() throws Exception {
		mvc.perform(get("/notifications")).andExpect(status().isUnauthorized());
		mvc.perform(post("/notifications/read-all")).andExpect(status().isUnauthorized());
		mvc.perform(post("/notifications/" + UUID.randomUUID() + "/read")).andExpect(status().isUnauthorized());
	}

	private ResultActions inbox(AccountFixture caller, String query) throws Exception {
		return mvc.perform(get("/notifications" + query).header("Authorization", caller.bearer()));
	}

	/**
	 * Waits until the caller's inbox has {@code count} entries (the listener is
	 * asynchronous).
	 */
	private JsonNode awaitEntries(AccountFixture caller, int count) {
		JsonNode[] last = new JsonNode[1];
		await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
			last[0] = json.readTree(inbox(caller, "").andReturn().getResponse().getContentAsString());
			assertThat(last[0].get("items").size()).isEqualTo(count);
		});
		return last[0];
	}

}
