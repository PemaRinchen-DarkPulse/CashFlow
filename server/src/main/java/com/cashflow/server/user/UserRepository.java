package com.cashflow.server.user;

import java.util.Optional;

import org.springframework.data.repository.Repository;

/** Read-only on purpose: see the warning on {@link User}. */
public interface UserRepository extends Repository<User, String> {

	Optional<User> findByEmail(String email);

	Optional<User> findById(String id);
}
