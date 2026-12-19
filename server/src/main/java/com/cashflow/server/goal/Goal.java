package com.cashflow.server.goal;

import java.time.Instant;

import com.cashflow.server.user.StoredImage;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * Something a user is saving towards, in the "savings_goals" collection. The Node
 * server's older "goals" collection has another shape and is left alone.
 * <p>
 * Amounts are whole minor units (1 Nu. = 100). {@code due} is a calendar day as
 * "YYYY-MM-DD", or null: kept as text, so no time zone can move it to another day.
 */
@Document("savings_goals")
public record Goal(@Id String id, String userId, String name, long totalMinor, long paidMinor, String due,
		StoredImage photo, Instant createdAt) {
}
