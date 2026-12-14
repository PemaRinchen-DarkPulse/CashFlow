package com.cashflow.server.auth;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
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

/** Database and mailer are mocked: nothing is stored and no email leaves. */
@SpringBootTest(properties = { "spring.mongodb.uri=mongodb://localhost:1/test",
		"JWT_SECRET=test-secret-that-is-at-least-32-bytes-long" })
@AutoConfigureMockMvc
class PasswordResetTests {

	@Autowired
	MockMvc mvc;

	@Autowired
	PasswordEncoder passwords;

	@Autowired
	Tokens tokens;

	@MockitoBean
	UserRepository users;

	/** A spy, because the context needs the real one to start. Every call the tests reach is stubbed. */
	@MockitoSpyBean
	MongoTemplate mongo;

	@MockitoBean
	Mailer mailer;

	@BeforeEach
	void oneAccount() {
		doReturn(null).when(mongo).findOne(any(Query.class), eq(EmailCodes.Otp.class));
		doReturn(null).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
		doReturn(null).when(mongo).upsert(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
		when(users.findByEmail("pat@example.com"))
			.thenReturn(Optional.of(new User("7", "Pat", "pat@example.com", "x", Instant.now(), null, null)));
	}

	private ResultActions call(String path, String json) throws Exception {
		return mvc.perform(post("/api/auth/" + path).contentType(MediaType.APPLICATION_JSON).content(json));
	}

	private void passwordUpdateMatches(long rows) {
		doReturn(UpdateResult.acknowledged(rows, rows, null)).when(mongo)
			.updateFirst(any(Query.class), any(UpdateDefinition.class), eq(NewUser.class));
	}

	@Test
	void emailedCodeLetsThePasswordBeChangedOnce() throws Exception {
		call("password/start", "{\"name\":\" pat \",\"email\":\" Pat@Example.com \"}").andExpect(status().isCreated());

		ArgumentCaptor<String> code = ArgumentCaptor.forClass(String.class);
		verify(mailer).sendResetCode(eq("pat@example.com"), eq("Pat"), code.capture(), anyLong());

		EmailCodes.Otp otp = new EmailCodes.Otp("1", "pat@example.com", "reset", "Pat",
				passwords.encode(code.getValue()), 0, Instant.now(), Instant.now().plusSeconds(600));
		doReturn(otp).when(mongo)
			.findAndModify(any(Query.class), any(UpdateDefinition.class), eq(EmailCodes.Otp.class));
		doReturn(otp).when(mongo).findAndRemove(any(Query.class), eq(EmailCodes.Otp.class));

		String verified = call("password/verify",
				"{\"email\":\"pat@example.com\",\"code\":\"" + code.getValue() + "\"}")
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsString();
		String pass = JsonPath.read(verified, "$.resetToken");

		// The reset pass works neither as a session nor as a sign-up pass.
		mvc.perform(get("/api/auth/me").header("Authorization", "Bearer " + pass))
			.andExpect(status().isUnauthorized());
		call("register/complete", "{\"otpToken\":\"" + pass + "\",\"password\":\"long-enough\"}")
			.andExpect(jsonPath("$.error").value("invalid_otp_token"));

		passwordUpdateMatches(1);
		String change = "{\"resetToken\":\"" + pass + "\",\"password\":\"brand-new-one\"}";
		call("password/complete", change).andExpect(status().isOk());

		ArgumentCaptor<UpdateDefinition> update = ArgumentCaptor.forClass(UpdateDefinition.class);
		verify(mongo).updateFirst(any(Query.class), update.capture(), eq(NewUser.class));
		String hash = update.getValue().getUpdateObject().get("$set", org.bson.Document.class)
			.getString("passwordHash");
		assertTrue(passwords.matches("brand-new-one", hash));

		// A used pass no longer matches the account.
		passwordUpdateMatches(0);
		call("password/complete", change).andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.error").value("invalid_reset_token"));
	}

	@Test
	void refusesUnknownAddressesAndOtherKindsOfPass() throws Exception {
		call("password/start", "{\"name\":\"Pat\",\"email\":\"nobody@example.com\"}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("no_account"));
		call("password/start", "{\"name\":\"Sam\",\"email\":\"pat@example.com\"}").andExpect(status().isNotFound())
			.andExpect(jsonPath("$.error").value("no_account"));
		call("password/start", "{\"email\":\"pat@example.com\"}").andExpect(jsonPath("$.error").value("invalid_name"));
		verify(mailer, never()).sendResetCode(any(), any(), any(), anyLong());
		call("password/verify", "{\"email\":\"pat@example.com\",\"code\":\"123456\"}")
			.andExpect(jsonPath("$.error").value("code_expired"));

		for (String pass : new String[] { "junk", tokens.signUpPass("pat@example.com", "Pat"),
				tokens.session("7").token() }) {
			call("password/complete", "{\"resetToken\":\"" + pass + "\",\"password\":\"long-enough\"}")
				.andExpect(jsonPath("$.error").value("invalid_reset_token"));
		}
	}

}
