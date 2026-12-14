package com.cashflow.server.storage;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.List;

import com.cashflow.server.ApiException;
import com.cashflow.server.user.StoredImage;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

/** Against a stand-in on this machine, never the real bucket. */
class PhotoStorageTests {

	@Test
	void storesSignsAndDeletesByPath() throws Exception {
		List<String> requests = new ArrayList<>();
		HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/", exchange -> {
			requests.add(exchange.getRequestMethod() + " " + exchange.getRequestURI().getPath());
			exchange.getRequestBody().readAllBytes();
			exchange.sendResponseHeaders(exchange.getRequestMethod().equals("DELETE") ? 204 : 200, -1);
			exchange.close();
		});
		server.start();
		try {
			String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
			PhotoStorage storage = new PhotoStorage("key", "secret", "bucket", endpoint, "");

			StoredImage image = storage.upload("7", "cover", new byte[] { 1, 2, 3 });
			storage.delete(image);

			assertTrue(image.key().startsWith("profile/7/cover/"));
			assertEquals(List.of("PUT /bucket/" + image.key(), "DELETE /bucket/" + image.key()), requests);
			String link = storage.signedUrl(image);
			assertTrue(link.startsWith(endpoint + "/bucket/" + image.key() + "?"), link);
			assertTrue(link.contains("X-Amz-Signature="), link);
		}
		finally {
			server.stop(0);
		}
	}

	@Test
	void withoutSettingsUploadsAreRefusedAndThereAreNoLinks() {
		PhotoStorage storage = new PhotoStorage("", "", "", "", "");

		assertEquals("storage_unconfigured",
				assertThrows(ApiException.class, () -> storage.upload("7", "avatar", new byte[] { 1 })).code());
		assertNull(storage.signedUrl(new StoredImage("k", "u", "", 1L, "image/jpeg", null)));
	}

}
