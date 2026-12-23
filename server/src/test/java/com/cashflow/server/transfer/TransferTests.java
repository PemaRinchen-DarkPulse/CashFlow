package com.cashflow.server.transfer;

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
import java.util.Optional;

import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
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
class TransferTests {

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	@BeforeEach
	void givenData() {
		when(users.findById("7")).thenReturn(Optional.of(new User("7", "Pat", "pat@example.com", "x", Instant.EPOCH,
				null, null)));
		doReturn(true).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Transfer.class));
		doAnswer(call -> {
			Transfer t = call.getArgument(0);
			return new Transfer("x1", t.userId(), t.fromAccountId(), t.toAccountId(), t.amountMinor(), t.budgetId(),
					t.createdAt());
		}).when(mongo).insert(any(Transfer.class));
	}

	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions add(String json) throws Exception {
		return mvc
			.perform(post("/api/transfers").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	@Test
	void aTransferIsSavedForTheSignedInUser() throws Exception {
		add("{\"fromAccountId\":\"a1\",\"toAccountId\":\"a2\",\"amount\":5000}").andExpect(status().isCreated())
			.andExpect(jsonPath("$.transfer.amount").value(5000.0));

		ArgumentCaptor<Transfer> saved = ArgumentCaptor.forClass(Transfer.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(500000L, saved.getValue().amountMinor());
	}

	@Test
	void badAccountsAndAmountsAreRefused() throws Exception {
		add("{\"fromAccountId\":\"a1\",\"amount\":1}").andExpect(jsonPath("$.error").value("invalid_accounts"));
		add("{\"fromAccountId\":\"a1\",\"toAccountId\":\"a1\",\"amount\":1}")
			.andExpect(jsonPath("$.error").value("invalid_accounts"));
		add("{\"fromAccountId\":\"a1\",\"toAccountId\":\"a2\",\"amount\":0}")
			.andExpect(jsonPath("$.error").value("invalid_total"));
		doReturn(false).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		add("{\"fromAccountId\":\"a1\",\"toAccountId\":\"theirs\",\"amount\":1}")
			.andExpect(jsonPath("$.error").value("account_not_found"));

		verify(mongo, never()).insert(any(Transfer.class));
	}

	@Test
	void theListAndTheFundAreTheUsersOwn() throws Exception {
		doReturn(List.of()).when(mongo).find(any(Query.class), eq(Transfer.class));
		mvc.perform(get("/api/transfers").with(signedIn())).andExpect(status().isOk());
		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Transfer.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));

		doReturn(false).when(mongo).exists(any(Query.class), eq(Budget.class));
		add("{\"fromAccountId\":\"a1\",\"toAccountId\":\"a2\",\"amount\":1,\"budgetId\":\"theirs\"}")
			.andExpect(jsonPath("$.error").value("budget_not_found"));
		verify(mongo, never()).insert(any(Transfer.class));
	}

	@Test
	void undoIsScopedToTheUserAndEveryRouteNeedsASession() throws Exception {
		doReturn(DeleteResult.acknowledged(1)).when(mongo).remove(any(Query.class), eq(Transfer.class));
		mvc.perform(delete("/api/transfers/x1").with(signedIn())).andExpect(status().isNoContent());
		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).remove(query.capture(), eq(Transfer.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));

		mvc.perform(get("/api/transfers")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/transfers").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/transfers/x1")).andExpect(status().isUnauthorized());
	}

}
