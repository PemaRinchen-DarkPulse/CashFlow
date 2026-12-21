package com.cashflow.server.auth;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import com.cashflow.server.ApiException;
import com.cashflow.server.auth.EmailCodes.Purpose;
import com.cashflow.server.storage.PhotoStorage;
import com.cashflow.server.user.NewUser;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;
import jakarta.servlet.http.HttpServletRequest;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Sign-up and PIN reset are three calls each, so nothing changes in "users" until the
 * address is proven. A PIN is exactly 6 digits. Anyone can try them against the server,
 * so login is limited per address and also per account.
 */
@RestController
@RequestMapping("/api/auth")
class AuthController {

	private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

	/** What an account has until the person sets a PIN of their own. */
	static final String DEFAULT_PIN = "000000";

	/** Wrong tries one account takes in a window before it refuses more, whoever sends them. */
	static final int MAX_PIN_TRIES = 5;

	record LoginRequest(String email, String pin) {
	}

	record StartRequest(String name, String email) {
	}

	record VerifyRequest(String email, String code) {
	}

	record CompleteRequest(String otpToken, String pin) {
	}

	record ResetStartRequest(String name, String email) {
	}

	record ResetCompleteRequest(String resetToken, String pin) {
	}

	record ChangePinRequest(String currentPin, String newPin) {
	}

	/**
	 * {@code avatar} and {@code cover} are signed links, or null. {@code pinIsDefault} is true while
	 * the account still has the PIN 000000, so the app can ask for a new one.
	 */
	record PublicUser(String id, String name, String email, Instant createdAt, String avatar, String cover,
			boolean pinIsDefault) {
		static PublicUser of(User user, PhotoStorage photos) {
			return new PublicUser(user.id(), user.name(), user.email(), user.createdAt(),
					photos.signedUrl(user.avatar()), photos.signedUrl(user.cover()), user.hasDefaultPin());
		}
	}

	record Session(PublicUser user, String token, Instant expiresAt) {
	}

	private final UserRepository users;
	private final PasswordEncoder passwords;
	private final Tokens tokens;
	private final RateLimiter limiter;
	private final EmailCodes codes;
	private final MongoTemplate mongo;
	private final PhotoStorage photos;
	/** Checked when no account matches, so a miss takes as long as a wrong PIN. */
	private final String missHash;
	/** Stands in for the stored hash of an account that has not set a PIN yet. */
	private final String defaultHash;

	AuthController(UserRepository users, PasswordEncoder passwords, Tokens tokens, RateLimiter limiter,
			EmailCodes codes, MongoTemplate mongo, PhotoStorage photos) {
		this.users = users;
		this.passwords = passwords;
		this.tokens = tokens;
		this.limiter = limiter;
		this.codes = codes;
		this.mongo = mongo;
		this.photos = photos;
		this.missHash = passwords.encode("no-such-account");
		this.defaultHash = passwords.encode(DEFAULT_PIN);
	}

	@PostMapping("/register/start")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, Long> start(@RequestBody StartRequest body, HttpServletRequest request) {
		limiter.check("send", request.getRemoteAddr(), 5);

		String name = requireName(body.name());
		String email = requireEmail(body.email());
		requireUnused(email);

		codes.send(Purpose.REGISTER, email, name);
		return Map.of("expiresInSec", EmailCodes.LIFETIME.toSeconds());
	}

	@PostMapping("/register/verify")
	Map<String, String> verify(@RequestBody VerifyRequest body, HttpServletRequest request) {
		limiter.check("verify", request.getRemoteAddr(), 10);

		String email = requireEmail(body.email());
		String code = requireCode(body.code());
		return Map.of("otpToken", tokens.signUpPass(email, codes.redeem(Purpose.REGISTER, email, code)));
	}

