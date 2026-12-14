package com.cashflow.server;

import java.util.Map;

import org.slf4j.LoggerFactory;

import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
class ApiExceptionHandler {

	@ExceptionHandler(ApiException.class)
	ResponseEntity<Map<String, String>> handle(ApiException e) {
		return ResponseEntity.status(e.status()).body(Map.of("error", e.code(), "message", e.getMessage()));
	}

	@ExceptionHandler(DataAccessResourceFailureException.class)
	ResponseEntity<Map<String, String>> handleDatabaseDown(DataAccessResourceFailureException e) {
		LoggerFactory.getLogger(getClass()).error("Database unreachable: {}", e.getMessage());
		return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
			.body(Map.of("error", "db_unavailable", "message", "Cannot reach the database, try again later"));
	}

	@ExceptionHandler(HttpMessageNotReadableException.class)
	ResponseEntity<Map<String, String>> handleUnreadableBody() {
		return ResponseEntity.status(HttpStatus.BAD_REQUEST)
			.body(Map.of("error", "invalid_body", "message", "Send a JSON body"));
	}

}
