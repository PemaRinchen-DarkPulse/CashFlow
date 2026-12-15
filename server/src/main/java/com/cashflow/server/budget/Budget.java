package com.cashflow.server.budget;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * A monthly spending limit for one category the user names, in the "category_budgets"
 * collection. The Node server's older "budgets" collection has another shape and is
 * left alone.
 * <p>
 * The limit is whole minor units (1 Nu. = 100), so sums and comparisons never suffer
 * from floating point. What was spent is not stored: it comes from the ledger, and a
 * second copy here could only disagree with it.
 */
@Document("category_budgets")
public record Budget(@Id String id, String userId, String name, String icon, String color, long limitMinor,
		Instant createdAt) {
}
