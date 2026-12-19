package com.cashflow.server.transaction;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * One income or expense the user logged, in the "ledger_transactions" collection. A
 * Node server may have left a "transactions" collection of another shape; it is left
 * alone.
 * <p>
 * {@code type} is "income" or "expense". {@code amountMinor} is whole minor units
 * (1 Nu. = 100) and always above zero: the type says which way the money went.
 * {@code date} is the day it happened, as "yyyy-MM-dd", so no time zone can move it
 * to another day. An expense is filed under its {@code budgetId}, so its
 * {@code category} may be null; an income has one. {@code budgetId} and
 * {@code accountId} are optional and always belong to the same user.
 * <p>
 * {@code counted} says the record moves its account's balance. It is null on records
 * saved before balances did that: the balance typed in then already allowed for them.
 */
@Document("ledger_transactions")
public record Transaction(@Id String id, String userId, String type, String title, long amountMinor, String category,
		String date, String budgetId, String accountId, Instant createdAt, Boolean counted) {
}
