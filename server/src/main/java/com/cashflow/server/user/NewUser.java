package com.cashflow.server.user;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** A whole new "users" document, for sign-up's insert. Read accounts back as {@link User}. */
@Document("users")
public record NewUser(@Id String id, String name, String email, String passwordHash, Instant emailVerifiedAt,
		Instant createdAt, Instant updatedAt) {
}
