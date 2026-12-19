package com.cashflow.server.move;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Money left over in one budget, set aside for another budget or a goal, in the
 * "budget_moves" collection. It is neither income nor spending.
 * <p>
 * {@code fromMonth} is the month whose leftover it was and {@code toMonth} the month
 * it was moved in, which is when another budget gets it. Both are "yyyy-MM". Exactly
 * one of {@code toBudgetId} and {@code toGoalId} is set. The accounts are both set or
 * both null: they say the money also changed banks.
 */
@Document("budget_moves")
public record Move(@Id String id, String userId, String fromBudgetId, String fromMonth, String toBudgetId,
		String toGoalId, String toMonth, long amountMinor, String fromAccountId, String toAccountId,
		Instant createdAt) {
}
