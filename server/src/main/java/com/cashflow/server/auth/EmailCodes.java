package com.cashflow.server.auth;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

import com.cashflow.server.ApiException;
import com.cashflow.server.user.NewUser;
import org.slf4j.LoggerFactory;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.data.annotation.Id;
import org.springframework.data.domain.Sort.Direction;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/** The emailed codes, one live per address and purpose, in the "otps" collection. */
@Component
class EmailCodes implements ApplicationRunner {

	static final Duration LIFETIME = Duration.ofMinutes(10);
	private static final Duration RESEND_COOLDOWN = Duration.ofSeconds(30);
	private static final int MAX_ATTEMPTS = 5;

	/** What a code is for. A code of one purpose is never accepted for another. */
	enum Purpose {
		REGISTER, RESET
	}

	/** Only the hash of the code is kept. */
	@Document("otps")
	record Otp(@Id String id, String email, String purpose, String name, String codeHash, int attempts,
			Instant lastSentAt, Instant expiresAt) {
	}

	private final MongoTemplate mongo;
	private final PasswordEncoder encoder;
	private final Mailer mailer;
	private final SecureRandom random = new SecureRandom();

	EmailCodes(MongoTemplate mongo, PasswordEncoder encoder, Mailer mailer) {
		this.mongo = mongo;
		this.encoder = encoder;
		this.mailer = mailer;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(NewUser.class).createIndex(new Index("email", Direction.ASC).unique());
				mongo.indexOps(Otp.class)
					.createIndex(new Index("email", Direction.ASC).on("purpose", Direction.ASC).unique());
				mongo.indexOps(Otp.class).createIndex(new Index("expiresAt", Direction.ASC).expire(0));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create indexes: {}", e.getMessage());
			}
		});
	}

	/** Emails a new code. Stored only once sent, so a failed send leaves the old one usable. */
	void send(Purpose purpose, String email, String name) {
		Instant now = Instant.now();
		Otp previous = mongo.findOne(byEmail(purpose, email), Otp.class);
		if (previous != null) {
			long wait = Duration.between(now, previous.lastSentAt().plus(RESEND_COOLDOWN)).toSeconds();
			if (wait > 0) {
				throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "resend_too_soon",
						"Wait " + wait + "s before asking again");
			}
		}

		String code = "%06d".formatted(random.nextInt(1_000_000));
		if (purpose == Purpose.REGISTER) {
			mailer.sendSignUpCode(email, name, code, LIFETIME.toMinutes());
		}
		else {
			mailer.sendResetCode(email, name, code, LIFETIME.toMinutes());
		}
		mongo.upsert(byEmail(purpose, email),
				new Update().set("name", name)
					.set("codeHash", encoder.encode(code))
					.set("attempts", 0)
					.set("lastSentAt", now)
					.set("expiresAt", now.plus(LIFETIME)),
				Otp.class);
	}

	/** Spends the code and returns the name given with it. */
	String redeem(Purpose purpose, String email, String code) {
		// Count the attempt before comparing, so parallel guesses cannot share one.
		Query live = byEmail(purpose, email)
			.addCriteria(Criteria.where("expiresAt").gt(Instant.now()).and("attempts").lt(MAX_ATTEMPTS));
		Otp otp = mongo.findAndModify(live, new Update().inc("attempts", 1), Otp.class);
		if (otp == null) {
			Otp spent = mongo.findOne(byEmail(purpose, email), Otp.class);
			if (spent != null && spent.attempts() >= MAX_ATTEMPTS) {
				throw bad("too_many_attempts", "Too many tries. Send a new code.");
			}
			throw expired();
		}
		if (!encoder.matches(code, otp.codeHash())) {
			throw bad("bad_code", "That code is not right.");
		}
		// Removed by someone else in the meantime means it was already used.
		if (mongo.findAndRemove(byEmail(purpose, email), Otp.class) == null) {
			throw expired();
		}
		return otp.name();
	}

	private static Query byEmail(Purpose purpose, String email) {
		return new Query(
				Criteria.where("email").is(email).and("purpose").is(purpose.name().toLowerCase(Locale.ROOT)));
	}

	private static ApiException expired() {
		return bad("code_expired", "Code expired. Send a new one.");
	}

	private static ApiException bad(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

}
