package com.cashflow.server.account;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * One bank account a user keeps track of, in the "bank_accounts" collection. The
 * older "accounts" collection (from the Node server) has another shape and is left alone.
 * <p>
 * The balance is whole minor units (1 Nu. = 100), so sums and comparisons never
 * suffer from floating point.
 */
@Document("bank_accounts")
public record BankAccount(@Id String id, String userId, String name, String purpose, long balanceMinor,
		Instant createdAt) {
}
