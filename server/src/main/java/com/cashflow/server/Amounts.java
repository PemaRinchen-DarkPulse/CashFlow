package com.cashflow.server;

import java.math.BigDecimal;

import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;

/**
 * The money rules goals and debts share: a total above zero, and a paid part that
 * never exceeds it. Stored as whole minor units (1 Nu. = 100), sent as Nu.
 */
public final class Amounts {

	/** The largest amount the app's form can hold: 12 characters, two of them decimals. */
	static final BigDecimal MAX = new BigDecimal("999999999.99");

	private Amounts() {
	}

	/** Above zero. */
	public static long total(BigDecimal amount) {
		if (amount == null || amount.signum() <= 0) {
			throw invalid("invalid_total", "Enter an amount above 0");
		}
		return minor(amount, "invalid_total");
	}

	/** Zero or more. */
	private static long paid(BigDecimal amount) {
		if (amount.signum() < 0) {
			throw invalid("invalid_paid", "The paid amount cannot be below 0");
		}
		return minor(amount, "invalid_paid");
	}

	public static BigDecimal nu(long minor) {
		return BigDecimal.valueOf(minor, 2);
	}

	/**
	 * Adds whichever amounts were sent to an update. When only one was sent, the query
	 * also requires the stored other one to agree with it, so the check and the write
	 * are one step and two requests cannot slip past each other.
	 */
	public static void change(BigDecimal total, BigDecimal paid, Update changes, Criteria match) {
		Long newTotal = total == null ? null : total(total);
		Long newPaid = paid == null ? null : paid(paid);
		if (newTotal != null) {
			changes.set("totalMinor", newTotal);
		}
		if (newPaid != null) {
			changes.set("paidMinor", newPaid);
		}

		if (newTotal != null && newPaid != null) {
			if (newPaid > newTotal) {
				throw exceeded();
			}
		}
		else if (newTotal != null) {
			match.and("paidMinor").lte(newTotal);
		}
		else if (newPaid != null) {
			match.and("totalMinor").gte(newPaid);
		}
	}

	public static ApiException exceeded() {
		return new ApiException(HttpStatus.CONFLICT, "paid_exceeds_total", "That is more than the total");
	}

	private static long minor(BigDecimal amount, String code) {
		// Compared before any rescaling, so an absurd exponent such as 1E999999999 is refused cheaply.
		if (amount.compareTo(MAX) > 0) {
			throw invalid(code, "Enter an amount up to 999,999,999.99");
		}
		try {
			return amount.setScale(2).unscaledValue().longValueExact();
		}
		catch (ArithmeticException e) {
			throw invalid(code, "Use at most two decimal places");
		}
	}

	private static ApiException invalid(String code, String message) {
		return new ApiException(HttpStatus.BAD_REQUEST, code, message);
	}

}
