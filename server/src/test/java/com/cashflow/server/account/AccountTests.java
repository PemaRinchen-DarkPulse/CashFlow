package com.cashflow.server.account;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.cashflow.server.debt.Debt;
import com.cashflow.server.move.Move;
import com.cashflow.server.transaction.Transaction;
import com.cashflow.server.transfer.Transfer;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.mongodb.client.result.DeleteResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** The database is mocked: tests never touch real data. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class AccountTests {

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	private final User user = new User("7", "Pat", "pat@example.com", "x", Instant.parse("2026-01-01T00:00:00Z"), null,
			null);

	@BeforeEach
	void givenUser() {
		when(users.findById("7")).thenReturn(Optional.of(user));
		doReturn(0L).when(mongo).count(any(Query.class), eq(BankAccount.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Transaction.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Debt.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Move.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Transfer.class));
		// Stands in for the database handing out an id.
		doAnswer(call -> {
			BankAccount a = call.getArgument(0);
			return new BankAccount("a1", a.userId(), a.name(), a.purpose(), a.balanceMinor(), a.createdAt());
		}).when(mongo).insert(any(BankAccount.class));
	}

	/** A signed-in user 7. */
	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions add(String json) throws Exception {
		return mvc.perform(post("/api/accounts").with(signedIn())
			.contentType(MediaType.APPLICATION_JSON)
			.content(json));
	}

	@Test
	void anAccountIsSavedForTheSignedInUser() throws Exception {
		add("{\"name\":\"  Druk PNB \",\"purpose\":\"Emergency fund\",\"balance\":1500.5}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.account.id").value("a1"))
			.andExpect(jsonPath("$.account.name").value("Druk PNB"))
			.andExpect(jsonPath("$.account.purpose").value("Emergency fund"))
			.andExpect(jsonPath("$.account.balance").value(1500.5))
			.andExpect(jsonPath("$.account.userId").doesNotExist());

		ArgumentCaptor<BankAccount> saved = ArgumentCaptor.forClass(BankAccount.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(150050L, saved.getValue().balanceMinor());
	}

	@Test
	void aMissingBalanceIsZero() throws Exception {
		add("{\"name\":\"Cash box\",\"purpose\":\"Daily\"}").andExpect(status().isCreated())
			.andExpect(jsonPath("$.account.balance").value(0));
	}

	@Test
	void badInputIsRefusedAndNothingIsSaved() throws Exception {
		add("{\"name\":\"  \",\"purpose\":\"x\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		add("{\"name\":\"" + "n".repeat(41) + "\",\"purpose\":\"x\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		add("{\"name\":\"A\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_purpose"));
		add("{\"name\":\"A\",\"purpose\":\"" + "p".repeat(31) + "\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_purpose"));
		add("{\"name\":\"A\",\"purpose\":\"B\",\"balance\":-1}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_balance"));
		add("{\"name\":\"A\",\"purpose\":\"B\",\"balance\":1000000000}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_balance"));
		add("{\"name\":\"A\",\"purpose\":\"B\",\"balance\":1.234}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_balance"));
		add("{\"name\":\"A\",\"purpose\":\"B\",\"balance\":1E999999999}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_balance"));
		add("{\"name\":\"A\",\"purpose\":\"B\",\"balance\":\"lots\"}").andExpect(status().isBadRequest());

		verify(mongo, never()).insert(any(BankAccount.class));
	}

	@Test
	void anAccountPastTheLimitIsRefused() throws Exception {
		doReturn((long) AccountController.MAX_ACCOUNTS).when(mongo).count(any(Query.class), eq(BankAccount.class));

		add("{\"name\":\"A\",\"purpose\":\"B\"}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("too_many_accounts"));
		verify(mongo, never()).insert(any(BankAccount.class));
	}

	@Test
	void aDeletedUsersTokenSavesNothing() throws Exception {
		when(users.findById("7")).thenReturn(Optional.empty());

		add("{\"name\":\"A\",\"purpose\":\"B\"}").andExpect(status().isUnauthorized());
		verify(mongo, never()).insert(any(BankAccount.class));
	}

	@Test
	void listAnswersOnlyTheUsersOwnAccountsOldestFirst() throws Exception {
		BankAccount account = new BankAccount("a1", "7", "Druk PNB", "Emergency fund", 250075L,
				Instant.parse("2026-02-01T00:00:00Z"));
		doReturn(List.of(account)).when(mongo).find(any(Query.class), eq(BankAccount.class));

		mvc.perform(get("/api/accounts").with(signedIn())).andExpect(status().isOk())
			.andExpect(jsonPath("$.accounts[0].name").value("Druk PNB"))
			.andExpect(jsonPath("$.accounts[0].balance").value(2500.75));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(BankAccount.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	private static Transaction recorded(String type, long amountMinor, String accountId) {
		return new Transaction("t", "7", type, "T", amountMinor, "Other", "2026-12-01", null, accountId, Instant.EPOCH,
				true);
	}

	@Test
	void theBalanceFollowsWhatWasRecordedAgainstTheAccount() throws Exception {
		doReturn(List.of(new BankAccount("a1", "7", "Druk PNB", "Daily", 100000L, Instant.EPOCH),
				new BankAccount("a2", "7", "BOB", "Savings", 0L, Instant.EPOCH)))
			.when(mongo)
			.find(any(Query.class), eq(BankAccount.class));
		doReturn(List.of(recorded("expense", 30000L, "a1"), recorded("income", 5000L, "a1"),
				recorded("expense", 2000L, "a2")))
			.when(mongo)
			.find(any(Query.class), eq(Transaction.class));
		doReturn(List.of(new Debt("d1", "7", "owe", "Dorji", 100000L, 10000L, null, Instant.EPOCH,
				Map.of("a1", -10000L))))
			.when(mongo)
			.find(any(Query.class), eq(Debt.class));
		doReturn(List.of(new Move("m1", "7", "b1", "2026-12", "b2", null, "2026-12", 40000L, "a1", "a2",
				Instant.EPOCH)))
			.when(mongo)
			.find(any(Query.class), eq(Move.class));
		doReturn(List.of(new Transfer("x1", "7", "a2", "a1", 10000L, null, Instant.EPOCH))).when(mongo)
			.find(any(Query.class), eq(Transfer.class));

		mvc.perform(get("/api/accounts").with(signedIn()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.accounts[0].balance").value(350.0))
			// Spending more than was there is shown rather than refused.
			.andExpect(jsonPath("$.accounts[1].balance").value(280.0));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Transaction.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		assertEquals(true, query.getValue().getQueryObject().get("counted"));
	}

	@Test
	void deleteIsScopedToTheUser() throws Exception {
		doReturn(DeleteResult.acknowledged(1)).when(mongo).remove(any(Query.class), eq(BankAccount.class));

		mvc.perform(delete("/api/accounts/a1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).remove(query.capture(), eq(BankAccount.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void anotherUsersOrMissingAccountIsNotFound() throws Exception {
		doReturn(DeleteResult.acknowledged(0)).when(mongo).remove(any(Query.class), eq(BankAccount.class));

		mvc.perform(delete("/api/accounts/a1").with(signedIn())).andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("account_not_found"));
	}

	@Test
	void everyRouteNeedsASession() throws Exception {
		mvc.perform(get("/api/accounts")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/accounts").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/accounts/a1")).andExpect(status().isUnauthorized());
	}

}
