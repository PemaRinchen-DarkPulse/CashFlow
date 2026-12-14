package com.cashflow.server;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Optional;

import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** The repository is mocked and the database address is a dead one: tests never touch real data. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long" })
@AutoConfigureMockMvc
class ServerApplicationTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	PasswordEncoder passwords;

	@MockitoBean
	UserRepository users;

	private void givenUser() {
		User user = new User("abc123", "Test User", "test@example.com", passwords.encode("correct-horse"),
				Instant.parse("2026-01-01T00:00:00Z"), null, null);
		when(users.findByEmail("test@example.com")).thenReturn(Optional.of(user));
		when(users.findById("abc123")).thenReturn(Optional.of(user));
	}

	/** Each test passes its own address so they do not share a rate limit. */
	private ResultActions login(String address, String json) throws Exception {
		return mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(json).with(request -> {
			request.setRemoteAddr(address);
			return request;
		}));
	}

	@Test
	void loginReturnsATokenThatOpensMe() throws Exception {
		givenUser();

		String body = login("10.0.0.1", "{\"email\":\" Test@Example.com \",\"password\":\"correct-horse\"}")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.user.id").value("abc123"))
			.andExpect(jsonPath("$.user.createdAt").value("2026-01-01T00:00:00Z"))
			.andExpect(jsonPath("$.user.passwordHash").doesNotExist())
			.andExpect(jsonPath("$.expiresAt").isString())
			.andReturn()
			.getResponse()
			.getContentAsString();

		String token = JsonPath.read(body, "$.token");
		mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.user.email").value("test@example.com"));
	}

	@Test
	void wrongPasswordAndUnknownEmailAnswerTheSame() throws Exception {
		givenUser();

		for (String json : new String[] { "{\"email\":\"test@example.com\",\"password\":\"wrong-password\"}",
				"{\"email\":\"nobody@example.com\",\"password\":\"correct-horse\"}" }) {
			login("10.0.0.2", json).andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error").value("bad_credentials"));
		}
	}

	@Test
	void badInputIsRejected() throws Exception {
		login("10.0.0.3", "{}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_email"));
		login("10.0.0.3", "{\"email\":\"a@b.co\",\"password\":\"short\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_password"));
		login("10.0.0.3", "{\"email\":\"a@b.co\",\"password\":\"" + "x".repeat(100) + "\"}")
			.andExpect(status().isBadRequest());
		login("10.0.0.3", "not json").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_body"));
	}

	@Test
	void eleventhAttemptIsRateLimited() throws Exception {
		for (int i = 0; i < 10; i++) {
			login("10.0.0.4", "{}").andExpect(status().isBadRequest());
		}
		login("10.0.0.4", "{}").andExpect(status().isTooManyRequests())
			.andExpect(jsonPath("$.error").value("rate_limited"));
	}

	@Test
	void unreachableDatabaseIsReportedCleanly() throws Exception {
		when(users.findByEmail("a@b.co")).thenThrow(new DataAccessResourceFailureException("down"));

		login("10.0.0.5", "{\"email\":\"a@b.co\",\"password\":\"long-enough\"}")
			.andExpect(status().isServiceUnavailable())
			.andExpect(jsonPath("$.error").value("db_unavailable"));
	}

	@Test
	void privateRoutesNeedAValidToken() throws Exception {
		mvc.perform(get("/api/auth/me"))
			.andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.error").value("no_session"));
		mvc.perform(get("/api/auth/me").header("Authorization", "Bearer junk"))
			.andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.error").value("invalid_session"));
		mvc.perform(get("/")).andExpect(status().isOk());
	}

}
