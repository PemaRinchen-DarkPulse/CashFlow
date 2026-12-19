package com.cashflow.server.storage;

import java.util.Base64;

import com.cashflow.server.ApiException;

import org.springframework.http.HttpStatus;

/** Reads an uploaded photo: a JPEG as base64. */
public final class Jpeg {

	/** The app shrinks photos well below this before sending. */
	public static final int MAX_BYTES = 2 * 1024 * 1024;

	private Jpeg() {
	}

	public static byte[] decode(String image) {
		if (image == null || image.isEmpty()) {
			throw invalid();
		}
		// Base64 is four characters for three bytes: refuse the oversized before decoding it.
		if (image.length() > MAX_BYTES / 3 * 4 + 4) {
			throw tooLarge();
		}
		byte[] bytes;
		try {
			bytes = Base64.getMimeDecoder().decode(image);
		}
		catch (IllegalArgumentException e) {
			throw invalid();
		}
		if (bytes.length > MAX_BYTES) {
			throw tooLarge();
		}
		// The first bytes of every JPEG: what the file is, not what it claims to be.
		if (bytes.length < 3 || bytes[0] != (byte) 0xFF || bytes[1] != (byte) 0xD8 || bytes[2] != (byte) 0xFF) {
			throw invalid();
		}
		return bytes;
	}

	private static ApiException invalid() {
		return new ApiException(HttpStatus.BAD_REQUEST, "invalid_image", "That file is not a readable photo");
	}

	private static ApiException tooLarge() {
		return new ApiException(HttpStatus.BAD_REQUEST, "image_too_large", "Pick a smaller photo");
	}

}
