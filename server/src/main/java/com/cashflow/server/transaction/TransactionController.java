package com.cashflow.server.transaction;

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
import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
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
 * The signed-in user's income and expenses. Every query is scoped to the token's
 * user, so another user's record is indistinguishable from one that does not exist.
 */
@RestController
class TransactionController implements ApplicationRunner {

	/** Far above what a person logs in years, and low enough that the whole list still fits one answer. */
	static final int MAX_TRANSACTIONS = 20_000;
	static final int MAX_TITLE = 40;
	static final int MAX_CATEGORY = 40;

	private static final Pattern DAY = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

	/**
	 * On create the type, title, amount and date are needed. On update a left out field
	 * stays as it was, and an empty {@code budgetId}, {@code accountId} or (on an expense)
	 * {@code category} clears it.
	 */
	record TransactionRequest(String type, String title, BigDecimal amount, String category, String date,
			String budgetId, String accountId) {
	}

	/** What the app sees. The amount is in Nu., with two decimals; a missing category is "". */
	record PublicTransaction(String id, String type, String title, BigDecimal amount, String category, String date,
			String budgetId, String accountId, Instant createdAt) {
		static PublicTransaction of(Transaction t) {
			return new PublicTransaction(t.id(), t.type(), t.title(), Amounts.nu(t.amountMinor()),
					t.category() == null ? "" : t.category(), t.date(), t.budgetId(), t.accountId(), t.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	TransactionController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Transaction.class)
					.createIndex(new Index("userId", Direction.ASC).on("date", Direction.DESC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create transaction indexes: {}", e.getMessage());
			}
		});
	}

