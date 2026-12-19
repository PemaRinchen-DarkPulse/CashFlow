package com.cashflow.server.storage;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import com.cashflow.server.ApiException;
import com.cashflow.server.user.StoredImage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Profile and goal pictures in a private Filebase bucket. Without the FILEBASE_* settings
 * the server still runs: uploads are refused and no picture links are given out.
 */
@Component
public class PhotoStorage {

	/** The longest a SigV4 signed link may live. */
	private static final Duration LINK_LIFETIME = Duration.ofDays(7);

	private static final Logger log = LoggerFactory.getLogger(PhotoStorage.class);

	private final String endpoint;
	private final String bucket;
	private final S3Client s3;
	private final S3Presigner presigner;

	public PhotoStorage(@Value("${FILEBASE_ACCESS_KEY:}") String accessKey,
			@Value("${FILEBASE_SECRET_KEY:}") String secretKey, @Value("${FILEBASE_BUCKET:}") String bucket,
			@Value("${FILEBASE_ENDPOINT:}") String endpoint, @Value("${FILEBASE_REGION:}") String region) {
		this.endpoint = endpoint.isBlank() ? "https://s3.filebase.com" : endpoint.strip().replaceAll("/+$", "");
		this.bucket = bucket.strip();
		if (accessKey.isBlank() || secretKey.isBlank() || bucket.isBlank()) {
			this.s3 = null;
			this.presigner = null;
			return;
		}
		var credentials = StaticCredentialsProvider
			.create(AwsBasicCredentials.create(accessKey.strip(), secretKey.strip()));
		var signingRegion = Region.of(region.isBlank() ? "us-east-1" : region.strip());
		// Filebase addresses buckets as a path, not as a subdomain.
		var pathStyle = S3Configuration.builder().pathStyleAccessEnabled(true).build();
		this.s3 = S3Client.builder()
			.endpointOverride(URI.create(this.endpoint))
			.region(signingRegion)
			.credentialsProvider(credentials)
			.serviceConfiguration(pathStyle)
			// The SDK's extra checksums are an AWS feature that other S3 services may reject.
			.requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
			.responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
			.build();
		this.presigner = S3Presigner.builder()
			.endpointOverride(URI.create(this.endpoint))
			.region(signingRegion)
			.credentialsProvider(credentials)
			.serviceConfiguration(pathStyle)
			.build();
	}

	/** {@code kind} is "avatar", "cover" or "goal". Each upload gets a new key, so phones never show a stale copy. */
	public StoredImage upload(String userId, String kind, byte[] jpeg) {
		if (s3 == null) {
			throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "storage_unconfigured",
					"Photo storage is not set up on the server");
		}
		String key = "profile/" + userId + "/" + kind + "/" + UUID.randomUUID() + ".jpg";
		try {
			s3.putObject(request -> request.bucket(bucket).key(key).contentType("image/jpeg"),
					RequestBody.fromBytes(jpeg));
		}
		catch (SdkException e) {
			log.error("Filebase upload failed: {}", e.getMessage());
			throw new ApiException(HttpStatus.BAD_GATEWAY, "storage_unavailable", "Could not store the photo");
		}
		return new StoredImage(key, endpoint + "/" + bucket + "/" + key, "", (long) jpeg.length, "image/jpeg",
				Instant.now().truncatedTo(ChronoUnit.MILLIS));
	}

	/** A link the app can load, or null when there is no picture. Signing needs no network call. */
	public String signedUrl(StoredImage image) {
		if (presigner == null || image == null || image.key() == null) {
			return null;
		}
		return presigner
			.presignGetObject(sign -> sign.signatureDuration(LINK_LIFETIME)
				.getObjectRequest(request -> request.bucket(bucket).key(image.key())))
			.url()
			.toString();
	}

	/** Never throws: a picture left behind must not fail the request that replaced it. */
	public void delete(StoredImage image) {
		if (s3 == null || image == null || image.key() == null) {
			return;
		}
		try {
			s3.deleteObject(request -> request.bucket(bucket).key(image.key()));
		}
		catch (SdkException e) {
			log.warn("Filebase delete failed for {}: {}", image.key(), e.getMessage());
		}
	}

}
