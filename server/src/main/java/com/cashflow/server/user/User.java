package com.cashflow.server.user;

import java.time.Instant;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * The fields login needs from the existing "users" collection. Documents there
 * hold more (preferences, photos), so never save() this record back: that would
 * drop everything not listed here.
 */
@Document("users")
public record User(@Id String id, String name, String email, String passwordHash, Instant createdAt,
		StoredImage avatar, StoredImage cover) {
}
