package com.cashflow.server.transaction;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.mongodb.client.result.DeleteResult;
import org.bson.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.UpdateDefinition;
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
class TransactionTests {

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	private final User user = new User("7", "Pat", "pat@example.com", "x", Instant.parse("2026-01-01T00:00:00Z"), null,
			null);

	private final Transaction salary = new Transaction("t1", "7", "income", "Salary", 265000L, "Salary", "2026-12-01",
			null, "a1", Instant.parse("2026-12-01T08:00:00Z"), true);

	@BeforeEach
	void givenUser() {
		when(users.findById("7")).thenReturn(Optional.of(user));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Transaction.class));
		// Stands in for the database handing out an id.
		doAnswer(call -> {
			Transaction t = call.getArgument(0);
			return new Transaction("t1", t.userId(), t.type(), t.title(), t.amountMinor(), t.category(), t.date(),
					t.budgetId(), t.accountId(), t.createdAt(), t.counted());
		}).when(mongo).insert(any(Transaction.class));
	}

	/** A signed-in user 7. */
	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private void givenOwned(boolean budget, boolean account) {
		doReturn(budget).when(mongo).exists(any(Query.class), eq(Budget.class));
		doReturn(account).when(mongo).exists(any(Query.class), eq(BankAccount.class));
	}

	private ResultActions add(String json) throws Exception {
		return mvc
			.perform(post("/api/transactions").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private ResultActions change(String json) throws Exception {
		return mvc.perform(
				patch("/api/transactions/t1").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private void givenUpdateAnswers(Transaction result) {
		doReturn(result).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Transaction.class));
	}

	/** The query and the update of the one findAndModify that ran. */
	private Document[] sentUpdate() {
		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).findAndModify(query.capture(), update.capture(), any(FindAndModifyOptions.class),
				eq(Transaction.class));
		return new Document[] { query.getValue().getQueryObject(), update.getValue().getUpdateObject() };
	}

	@Test
	void anExpenseIsSavedForTheSignedInUserWithNoCategory() throws Exception {
		givenOwned(true, true);

		add("{\"type\":\"expense\",\"title\":\" Lunch \",\"amount\":240.5,\"category\":\"\",\"date\":\"2026-12-18\","
				+ "\"budgetId\":\"b1\",\"accountId\":\"a1\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.transaction.type").value("expense"))
			.andExpect(jsonPath("$.transaction.title").value("Lunch"))
			.andExpect(jsonPath("$.transaction.amount").value(240.5))
			.andExpect(jsonPath("$.transaction.category").value(""))
			.andExpect(jsonPath("$.transaction.date").value("2026-12-18"))
			.andExpect(jsonPath("$.transaction.budgetId").value("b1"))
			.andExpect(jsonPath("$.transaction.userId").doesNotExist());

		ArgumentCaptor<Transaction> saved = ArgumentCaptor.forClass(Transaction.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(24050L, saved.getValue().amountMinor());
		assertNull(saved.getValue().category());
		assertEquals(true, saved.getValue().counted());
	}

	@Test
	void anIncomeNeedsACategoryButNotAnAccount() throws Exception {
		add("{\"type\":\"income\",\"title\":\"Pay\",\"amount\":1,\"category\":\"\",\"date\":\"2026-12-18\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_category"));

		add("{\"type\":\"income\",\"title\":\"Pay\",\"amount\":1,\"category\":\"Salary\",\"date\":\"2026-12-18\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.transaction.accountId").doesNotExist());
	}

	@Test
	void badInputIsRefusedAndNothingIsSaved() throws Exception {
		add("{\"type\":\"gift\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-12-18\"}")
			.andExpect(jsonPath("$.error").value("invalid_type"));
		add("{\"type\":\"expense\",\"title\":\"" + "t".repeat(41) + "\",\"amount\":1,\"date\":\"2026-12-18\"}")
			.andExpect(jsonPath("$.error").value("invalid_title"));
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":0,\"date\":\"2026-12-18\"}")
			.andExpect(jsonPath("$.error").value("invalid_total"));
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-02-30\"}")
			.andExpect(jsonPath("$.error").value("invalid_date"));
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1}").andExpect(jsonPath("$.error").value("invalid_date"));

		verify(mongo, never()).insert(any(Transaction.class));
	}

	@Test
	void anotherUsersAccountOrBudgetIsRefused() throws Exception {
		givenOwned(true, false);
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-12-18\",\"accountId\":\"theirs\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("account_not_found"));

		givenOwned(false, true);
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-12-18\",\"budgetId\":\"theirs\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("budget_not_found"));

		verify(mongo, never()).insert(any(Transaction.class));
	}

	@Test
	void theOwnershipCheckIsScopedToTheUser() throws Exception {
		givenOwned(true, true);
		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-12-18\",\"accountId\":\"a1\"}")
			.andExpect(status().isCreated());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).exists(query.capture(), eq(BankAccount.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		assertEquals("a1", query.getValue().getQueryObject().get("_id"));
	}

	@Test
	void aTransactionPastTheLimitIsRefused() throws Exception {
		doReturn((long) TransactionController.MAX_TRANSACTIONS).when(mongo).count(any(Query.class), eq(Transaction.class));

		add("{\"type\":\"expense\",\"title\":\"A\",\"amount\":1,\"date\":\"2026-12-18\"}")
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("too_many_transactions"));
		verify(mongo, never()).insert(any(Transaction.class));
	}

	@Test
	void listAnswersOnlyTheUsersOwnTransactions() throws Exception {
		doReturn(List.of(salary)).when(mongo).find(any(Query.class), eq(Transaction.class));

		mvc.perform(get("/api/transactions").with(signedIn()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.transactions[0].amount").value(2650.0))
			.andExpect(jsonPath("$.transactions[0].category").value("Salary"));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Transaction.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void anEmptyBudgetOrAccountClearsItAndOnlyTheSentFieldsChange() throws Exception {
		givenUpdateAnswers(salary);

		change("{\"title\":\"Pay day\",\"accountId\":\"\",\"amount\":10}").andExpect(status().isOk());

		Document[] sent = sentUpdate();
		assertEquals("7", sent[0].get("userId"));
		assertEquals(new Document("accountId", 1), sent[1].get("$unset"));
		assertEquals(new Document("title", "Pay day").append("amountMinor", 1000L), sent[1].get("$set"));
	}

	@Test
	void anIncomeCannotBeLeftWithoutACategory() throws Exception {
		givenUpdateAnswers(salary);

		// Becoming an income with none sent: only allowed when one is already stored.
		change("{\"type\":\"income\"}").andExpect(status().isOk());
		Document match = sentUpdate()[0];
		assertEquals(new Document("$exists", true).append("$ne", null), match.get("category"));

		// Sent as empty together with the type: refused outright.
		change("{\"type\":\"income\",\"category\":\"\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_category"));
	}

	@Test
	void clearingTheCategoryOnlyWritesWhileTheRecordIsAnExpense() throws Exception {
		givenUpdateAnswers(null);
		doReturn(true).when(mongo).exists(any(Query.class), eq(Transaction.class));

		change("{\"category\":\"\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_category"));
	}

	@Test
	void aMissingTransactionIsNotFound() throws Exception {
		givenUpdateAnswers(null);
		doReturn(false).when(mongo).exists(any(Query.class), eq(Transaction.class));

		change("{\"title\":\"A\"}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("transaction_not_found"));
	}

	@Test
	void anUpdateWithNothingInItIsRefused() throws Exception {
		change("{}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nothing_to_change"));
	}

	@Test
	void deleteIsScopedToTheUser() throws Exception {
		doReturn(DeleteResult.acknowledged(1)).when(mongo).remove(any(Query.class), eq(Transaction.class));

		mvc.perform(delete("/api/transactions/t1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).remove(query.capture(), eq(Transaction.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void anotherUsersOrMissingTransactionCannotBeDeleted() throws Exception {
		doReturn(DeleteResult.acknowledged(0)).when(mongo).remove(any(Query.class), eq(Transaction.class));

		mvc.perform(delete("/api/transactions/t1").with(signedIn()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("transaction_not_found"));
	}

	@Test
	void everyRouteNeedsASession() throws Exception {
		mvc.perform(get("/api/transactions")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/transactions").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(patch("/api/transactions/t1").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/transactions/t1")).andExpect(status().isUnauthorized());
	}

}
