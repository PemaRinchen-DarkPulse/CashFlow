package com.cashflow.server.goal;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.cashflow.server.Amounts;
import com.cashflow.server.ApiException;
import com.cashflow.server.storage.Jpeg;
import com.cashflow.server.storage.PhotoStorage;
import com.cashflow.server.user.StoredImage;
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
 * The signed-in user's savings goals. Every query is scoped to the token's user, so
 * another user's goal is indistinguishable from one that does not exist.
 */
@RestController
class GoalController implements ApplicationRunner {

	static final int MAX_GOALS = 50;
	static final int MAX_NAME = 40;

	private static final Pattern DAY = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

	/**
	 * On create the name and total are needed, and nothing is saved yet. On update a
	 * left out field stays as it was, and an empty {@code due} clears the date.
	 * {@code paid} is the new running total rather than an amount to add, so a request
	 * that arrives twice counts once.
	 */
	record GoalRequest(String name, BigDecimal total, BigDecimal paid, String due) {
	}

	/** A JPEG as base64. */
	record PhotoRequest(String image) {
	}

	/** What the app sees. Amounts are in Nu.; photo is a link that expires, or null. */
	record PublicGoal(String id, String name, BigDecimal total, BigDecimal paid, String due, String photo,
			Instant createdAt) {
	}

	private final MongoTemplate mongo;
	private final UserRepository users;
	private final PhotoStorage photos;

	GoalController(MongoTemplate mongo, UserRepository users, PhotoStorage photos) {
		this.mongo = mongo;
		this.users = users;
		this.photos = photos;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Goal.class).createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create goal indexes: {}", e.getMessage());
			}
		});
	}

	/** The whole list: the app totals it, so a page of it would show a wrong figure. */
	@GetMapping("/api/goals")
	Map<String, List<PublicGoal>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		return Map.of("goals", mongo.find(mine, Goal.class).stream().map(this::present).toList());
	}

	@PostMapping("/api/goals")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicGoal> create(@RequestBody GoalRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		String name = checkedName(body.name());
		long totalMinor = Amounts.total(body.total());
		String due = checkedDue(body.due());

		// A token for a deleted user must not leave goals behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		long owned = mongo.count(new Query(Criteria.where("userId").is(userId)), Goal.class);
		if (owned >= MAX_GOALS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_goals", "You can keep up to " + MAX_GOALS + " goals");
		}

		Goal saved = mongo.insert(new Goal(null, userId, name, totalMinor, 0, due, null,
				Instant.now().truncatedTo(ChronoUnit.MILLIS)));
		return wrap(saved);
	}

	@PatchMapping("/api/goals/{id}")
	Map<String, PublicGoal> update(@PathVariable String id, @RequestBody GoalRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		Update changes = new Update();
		if (body.name() != null) {
			changes.set("name", checkedName(body.name()));
		}
		if (body.due() != null) {
			String due = checkedDue(body.due());
			if (due == null) {
				changes.unset("due");
			}
			else {
				changes.set("due", due);
			}
		}
		Criteria match = owned(id, jwt);
		Amounts.change(body.total(), body.paid(), changes, match);
		if (changes.getUpdateObject().isEmpty()) {
			throw invalid("nothing_to_change", "Send a name, total, paid or due to change");
		}

		Goal updated = mongo.findAndModify(new Query(match), changes, FindAndModifyOptions.options().returnNew(true),
				Goal.class);
		if (updated == null) {
			// Either there is no such goal, or the amounts would not have agreed.
			throw mongo.exists(new Query(owned(id, jwt)), Goal.class) ? Amounts.exceeded() : notFound();
		}
		return wrap(updated);
	}

	@DeleteMapping("/api/goals/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		Goal removed = mongo.findAndRemove(new Query(owned(id, jwt)), Goal.class);
		if (removed == null) {
			throw notFound();
		}
		photos.delete(removed.photo());
	}

	@PostMapping("/api/goals/{id}/photo")
	Map<String, PublicGoal> upload(@PathVariable String id, @RequestBody PhotoRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		byte[] jpeg = Jpeg.decode(body.image());
		Query mine = new Query(owned(id, jwt));
		// Checked first, so nothing is uploaded for a goal that is not there.
		if (!mongo.exists(mine, Goal.class)) {
			throw notFound();
		}

		StoredImage stored = photos.upload(jwt.getSubject(), "goal", jpeg);
		Goal before;
		try {
			// Answers with the document as it was, which holds the picture being replaced.
			before = mongo.findAndModify(mine, new Update().set("photo", stored), Goal.class);
		}
		catch (RuntimeException e) {
			photos.delete(stored);
			throw e;
		}
		if (before == null) {
			photos.delete(stored);
			throw notFound();
		}
		// Only now that the database no longer points at it.
		photos.delete(before.photo());
		return wrap(new Goal(before.id(), before.userId(), before.name(), before.totalMinor(), before.paidMinor(),
				before.due(), stored, before.createdAt()));
	}

	@DeleteMapping("/api/goals/{id}/photo")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removePhoto(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		Goal before = mongo.findAndModify(new Query(owned(id, jwt)), new Update().unset("photo"), Goal.class);
		if (before == null) {
			throw notFound();
		}
		photos.delete(before.photo());
	}

	private Map<String, PublicGoal> wrap(Goal goal) {
		return Map.of("goal", present(goal));
	}

	private PublicGoal present(Goal goal) {
		return new PublicGoal(goal.id(), goal.name(), Amounts.nu(goal.totalMinor()), Amounts.nu(goal.paidMinor()),
				goal.due(), photos.signedUrl(goal.photo()), goal.createdAt());
	}

	private static Criteria owned(String id, Jwt jwt) {
		return Criteria.where("_id").is(id).and("userId").is(jwt.getSubject());
	}

	private static String checkedName(String name) {
		String trimmed = name == null ? "" : name.trim();
		if (trimmed.isEmpty() || trimmed.length() > MAX_NAME) {
			throw invalid("invalid_name", "Enter a goal name of up to " + MAX_NAME + " characters");
		}
		return trimmed;
	}

	/** A real calendar day, or null when none was given. */
	private static String checkedDue(String due) {
		if (due == null || due.isEmpty()) {
			return null;
		}
		if (DAY.matcher(due).matches()) {
			try {
				return LocalDate.parse(due).toString();
			}
			catch (DateTimeParseException e) {
				// Such as 30 February: refused below.
			}
		}
		throw invalid("invalid_due", "Pick a valid date");
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

	private static ApiException notFound() {
		return new ApiException(HttpStatus.NOT_FOUND, "goal_not_found", "That goal no longer exists");
	}

}
