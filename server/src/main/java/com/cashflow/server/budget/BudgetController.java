package com.cashflow.server.budget;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.cashflow.server.ApiException;
import com.cashflow.server.user.UserRepository;
import org.slf4j.LoggerFactory;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.data.domain.Sort;
import org.springframework.data.domain.Sort.Direction;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signed-in user's budgets. Every query is scoped to the token's user, so another
 * user's budget is indistinguishable from one that does not exist.
 */
@RestController
class BudgetController implements ApplicationRunner {

	static final int MAX_BUDGETS = 20;
	static final int MAX_NAME = 24;
	/** The largest limit the app's form can hold: 12 characters, two of them decimals. */
	static final BigDecimal MAX_LIMIT = new BigDecimal("999999999.99");

	/** An icon name from the app's icon set, such as "cart" or "arrow-up-circle". */
	private static final Pattern ICON = Pattern.compile("[a-z0-9-]{1,32}");
	private static final Pattern COLOR = Pattern.compile("#[0-9A-Fa-f]{6}");

	/** On create every field is needed. On update a left out field stays as it was. */
	record BudgetRequest(String name, BigDecimal limit, String icon, String color) {
	}

	/** What the app sees. The limit is in Nu., with two decimals. */
	record PublicBudget(String id, String name, String icon, String color, BigDecimal limit, Instant createdAt) {
		static PublicBudget of(Budget budget) {
			return new PublicBudget(budget.id(), budget.name(), budget.icon(), budget.color(),
					BigDecimal.valueOf(budget.limitMinor(), 2), budget.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	BudgetController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Budget.class).createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create budget indexes: {}", e.getMessage());
			}
		});
	}

	/** Oldest first, so a new budget lands at the bottom. The whole list: a page of it could hide one already over. */
	@GetMapping("/api/budgets")
	Map<String, List<PublicBudget>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		return Map.of("budgets", mongo.find(mine, Budget.class).stream().map(PublicBudget::of).toList());
	}

	@PostMapping("/api/budgets")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicBudget> create(@RequestBody BudgetRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		String name = checkedName(body.name());
		long limitMinor = checkedLimit(body.limit());
		String icon = checkedIcon(body.icon());
		String color = checkedColor(body.color());

		// A token for a deleted user must not leave budgets behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		long owned = mongo.count(new Query(Criteria.where("userId").is(userId)), Budget.class);
		if (owned >= MAX_BUDGETS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_budgets",
					"You can keep up to " + MAX_BUDGETS + " budgets");
		}

		Budget saved = mongo.insert(new Budget(null, userId, name, icon, color, limitMinor,
				Instant.now().truncatedTo(ChronoUnit.MILLIS)));
		return Map.of("budget", PublicBudget.of(saved));
	}

	@PatchMapping("/api/budgets/{id}")
	Map<String, PublicBudget> update(@PathVariable String id, @RequestBody BudgetRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		Update changes = new Update();
		if (body.name() != null) {
			changes.set("name", checkedName(body.name()));
		}
		if (body.limit() != null) {
			changes.set("limitMinor", checkedLimit(body.limit()));
		}
		if (body.icon() != null) {
			changes.set("icon", checkedIcon(body.icon()));
		}
		if (body.color() != null) {
			changes.set("color", checkedColor(body.color()));
		}
		if (changes.getUpdateObject().isEmpty()) {
			throw invalid("nothing_to_change", "Send a name, limit, icon or color to change");
		}

		Query mine = new Query(Criteria.where("_id").is(id).and("userId").is(jwt.getSubject()));
		Budget updated = mongo.findAndModify(mine, changes, FindAndModifyOptions.options().returnNew(true),
				Budget.class);
		if (updated == null) {
			throw notFound();
		}
		return Map.of("budget", PublicBudget.of(updated));
	}

	@DeleteMapping("/api/budgets/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("_id").is(id).and("userId").is(jwt.getSubject()));
		if (mongo.remove(mine, Budget.class).getDeletedCount() == 0) {
			throw notFound();
		}
	}

	private static String checkedName(String name) {
		String trimmed = name == null ? "" : name.trim();
		if (trimmed.isEmpty() || trimmed.length() > MAX_NAME) {
			throw invalid("invalid_name", "Enter a category name of up to " + MAX_NAME + " characters");
		}
		return trimmed;
	}

	/** Above zero, at most two decimals, and within what the app can show. */
	static long checkedLimit(BigDecimal limit) {
		// Compared before any rescaling, so an absurd exponent such as 1E999999999 is refused cheaply.
		if (limit == null || limit.signum() <= 0 || limit.compareTo(MAX_LIMIT) > 0) {
			throw invalid("invalid_limit", "Enter a limit above 0 and up to 999,999,999.99");
		}
		try {
			return limit.setScale(2).unscaledValue().longValueExact();
		}
		catch (ArithmeticException e) {
			throw invalid("invalid_limit", "Use at most two decimal places");
		}
	}

	private static String checkedIcon(String icon) {
		if (icon == null || !ICON.matcher(icon).matches()) {
			throw invalid("invalid_icon", "Pick an icon");
		}
		return icon;
	}

	private static String checkedColor(String color) {
		if (color == null || !COLOR.matcher(color).matches()) {
			throw invalid("invalid_color", "Pick a color");
		}
		return color;
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

	private static ApiException notFound() {
		return new ApiException(HttpStatus.NOT_FOUND, "budget_not_found", "That budget no longer exists");
	}

}
