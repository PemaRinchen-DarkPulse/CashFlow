package com.cashflow.server.transfer;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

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
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signed-in user's transfers between their own accounts. Every query is scoped to
 * the token's user, so another user's record is indistinguishable from one that does
 * not exist.
 */
@RestController
class TransferController implements ApplicationRunner {

	static final int MAX_TRANSFERS = 5_000;

	record TransferRequest(String fromAccountId, String toAccountId, BigDecimal amount, String budgetId) {
	}

	/** What the app sees. The amount is in Nu., with two decimals. */
	record PublicTransfer(String id, String fromAccountId, String toAccountId, BigDecimal amount, String budgetId,
			Instant createdAt) {
		static PublicTransfer of(Transfer t) {
			return new PublicTransfer(t.id(), t.fromAccountId(), t.toAccountId(), Amounts.nu(t.amountMinor()),
					t.budgetId(), t.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	TransferController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Transfer.class)
					.createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create transfer indexes: {}", e.getMessage());
			}
		});
	}

	/** Oldest first. */
	@GetMapping("/api/transfers")
	Map<String, List<PublicTransfer>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		return Map.of("transfers", mongo.find(mine, Transfer.class).stream().map(PublicTransfer::of).toList());
	}

	@PostMapping("/api/transfers")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicTransfer> create(@RequestBody TransferRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		long amountMinor = Amounts.total(body.amount());
		String from = blankToNull(body.fromAccountId());
		String to = blankToNull(body.toAccountId());
		if (from == null || to == null || from.equals(to)) {
			throw invalid("invalid_accounts", "Pick two different accounts");
		}
		String budgetId = blankToNull(body.budgetId());

		// A token for a deleted user must not leave records behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		for (String accountId : new String[] { from, to }) {
			if (!mongo.exists(new Query(owned(accountId, userId)), BankAccount.class)) {
				throw invalid("account_not_found", "That account no longer exists");
			}
		}
		if (budgetId != null && !mongo.exists(new Query(owned(budgetId, userId)), Budget.class)) {
			throw invalid("budget_not_found", "That budget no longer exists");
		}
		if (mongo.count(new Query(Criteria.where("userId").is(userId)), Transfer.class) >= MAX_TRANSFERS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_transfers",
					"You can keep up to " + MAX_TRANSFERS + " transfers");
		}

		Transfer saved = mongo.insert(new Transfer(null, userId, from, to, amountMinor, budgetId,
				Instant.now().truncatedTo(ChronoUnit.MILLIS)));
		return Map.of("transfer", PublicTransfer.of(saved));
	}

	/** Undoes a transfer: balances are worked out from the records, so removing it is enough. */
	@DeleteMapping("/api/transfers/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		if (mongo.remove(new Query(owned(id, jwt.getSubject())), Transfer.class).getDeletedCount() == 0) {
			throw new ApiException(HttpStatus.NOT_FOUND, "transfer_not_found", "That transfer no longer exists");
		}
	}

	private static Criteria owned(String id, String userId) {
		return Criteria.where("_id").is(id).and("userId").is(userId);
	}

	private static String blankToNull(String value) {
		return value == null || value.isBlank() ? null : value.trim();
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

}
