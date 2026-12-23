package com.cashflow.server.auth;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Optional;

import com.cashflow.server.user.NewUser;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import com.jayway.jsonpath.JsonPath;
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

/** Database and mailer are mocked: nothing is stored and no email leaves. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long", "cashflow.cache.ttl-seconds=0" })
@AutoConfigureMockMvc
class SignUpTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	PasswordEncoder passwords;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. Every call the tests reach is stubbed. */
	@MockitoSpyBean
	MongoTemplate mongo;

	@MockitoBean
	Mailer mailer;

	@BeforeEach
	void emptyDatabase() {
		doReturn(null).when(mongo).findOne(any(Query.class), eq(EmailCodes.Otp.class));
		doReturn(null).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
		doReturn(null).when(mongo).upsert(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
	}

	private ResultActions register(String step, String json) throws Exception {
		return mvc.perform(post("/api/auth/register/" + step).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	@Test
	void emailedCodeLeadsToAnAccountAndASession() throws Exception {
		register("start", "{\"name\":\" Pat \",\"email\":\" New@Example.com \"}").andExpect(status().isCreated())
			.andExpect(jsonPath("$.expiresInSec").value(600));

		ArgumentCaptor<String> code = ArgumentCaptor.forClass(String.class);
		verify(mailer).sendSignUpCode(eq("new@example.com"), eq("Pat"), code.capture(), anyLong());
		ArgumentCaptor<UpdateDefinition> stored = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).upsert(any(Query.class), stored.capture(), eq(EmailCodes.Otp.class));
		assertFalse(stored.getValue().getUpdateObject().toString().contains("=" + code.getValue()));

		EmailCodes.Otp otp = new EmailCodes.Otp("1", "new@example.com", "register", "Pat",
				passwords.encode(code.getValue()), 0, Instant.now(), Instant.now().plusSeconds(600));
		doReturn(otp).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
		doReturn(otp).when(mongo).findAndRemove(any(Query.class), eq(EmailCodes.Otp.class));

		String wrong = code.getValue().equals("000000") ? "111111" : "000000";
		register("verify", "{\"email\":\"new@example.com\",\"code\":\"" + wrong + "\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("bad_code"));

		String verified = register("verify", "{\"email\":\"new@example.com\",\"code\":\"" + code.getValue() + "\"}")
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsString();
		String pass = JsonPath.read(verified, "$.otpToken");

		// The sign-up pass must not work as a session.
		mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + pass))
			.andExpect(status().isUnauthorized())
			.andExpect(jsonPath("$.error").value("invalid_session"));

		doAnswer(call -> {
			NewUser u = call.getArgument(0);
			return new NewUser("new-id", u.name(), u.email(), u.pinHash(), u.emailVerifiedAt(), u.createdAt(),
					u.updatedAt());
		}).when(mongo).insert(any(NewUser.class));
		String session = register("complete", "{\"otpToken\":\"" + pass + "\",\"pin\":\"123456\"}")
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.user.email").value("new@example.com"))
			.andExpect(jsonPath("$.user.pinHash").doesNotExist())
			.andExpect(jsonPath("$.user.pinIsDefault").value(false))
			.andReturn()
			.getResponse()
			.getContentAsString();
		String token = JsonPath.read(session, "$.token");

		when(users.findById("new-id"))
			.thenReturn(Optional.of(new User("new-id", "Pat", "new@example.com", "x", Instant.now(), null, null)));
		mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + token))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.user.name").value("Pat"));
	}

	@Test
	void refusesTakenAddressesUnknownCodesAndJunkPasses() throws Exception {
		when(users.findByEmail("old@example.com"))
			.thenReturn(Optional.of(new User("1", "Old", "old@example.com", "x", Instant.now(), null, null)));

		register("start", "{\"name\":\"Old\",\"email\":\"old@example.com\"}").andExpect(status().isConflict())
			.andExpect(jsonPath("$.error").value("email_taken"));
		register("verify", "{\"email\":\"new@example.com\",\"code\":\"123456\"}").andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("code_expired"));
		register("complete", "{\"otpToken\":\"junk\",\"pin\":\"123456\"}")
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_otp_token"));
	}

}
