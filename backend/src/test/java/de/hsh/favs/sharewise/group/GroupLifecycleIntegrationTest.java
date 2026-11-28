package de.hsh.favs.sharewise.group;

import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import de.hsh.favs.sharewise.ModuleIntegrationTest;
import de.hsh.favs.sharewise.account.domain.AccountFixture;
import de.hsh.favs.sharewise.group.web.GroupRequests;
import de.hsh.favs.sharewise.group.application.GroupArchiveService;
import de.hsh.favs.sharewise.expense.web.ExpenseRequests;
import de.hsh.favs.sharewise.settlement.api.Balances;
import de.hsh.favs.sharewise.settlement.application.*;
import de.hsh.favs.sharewise.shared.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.*;
import tools.jackson.databind.json.JsonMapper;

@ModuleIntegrationTest
class GroupLifecycleIntegrationTest {

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	GroupArchiveService archives;

	@Autowired
	SettlementPaymentService payments;

	@Autowired
	Balances balances;

	@Autowired
	org.springframework.jdbc.core.JdbcTemplate jdbc;

	@Test
	void readinessAndSelectiveArchivesEnforceMembershipAndReadLegacySnapshots() throws Exception {
		mvc.perform(get("/groups/" + group + "/closure-readiness").header("Authorization", alice.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.canClose").value(true));
		mvc.perform(get("/groups/" + group + "/closure-readiness").header("Authorization", bob.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.blockers[0]").value("NOT_AN_ADMIN"));
		command("close", alice, 0, "").andExpect(status().isOk());
		mvc.perform(get("/groups/" + group + "/archive-summaries").header("Authorization", bob.bearer()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$[0].version").value(1))
			.andExpect(jsonPath("$[0].snapshot").doesNotExist());
		jdbc.update("update group_archives set snapshot = (snapshot::jsonb - 'schemaVersion')::text where group_id = ?",
				group);
		mvc.perform(get("/groups/" + group + "/archives/1").header("Authorization", bob.bearer()))
			.andExpect(status().isOk())
			.andExpect(header().string("Cache-Control", "private, no-store"))
			.andExpect(jsonPath("$.snapshot.schemaVersion").value(1));
		for (String path : List.of("closure-readiness", "archive-summaries", "archives/1"))
			mvc.perform(get("/groups/" + group + "/" + path).header("Authorization", outsider.bearer()))
				.andExpect(status().isForbidden());
		mvc.perform(get("/groups/" + group + "/archives/99").header("Authorization", alice.bearer()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.code").value("ARCHIVE_NOT_FOUND"));
	}

	@Test
	void archivePersistenceFailureRollsBackTheEntireClosure() {
		// A real database constraint injects a write failure, not a mocked transaction.
		jdbc.execute(
				"alter table group_archives add constraint reject_test_archive check (group_id <> '" + group + "')");
		try {
			assertThatThrownBy(() -> archives.closeGroup(new GroupId(group), alice.userId(), 0))
				.isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
			var lifecycle = archives.getLifecycle(new GroupId(group), alice.userId());
			assertThat(lifecycle.status().name()).isEqualTo("OPEN");
			assertThat(lifecycle.revision()).isZero();
			assertThat(lifecycle.archiveCount()).isZero();
			assertThat(lifecycle.history()).isEmpty();
		}
		finally {
			jdbc.execute("alter table group_archives drop constraint reject_test_archive");
		}
	}

	@Test
	void concurrentExpenseIsEitherIncludedOrRejectedAfterClosure() throws Exception {
		var pool = Executors.newFixedThreadPool(2);
		var start = new CountDownLatch(1);
		try {
			var expense = pool.submit(() -> {
				start.await();
				return new ExpenseRequests(mvc, json).inGroup(group)
					.withTotalAmount("10.00")
					.splitBetween(alice)
					.record(alice)
					.andReturn()
					.getResponse()
					.getStatus();
			});
			var close = pool.submit(() -> {
				start.await();
				return command("close", alice, 0, "").andReturn().getResponse();
			});
			start.countDown();
			int recorded = expense.get(30, TimeUnit.SECONDS);
			var response = close.get(30, TimeUnit.SECONDS);
			assertThat(recorded).isIn(201, 422);
			if (response.getStatus() == 409) {
				assertThat(json.readTree(response.getContentAsString()).get("code").asString())
					.isEqualTo("FINANCIAL_PROCESSING_PENDING");
				await().atMost(Duration.ofSeconds(15))
					.until(() -> archives.readiness(new GroupId(group), alice.userId()).canClose());
				command("close", alice, 0, "").andExpect(status().isOk());
			}
			else
				assertThat(response.getStatus()).isEqualTo(200);
			assertThat(archives.archive(new GroupId(group), alice.userId(), 1).snapshot().finances().expenses())
				.hasSize(recorded == 201 ? 1 : 0);
		}
		finally {
			pool.shutdownNow();
		}
	}

	AccountFixture alice, bob, outsider;

	UUID group;

	@BeforeEach
	void setup() throws Exception {
		alice = AccountFixture.signUp(mvc, json, "Alice");
		bob = AccountFixture.signUp(mvc, json, "Bob");
		outsider = AccountFixture.signUp(mvc, json, "Outsider");
		group = new GroupRequests(mvc, json).groupWith(alice, "Archive trip", bob);
	}

	ResultActions command(String action, AccountFixture actor, long revision, String reason) throws Exception {
		return mvc.perform(post("/groups/" + group + "/" + action).header("Authorization", actor.bearer())
			.contentType(APPLICATION_JSON)
			.content(json.writeValueAsString(Map.of("expectedRevision", revision, "reason", reason))));
	}

	@Test
	void permissionsReasonsAndClosedWriteGuards() throws Exception {
		mvc.perform(post("/groups/" + group + "/close").contentType(APPLICATION_JSON)
			.content("{\"expectedRevision\":0,\"reason\":\"\"}")).andExpect(status().isUnauthorized());
		command("close", bob, 0, "").andExpect(status().isForbidden())
			.andExpect(jsonPath("$.code").value("NOT_AN_ADMIN"));
		command("close", alice, 0, "").andExpect(status().isOk()).andExpect(jsonPath("$.archiveCount").value(1));
		new ExpenseRequests(mvc, json).inGroup(group)
			.splitBetween(alice, bob)
			.record(alice)
			.andExpect(status().isUnprocessableContent());
		command("reopen", bob, 1, "Fix").andExpect(status().isForbidden());
		command("reopen", alice, 1, " ").andExpect(status().isBadRequest());
		command("close", alice, 0, "").andExpect(status().isConflict());
		mvc.perform(get("/groups/" + group + "/archives").header("Authorization", outsider.bearer()))
			.andExpect(status().isForbidden());
		command("reopen", alice, 1, "Correct receipt").andExpect(status().isOk());
		command("close", alice, 0, "").andExpect(status().isConflict());
		command("close", alice, 2, "").andExpect(status().isOk()).andExpect(jsonPath("$.archiveCount").value(2));
	}

	@Test
	void correctionAndRepaymentCreateANewSnapshotWithoutChangingTheOldOne() throws Exception {
		var id = new GroupId(group);
		String body = new ExpenseRequests(mvc, json).inGroup(group)
			.withTotalAmount("100.00")
			.splitBetween(alice, bob)
			.record(alice)
			.andExpect(status().isCreated())
			.andReturn()
			.getResponse()
			.getContentAsString();
		String expense = json.readTree(body).get("id").asString();
		waitForBalance(bob.userId(), "-50.00");
		assertThat(archives.readiness(id, alice.userId()).blockers()).contains(ErrorCode.BALANCES_NOT_ZERO);
		command("close", alice, 0, "").andExpect(status().isUnprocessableContent())
			.andExpect(jsonPath("$.code").value("BALANCES_NOT_ZERO"));
		var p = payments
			.record(new RecordSettlementPaymentCommand(id, bob.userId(), alice.userId(), Money.eur("50.00"), null));
		command("close", alice, 0, "").andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("PAYMENTS_PENDING"));
		var readiness = archives.readiness(id, alice.userId());
		assertThat(readiness.pendingPayments()).isEqualTo(1);
		assertThat(readiness.blockers()).contains(ErrorCode.PAYMENTS_PENDING);
		payments.confirm(alice.userId(), p.paymentId());
		waitForBalance(bob.userId(), "0.00");
		assertThat(archives.getLifecycle(id, alice.userId()).status().name()).isEqualTo("OPEN");
		command("close", alice, 0, "").andExpect(status().isOk());
		String original = json.writeValueAsString(archives.listArchives(id, alice.userId()).getFirst());
		command("reopen", alice, 1, "Wrong receipt amount").andExpect(status().isOk());
		mvc.perform(
				post("/groups/" + group + "/expenses/" + expense + "/correct").header("Authorization", alice.bearer())
					.contentType(APPLICATION_JSON)
					.content("{\"title\":\"Corrected hotel\",\"totalAmount\":\"80.00\"}"))
			.andExpect(status().isOk());
		waitForBalance(bob.userId(), "10.00");
		var refund = payments
			.record(new RecordSettlementPaymentCommand(id, alice.userId(), bob.userId(), Money.eur("10.00"), null));
		payments.confirm(bob.userId(), refund.paymentId());
		waitForBalance(bob.userId(), "0.00");
		command("close", alice, 2, "").andExpect(status().isOk());
		var versions = archives.listArchives(id, alice.userId());
		assertThat(versions).hasSize(2);
		assertThat(json.writeValueAsString(versions.getFirst())).isEqualTo(original);
		assertThat(versions.getLast().snapshot().finances().expenses()).hasSize(2);
		assertThat(versions.getLast().snapshot().finances().payments()).hasSize(2);
	}

	@Test
	void concurrentCloseCreatesOneVersion() throws Exception {
		var pool = Executors.newFixedThreadPool(2);
		var start = new CountDownLatch(1);
		try {
			Callable<Boolean> close = () -> {
				start.await();
				try {
					archives.closeGroup(new GroupId(group), alice.userId(), 0);
					return true;
				}
				catch (DomainException e) {
					assertThat(e.code()).isEqualTo(ErrorCode.LIFECYCLE_CONFLICT);
					return false;
				}
			};
			var a = pool.submit(close);
			var b = pool.submit(close);
			start.countDown();
			assertThat(List.of(a.get(15, TimeUnit.SECONDS), b.get(15, TimeUnit.SECONDS)))
				.containsExactlyInAnyOrder(true, false);
			assertThat(archives.listArchives(new GroupId(group), alice.userId())).hasSize(1);
		}
		finally {
			pool.shutdownNow();
		}
	}

	void waitForBalance(UserId person, String expected) {
		await().atMost(Duration.ofSeconds(15))
			.untilAsserted(() -> assertThat(balances.of(new GroupId(group))
				.stream()
				.filter(b -> b.userId().equals(person))
				.findFirst()
				.orElseThrow()
				.netBalance()
				.amount()).isEqualByComparingTo(expected));
	}

}
