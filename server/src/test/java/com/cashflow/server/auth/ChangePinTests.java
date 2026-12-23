package com.cashflow.server.auth;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Optional;

import com.cashflow.server.user.NewUser;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.mongodb.client.result.UpdateResult;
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
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** Changing the PIN from inside the app: signed in, with the current PIN, and no emailed code. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class ChangePinTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	PasswordEncoder passwords;

	@Autowired
	Tokens tokens;

	@MockitoBean
	UserRepository users;

	@MockitoSpyBean
	MongoTemplate mongo;

	@BeforeEach
	void oneAccount() {
		when(users.findById("7")).thenReturn(Optional.of(new User("7", "Pat", "pat@example.com", "x", Instant.now(),
				null, null, passwords.encode("482193"))));
		doReturn(UpdateResult.acknowledged(1L, 1L, null)).when(mongo)
			.updateFirst(any(Query.class), any(UpdateDefinition.class), eq(NewUser.class));
	}

	private ResultActions change(String token, String json) throws Exception {
		return mvc.perform(post("/api/auth/pin/change").header("Authorization", "Bearer " + token)
			.contentType(MediaType.APPLICATION_JSON)
			.content(json));
	}

	@Test
	void rightCurrentPinSavesTheNewOne() throws Exception {
		change(tokens.session("7").token(), "{\"currentPin\":\"482193\",\"newPin\":\"135790\"}")
			.andExpect(status().isOk());

		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).updateFirst(any(Query.class), update.capture(), eq(NewUser.class));
		String hash = update.getValue().getUpdateObject().get("$set", org.bson.Document.class).getString("pinHash");
		assertTrue(passwords.matches("135790", hash));
	}

	@Test
	void wrongCurrentPinOrSamePinChangesNothing() throws Exception {
		String token = tokens.session("7").token();
		change(token, "{\"currentPin\":\"111111\",\"newPin\":\"135790\"}").andExpect(status().isForbidden())
			.andExpect(jsonPath("$.error").value("wrong_pin"));
		change(token, "{\"currentPin\":\"482193\",\"newPin\":\"482193\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("same_pin"));
		change(token, "{\"currentPin\":\"482193\",\"newPin\":\"12\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_pin"));
		verify(mongo, never()).updateFirst(any(Query.class), any(UpdateDefinition.class), eq(NewUser.class));
	}

	@Test
	void needsASession() throws Exception {
		mvc.perform(post("/api/auth/pin/change").contentType(MediaType.APPLICATION_JSON)
			.content("{\"currentPin\":\"482193\",\"newPin\":\"135790\"}")).andExpect(status().isUnauthorized());
	}

}