	@PostMapping("/register/complete")
	@ResponseStatus(HttpStatus.CREATED)
	Session complete(@RequestBody CompleteRequest body, HttpServletRequest request) {
		limiter.check("complete", request.getRemoteAddr(), 10);

		if (body.otpToken() == null) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_otp_token", "Verify your email again");
		}
		String pin = requirePin(body.pin());
		Tokens.SignUp signUp = tokens.readSignUpPass(body.otpToken());
		requireUnused(signUp.email());

		Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
		NewUser created;
		try {
			created = mongo.insert(new NewUser(null, signUp.name(), signUp.email(), passwords.encode(pin), now, now,
					now));
		}
		catch (DuplicateKeyException e) {
			throw emailTaken();
		}
		return session(new User(created.id(), created.name(), created.email(), null, now, null, null,
				created.pinHash()));
	}

	@PostMapping("/password/start")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, Long> startReset(@RequestBody ResetStartRequest body, HttpServletRequest request) {
		limiter.check("reset-send", request.getRemoteAddr(), 5);

		String name = requireName(body.name());
		String email = requireEmail(body.email());
		User user = requireAccount(email);
		// Answered like an unknown address, so it does not say which of the two was wrong.
		if (user.name() == null || !normalized(user.name()).equalsIgnoreCase(normalized(name))) {
			throw noAccount();
		}

		codes.send(Purpose.RESET, email, user.name());
		return Map.of("expiresInSec", EmailCodes.LIFETIME.toSeconds());
	}

	@PostMapping("/password/verify")
	Map<String, String> verifyReset(@RequestBody VerifyRequest body, HttpServletRequest request) {
		limiter.check("reset-verify", request.getRemoteAddr(), 10);

		String email = requireEmail(body.email());
		codes.redeem(Purpose.RESET, email, requireCode(body.code()));
		return Map.of("resetToken", tokens.resetPass(requireAccount(email).id()));
	}

	/** Updates only the PIN fields, and only once per pass. */
	@PostMapping("/password/complete")
	Map<String, Boolean> completeReset(@RequestBody ResetCompleteRequest body, HttpServletRequest request) {
		limiter.check("reset-complete", request.getRemoteAddr(), 10);

		if (body.resetToken() == null) {
			throw Tokens.invalidReset();
		}
		String pin = requirePin(body.pin());
		Tokens.Reset reset = tokens.readResetPass(body.resetToken());

		Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
		// A PIN changed since the pass was issued means the pass has been used.
		Query unused = new Query(Criteria.where("_id")
			.is(reset.userId())
			.orOperator(Criteria.where("passwordChangedAt").is(null),
					Criteria.where("passwordChangedAt").lt(reset.issuedAt())));
		Update change = new Update().set("pinHash", passwords.encode(pin))
			.set("passwordChangedAt", now)
			.set("updatedAt", now);
		if (mongo.updateFirst(unused, change, NewUser.class).getMatchedCount() == 0) {
			throw Tokens.invalidReset();
		}
		return Map.of("ok", true);
	}

	/**
	 * For someone who is signed in and knows their PIN: no email code, but the current PIN must
	 * match. Tries are counted per account, like login, since a stolen session could otherwise guess.
	 */
	@PostMapping("/pin/change")
	Map<String, Boolean> changePin(@RequestBody ChangePinRequest body, @AuthenticationPrincipal Jwt jwt) {
		User user = users.findById(jwt.getSubject())
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		String current = requirePin(body.currentPin());
		String next = requirePin(body.newPin());
		limiter.check("change-pin", user.id(), MAX_PIN_TRIES);

		if (!passwords.matches(current, user.hasDefaultPin() ? defaultHash : user.pinHash())) {
			throw new ApiException(HttpStatus.FORBIDDEN, "wrong_pin", "That is not your current PIN");
		}
		if (current.equals(next)) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "same_pin", "Choose a PIN different from your current one");
		}
		limiter.clear("change-pin", user.id());

		Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS);
		Update change = new Update().set("pinHash", passwords.encode(next))
			.set("passwordChangedAt", now)
			.set("updatedAt", now);
		mongo.updateFirst(new Query(Criteria.where("_id").is(user.id())), change, NewUser.class);
		return Map.of("ok", true);
	}

	@PostMapping("/login")
	Session login(@RequestBody LoginRequest body, HttpServletRequest request) {
		limiter.check("login", request.getRemoteAddr(), 10);

		String email = requireEmail(body.email());
		String pin = requirePin(body.pin());
		// Only a million PINs exist, so guessing is also stopped per account, however many addresses it comes from.
		limiter.check("login-account", email, MAX_PIN_TRIES);

		User user = users.findByEmail(email).orElse(null);
		String stored = user == null ? missHash : user.hasDefaultPin() ? defaultHash : user.pinHash();
		boolean matches = passwords.matches(pin, stored);
		if (user == null || !matches) {
			throw new ApiException(HttpStatus.UNAUTHORIZED, "bad_credentials", "Wrong email or PIN");
		}
		limiter.clear("login-account", email);
		if (!user.hasDefaultPin() && isSlowHash(stored)) {
			// Moves a PIN hashed at the old, slower cost to the current one. Only pinHash is written.
			mongo.updateFirst(new Query(Criteria.where("_id").is(user.id())),
				new Update().set("pinHash", passwords.encode(pin)), NewUser.class);
		}
		return session(user);
	}

	/** True for a bcrypt hash made at a higher cost than the one used now (10). */
	private static boolean isSlowHash(String hash) {
		return hash != null && hash.matches("^\\$2[aby]\\$(1[1-9]|[23]\\d)\\$.*");
	}

	/** Reloads the account, so a deleted user's token stops working at once. */
	@GetMapping("/me")
	Map<String, PublicUser> me(@AuthenticationPrincipal Jwt jwt) {
		User user = users.findById(jwt.getSubject())
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		return Map.of("user", PublicUser.of(user, photos));
	}

	private Session session(User user) {
		Tokens.Issued issued = tokens.session(user.id());
		return new Session(PublicUser.of(user, photos), issued.token(), issued.expiresAt());
	}

	private User requireAccount(String email) {
		return users.findByEmail(email).orElseThrow(AuthController::noAccount);
	}

	private static ApiException noAccount() {
		return new ApiException(HttpStatus.NOT_FOUND, "no_account", "No account matches that name and email");
	}

	private static String requireName(String value) {
		String name = value == null ? "" : value.trim();
		if (name.isEmpty() || name.length() > 80) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_name", "Enter a name of up to 80 characters");
		}
		return name;
	}

	private static String normalized(String name) {
		return name.trim().replaceAll("\\s+", " ");
	}

	private static String requireCode(String code) {
		if (code == null || !code.matches("\\d{6}")) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_code", "Enter all 6 digits.");
		}
		return code;
	}

	private void requireUnused(String email) {
		if (users.findByEmail(email).isPresent()) {
			throw emailTaken();
		}
	}

	private static ApiException emailTaken() {
		return new ApiException(HttpStatus.CONFLICT, "email_taken", "That email already has an account");
	}

	private static String requireEmail(String value) {
		String email = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
		if (!EMAIL.matcher(email).matches()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_email", "Enter a valid email");
		}
		return email;
	}

	/** Exactly 6 digits. */
	private static String requirePin(String pin) {
		if (pin == null || !pin.matches("\\d{6}")) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_pin", "Enter 6 digits");
		}
		return pin;
	}

}
