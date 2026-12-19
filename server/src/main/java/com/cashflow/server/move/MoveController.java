package com.cashflow.server.move;

import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import com.cashflow.server.Amounts;
import com.cashflow.server.ApiException;
import com.cashflow.server.account.BankAccount;
import com.cashflow.server.budget.Budget;
import com.cashflow.server.goal.Goal;
import com.cashflow.server.transaction.Transaction;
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
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * The signed-in user's moves of leftover budget money. Every query is scoped to the
 * token's user, so another user's record is indistinguishable from one that does not
 * exist.
 */
@RestController
class MoveController implements ApplicationRunner {

	static final int MAX_MOVES = 5_000;

	/**
	 * The months are the app's own, so the server's time zone cannot shift them. Send
	 * {@code toBudgetId} or {@code toGoalId}, and both accounts or neither.
	 */
	record MoveRequest(String fromBudgetId, String fromMonth, String toBudgetId, String toGoalId, String toMonth,
			BigDecimal amount, String fromAccountId, String toAccountId) {
	}

	/** What the app sees. The amount is in Nu., with two decimals. */
	record PublicMove(String id, String fromBudgetId, String fromMonth, String toBudgetId, String toGoalId,
			String toMonth, BigDecimal amount, String fromAccountId, String toAccountId, Instant createdAt) {
		static PublicMove of(Move m) {
			return new PublicMove(m.id(), m.fromBudgetId(), m.fromMonth(), m.toBudgetId(), m.toGoalId(), m.toMonth(),
					Amounts.nu(m.amountMinor()), m.fromAccountId(), m.toAccountId(), m.createdAt());
		}
	}

	private final MongoTemplate mongo;
	private final UserRepository users;

	MoveController(MongoTemplate mongo, UserRepository users) {
		this.mongo = mongo;
		this.users = users;
	}

	/** Spring creates no indexes itself. In the background, so a slow database does not hold up boot. */
	@Override
	public void run(ApplicationArguments args) {
		Thread.startVirtualThread(() -> {
			try {
				mongo.indexOps(Move.class).createIndex(new Index("userId", Direction.ASC).on("createdAt", Direction.ASC));
			}
			catch (RuntimeException e) {
				LoggerFactory.getLogger(getClass()).warn("Could not create move indexes: {}", e.getMessage());
			}
		});
	}

	/** Oldest first. The whole list: the app totals it, so a page of it would show a wrong figure. */
	@GetMapping("/api/moves")
	Map<String, List<PublicMove>> list(@AuthenticationPrincipal Jwt jwt) {
		Query mine = new Query(Criteria.where("userId").is(jwt.getSubject())).with(Sort.by("createdAt", "_id"));
		return Map.of("moves", mongo.find(mine, Move.class).stream().map(PublicMove::of).toList());
	}

	@PostMapping("/api/moves")
	@ResponseStatus(HttpStatus.CREATED)
	Map<String, PublicMove> create(@RequestBody MoveRequest body, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		long amountMinor = Amounts.total(body.amount());
		YearMonth toMonth = checkedMonth(body.toMonth());
		YearMonth fromMonth = checkedMonth(body.fromMonth());
		checkRecent(fromMonth, toMonth);
		String toBudgetId = blankToNull(body.toBudgetId());
		String toGoalId = blankToNull(body.toGoalId());
		if ((toBudgetId == null) == (toGoalId == null)) {
			throw invalid("invalid_destination", "Pick a budget or a goal to move it to");
		}
		String fromAccountId = blankToNull(body.fromAccountId());
		String toAccountId = blankToNull(body.toAccountId());
		// With only one of them, money would appear in or vanish from an account.
		if ((fromAccountId == null) != (toAccountId == null)
				|| (fromAccountId != null && fromAccountId.equals(toAccountId))) {
			throw invalid("invalid_accounts", "Pick two different accounts, or neither");
		}

		// A token for a deleted user must not leave records behind.
		users.findById(userId)
			.orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue"));
		Budget from = budget(body.fromBudgetId(), userId);
		if (toBudgetId != null) {
			if (toBudgetId.equals(from.id())) {
				throw invalid("invalid_destination", "Pick a different budget");
			}
			budget(toBudgetId, userId);
		}
		for (String accountId : new String[] { fromAccountId, toAccountId }) {
			if (accountId != null && !mongo.exists(new Query(owned(accountId, userId)), BankAccount.class)) {
				throw invalid("account_not_found", "That account no longer exists");
			}
		}
		if (mongo.count(new Query(Criteria.where("userId").is(userId)), Move.class) >= MAX_MOVES) {
			throw new ApiException(HttpStatus.CONFLICT, "too_many_moves", "You can keep up to " + MAX_MOVES + " moves");
		}
		if (amountMinor > leftMinor(from, fromMonth.toString(), userId)) {
			throw new ApiException(HttpStatus.CONFLICT, "not_enough_left", "That is more than the budget has left");
		}
		// The goal keeps its own running total, which its payments send back whole, so it is changed here.
		if (toGoalId != null) {
			addToGoal(toGoalId, amountMinor, userId);
		}

		Move saved = mongo.insert(new Move(null, userId, from.id(), fromMonth.toString(), toBudgetId, toGoalId,
				toMonth.toString(), amountMinor, fromAccountId, toAccountId,
				Instant.now().truncatedTo(ChronoUnit.MILLIS)));
		return Map.of("move", PublicMove.of(saved));
	}