	/** The whole list, newest day first: the app totals and filters it, so a page of it would show wrong figures. */
	@GetMapping("/api/transactions")
	Map<String, List<PublicTransaction>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject()))
			.with(Sort.by(Direction.DESC, "date", "createdAt", "_id"));
		return Map.of("transactions", mongo.find(mine, Transaction.class).stream().map(PublicTransaction::of).toList());
	}

	@PostMapping("/api/transactions")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicTransaction> create(@RequestBody TransactionRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		String type = checkedType(body.type());
		String title = checkedTitle(body.title());
		long amountMinor = Amounts.total(body.amount());
		String category = checkedCategory(body.category());
		if ("income".equals(type) && category == null) {
			throw invalid("invalid_category", "Pick a category for the income");
		}
		String date = checkedDate(body.date());
		String budgetId = blankToNull(body.budgetId());
		String accountId = blankToNull(body.accountId());

		// A token for a deleted user must not leave records behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		checkOwnsBudget(budgetId, userId);
		checkOwnsAccount(accountId, userId);
		long owned = mongo.count(new Query(Criteria.where("userId").is(userId)), Transaction.class);
		if (owned >= MAX_TRANSACTIONS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_transactions",
					"You can keep up to " + MAX_TRANSACTIONS + " transactions");
		}

		Transaction saved = mongo.insert(new Transaction(null, userId, type, title, amountMinor, category, date,
				budgetId, accountId, Instant.now().truncatedTo(ChronoUnit.MILLIS), true));
		return Map.of("transaction", PublicTransaction.of(saved));
	}

	@PatchMapping("/api/transactions/{id}")
	Map<String, PublicTransaction> update(@PathVariable String id, @RequestBody TransactionRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		Criteria match = owned(id, jwt);
		Update changes = new Update();

		String type = body.type() == null ? null : checkedType(body.type());
		if (type != null) {
			changes.set("type", type);
		}
		if (body.title() != null) {
			changes.set("title", checkedTitle(body.title()));
		}
		if (body.amount() != null) {
			changes.set("amountMinor", Amounts.total(body.amount()));
		}
		if (body.date() != null) {
			changes.set("date", checkedDate(body.date()));
		}
		if (body.category() != null) {
			String category = checkedCategory(body.category());
			if (category == null) {
				// Only an expense may go without one. An income that is not changing type must keep its own.
				if ("income".equals(type)) {
					throw invalid("invalid_category", "Pick a category for the income");
				}
				if (type == null) {
					match.and("type").is("expense");
				}
				changes.unset("category");
			}
			else {
				changes.set("category", category);
			}
		}
		else if ("income".equals(type)) {
			// Becoming an income needs a category: one sent now, or one already stored.
			match.and("category").exists(true).ne(null);
		}
		if (body.budgetId() != null) {
			String budgetId = blankToNull(body.budgetId());
			checkOwnsBudget(budgetId, userId);
			if (budgetId == null) {
				changes.unset("budgetId");
			}
			else {
				changes.set("budgetId", budgetId);
			}
		}
		if (body.accountId() != null) {
			String accountId = blankToNull(body.accountId());
			checkOwnsAccount(accountId, userId);
			if (accountId == null) {
				changes.unset("accountId");
			}
			else {
				changes.set("accountId", accountId);
			}
		}
		if (changes.getUpdateObject().isEmpty()) {
			throw invalid("nothing_to_change",
					"Send a type, title, amount, category, date, budgetId or accountId to change");
		}

		Transaction updated = mongo.findAndModify(new Query(match), changes,
				FindAndModifyOptions.options().returnNew(true), Transaction.class);
		if (updated == null) {
			// Either there is no such record, or an income would have been left without a category.
			throw mongo.exists(new Query(owned(id, jwt)), Transaction.class)
					? invalid("invalid_category", "Pick a category for the income") : notFound();
		}
		return Map.of("transaction", PublicTransaction.of(updated));
	}

	@DeleteMapping("/api/transactions/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		if (mongo.remove(new Query(owned(id, jwt)), Transaction.class).getDeletedCount() == 0) {
			throw notFound();
		}
	}

	private static Criteria owned(String id, Jwt jwt) {
		return Criteria.where("_id").is(id).and("userId").is(jwt.getSubject());
	}

	/** Someone else's budget is refused as if it did not exist. */
	private void checkOwnsBudget(String budgetId, String userId) {
		if (budgetId != null && !mongo.exists(new Query(Criteria.where("_id").is(budgetId).and("userId").is(userId)),
				Budget.class)) {
			throw invalid("budget_not_found", "That budget no longer exists");
		}
	}

	private void checkOwnsAccount(String accountId, String userId) {
		if (accountId != null && !mongo.exists(new Query(Criteria.where("_id").is(accountId).and("userId").is(userId)),
				BankAccount.class)) {
			throw invalid("account_not_found", "That account no longer exists");
		}
	}

	private static String checkedType(String type) {
		if (!"income".equals(type) && !"expense".equals(type)) {
			throw invalid("invalid_type", "Say whether it is income or an expense");
		}
		return type;
	}

	private static String checkedTitle(String title) {
		String trimmed = title == null ? "" : title.trim();
		if (trimmed.isEmpty() || trimmed.length() > MAX_TITLE) {
			throw invalid("invalid_title", "Enter a title of up to " + MAX_TITLE + " characters");
		}
		return trimmed;
	}

	/** Null when there is none. */
	private static String checkedCategory(String category) {
		String trimmed = category == null ? "" : category.trim();
		if (trimmed.length() > MAX_CATEGORY) {
			throw invalid("invalid_category", "Keep the category to " + MAX_CATEGORY + " characters");
		}
		return trimmed.isEmpty() ? null : trimmed;
	}

	private static String checkedDate(String date) {
		if (date != null && DAY.matcher(date).matches()) {
			try {
				return LocalDate.parse(date).toString();
			}
			catch (DateTimeParseException e) {
				// Such as 30 February: refused below.
			}
		}
		throw invalid("invalid_date", "Pick a valid date");
	}

	private static String blankToNull(String value) {
		return value == null || value.isBlank() ? null : value.trim();
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

	private static ApiException notFound() {
		return new ApiException(HttpStatus.NOT_FOUND, "transaction_not_found", "That transaction no longer exists");
	}

}
