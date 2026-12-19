package com.cashflow.server.user;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.PersistenceCreator;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * The fields login needs from the existing "users" collection. Documents there
 * hold more (preferences, photos), so never save() this record back: that would
 * drop everything not listed here.
 * <p>
 * The app signs in with a 6 digit PIN, kept as {@code pinHash}. {@code passwordHash} is
 * what an older server wrote; it is only read and never changed, so that server keeps
 * working. An account with no {@code pinHash} yet has the default PIN, 000000.
 */
@Document("users")
public record User(@Id String id, String name, String email, String passwordHash, Instant createdAt,
		StoredImage avatar, StoredImage cover, String pinHash) {

	/** An account that has not set a PIN of its own yet. */
	@PersistenceCreator
	public User {
	}

	public User(String id, String name, String email, String passwordHash, Instant createdAt, StoredImage avatar,
			StoredImage cover) {
		this(id, name, email, passwordHash, createdAt, avatar, cover, null);
	}

	/** True until the person sets a PIN of their own, so 000000 still opens the account. */
	public boolean hasDefaultPin() {
		return pinHash == null;
	}

}
