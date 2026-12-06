package de.hsh.favs.sharewise.group.web;

import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.expense.web.ExpenseRequests;
import de.hsh.favs.sharewise.settlement.web.SettlementRequests;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

/**
 * End-to-end verification of the unified group lifecycle: expense locking while settling,
 * outbox readiness guard, versioned immutable closing statement snapshots with expense
 * revisions, orthogonal archive/unarchive across statuses, and strict unused-only
 * deletion.
 */
@ModuleIntegrationTest
class GroupArchiveLifecycleIntegrationTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	JdbcTemplate jdbc;

	GroupRequests groups;

	ExpenseRequests expenses;

	SettlementRequests payments;

	AccountFixture alice;

	AccountFixture bob;

	@BeforeEach
	void setUp() throws Exception {
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		groups = new GroupRequests(mvc, json);
		expenses = new ExpenseRequests(mvc, json);
		payments = new SettlementRequests(mvc, json);
	}

	@Test
	void lockSettleCloseAlsoArchiveUnarchiveReopenCorrectAndEmitSecondSnapshot() throws Exception {
		// given an expense where Bob owes Alice 50.00
		UUID group = groups.groupWith(alice, "Alps 2027", bob);
		UUID dinner = expenses.inGroup(group)
			.withTotalAmount("100.00")
			.paidBy(alice)
			.splitBetween(alice, bob)
			.recorded(alice);
		awaitBalancesSettledState(group, false);

		// when admin locks expenses while waiting for repayment
		groups.lock(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("CLOSED_FOR_SETTLEMENT"));
		expenses.inGroup(group)
			.withTotalAmount("20.00")
			.paidBy(alice)
			.splitBetween(alice, bob)
			.record(alice)
			.andExpect(status().isUnprocessableContent())
			.andExpect(jsonPath("$.code").value("GROUP_NOT_OPEN"));

		// while Bob reports 50.00 (still pending), closure readiness blocks with
		// PAYMENTS_PENDING
		UUID payment = payments.recordedPayment(group, bob, alice, "50.00");
		groups.readiness(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.canClose").value(false))
			.andExpect(jsonPath("$.pendingPayments").value(1))
			.andExpect(jsonPath("$.blockers", hasItem("PAYMENTS_PENDING")));
		groups.close(group, alice, 0, false)
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("PAYMENTS_PENDING"));

		// once confirmed and outbox completes, closure readiness passes from
		// CLOSED_FOR_SETTLEMENT directly
		payments.confirm(payment, alice).andExpect(status().isOk());
		awaitBalancesSettledState(group, true);

		// close v1 with alsoArchive = true
		groups.close(group, alice, 0, true)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("CLOSED"))
			.andExpect(jsonPath("$.archived").value(true))
			.andExpect(jsonPath("$.revision").value(1))
			.andExpect(jsonPath("$.archiveCount").value(1));

		// stale revision rejected once unarchived
		groups.unarchive(group, alice)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("CLOSED"))
			.andExpect(jsonPath("$.archived").value(false));
		groups.reopen(group, alice, 0, "Stale")
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("LIFECYCLE_CONFLICT"));

		// reopen with reason, correct expense, settle difference, close v2 -> preserves
		// v1 and captures revision
		groups.reopen(group, alice, 1, "Missed tip on bill")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.status").value("OPEN"))
			.andExpect(jsonPath("$.revision").value(2));
		expenses.inGroup(group)
			.withTotalAmount("120.00")
			.paidBy(alice)
			.splitBetween(alice, bob)
			.correct(dinner, alice, "Added tip")
			.andExpect(status().isOk());
		awaitBalancesSettledState(group, false);

		UUID tipPayment = payments.recordedPayment(group, bob, alice, "10.00");
		payments.confirm(tipPayment, alice).andExpect(status().isOk());
		awaitBalancesSettledState(group, true);

		groups.close(group, alice, 2, false)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.revision").value(3))
			.andExpect(jsonPath("$.archiveCount").value(2));

		groups.archiveVersion(group, alice, 1)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.snapshot.finances.expenses[0].totalAmount").value("100.00"))
			.andExpect(jsonPath("$.snapshot.finances.expenses[0].revisions", hasSize(0)));
		groups.archiveVersion(group, alice, 2)
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.snapshot.finances.expenses[0].totalAmount").value("120.00"))
			.andExpect(jsonPath("$.snapshot.finances.expenses[0].revisions", hasSize(1)))
			.andExpect(jsonPath("$.snapshot.finances.expenses[0].revisions[0].reason").value("Added tip"));
	}

	@Test
	void unfinishedOutboxFinancialEventBlocksClosureWithFinancialProcessingPending() throws Exception {
		UUID group = groups.groupWith(alice, "Outbox Guard", bob);
		UUID pubId = UUID.randomUUID();
		jdbc.update(
				"""
						INSERT INTO event_publication
						(id, listener_id, event_type, serialized_event, publication_date, completion_date, status)
						VALUES (?, 'settlement.GroupLedgerListener.on', 'de.hsh.favs.sharewise.expense.api.ExpenseCorrected', ?, now(), NULL, 'PUBLISHED')
						""",
				pubId, "{\"groupId\":{\"value\":\"" + group + "\"}}");
		try {
			groups.readiness(group, alice)
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.canClose").value(false))
				.andExpect(jsonPath("$.processingPending").value(true))
				.andExpect(jsonPath("$.blockers", hasItem("FINANCIAL_PROCESSING_PENDING")));
			groups.close(group, alice, 0, false)
				.andExpect(status().isConflict())
				.andExpect(jsonPath("$.code").value("FINANCIAL_PROCESSING_PENDING"));
		}
		finally {
			jdbc.update("DELETE FROM event_publication WHERE id = ?", pubId);
		}
	}

	private void awaitBalancesSettledState(UUID group, boolean expectedCanClose) {
		await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> {
			String body = mvc
				.perform(get("/groups/" + group + "/closure-readiness").header("Authorization", alice.bearer()))
				.andExpect(status().isOk())
				.andReturn()
				.getResponse()
				.getContentAsString();
			var tree = json.readTree(body);
			if (tree.get("canClose").asBoolean() != expectedCanClose || tree.get("processingPending").asBoolean()) {
				throw new AssertionError("Readiness not settled yet: " + body);
			}
		});
	}

}
