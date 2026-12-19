package com.cashflow.server.debt;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Money between the user and somebody else, in the "debt_records" collection. The
 * Node server's older "debts" collection has another shape and is left alone.
 * <p>
 * {@code direction} is "owe" when the user has to pay it back, and "owed" when it is
 * owed to them. Amounts are whole minor units (1 Nu. = 100); {@code paid} is what
 * has been repaid so far. {@code note} may be null.
 */
@Document("debt_records")
public record Debt(@Id String id, String userId, String direction, String name, long totalMinor, long paidMinor,
		String note, Instant createdAt) {
}
