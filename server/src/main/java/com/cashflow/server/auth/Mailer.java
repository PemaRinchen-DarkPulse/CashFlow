package com.cashflow.server.auth;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import com.cashflow.server.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.HtmlUtils;

/** Brevo's transactional email endpoint, called directly. */
@Component
class Mailer {

	private static final Logger log = LoggerFactory.getLogger(Mailer.class);
	private static final Duration TIMEOUT = Duration.ofSeconds(10);

	private final RestClient brevo;
	private final String apiKey;
	private final String from;
	private final String fromName;

	Mailer(@Value("${BREVO_API_KEY:}") String apiKey, @Value("${EMAIL_FROM:}") String from,
			@Value("${EMAIL_FROM_NAME:CashFlow}") String fromName) {
		JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
				HttpClient.newBuilder().connectTimeout(TIMEOUT).build());
		factory.setReadTimeout(TIMEOUT);
		this.brevo = RestClient.builder().requestFactory(factory).baseUrl("https://api.brevo.com/v3").build();
		this.apiKey = apiKey;
		this.from = from;
		this.fromName = fromName;
	}

	void sendSignUpCode(String email, String name, String code, long minutes) {
		send(email, name, code, minutes, "verification code", "Verify your email",
				"use this code to finish setting up your CashFlow account.",
				"If you did not ask to create an account, you can ignore this email.");
	}

	void sendResetCode(String email, String name, String code, long minutes) {
		send(email, name, code, minutes, "password reset code", "Reset your password",
				"use this code to choose a new CashFlow password.",
				"If you did not ask to reset your password, you can ignore this email. Your password is unchanged.");
	}

	/** Never log {@code code}: it is the whole secret. */
	private void send(String email, String name, String code, long minutes, String codeName, String heading,
			String intro, String ignore) {
		String text = "Hi %s,%n%nYour CashFlow %s is %s.%nIt expires in %d minutes.%n%n%s"
			.formatted(name, codeName, code, minutes, ignore);
		String html = """
				<div style="font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#F7F4FC;padding:32px;color:#14142B">
				  <div style="max-width:440px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
				    <h1 style="margin:0 0 8px;font-size:20px">%s</h1>
				    <p style="font-size:14px;line-height:22px">Hi %s, %s</p>
				    <div style="font-size:34px;font-weight:700;letter-spacing:10px;color:#4C3BB5;text-align:center;padding:18px 0;background:#E9E4FA;border-radius:12px">%s</div>
				    <p style="font-size:12px;line-height:20px;color:#7A7A90">The code expires in %d minutes. %s</p>
				  </div>
				</div>
				""".formatted(heading, HtmlUtils.htmlEscape(name), intro, code, minutes, ignore);

		if (apiKey.isBlank() || from.isBlank()) {
			log.error("Email is not configured: set BREVO_API_KEY and EMAIL_FROM");
			throw failed();
		}
		try {
			brevo.post()
				.uri("/smtp/email")
				.header("api-key", apiKey)
				.contentType(MediaType.APPLICATION_JSON)
				.body(Map.of("sender", Map.of("email", from, "name", fromName), "to",
						List.of(Map.of("email", email, "name", name)), "subject",
						code + " is your CashFlow " + codeName, "htmlContent", html, "textContent", text))
				.retrieve()
				.toBodilessEntity();
		}
		catch (RestClientException e) {
			// Brevo's reason (unverified sender, unknown IP, bad key) is only in here.
			log.error("Brevo rejected the message: {}", e.getMessage());
			throw failed();
		}
	}

	private static ApiException failed() {
		return new ApiException(HttpStatus.BAD_GATEWAY, "email_send_failed", "Could not send the email");
	}

}
