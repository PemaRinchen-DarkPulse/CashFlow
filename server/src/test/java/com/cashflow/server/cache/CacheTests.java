package com.cashflow.server.cache;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
import com.cashflow.server.debt.Debt;
import com.cashflow.server.move.Move;
import com.cashflow.server.transaction.Transaction;
import com.cashflow.server.transfer.Transfer;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** The cache is on here (it is off in the other tests). The database is mocked: tests never touch real data. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=300" })
@AutoConfigureMockMvc
class CacheTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	ResponseCache cache;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	@BeforeEach
	void givenData() {
		for (String id : List.of("7", "8")) {
			when(users.findById(id)).thenReturn(
					Optional.of(new User(id, "Pat", id + "@example.com", "x", Instant.EPOCH, null, null)));
		}
		// Ids stay unique per run, so one test's answers are never another's.
		cache.changed("7");
		cache.changed("8");
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Transaction.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Debt.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Move.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Transfer.class));
		doReturn(List.of(account(100000))).when(mongo).find(any(Query.class), eq(BankAccount.class));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Transaction.class));
		doReturn(true).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		doReturn(true).when(mongo).exists(any(Query.class), eq(Budget.class));
		doAnswer(call -> {
			Transaction t = call.getArgument(0);
			return new Transaction("t1", t.userId(), t.type(), t.title(), t.amountMinor(), t.category(), t.date(),
					t.budgetId(), t.accountId(), t.createdAt(), t.counted());
		}).when(mongo).insert(any(Transaction.class));
	}

	private static BankAccount account(long balanceMinor) {
		return new BankAccount("a1", "7", "Druk PNB", "Savings", balanceMinor, Instant.EPOCH);
	}

	private static RequestPostProcessor signedIn(String userId) {
		return jwt().jwt(token -> token.subject(userId));
	}

	@Test
	void aRepeatedReadIsAnsweredWithoutTheDatabase() throws Exception {
		mvc.perform(get("/api/transactions").with(signedIn("7")))
			.andExpect(status().isOk())
			.andExpect(header().doesNotExist("X-Cache"));
		mvc.perform(get("/api/transactions").with(signedIn("7")))
			.andExpect(status().isOk())
			.andExpect(header().string("X-Cache", "HIT"))
			.andExpect(jsonPath("$.transactions").isArray());

		verify(mongo, times(1)).find(any(Query.class), eq(Transaction.class));
	}

	@Test
	void aWriteMakesTheNextReadFreshEvenWhenTheChangeIsInAnotherList() throws Exception {
		mvc.perform(get("/api/accounts").with(signedIn("7")))
			.andExpect(jsonPath("$.accounts[0].balance").value(1000));

		// The balance is worked out from the transactions, so adding one must show in the accounts list.
		Transaction income = new Transaction("t1", "7", "income", "Pay", 50000, "Salary", "2026-12-01", null, "a1",
				Instant.EPOCH, true);
		doReturn(List.of(income)).when(mongo).find(any(Query.class), eq(Transaction.class));
		mvc.perform(post("/api/transactions").with(signedIn("7"))
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"type\":\"income\",\"title\":\"Pay\",\"amount\":500,\"category\":\"Salary\","
					+ "\"date\":\"2026-12-01\",\"accountId\":\"a1\"}")).andExpect(status().isCreated());

		mvc.perform(get("/api/accounts").with(signedIn("7")))
			.andExpect(header().doesNotExist("X-Cache"))
			.andExpect(jsonPath("$.accounts[0].balance").value(1500));
	}

	@Test
	void aRefusedWriteStillClearsWhatWasHeld() throws Exception {
		mvc.perform(get("/api/transactions").with(signedIn("7"))).andExpect(status().isOk());
		mvc.perform(post("/api/transactions").with(signedIn("7"))
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"type\":\"nonsense\"}")).andExpect(status().isBadRequest());

		mvc.perform(get("/api/transactions").with(signedIn("7"))).andExpect(header().doesNotExist("X-Cache"));
	}

	@Test
	void oneUsersAnswerIsNeverGivenToAnother() throws Exception {
		mvc.perform(get("/api/transactions").with(signedIn("7"))).andExpect(status().isOk());
		mvc.perform(get("/api/transactions").with(signedIn("8")))
			.andExpect(status().isOk())
			.andExpect(header().doesNotExist("X-Cache"));

		verify(mongo, times(2)).find(any(Query.class), eq(Transaction.class));
	}

	@Test
	void anotherUsersWriteLeavesThisUsersAnswersAlone() throws Exception {
		mvc.perform(get("/api/transactions").with(signedIn("7"))).andExpect(status().isOk());
		mvc.perform(post("/api/transactions").with(signedIn("8"))
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"type\":\"nonsense\"}")).andExpect(status().isBadRequest());

		mvc.perform(get("/api/transactions").with(signedIn("7"))).andExpect(header().string("X-Cache", "HIT"));
	}

	@Test
	void theSessionCheckIsNeverKept() throws Exception {
		mvc.perform(get("/api/auth/me").with(signedIn("7"))).andExpect(status().isOk());
		mvc.perform(get("/api/auth/me").with(signedIn("7"))).andExpect(header().doesNotExist("X-Cache"));

		verify(users, times(2)).findById("7");
	}

	@Test
	void anAnswerReadBeforeAChangeIsNotKeptAfterIt() {
		long before = cache.generation("9");
		cache.changed("9");
		cache.put("9", before, "/api/goals", "{}".getBytes(), "application/json");

		assertNull(cache.get("9", cache.generation("9"), "/api/goals"));
		assertNull(cache.get("9", before, "/api/goals"));
	}

	@Test
	void whatIsHeldStaysWithinTheByteBudgetAndTheLeastRecentGoesFirst() {
		ResponseCache small = new ResponseCache(300, 1);
		byte[] half = new byte[400 * 1024];
		small.put("u", 0, "/a", half, "application/json");
		small.put("u", 0, "/b", half, "application/json");
		assertNotNull(small.get("u", 0, "/a"));
		small.put("u", 0, "/c", half, "application/json");

		assertNotNull(small.get("u", 0, "/a"));
		assertNull(small.get("u", 0, "/b"));
		assertNotNull(small.get("u", 0, "/c"));
		small.put("u", 0, "/huge", new byte[2 * 1024 * 1024], "application/json");
		assertNull(small.get("u", 0, "/huge"));
	}

	@Test
	void aTimeOfZeroTurnsItOff() {
		assertFalse(new ResponseCache(0, 24).enabled());
		assertTrue(new ResponseCache(300, 24).enabled());
		assertEquals(0, new ResponseCache(300, 24).generation("nobody"));
	}

}
