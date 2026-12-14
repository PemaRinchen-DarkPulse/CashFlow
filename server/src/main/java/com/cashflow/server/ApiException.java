package com.cashflow.server;

import org.springframework.http.HttpStatus;

/** An error the client is meant to see: answered as {@code {"error": code, "message": text}}. */
public class ApiException extends RuntimeException {

	private final HttpStatus status;
	private final String code;

	public ApiException(HttpStatus status, String code, String message) {
		super(message);
		this.status = status;
		this.code = code;
	}

	public HttpStatus status() {
		return status;
	}

	public String code() {
		return code;
	}

}
