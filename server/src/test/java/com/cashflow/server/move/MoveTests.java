package com.cashflow.server.move;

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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.YearMonth;
import java.util.List;
import java.util.Optional;

import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
import com.cashflow.server.goal.Goal;
import com.cashflow.server.transaction.Transaction;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.mongodb.client.result.UpdateResult;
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
class MoveTests {

	private static final String NOW = YearMonth.now().toString();
	private static final String LAST = YearMonth.now().minusMonths(1).toString();

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	/** Electricity, 1,000 a month. The same answer stands in for the destination budget. */
	private final Budget electricity = new Budget("b1", "7", "Electricity", "bulb", "#000000", 100000L, Instant.EPOCH);

	@BeforeEach
	void givenData() {
		when(users.findById("7")).thenReturn(Optional.of(new User("7", "Pat", "pat@example.com", "x", Instant.EPOCH,
				null, null)));
		doReturn(electricity).when(mongo).findOne(any(Query.class), eq(Budget.class));
		doReturn(true).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Move.class));
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Move.class));
		// 600 of the 1,000 is spent.
		doReturn(List.of(new Transaction("t", "7", "expense", "Bill", 60000L, null, NOW + "-05", "b1", null,
				Instant.EPOCH, true))).when(mongo).find(any(Query.class), eq(Transaction.class));
		doAnswer(call -> {
			Move m = call.getArgument(0);
			return new Move("m1", m.userId(), m.fromBudgetId(), m.fromMonth(), m.toBudgetId(), m.toGoalId(),
					m.toMonth(), m.amountMinor(), m.fromAccountId(), m.toAccountId(), m.createdAt());
		}).when(mongo).insert(any(Move.class));
	}

	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions move(String fromMonth, String amount, String rest) throws Exception {
		String json = "{\"fromBudgetId\":\"b1\",\"fromMonth\":\"" + fromMonth + "\",\"toMonth\":\"" + NOW
				+ "\",\"amount\":" + amount + "," + rest + "}";
		return mvc.perform(post("/api/moves").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private Move saved() {
		ArgumentCaptor<Move> saved = ArgumentCaptor.forClass(Move.class);
		verify(mongo).insert(saved.capture());
		return saved.getValue();
	}

	@Test
	void theLeftoverMovesToAnotherBudgetAndBetweenAccounts() throws Exception {
		move(NOW, "400", "\"toBudgetId\":\"b2\",\"fromAccountId\":\"a1\",\"toAccountId\":\"a2\"")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.move.amount").value(400.0));

		assertEquals(40000L, saved().amountMinor());
		assertEquals("7", saved().userId());
	}

	@Test
	void lastMonthsLeftoverArrivesThisMonth() throws Exception {
		move(LAST, "400", "\"toBudgetId\":\"b2\"").andExpect(status().isCreated());

		assertEquals(LAST, saved().fromMonth());
		assertEquals(NOW, saved().toMonth());
		assertNull(saved().fromAccountId());
	}

	@Test
	void moreThanIsLeftIsRefused() throws Exception {
		move(NOW, "400.01", "\"toBudgetId\":\"b2\"").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("not_enough_left"));

		// An earlier move of 400 leaves nothing: the first search is for money in, the second for money out.
		Move earlier = new Move("m0", "7", "b1", NOW, "b2", null, NOW, 40000L, null, null, Instant.EPOCH);
		doReturn(List.of(), List.of(earlier)).when(mongo).find(any(Query.class), eq(Move.class));
		move(NOW, "1", "\"toBudgetId\":\"b2\"").andExpect(status().isConflict());

		verify(mongo, never()).insert(any(Move.class));
	}

	@Test
	void badMonthsDestinationsAndAccountsAreRefused() throws Exception {
		move(YearMonth.now().minusMonths(2).toString(), "1", "\"toBudgetId\":\"b2\"")
			.andExpect(jsonPath("$.error").value("invalid_month"));
		move(NOW, "1", "\"toBudgetId\":\"b1\"").andExpect(jsonPath("$.error").value("invalid_destination"));
		move(NOW, "1", "\"toBudgetId\":\"b2\",\"toGoalId\":\"g1\"")
			.andExpect(jsonPath("$.error").value("invalid_destination"));
		move(NOW, "1", "\"toBudgetId\":\"b2\",\"fromAccountId\":\"a1\"")
			.andExpect(jsonPath("$.error").value("invalid_accounts"));
		move(NOW, "1", "\"toBudgetId\":\"b2\",\"fromAccountId\":\"a1\",\"toAccountId\":\"a1\"")
			.andExpect(jsonPath("$.error").value("invalid_accounts"));
		doReturn(false).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		move(NOW, "1", "\"toBudgetId\":\"b2\",\"fromAccountId\":\"a1\",\"toAccountId\":\"theirs\"")
			.andExpect(jsonPath("$.error").value("account_not_found"));
		doReturn(null).when(mongo).findOne(any(Query.class), eq(Budget.class));
		move(NOW, "1", "\"toBudgetId\":\"b2\"").andExpect(jsonPath("$.error").value("budget_not_found"));

		verify(mongo, never()).insert(any(Move.class));
	}

	@Test
	void aGoalIsFilledButNotPastItsTotal() throws Exception {
		Goal goal = new Goal("g1", "7", "Phone", 50000L, 20000L, null, null, Instant.EPOCH);
		doReturn(goal).when(mongo).findOne(any(Query.class), eq(Goal.class));
		doReturn(goal).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Goal.class));

		move(NOW, "300.01", "\"toGoalId\":\"g1\"").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("paid_exceeds_total"));
		verify(mongo, never()).insert(any(Move.class));

		move(NOW, "300", "\"toGoalId\":\"g1\"").andExpect(status().isCreated());

		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).findAndModify(any(Query.class), update.capture(), any(FindAndModifyOptions.class),
				eq(Goal.class));
		assertEquals(new Document("paidMinor", 30000L), update.getValue().getUpdateObject().get("$inc"));
	}

	@Test
	void undoingTakesTheMoneyBackOffTheGoal() throws Exception {
		doReturn(new Move("m1", "7", "b1", NOW, null, "g1", NOW, 30000L, null, null, Instant.EPOCH)).when(mongo)
			.findAndRemove(any(Query.class), eq(Move.class));
		doReturn(UpdateResult.acknowledged(1, 1L, null)).when(mongo)
			.updateFirst(any(Query.class), any(UpdateDefinition.class), eq(Goal.class));

		mvc.perform(delete("/api/moves/m1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).updateFirst(any(Query.class), update.capture(), eq(Goal.class));
		assertEquals(new Document("paidMinor", -30000L), update.getValue().getUpdateObject().get("$inc"));
	}

	@Test
	void aMissingMoveIsNotFoundAndEveryRouteNeedsASession() throws Exception {
		doReturn(null).when(mongo).findAndRemove(any(Query.class), eq(Move.class));
		mvc.perform(delete("/api/moves/m1").with(signedIn())).andExpect(status().isNotFound());

		mvc.perform(get("/api/moves")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/moves").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/moves/m1")).andExpect(status().isUnauthorized());
	}

}
