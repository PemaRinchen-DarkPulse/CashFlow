package com.cashflow.server.debt;

import java.time.Instant;
import java.util.Map;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Money between the user and somebody else, in the "debt_records" collection. The
 * Node server's older "debts" collection has another shape and is left alone.
 * <p>
 * {@code direction} is "owe" when the user has to pay it back, and "owed" when it is
 * owed to them. Amounts are whole minor units (1 Nu. = 100); {@code paid} is what
 * has been repaid so far. {@code note} may be null.
 * <p>
 * {@code accountMoves} is what repayments took from (below zero) or put into each
 * bank account, by account id. It is null until a repayment names an account.
 */
@Document("debt_records")
public record Debt(@Id String id, String userId, String direction, String name, long totalMinor, long paidMinor,
		String note, Instant createdAt, Map<String, Long> accountMoves) {
}
