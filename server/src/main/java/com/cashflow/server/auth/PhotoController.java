package com.cashflow.server.auth;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Map;

import com.cashflow.server.ApiException;
import com.cashflow.server.storage.PhotoStorage;
import com.cashflow.server.user.StoredImage;
import com.cashflow.server.user.User;
import com.cashflow.server.user.UserRepository;

import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** The signed-in user's own profile picture and cover. */
@RestController
class PhotoController {

	/** The app shrinks photos well below this before sending. */
	static final int MAX_BYTES = 2 * 1024 * 1024;

	/** A JPEG as base64. */
	record PhotoRequest(String image) {
	}

	private final UserRepository users;
	private final PhotoStorage photos;
	private final MongoTemplate mongo;

	PhotoController(UserRepository users, PhotoStorage photos, MongoTemplate mongo) {
		this.users = users;
		this.photos = photos;
		this.mongo = mongo;
	}

	@PostMapping("/api/me/photos/{kind:avatar|cover}")
	Map<String, AuthController.PublicUser> upload(@PathVariable String kind, @RequestBody PhotoRequest body,
			@AuthenticationPrincipal Jwt jwt) {
		byte[] jpeg = requireJpeg(body.image());
		String userId = users.findById(jwt.getSubject()).map(User::id).orElseThrow(PhotoController::noSession);

		StoredImage stored = photos.upload(userId, kind, jpeg);
		User before;
		try {
			// Sets this one field, and answers with the document as it was before.
			before = mongo.findAndModify(new Query(Criteria.where("_id").is(userId)),
					new Update().set(kind, stored).set("updatedAt", Instant.now().truncatedTo(ChronoUnit.MILLIS)),
					User.class);
		}
		catch (RuntimeException e) {
			photos.delete(stored);
			throw e;
		}
		if (before == null) {
			photos.delete(stored);
			throw noSession();
		}

		boolean avatar = kind.equals("avatar");
		// Only now that the database no longer points at it.
		photos.delete(avatar ? before.avatar() : before.cover());
		User after = new User(before.id(), before.name(), before.email(), before.passwordHash(), before.createdAt(),
				avatar ? stored : before.avatar(), avatar ? before.cover() : stored);
		return Map.of("user", AuthController.PublicUser.of(after, photos));
	}

	private static ApiException noSession() {
		return new ApiException(HttpStatus.UNAUTHORIZED, "no_session", "Sign in to continue");
	}

	private static byte[] requireJpeg(String image) {
		if (image == null || image.isEmpty()) {
			throw invalidImage();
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
			throw invalidImage();
		}
		if (bytes.length > MAX_BYTES) {
			throw tooLarge();
		}
		// The first bytes of every JPEG: what the file is, not what it claims to be.
		if (bytes.length < 3 || bytes[0] != (byte) 0xFF || bytes[1] != (byte) 0xD8 || bytes[2] != (byte) 0xFF) {
			throw invalidImage();
		}
		return bytes;
	}

	private static ApiException invalidImage() {
		return new ApiException(HttpStatus.BAD_REQUEST, "invalid_image", "That file is not a readable photo");
	}

	private static ApiException tooLarge() {
		return new ApiException(HttpStatus.BAD_REQUEST, "image_too_large", "Pick a smaller photo");
	}

}
