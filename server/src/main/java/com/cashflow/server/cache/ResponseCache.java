package com.cashflow.server.cache;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Whole GET answers kept in memory per signed-in user, so reopening the app does not repeat the
 * database round trips. Every write goes through this one server, so a change by a user simply
 * forgets everything held for that user: a balance depends on transactions, debts, moves and
 * transfers, so nothing smaller is safe. Held for minutes, and only as much as fits the byte budget
 * (least recently used goes first). Empty after a restart, and not shared between servers: a second
 * instance would need this replaced by something both can see.
 */
@Component
public class ResponseCache {

	/** One kept answer. */
	public record Entry(byte[] body, String contentType, long expiresAt) {
	}

	private final long ttlMillis;
	private final long maxBytes;
	private final Map<String, Entry> entries = new LinkedHashMap<>(64, 0.75f, true);
	private long bytes;
	/** Counts the changes a user has made, so an answer read before a change cannot be stored after it. */
	private final ConcurrentHashMap<String, Long> generations = new ConcurrentHashMap<>();

	/** A time of 0 turns the cache off. */
	public ResponseCache(@Value("${cashflow.cache.ttl-seconds:300}") long ttlSeconds,
			@Value("${cashflow.cache.max-megabytes:24}") long maxMegabytes) {
		this.ttlMillis = ttlSeconds * 1000;
		this.maxBytes = maxMegabytes * 1024 * 1024;
	}

	public boolean enabled() {
		return ttlMillis > 0 && maxBytes > 0;
	}

	/** Taken before reading from the database, and handed back to {@link #put}. */
	public long generation(String userId) {
		return generations.getOrDefault(userId, 0L);
	}

	/** The user's data is about to change, or just did: nothing held for them is trusted any more. */
	public void changed(String userId) {
		generations.merge(userId, 1L, Long::sum);
		String prefix = userId + '\n';
		synchronized (entries) {
			for (Iterator<Map.Entry<String, Entry>> it = entries.entrySet().iterator(); it.hasNext();) {
				Map.Entry<String, Entry> held = it.next();
				if (held.getKey().startsWith(prefix)) {
					bytes -= weight(held.getKey(), held.getValue());
					it.remove();
				}
			}
		}
	}

	public Entry get(String userId, long generation, String path) {
		String key = key(userId, generation, path);
		synchronized (entries) {
			Entry held = entries.get(key);
			if (held != null && held.expiresAt() <= System.currentTimeMillis()) {
				entries.remove(key);
				bytes -= weight(key, held);
				return null;
			}
			return held;
		}
	}

	/** Kept only if the user has not changed anything since {@code generation} was taken. */
	public void put(String userId, long generation, String path, byte[] body, String contentType) {
		String key = key(userId, generation, path);
		Entry entry = new Entry(body, contentType, System.currentTimeMillis() + ttlMillis);
		long size = weight(key, entry);
		if (size > maxBytes) {
			return;
		}
		synchronized (entries) {
			// Checked inside the lock, so a change cannot slip between the check and the store.
			if (generation(userId) != generation) {
				return;
			}
			Entry replaced = entries.put(key, entry);
			if (replaced != null) {
				bytes -= weight(key, replaced);
			}
			bytes += size;
			for (Iterator<Map.Entry<String, Entry>> it = entries.entrySet().iterator(); bytes > maxBytes
					&& it.hasNext();) {
				Map.Entry<String, Entry> oldest = it.next();
				bytes -= weight(oldest.getKey(), oldest.getValue());
				it.remove();
			}
		}
	}

	private static String key(String userId, long generation, String path) {
		return userId + '\n' + generation + '\n' + path;
	}

	private static long weight(String key, Entry entry) {
		return entry.body().length + 2L * key.length();
	}

}
