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
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class ServerApplicationTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	PasswordEncoder passwords;

	@MockitoBean
	UserRepository users;

	private void givenUser() {
		User user = new User("abc123", "Test User", "test@example.com", null,
				Instant.parse("2026-01-01T00:00:00Z"), null, null, passwords.encode("482193"));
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

		String body = login("10.0.0.1", "{\"email\":\" Test@Example.com \",\"pin\":\"482193\"}")
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.user.id").value("abc123"))
			.andExpect(jsonPath("$.user.createdAt").value("2026-01-01T00:00:00Z"))
			.andExpect(jsonPath("$.user.pinHash").doesNotExist())
			.andExpect(jsonPath("$.user.pinIsDefault").value(false))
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
	void wrongPinAndUnknownEmailAnswerTheSame() throws Exception {
		givenUser();

		for (String json : new String[] { "{\"email\":\"test@example.com\",\"pin\":\"000001\"}",
				"{\"email\":\"nobody@example.com\",\"pin\":\"482193\"}" }) {
			login("10.0.0.2", json).andExpect(status().isUnauthorized())
				.andExpect(jsonPath("$.error").value("bad_credentials"));
		}
	}

	@Test
	void badInputIsRejected() throws Exception {
		login("10.0.0.3", "{}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_email"));
		for (String pin : new String[] { "1234", "12345", "1234567", "12a456", "      ", "" }) {
			login("10.0.0.3", "{\"email\":\"a@b.co\",\"pin\":\"" + pin + "\"}").andExpect(status().isBadRequest())
				.andExpect(jsonPath("$.error").value("invalid_pin"));
		}
		login("10.0.0.3", "{\"email\":\"a@b.co\"}").andExpect(jsonPath("$.error").value("invalid_pin"));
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

		login("10.0.0.5", "{\"email\":\"a@b.co\",\"pin\":\"123456\"}")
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


	@Test
	void anAccountWithoutAPinYetOpensWithTheDefaultOne() throws Exception {
		User fresh = new User("old1", "Old User", "old@example.com", "$2a$10$legacyHashFromTheOlderServer", Instant.now(),
				null, null);
		when(users.findByEmail("old@example.com")).thenReturn(Optional.of(fresh));

		login("10.0.1.1", "{\"email\":\"old@example.com\",\"pin\":\"000000\"}").andExpect(status().isOk())
			.andExpect(jsonPath("$.user.pinIsDefault").value(true));
		login("10.0.1.1", "{\"email\":\"old@example.com\",\"pin\":\"123456\"}").andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.error").value("bad_credentials"));
	}

	@Test
	void onceAPinIsSetTheDefaultNoLongerWorks() throws Exception {
		givenUser();

		login("10.0.1.2", "{\"email\":\"test@example.com\",\"pin\":\"000000\"}").andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.error").value("bad_credentials"));
	}

	/** An account of its own with the PIN 482193, so a lockout in one test cannot reach another. */
	private void givenOwnAccount(String email) {
		when(users.findByEmail(email)).thenReturn(Optional.of(
				new User("own-" + email, "Own", email, null, Instant.now(), null, null, passwords.encode("482193"))));
	}

	@Test
	void anAccountLocksAfterFiveWrongTriesEvenFromOtherAddresses() throws Exception {
		givenOwnAccount("locked@example.com");

		for (int i = 0; i < 5; i++) {
			login("10.0.2." + i, "{\"email\":\"locked@example.com\",\"pin\":\"99999" + i + "\"}")
				.andExpect(status().isUnauthorized());
		}
		// A sixth try, from yet another address, is refused even with the right PIN.
		login("10.0.2.99", "{\"email\":\"locked@example.com\",\"pin\":\"482193\"}")
			.andExpect(status().isTooManyRequests())
			.andExpect(jsonPath("$.error").value("rate_limited"));
	}

	@Test
	void aRightPinClearsTheCountOfWrongTries() throws Exception {
		givenOwnAccount("clears@example.com");

		for (int i = 0; i < 4; i++) {
			login("10.0.3.1", "{\"email\":\"clears@example.com\",\"pin\":\"99999" + i + "\"}")
				.andExpect(status().isUnauthorized());
		}
		login("10.0.3.1", "{\"email\":\"clears@example.com\",\"pin\":\"482193\"}").andExpect(status().isOk());
		// Four more wrong tries would have tipped it over if the first four still counted.
		for (int i = 0; i < 4; i++) {
			login("10.0.3.2", "{\"email\":\"clears@example.com\",\"pin\":\"99999" + i + "\"}")
				.andExpect(status().isUnauthorized());
		}
	}

}
