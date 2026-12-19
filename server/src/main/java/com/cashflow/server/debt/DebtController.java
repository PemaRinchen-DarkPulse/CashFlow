package com.cashflow.server.debt;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import com.cashflow.server.Amounts;
import com.cashflow.server.ApiException;
import com.cashflow.server.account.BankAccount;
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
 * The signed-in user's debts, both ways. Every query is scoped to the token's user,
 * so another user's record is indistinguishable from one that does not exist.
 */
@RestController
class DebtController implements ApplicationRunner {

	static final int MAX_DEBTS = 200;
	static final int MAX_NAME = 40;
	static final int MAX_NOTE = 120;

	/**
	 * On create the direction, name and total are needed, and nothing is repaid yet.
	 * On update a left out field stays as it was, and an empty {@code note} clears it.
	 * {@code paid} is the new running total rather than an amount to add, so a request
	 * that arrives twice counts once. {@code accountId} names the bank account a repayment
	 * came out of or went into.
	 */
	record DebtRequest(String direction, String name, BigDecimal total, BigDecimal paid, String note,
			String accountId) {
	}

	/** What the app sees. Amounts are in Nu., with two decimals. */
	record PublicDebt(String id, String direction, String name, BigDecimal total, BigDecimal paid, String note,
			Instant createdAt) {
		static PublicDebt of(Debt debt) {
			return new PublicDebt(debt.id(), debt.direction(), debt.name(), Amounts.nu(debt.totalMinor()),
					Amounts.nu(debt.paidMinor()), debt.note(), debt.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	DebtController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Debt.class).createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create debt indexes: {}", e.getMessage());
			}
		});
	}

	/** The whole list: the app totals it, so a page of it would show a wrong figure. */
	@GetMapping("/api/debts")
	Map<String, List<PublicDebt>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		return Map.of("debts", mongo.find(mine, Debt.class).stream().map(PublicDebt::of).toList());
	}

	@PostMapping("/api/debts")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicDebt> create(@RequestBody DebtRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		String direction = checkedDirection(body.direction());
		String name = checkedName(body.name());
		long totalMinor = Amounts.total(body.total());
		String note = checkedNote(body.note());

		// A token for a deleted user must not leave records behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		long owned = mongo.count(new Query(Criteria.where("userId").is(userId)), Debt.class);
		if (owned >= MAX_DEBTS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_debts", "You can keep up to " + MAX_DEBTS + " debts");
		}

		Debt saved = mongo.insert(new Debt(null, userId, direction, name, totalMinor, 0, note,
				Instant.now().truncatedTo(ChronoUnit.MILLIS), null));
		return Map.of("debt", PublicDebt.of(saved));
	}

	@PatchMapping("/api/debts/{id}")
	Map<String, PublicDebt> update(@PathVariable String id, @RequestBody DebtRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		Update changes = new Update();
		if (body.direction() != null) {
			changes.set("direction", checkedDirection(body.direction()));
		}
		if (body.name() != null) {
			changes.set("name", checkedName(body.name()));
		}
		if (body.note() != null) {
			String note = checkedNote(body.note());
			if (note == null) {
				changes.unset("note");
			}
			else {
				changes.set("note", note);
			}
		}
		Criteria match = owned(id, jwt);
		Amounts.change(body.total(), body.paid(), changes, match);
		if (changes.getUpdateObject().isEmpty()) {
			throw invalid("nothing_to_change", "Send a direction, name, total, paid or note to change");
		}

		String accountId = body.accountId() == null ? "" : body.accountId().trim();
		Debt before = null;
		long paidMinor = 0;
		if (body.paid() != null && !accountId.isEmpty()) {
			if (!mongo.exists(new Query(account(accountId, jwt)), BankAccount.class)) {
				throw invalid("account_not_found", "That account no longer exists");
			}
			before = mongo.findOne(new Query(owned(id, jwt)), Debt.class);
			if (before == null) {
				throw notFound();
			}
			// Amounts.change has already refused anything that is not a whole number of minor units.
			paidMinor = body.paid().movePointRight(2).longValueExact();
			long repaid = paidMinor - before.paidMinor();
			String direction = body.direction() != null ? body.direction() : before.direction();
			changes.inc("accountMoves." + accountId, "owe".equals(direction) ? -repaid : repaid);
			// Only if nobody else has recorded a payment since it was read, so none is counted twice.
			match.and("paidMinor").is(before.paidMinor());
		}

		Debt updated = mongo.findAndModify(new Query(match), changes, FindAndModifyOptions.options().returnNew(true),
				Debt.class);
		if (updated == null) {
			if (before != null && paidMinor <= before.totalMinor() && mongo.exists(new Query(owned(id, jwt)), Debt.class)) {
				throw new ApiException(HttpStatus.CONFLICT, "debt_changed", "That record just changed. Try again");
			}
			// Either there is no such record, or the amounts would not have agreed.
			throw mongo.exists(new Query(owned(id, jwt)), Debt.class) ? Amounts.exceeded() : notFound();
		}
		return Map.of("debt", PublicDebt.of(updated));
	}

	@DeleteMapping("/api/debts/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		Debt removed = mongo.findAndRemove(new Query(owned(id, jwt)), Debt.class);
		if (removed == null) {
			throw notFound();
		}
		// The money still moved, so it goes into each account's own balance before it is forgotten.
		if (removed.accountMoves() != null) {
			removed.accountMoves()
				.forEach((accountId, moved) -> mongo.updateFirst(new Query(account(accountId, jwt)),
						new Update().inc("balanceMinor", moved), BankAccount.class));
		}
	}

	private static Criteria owned(String id, Jwt jwt) {
		return Criteria.where("_id").is(id).and("userId").is(jwt.getSubject());
	}

	private static Criteria account(String accountId, Jwt jwt) {
		return Criteria.where("_id").is(accountId).and("userId").is(jwt.getSubject());
	}

	private static String checkedDirection(String direction) {
		if (!"owe".equals(direction) && !"owed".equals(direction)) {
			throw invalid("invalid_direction", "Say who owes whom");
		}
		return direction;
	}

	private static String checkedName(String name) {
		String trimmed = name == null ? "" : name.trim();
		if (trimmed.isEmpty() || trimmed.length() > MAX_NAME) {
			throw invalid("invalid_name", "Enter a name of up to " + MAX_NAME + " characters");
		}
		return trimmed;
	}

	/** Null when there is no message. */
	private static String checkedNote(String note) {
		String trimmed = note == null ? "" : note.trim();
		if (trimmed.length() > MAX_NOTE) {
			throw invalid("invalid_note", "Keep the message to " + MAX_NOTE + " characters");
		}
		return trimmed.isEmpty() ? null : trimmed;
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

	private static ApiException notFound() {
		return new ApiException(HttpStatus.NOT_FOUND, "debt_not_found", "That record no longer exists");
	}

}
