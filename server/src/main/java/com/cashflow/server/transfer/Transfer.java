package com.cashflow.server.transfer;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Money taken from one of the user's bank accounts to another, in the
 * "account_transfers" collection. It is neither income nor spending, so no budget
 * figure changes. {@code budgetId} is the budget the money belongs to, or null.
 */
@Document("account_transfers")
public record Transfer(@Id String id, String userId, String fromAccountId, String toAccountId, long amountMinor,
		String budgetId, Instant createdAt) {
}
