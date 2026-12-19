package com.cashflow.server.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import com.cashflow.server.ApiException;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * A number of attempts per action and address each 15 minutes. Held in memory:
 * resets on restart and is not shared between instances. Behind a reverse proxy,
 * set server.forward-headers-strategy so callers are not all seen as the proxy.
 */
@Component
class RateLimiter {

	private static final Duration WINDOW = Duration.ofMinutes(15);

	private record Attempts(int count, Instant resetsAt) {
	}

	private final Map<String, Attempts> byCaller = new ConcurrentHashMap<>();

	/** Forgets the attempts so far, such as once the right credential was given. */
	void clear(String action, String address) {
		byCaller.remove(action + " " + address);
	}

	void check(String action, String address, int max) {
		Instant now = Instant.now();
		byCaller.values().removeIf(attempts -> attempts.resetsAt().isBefore(now));
		Attempts attempts = byCaller.merge(action + " " + address, new Attempts(1, now.plus(WINDOW)),
				(current, first) -> new Attempts(current.count() + 1, current.resetsAt()));
		if (attempts.count() > max) {
			throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "rate_limited",
					"Too many attempts — try again later");
		}
	}

}
