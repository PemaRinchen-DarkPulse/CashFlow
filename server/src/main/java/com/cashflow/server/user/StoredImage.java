package com.cashflow.server.user;

import java.time.Instant;

/**
 * What the database keeps about a picture in Filebase, in the shape the earlier
 * backend wrote, so photos uploaded then still show. {@code url} is the unsigned
 * address; it only opens once signed.
 */
public record StoredImage(String key, String url, String cid, Long size, String contentType, Instant uploadedAt) {
}
