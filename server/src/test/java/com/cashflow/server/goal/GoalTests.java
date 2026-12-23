package com.cashflow.server.goal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.inOrder;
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
import java.util.Base64;
import java.util.List;
import java.util.Optional;

import com.cashflow.server.storage.PhotoStorage;
import com.cashflow.server.user.StoredImage;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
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

/** The database and the photo storage are mocked: tests never touch real data. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class GoalTests {

	private static final String JPEG = Base64.getEncoder()
		.encodeToString(new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00 });

	@Autowired
	MockMvc mvc;

	@MockitoBean
	UserRepository users;

	@MockitoBean
	PhotoStorage photos;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	private final User user = new User("7", "Pat", "pat@example.com", "x", Instant.parse("2026-01-01T00:00:00Z"), null,
			null);

	private final StoredImage old = image("old");
	private final StoredImage fresh = image("fresh");

	private static StoredImage image(String key) {
		return new StoredImage(key, "https://example.com/" + key, "", 4L, "image/jpeg", Instant.EPOCH);
	}

	private static Goal goal(StoredImage photo) {
		return new Goal("g1", "7", "Phone", 3500000L, 1200050L, "2027-03-01", photo,
				Instant.parse("2026-02-01T00:00:00Z"));
	}

	@BeforeEach
	void givenUser() {
		when(users.findById("7")).thenReturn(Optional.of(user));
		doReturn(0L).when(mongo).count(any(Query.class), eq(Goal.class));
		// Stands in for the database handing out an id.
		doAnswer(call -> {
			Goal g = call.getArgument(0);
			return new Goal("g1", g.userId(), g.name(), g.totalMinor(), g.paidMinor(), g.due(), g.photo(),
					g.createdAt());
		}).when(mongo).insert(any(Goal.class));
	}

	/** A signed-in user 7. */
	private static RequestPostProcessor signedIn() {
		return jwt().jwt(token -> token.subject("7"));
	}

	private ResultActions add(String json) throws Exception {
		return mvc.perform(post("/api/goals").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private ResultActions change(String json) throws Exception {
		return mvc
			.perform(patch("/api/goals/g1").with(signedIn()).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private void givenUpdateAnswers(Goal result) {
		doReturn(result).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), any(FindAndModifyOptions.class),
					eq(Goal.class));
	}

	/** The query and the update of the one findAndModify that ran. */
	private Document[] sentUpdate() {
		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).findAndModify(query.capture(), update.capture(), any(FindAndModifyOptions.class), eq(Goal.class));
		return new Document[] { query.getValue().getQueryObject(), update.getValue().getUpdateObject() };
	}

	@Test
	void aGoalIsSavedForTheSignedInUserWithNothingPutInYet() throws Exception {
		add("{\"name\":\"  Phone \",\"total\":35000.5,\"paid\":99,\"due\":\"2027-03-01\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.goal.id").value("g1"))
			.andExpect(jsonPath("$.goal.name").value("Phone"))
			.andExpect(jsonPath("$.goal.total").value(35000.5))
			.andExpect(jsonPath("$.goal.paid").value(0.0))
			.andExpect(jsonPath("$.goal.due").value("2027-03-01"))
			.andExpect(jsonPath("$.goal.userId").doesNotExist());

		ArgumentCaptor<Goal> saved = ArgumentCaptor.forClass(Goal.class);
		verify(mongo).insert(saved.capture());
		assertEquals("7", saved.getValue().userId());
		assertEquals(3500050L, saved.getValue().totalMinor());
		assertEquals(0L, saved.getValue().paidMinor());
	}

	@Test
	void theDateIsOptional() throws Exception {
		add("{\"name\":\"Phone\",\"total\":1,\"due\":\"\"}").andExpect(status().isCreated());

		ArgumentCaptor<Goal> saved = ArgumentCaptor.forClass(Goal.class);
		verify(mongo).insert(saved.capture());
		assertNull(saved.getValue().due());
	}

	@Test
	void badInputIsRefusedAndNothingIsSaved() throws Exception {
		add("{\"name\":\" \",\"total\":1}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		add("{\"name\":\"" + "n".repeat(41) + "\",\"total\":1}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_name"));
		for (String total : List.of("0", "-5", "null", "1000000000", "1.234", "1E999999999")) {
			add("{\"name\":\"A\",\"total\":" + total + "}").andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error").value("invalid_total"));
		}
		for (String due : List.of("tomorrow", "2027-02-30", "2027-3-1")) {
			add("{\"name\":\"A\",\"total\":1,\"due\":\"" + due + "\"}").andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error").value("invalid_due"));
		}

		verify(mongo, never()).insert(any(Goal.class));
	}

	@Test
	void aGoalPastTheLimitIsRefused() throws Exception {
		doReturn((long) GoalController.MAX_GOALS).when(mongo).count(any(Query.class), eq(Goal.class));

		add("{\"name\":\"A\",\"total\":1}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("too_many_goals"));
		verify(mongo, never()).insert(any(Goal.class));
	}

	@Test
	void aDeletedUsersTokenSavesNothing() throws Exception {
		when(users.findById("7")).thenReturn(Optional.empty());

		add("{\"name\":\"A\",\"total\":1}").andExpect(status().isUnauthorized());
		verify(mongo, never()).insert(any(Goal.class));
	}

	@Test
	void listAnswersOnlyTheUsersOwnGoalsWithSignedPhotoLinks() throws Exception {
		doReturn(List.of(goal(old))).when(mongo).find(any(Query.class), eq(Goal.class));
		when(photos.signedUrl(old)).thenReturn("https://signed/old");

		mvc.perform(get("/api/goals").with(signedIn()))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.goals[0].paid").value(12000.5))
			.andExpect(jsonPath("$.goals[0].photo").value("https://signed/old"));

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).find(query.capture(), eq(Goal.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
	}

	@Test
	void payingOnlyWritesWhileTheTotalStillCoversIt() throws Exception {
		givenUpdateAnswers(goal(null));

		change("{\"paid\":15000}").andExpect(status().isOk());

		Document[] sent = sentUpdate();
		assertEquals("7", sent[0].get("userId"));
		assertEquals(new Document("$gte", 1500000L), sent[0].get("totalMinor"));
		assertEquals(new Document("paidMinor", 1500000L), sent[1].get("$set"));
	}

	@Test
	void loweringTheTotalOnlyWritesWhileItStillCoversWhatWasSaved() throws Exception {
		givenUpdateAnswers(goal(null));

		change("{\"total\":20000}").andExpect(status().isOk());

		assertEquals(new Document("$lte", 2000000L), sentUpdate()[0].get("paidMinor"));
	}

	@Test
	void anEmptyDateClearsItAndALeftOutOneStays() throws Exception {
		givenUpdateAnswers(goal(null));

		change("{\"name\":\"Phone\",\"due\":\"\"}").andExpect(status().isOk());

		Document update = sentUpdate()[1];
		assertEquals(new Document("due", 1), update.get("$unset"));
		assertEquals(new Document("name", "Phone"), update.get("$set"));
	}

	@Test
	void amountsThatDisagreeAreAConflict() throws Exception {
		change("{\"total\":10,\"paid\":11}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("paid_exceeds_total"));

		givenUpdateAnswers(null);
		doReturn(true).when(mongo).exists(any(Query.class), eq(Goal.class));
		change("{\"paid\":99999}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("paid_exceeds_total"));
	}

	@Test
	void anUpdateIsCheckedLikeACreate() throws Exception {
		change("{}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("nothing_to_change"));
		change("{\"name\":\" \"}").andExpect(jsonPath("$.error").value("invalid_name"));
		change("{\"total\":0}").andExpect(jsonPath("$.error").value("invalid_total"));
		change("{\"paid\":-1}").andExpect(jsonPath("$.error").value("invalid_paid"));
		change("{\"due\":\"soon\"}").andExpect(jsonPath("$.error").value("invalid_due"));

		verify(mongo, never()).findAndModify(any(Query.class), any(UpdateDefinition.class),
				any(FindAndModifyOptions.class), eq(Goal.class));
	}

	@Test
	void updatingAnotherUsersOrMissingGoalIsNotFound() throws Exception {
		givenUpdateAnswers(null);
		doReturn(false).when(mongo).exists(any(Query.class), eq(Goal.class));

		change("{\"paid\":1}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("goal_not_found"));
	}

	@Test
	void deletingAGoalDeletesItsPhotoToo() throws Exception {
		doReturn(goal(old)).when(mongo).findAndRemove(any(Query.class), eq(Goal.class));

		mvc.perform(delete("/api/goals/g1").with(signedIn())).andExpect(status().isNoContent());

		ArgumentCaptor<Query> query = ArgumentCaptor.forClass(Query.class);
		verify(mongo).findAndRemove(query.capture(), eq(Goal.class));
		assertEquals("7", query.getValue().getQueryObject().get("userId"));
		verify(photos).delete(old);
	}

	@Test
	void anotherUsersOrMissingGoalCannotBeDeleted() throws Exception {
		doReturn(null).when(mongo).findAndRemove(any(Query.class), eq(Goal.class));

		mvc.perform(delete("/api/goals/g1").with(signedIn()))
			.andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("goal_not_found"));
	}

	private ResultActions uploadPhoto(String image) throws Exception {
		return mvc.perform(post("/api/goals/g1/photo").with(signedIn())
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"image\":\"" + image + "\"}"));
	}

	@Test
	void aNewPhotoIsRecordedThenTheOldOneDropped() throws Exception {
		doReturn(true).when(mongo).exists(any(Query.class), eq(Goal.class));
		when(photos.upload(eq("7"), eq("goal"), any())).thenReturn(fresh);
		when(photos.signedUrl(fresh)).thenReturn("https://signed/fresh");
		doReturn(goal(old)).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(Goal.class));

		uploadPhoto(JPEG).andExpect(status().isOk())
			.andExpect(jsonPath("$.goal.photo").value("https://signed/fresh"));

		var order = inOrder(mongo, photos);
		order.verify(mongo).findAndModify(any(Query.class), any(UpdateDefinition.class), eq(Goal.class));
		order.verify(photos).delete(old);
	}

	@Test
	void nothingIsUploadedForAMissingGoalOrABadImage() throws Exception {
		doReturn(false).when(mongo).exists(any(Query.class), eq(Goal.class));

		uploadPhoto(JPEG).andExpect(status().isNotFound());
		uploadPhoto("bm90IGEgcGhvdG8=").andExpect(jsonPath("$.error").value("invalid_image"));

		verify(photos, never()).upload(any(), any(), any());
	}

	@Test
	void removingThePhotoDeletesTheStoredFile() throws Exception {
		doReturn(goal(old)).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(Goal.class));

		mvc.perform(delete("/api/goals/g1/photo").with(signedIn())).andExpect(status().isNoContent());
		verify(photos).delete(old);
	}

	@Test
	void everyRouteNeedsASession() throws Exception {
		mvc.perform(get("/api/goals")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/goals").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(patch("/api/goals/g1").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/goals/g1")).andExpect(status().isUnauthorized());
		mvc.perform(post("/api/goals/g1/photo").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
		mvc.perform(delete("/api/goals/g1/photo")).andExpect(status().isUnauthorized());
	}

}
