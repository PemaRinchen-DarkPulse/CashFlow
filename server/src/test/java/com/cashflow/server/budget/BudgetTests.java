package com.cashflow.server.budget;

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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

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
class BudgetTests {

	private static final String VALID = "\"name\":\"Food\",\"limit\":6000,\"icon\":\"restaurant\",\"color\":\"#E8589A\"";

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
		doReturn(0L).when(mongo).count(any(Query.class), eq(Budget.class));
		// Stands in for the database handing out an id.
		doAnswer(call -> {
			Budget b = call.getArgument(0);
			return new Budget("b1", b.userId(), b.name(), b.icon(), b.color(), b.limitMinor(), b.createdAt());
		}).when(mongo).insert(any(Budget.class));
	}

	/** A signed-in user 7. */
	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions add(String json) throws Exception {
		return mvc.perform(post("/api/budgets").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private ResultActions change(String json) throws Exception {
		return mvc.perform(
				patch("/api/budgets/b1").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	@Test
	void aBudgetIsSavedForTheSignedInUser() throws Exception {
		add("{\"name\":\"  Food \",\"limit\":6000.5,\"icon\":\"restaurant\",\"color\":\"#E8589A\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.budget.id").value("b1"))
			.andExpect(jsonPath("$.budget.name").value("Food"))
			.andExpect(jsonPath("$.budget.limit").value(6000.5))
			.andExpect(jsonPath("$.budget.icon").value("restaurant"))
			.andExpect(jsonPath("$.budget.color").value("#E8589A"))
			.andExpect(jsonPath("$.budget.userId").doesNotExist());

		ArgumentCaptor<Budget> saved = ArgumentCaptor.forClass(Budget.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(600050L, saved.getValue().limitMinor());
	}

	@Test
	void badInputIsRefusedAndNothingIsSaved() throws Exception {
		add("{\"name\":\"  \",\"limit\":1,\"icon\":\"cart\",\"color\":\"#4C3BB5\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		add("{\"name\":\"" + "n".repeat(25) + "\",\"limit\":1,\"icon\":\"cart\",\"color\":\"#4C3BB5\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		for (String limit : List.of("0", "-5", "null", "1000000000", "1.234", "1E999999999")) {
			add("{\"name\":\"A\",\"limit\":" + limit + ",\"icon\":\"cart\",\"color\":\"#4C3BB5\"}")
				.andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error").value("invalid_limit"));
		}
		add("{\"name\":\"A\",\"limit\":1,\"icon\":\"Cart!\",\"color\":\"#4C3BB5\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_icon"));
		add("{\"name\":\"A\",\"limit\":1,\"color\":\"#4C3BB5\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_icon"));
		add("{\"name\":\"A\",\"limit\":1,\"icon\":\"cart\",\"color\":\"purple\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_color"));
		add("{\"name\":\"A\",\"limit\":\"lots\",\"icon\":\"cart\",\"color\":\"#4C3BB5\"}")
			.andExpect(status().isBadRequest());

		verify(mongo, never()).insert(any(Budget.class));
	}

	@Test
	void aBudgetPastTheLimitIsRefused() throws Exception {
		doReturn((long) BudgetController.MAX_BUDGETS).when(mongo).count(any(Query.class), eq(Budget.class));

		add("{" + VALID + "}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("too_many_budgets"));
		verify(mongo, never()).insert(any(Budget.class));
	}

	@Test
	void aDeletedUsersTokenSavesNothing() throws Exception {
		when(users.findById("7")).thenReturn(Optional.empty());

		add("{" + VALID + "}").andExpect(status().isUnauthorized());
		verify(mongo, never()).insert(any(Budget.class));
	}

	@Test
	void listAnswersOnlyTheUsersOwnBudgetsOldestFirst() throws Exception {
		Budget budget = new Budget("b1", "7", "Food", "restaurant", "#E8589A", 600000L,
				Instant.parse("2026-02-01T00:00:00Z"));
		doReturn(List.of(budget)).when(mongo).find(any(Query.class), eq(Budget.class));

		mvc.perform(get("/api/budgets").with(signedIn())).andExpect(status().isOk())
			.andExpect(jsonPath("$.budgets[0].name").value("Food"))
			.andExpect(jsonPath("$.budgets[0].limit").value(6000));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Budget.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void anUpdateChangesOnlyWhatWasSentAndOnlyForTheUser() throws Exception {
		Budget after = new Budget("b1", "7", "Food", "restaurant", "#E8589A", 750000L,
				Instant.parse("2026-02-01T00:00:00Z"));
		doReturn(after).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Budget.class));

		change("{\"limit\":7500}").andExpect(status().isOk())
			.andExpect(jsonPath("$.budget.limit").value(7500))
			.andExpect(jsonPath("$.budget.name").value("Food"));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).findAndModify(query.capture(), update.capture(), any(FindAndModifyOptions.class),
				eq(Budget.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		Document set = (Document) update.getValue().getUpdateObject().get("$set");
		assertEquals(1, set.size());
		assertEquals(750000L, set.get("limitMinor"));
	}

	@Test
	void anUpdateIsCheckedLikeACreate() throws Exception {
		change("{}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nothing_to_change"));
		change("{\"name\":\" \"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		change("{\"limit\":0}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_limit"));
		change("{\"icon\":\"NO\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_icon"));
		change("{\"color\":\"red\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_color"));

		verify(mongo, never()).findAndModify(any(Query.class), any(UpdateDefinition.class),
				any(FindAndModifyOptions.class), eq(Budget.class));
	}

	@Test
	void updatingAnotherUsersOrMissingBudgetIsNotFound() throws Exception {
		doReturn(null).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Budget.class));

		change("{\"limit\":1}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("budget_not_found"));
	}

	@Test
	void deleteIsScopedToTheUser() throws Exception {
		doReturn(DeleteResult.acknowledged(1)).when(mongo).remove(any(Query.class), eq(Budget.class));

		mvc.perform(delete("/api/budgets/b1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).remove(query.capture(), eq(Budget.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void anotherUsersOrMissingBudgetCannotBeDeleted() throws Exception {
		doReturn(DeleteResult.acknowledged(0)).when(mongo).remove(any(Query.class), eq(Budget.class));

		mvc.perform(delete("/api/budgets/b1").with(signedIn())).andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("budget_not_found"));
	}

	@Test
	void everyRouteNeedsASession() throws Exception {
		mvc.perform(get("/api/budgets")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/budgets").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(patch("/api/budgets/b1").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/budgets/b1")).andExpect(status().isUnauthorized());
	}

}
