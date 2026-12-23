package com.cashflow.server.debt;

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
import java.util.Map;
import java.util.Optional;

import com.cashflow.server.account.BankAccount;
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
class DebtTests {

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	private final User user = new User("7", "Pat", "pat@example.com", "x", Instant.parse("2026-01-01T00:00:00Z"), null,
			null);

	private final Debt debt = new Debt("d1", "7", "owe", "Dorji", 150000L, 50000L, "Lunch",
			Instant.parse("2026-02-01T00:00:00Z"), null);

	@BeforeEach
	void givenUser() {
		when(users.findById("7")).thenReturn(Optional.of(user));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Debt.class));
		// Stands in for the database handing out an id.
		doAnswer(call -> {
			Debt d = call.getArgument(0);
			return new Debt("d1", d.userId(), d.direction(), d.name(), d.totalMinor(), d.paidMinor(), d.note(),
					d.createdAt(), d.accountMoves());
		}).when(mongo).insert(any(Debt.class));
	}

	/** A signed-in user 7. */
	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions add(String json) throws Exception {
		return mvc.perform(post("/api/debts").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private ResultActions change(String json) throws Exception {
		return mvc
			.perform(patch("/api/debts/d1").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private void givenUpdateAnswers(Debt result) {
		doReturn(result).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Debt.class));
	}

	/** The query and the update of the one findAndModify that ran. */
	private Document[] sentUpdate() {
		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).findAndModify(query.capture(), update.capture(), any(FindAndModifyOptions.class), eq(Debt.class));
		return new Document[] { query.getValue().getQueryObject(), update.getValue().getUpdateObject() };
	}

	@Test
	void aDebtIsSavedForTheSignedInUserWithNothingRepaid() throws Exception {
		add("{\"direction\":\"owed\",\"name\":\" Karma \",\"total\":1000,\"note\":\"  \"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.debt.direction").value("owed"))
			.andExpect(jsonPath("$.debt.name").value("Karma"))
			.andExpect(jsonPath("$.debt.total").value(1000.0))
			.andExpect(jsonPath("$.debt.paid").value(0.0))
			.andExpect(jsonPath("$.debt.userId").doesNotExist());

		ArgumentCaptor<Debt> saved = ArgumentCaptor.forClass(Debt.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(100000L, saved.getValue().totalMinor());
		assertNull(saved.getValue().note());
	}

	@Test
	void badInputIsRefusedAndNothingIsSaved() throws Exception {
		add("{\"direction\":\"lent\",\"name\":\"A\",\"total\":1}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_direction"));
		add("{\"name\":\"A\",\"total\":1}").andExpect(jsonPath("$.error").value("invalid_direction"));
		add("{\"direction\":\"owe\",\"name\":\"" + "n".repeat(41) + "\",\"total\":1}")
			.andExpect(jsonPath("$.error").value("invalid_name"));
		add("{\"direction\":\"owe\",\"name\":\"A\",\"total\":0}").andExpect(jsonPath("$.error").value("invalid_total"));
		add("{\"direction\":\"owe\",\"name\":\"A\",\"total\":1,\"note\":\"" + "n".repeat(121) + "\"}")
			.andExpect(jsonPath("$.error").value("invalid_note"));

		verify(mongo, never()).insert(any(Debt.class));
	}

	@Test
	void aDebtPastTheLimitIsRefused() throws Exception {
		doReturn((long) DebtController.MAX_DEBTS).when(mongo).count(any(Query.class), eq(Debt.class));

		add("{\"direction\":\"owe\",\"name\":\"A\",\"total\":1}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("too_many_debts"));
		verify(mongo, never()).insert(any(Debt.class));
	}

	@Test
	void listAnswersOnlyTheUsersOwnDebts() throws Exception {
		doReturn(List.of(debt)).when(mongo).find(any(Query.class), eq(Debt.class));

		mvc.perform(get("/api/debts").with(signedIn()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.debts[0].total").value(1500.0))
			.andExpect(jsonPath("$.debts[0].paid").value(500.0));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Debt.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void aRepaymentOnlyWritesWhileTheTotalStillCoversIt() throws Exception {
		givenUpdateAnswers(debt);

		change("{\"paid\":700}").andExpect(status().isOk());

		Document[] sent = sentUpdate();
		assertEquals("7", sent[0].get("userId"));
		assertEquals(new Document("$gte", 70000L), sent[0].get("totalMinor"));
		assertEquals(new Document("paidMinor", 70000L), sent[1].get("$set"));
	}

	@Test
	void anEmptyNoteClearsItAndTheDirectionCanFlip() throws Exception {
		givenUpdateAnswers(debt);

		change("{\"direction\":\"owed\",\"note\":\"\"}").andExpect(status().isOk());

		Document update = sentUpdate()[1];
		assertEquals(new Document("note", 1), update.get("$unset"));
		assertEquals(new Document("direction", "owed"), update.get("$set"));
	}

	@Test
	void aMissingDebtIsNotFoundAndATooLargeRepaymentIsAConflict() throws Exception {
		givenUpdateAnswers(null);
		doReturn(false).when(mongo).exists(any(Query.class), eq(Debt.class));
		change("{\"paid\":1}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("debt_not_found"));

		doReturn(true).when(mongo).exists(any(Query.class), eq(Debt.class));
		change("{\"paid\":99999}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("paid_exceeds_total"));
	}

	/** The stored debt has 500 of 1500 repaid. */
	private void givenAccountPayment(Debt stored) {
		doReturn(true).when(mongo).exists(any(Query.class), eq(BankAccount.class));
		doReturn(stored).when(mongo).findOne(any(Query.class), eq(Debt.class));
		givenUpdateAnswers(stored);
	}

	@Test
	void payingFromAnAccountTakesOnlyWhatIsNewlyRepaid() throws Exception {
		givenAccountPayment(debt);

		change("{\"paid\":700,\"accountId\":\"a1\"}").andExpect(status().isOk());

		Document[] sent = sentUpdate();
		assertEquals(new Document("accountMoves.a1", -20000L), sent[1].get("$inc"));
		assertEquals(50000L, sent[0].get("paidMinor"));
	}

	@Test
	void beingRepaidPutsMoneyInAndSendingItAgainMovesNothing() throws Exception {
		givenAccountPayment(new Debt("d1", "7", "owed", "Karma", 150000L, 50000L, null, Instant.EPOCH, null));

		change("{\"paid\":500,\"accountId\":\"a1\"}").andExpect(status().isOk());

		assertEquals(new Document("accountMoves.a1", 0L), sentUpdate()[1].get("$inc"));
	}

	@Test
	void anotherUsersAccountIsRefused() throws Exception {
		doReturn(false).when(mongo).exists(any(Query.class), eq(BankAccount.class));

		change("{\"paid\":700,\"accountId\":\"theirs\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("account_not_found"));
		verify(mongo, never()).findAndModify(any(Query.class), any(UpdateDefinition.class),
				any(FindAndModifyOptions.class), eq(Debt.class));
	}

	@Test
	void aPaymentThatRacedAnotherIsNotAppliedTwice() throws Exception {
		givenAccountPayment(debt);
		givenUpdateAnswers(null);
		doReturn(true).when(mongo).exists(any(Query.class), eq(Debt.class));

		change("{\"paid\":700,\"accountId\":\"a1\"}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("debt_changed"));
	}

	@Test
	void deleteIsScopedToTheUser() throws Exception {
		doReturn(debt).when(mongo).findAndRemove(any(Query.class), eq(Debt.class));

		mvc.perform(delete("/api/debts/d1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).findAndRemove(query.capture(), eq(Debt.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		verify(mongo, never()).updateFirst(any(Query.class), any(UpdateDefinition.class), eq(BankAccount.class));
	}

	@Test
	void deletingADebtKeepsItsPaymentsInTheAccount() throws Exception {
		doReturn(new Debt("d1", "7", "owe", "Dorji", 150000L, 50000L, null, Instant.EPOCH, Map.of("a1", -50000L)))
			.when(mongo)
			.findAndRemove(any(Query.class), eq(Debt.class));
		doReturn(UpdateResult.acknowledged(1, 1L, null)).when(mongo)
			.updateFirst(any(Query.class), any(UpdateDefinition.class), eq(BankAccount.class));

		mvc.perform(delete("/api/debts/d1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).updateFirst(query.capture(), update.capture(), eq(BankAccount.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		assertEquals(new Document("balanceMinor", -50000L), update.getValue().getUpdateObject().get("$inc"));
	}

	@Test
	void anotherUsersOrMissingDebtCannotBeDeleted() throws Exception {
		doReturn(null).when(mongo).findAndRemove(any(Query.class), eq(Debt.class));

		mvc.perform(delete("/api/debts/d1").with(signedIn()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("debt_not_found"));
	}

	@Test
	void everyRouteNeedsASession() throws Exception {
		mvc.perform(get("/api/debts")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/debts").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(patch("/api/debts/d1").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/debts/d1")).andExpect(status().isUnauthorized());
	}

}
