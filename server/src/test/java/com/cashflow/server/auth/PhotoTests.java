package com.cashflow.server.auth;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Base64;
import java.util.Optional;

import com.cashflow.server.storage.Jpeg;
import com.cashflow.server.storage.PhotoStorage;
import com.cashflow.server.user.StoredImage;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.UpdateDefinition;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** The database and the photo storage are mocked: tests never touch real data. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class PhotoTests {

	private static final String JPEG = Base64.getEncoder()
		.encodeToString(new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00 });

	@Autowired
	MockMvc mvc;

	@Autowired
	Tokens tokens;

	@MockitoBean
	UserRepository users;

	@MockitoBean
	PhotoStorage photos;

	/** A spy, because the context needs the real one to start. */
	@MockitoSpyBean
	MongoTemplate mongo;

	private final StoredImage old = image("old");
	private final StoredImage fresh = image("fresh");
	private final User user = new User("7", "Pat", "pat@example.com", "x", Instant.parse("2026-01-01T00:00:00Z"),
			old, null);

	private static StoredImage image(String key) {
		return new StoredImage(key, "https://example.com/" + key, "", 4L, "image/jpeg", Instant.EPOCH);
	}

	@BeforeEach
	void givenUser() {
		when(users.findById("7")).thenReturn(Optional.of(user));
		when(photos.upload(eq("7"), eq("avatar"), any())).thenReturn(fresh);
		when(photos.signedUrl(fresh)).thenReturn("https://signed/fresh");
		doReturn(null).when(mongo).findAndModify(any(Query.class), any(UpdateDefinition.class), eq(User.class));
	}

	private ResultActions upload(String kind, String image) throws Exception {
		return mvc.perform(post("/api/me/photos/" + kind).header("Authorization", "Bearer " + tokens.session("7").token())
			.contentType(MediaType.APPLICATION_JSON)
			.content("{\"image\":\"" + image + "\"}"));
	}

	@Test
	void uploadSetsOneFieldThenDropsTheOldPicture() throws Exception {
		doReturn(user).when(mongo).findAndModify(any(Query.class), any(UpdateDefinition.class), eq(User.class));

		upload("avatar", JPEG).andExpect(status().isOk())
			.andExpect(jsonPath("$.user.avatar").value("https://signed/fresh"))
			.andExpect(jsonPath("$.user.passwordHash").doesNotExist());

		ArgumentCaptor<UpdateDefinition> change = ArgumentCaptor.forClass(UpdateDefinition.class);
		var order = inOrder(mongo, photos);
		order.verify(mongo).findAndModify(any(Query.class), change.capture(), eq(User.class));
		order.verify(photos).delete(old);
		var set = change.getValue().getUpdateObject().get("$set", org.bson.Document.class);
		org.junit.jupiter.api.Assertions.assertEquals(java.util.Set.of("avatar", "updatedAt"), set.keySet());
	}

	@Test
	void aPictureThatCannotBeRecordedIsRemovedAgain() throws Exception {
		upload("avatar", JPEG).andExpect(status().isUnauthorized());

		verify(photos).delete(fresh);
		verify(photos, never()).delete(old);
	}

	@Test
	void onlySmallJpegsAreAccepted() throws Exception {
		upload("avatar", "bm90IGEgcGhvdG8=").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_image"));
		upload("avatar", "A".repeat(Jpeg.MAX_BYTES * 2)).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("image_too_large"));
		upload("banner", JPEG).andExpect(status().isNotFound());

		verify(photos, never()).upload(any(), any(), any());
	}

	@Test
	void uploadNeedsASession() throws Exception {
		mvc.perform(post("/api/me/photos/avatar").contentType(MediaType.APPLICATION_JSON).content("{}"))
			.andExpect(status().isUnauthorized());
	}

}
