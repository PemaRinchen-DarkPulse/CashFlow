package com.cashflow.server.auth;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

import javax.crypto.SecretKey;

import com.cashflow.server.ApiException;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Component;

/**
 * Three kinds of token share one key, told apart by the "kind" claim: a session,
 * and the short passes that only finish a sign-up or a password reset.
 */
@Component
class Tokens {

	static final String SESSION = "session";
	private static final String SIGN_UP = "sign_up";
	private static final String RESET = "password_reset";
	private static final Duration SESSION_LIFETIME = Duration.ofDays(1);
	private static final Duration SIGN_UP_LIFETIME = Duration.ofMinutes(10);
	private static final Duration RESET_LIFETIME = Duration.ofMinutes(10);

	record Issued(String token, Instant expiresAt) {
	}

	record SignUp(String email, String name) {
	}

	record Reset(String userId, Instant issuedAt) {
	}

	private final JwtEncoder encoder;
	private final JwtDecoder signUpDecoder;
	private final JwtDecoder resetDecoder;

	Tokens(JwtEncoder encoder, SecretKey jwtKey) {
		this.encoder = encoder;
		this.signUpDecoder = decoder(jwtKey, SIGN_UP);
		this.resetDecoder = decoder(jwtKey, RESET);
	}

	/** A decoder that accepts only tokens of one kind. */
	static JwtDecoder decoder(SecretKey key, String kind) {
		NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
		decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefault(),
				new JwtClaimValidator<String>("kind", kind::equals)));
		return decoder;
	}

	Issued session(String userId) {
		return issue(JwtClaimsSet.builder().subject(userId).claim("kind", SESSION), SESSION_LIFETIME);
	}

	String signUpPass(String email, String name) {
		return issue(JwtClaimsSet.builder().subject(email).claim("kind", SIGN_UP).claim("name", name),
				SIGN_UP_LIFETIME)
			.token();
	}

	SignUp readSignUpPass(String token) {
		try {
			Jwt jwt = signUpDecoder.decode(token);
			return new SignUp(jwt.getSubject(), jwt.getClaimAsString("name"));
		}
		catch (JwtException e) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_otp_token", "Verify your email again");
		}
	}

	String resetPass(String userId) {
		return issue(JwtClaimsSet.builder().subject(userId).claim("kind", RESET), RESET_LIFETIME).token();
	}

	Reset readResetPass(String token) {
		try {
			Jwt jwt = resetDecoder.decode(token);
			return new Reset(jwt.getSubject(), jwt.getIssuedAt());
		}
		catch (JwtException e) {
			throw invalidReset();
		}
	}

	static ApiException invalidReset() {
		return new ApiException(HttpStatus.BAD_REQUEST, "invalid_reset_token", "Verify your email again");
	}

	private Issued issue(JwtClaimsSet.Builder claims, Duration lifetime) {
		Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
		Instant expiresAt = now.plus(lifetime);
		String token = encoder
			.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(),
					claims.issuedAt(now).expiresAt(expiresAt).build()))
			.getTokenValue();
		return new Issued(token, expiresAt);
	}

}
