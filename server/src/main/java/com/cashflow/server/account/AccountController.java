package com.cashflow.server.account;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.cashflow.server.ApiException;
import com.cashflow.server.debt.Debt;
import com.cashflow.server.move.Move;
import com.cashflow.server.transaction.Transaction;
import com.cashflow.server.transfer.Transfer;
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
 * The signed-in user's bank accounts. Every query is scoped to the token's user, so
 * another user's account is indistinguishable from one that does not exist.
 */
@RestController
class AccountController implements ApplicationRunner {

	static final int MAX_ACCOUNTS = 20;
	static final int MAX_NAME = 40;
	static final int MAX_PURPOSE = 30;
	/** The largest balance the app's form can hold: 12 characters, two of them decimals. */
	static final BigDecimal MAX_BALANCE = new BigDecimal("999999999.99");

	/** Left out balance counts as 0. */
	record AccountRequest(String name, String purpose, BigDecimal balance) {
	}

	/** What the app sees. The balance is in Nu., with two decimals. */
	record PublicAccount(String id, String name, String purpose, BigDecimal balance, Instant createdAt) {
		static PublicAccount of(BankAccount account, long movedMinor) {
			return new PublicAccount(account.id(), account.name(), account.purpose(),
					BigDecimal.valueOf(account.balanceMinor() + movedMinor, 2), account.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	AccountController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(BankAccount.class)
					.createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create account indexes: {}", e.getMessage());
			}
		});
	}

	/** Oldest first, so a new account lands at the bottom. */
	@GetMapping("/api/accounts")
	Map<String, List<PublicAccount>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
			// The accounts and the four sets of records that move their money do not depend on each
			// other, so they are fetched together: one database round trip of waiting instead of five.
			CompletableFuture<List<BankAccount>> accounts = CompletableFuture
				.supplyAsync(() -> mongo.find(mine, BankAccount.class), pool);
			Map<String, Long> moved = movedMinor(jwt.getSubject(), pool);
			return Map.of("accounts",
					accounts.join()
						.stream()
						.map(account -> PublicAccount.of(account, moved.getOrDefault(account.id(), 0L)))
						.toList());
		}
	}

	/**
	 * What has gone into (or, below zero, out of) each account, by account id. Worked out
	 * from the records on every read rather than stored, so editing or deleting one needs
	 * no correction and the balance cannot drift from them.
	 */
	private Map<String, Long> movedMinor(String userId, Executor pool) {
		Query counted = new Query(Criteria.where("userId").is(userId).and("counted").is(true).and("accountId").ne(null));
		Query repaid = new Query(Criteria.where("userId").is(userId).and("accountMoves").ne(null));
		// Leftover budget money that was also taken to another bank.
		Query transferred = new Query(Criteria.where("userId").is(userId).and("fromAccountId").ne(null));
		Query mine = new Query(Criteria.where("userId").is(userId));
		// The four reads are independent, so they run together; the sums below are the same as before.
		CompletableFuture<List<Transaction>> transactions = CompletableFuture
			.supplyAsync(() -> mongo.find(counted, Transaction.class), pool);
		CompletableFuture<List<Debt>> debts = CompletableFuture.supplyAsync(() -> mongo.find(repaid, Debt.class), pool);
		CompletableFuture<List<Move>> moves = CompletableFuture
			.supplyAsync(() -> mongo.find(transferred, Move.class), pool);
		CompletableFuture<List<Transfer>> transfers = CompletableFuture
			.supplyAsync(() -> mongo.find(mine, Transfer.class), pool);

		Map<String, Long> moved = new HashMap<>();
		for (Transaction t : transactions.join()) {
			moved.merge(t.accountId(), "income".equals(t.type()) ? t.amountMinor() : -t.amountMinor(), Long::sum);
		}
		for (Debt debt : debts.join()) {
			debt.accountMoves().forEach((accountId, amount) -> moved.merge(accountId, amount, Long::sum));
		}
		for (Move move : moves.join()) {
			moved.merge(move.fromAccountId(), -move.amountMinor(), Long::sum);
			moved.merge(move.toAccountId(), move.amountMinor(), Long::sum);
		}
		for (Transfer transfer : transfers.join()) {
			moved.merge(transfer.fromAccountId(), -transfer.amountMinor(), Long::sum);
			moved.merge(transfer.toAccountId(), transfer.amountMinor(), Long::sum);
		}
		return moved;
	}

	@PostMapping("/api/accounts")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicAccount> create(@RequestBody AccountRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		String name = body.name() == null ? "" : body.name().trim();
		String purpose = body.purpose() == null ? "" : body.purpose().trim();
		if (name.isEmpty() || name.length() > MAX_NAME) {
			throw invalid("invalid_name", "Enter an account name of up to " + MAX_NAME + " characters");
		}
		if (purpose.isEmpty() || purpose.length() > MAX_PURPOSE) {
			throw invalid("invalid_purpose", "Say what this account is for, in up to " + MAX_PURPOSE + " characters");
		}
		long balanceMinor = toMinorUnits(body.balance());

		// A token for a deleted user must not leave accounts behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		long owned = mongo.count(new Query(Criteria.where("userId").is(userId)), BankAccount.class);
		if (owned >= MAX_ACCOUNTS) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_accounts",
					"You can keep up to " + MAX_ACCOUNTS + " accounts");
		}

		BankAccount saved = mongo.insert(new BankAccount(null, userId, name, purpose, balanceMinor,
				Instant.now().truncatedTo(ChronoUnit.MILLIS)));
		return Map.of("account", PublicAccount.of(saved, 0));
	}

	@DeleteMapping("/api/accounts/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("_id").is(id).and("userId").is(jwt.getSubject()));
		if (mongo.remove(mine, BankAccount.class).getDeletedCount() == 0) {
			throw new ApiException(HttpStatus.NOT_FOUND, "account_not_found", "That account no longer exists");
		}
	}

	/** Non-negative, at most two decimals, and within what the app can show. */
	static long toMinorUnits(BigDecimal balance) {
		if (balance == null) {
			return 0;
		}
		// Compared before any rescaling, so an absurd exponent such as 1E999999999 is refused cheaply.
		if (balance.signum() < 0 || balance.compareTo(MAX_BALANCE) > 0) {
			throw invalid("invalid_balance", "Enter a balance between 0 and 999,999,999.99");
		}
		try {
			return balance.setScale(2).unscaledValue().longValueExact();
		}
		catch (ArithmeticException e) {
			throw invalid("invalid_balance", "Use at most two decimal places");
		}
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

}