	/** Undoes a move: the budgets and accounts are worked out from the records, and a goal is taken back down. */
	@DeleteMapping("/api/moves/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id, @AuthenticationPrincipal Jwt jwt) {
		String userId = jwt.getSubject();
		Move removed = mongo.findAndRemove(new Query(owned(id, userId)), Move.class);
		if (removed == null) {
			throw new ApiException(HttpStatus.NOT_FOUND, "move_not_found", "That move no longer exists");
		}
		if (removed.toGoalId() != null) {
			// The goal may be gone, which is fine. Never taken below zero.
			Criteria goal = owned(removed.toGoalId(), userId).and("paidMinor").gte(removed.amountMinor());
			mongo.updateFirst(new Query(goal), new Update().inc("paidMinor", -removed.amountMinor()), Goal.class);
		}
	}

	/** The limit, plus what was moved in that month, less what was moved out of it or spent. */
	private long leftMinor(Budget budget, String month, String userId) {
		long left = budget.limitMinor();
		Query movedIn = new Query(Criteria.where("userId").is(userId).and("toBudgetId").is(budget.id())
			.and("toMonth").is(month));
		for (Move m : mongo.find(movedIn, Move.class)) {
			left += m.amountMinor();
		}
		Query movedOut = new Query(Criteria.where("userId").is(userId).and("fromBudgetId").is(budget.id())
			.and("fromMonth").is(month));
		for (Move m : mongo.find(movedOut, Move.class)) {
			left -= m.amountMinor();
		}
		Query spent = new Query(Criteria.where("userId").is(userId).and("budgetId").is(budget.id())
			.and("type").is("expense").and("date").gte(month + "-01").lte(month + "-31"));
		for (Transaction t : mongo.find(spent, Transaction.class)) {
			left -= t.amountMinor();
		}
		return left;
	}

	private void addToGoal(String goalId, long amountMinor, String userId) {
		Goal goal = mongo.findOne(new Query(owned(goalId, userId)), Goal.class);
		if (goal == null) {
			throw invalid("goal_not_found", "That goal no longer exists");
		}
		if (goal.paidMinor() + amountMinor > goal.totalMinor()) {
			throw Amounts.exceeded();
		}
		// Only if the total saved is still what was just read, so the goal cannot be overfilled.
		Criteria unchanged = owned(goalId, userId).and("paidMinor").is(goal.paidMinor());
		if (mongo.findAndModify(new Query(unchanged), new Update().inc("paidMinor", amountMinor),
				FindAndModifyOptions.options().returnNew(true), Goal.class) == null) {
			throw new ApiException(HttpStatus.CONFLICT, "goal_changed", "That goal just changed. Try again");
		}
	}

	private Budget budget(String id, String userId) {
		Budget budget = id == null ? null : mongo.findOne(new Query(owned(id, userId)), Budget.class);
		if (budget == null) {
			throw invalid("budget_not_found", "That budget no longer exists");
		}
		return budget;
	}

	private static Criteria owned(String id, String userId) {
		return Criteria.where("_id").is(id).and("userId").is(userId);
	}

	private static YearMonth checkedMonth(String month) {
		try {
			return YearMonth.parse(month == null ? "" : month);
		}
		catch (DateTimeException e) {
			throw invalid("invalid_month", "Pick a month");
		}
	}

	/** Moved in the current month, out of that month or the one before. A day either side allows for time zones. */
	private static void checkRecent(YearMonth from, YearMonth to) {
		LocalDate today = LocalDate.now();
		boolean current = !to.isBefore(YearMonth.from(today.minusDays(1)))
				&& !to.isAfter(YearMonth.from(today.plusDays(1)));
		if (!current || (!from.equals(to) && !from.equals(to.minusMonths(1)))) {
			throw invalid("invalid_month", "Only this month's or last month's leftover can be moved");
		}
	}

	private static String blankToNull(String value) {
		return value == null || value.isBlank() ? null : value.trim();
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

}
