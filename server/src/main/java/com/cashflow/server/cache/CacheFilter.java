package com.cashflow.server.cache;

import java.io.IOException;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;

/**
 * Sits behind the token check, so only a signed-in user is ever served from the cache, and only their own
 * answers. A read is answered from it or stored in it; any other request clears what is held for that user
 * before it starts and again when it ends, whether it succeeded or not. Sign-in and account routes under
 * {@code /api/auth} are never kept: {@code /me} is how the app learns a session has ended.
 */
public class CacheFilter extends OncePerRequestFilter {

	private final ResponseCache cache;

	public CacheFilter(ResponseCache cache) {
		this.cache = cache;
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		String path = request.getRequestURI();
		if (!cache.enabled() || !path.startsWith("/api/") || path.startsWith("/api/auth/")
				|| !(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken token)
				|| token.getToken().getSubject() == null) {
			chain.doFilter(request, response);
			return;
		}
		String userId = token.getToken().getSubject();

		if (!HttpMethod.GET.matches(request.getMethod())) {
			if (HttpMethod.OPTIONS.matches(request.getMethod()) || HttpMethod.HEAD.matches(request.getMethod())) {
				chain.doFilter(request, response);
				return;
			}
			cache.changed(userId);
			try {
				chain.doFilter(request, response);
			}
			finally {
				cache.changed(userId);
			}
			return;
		}

		String key = request.getQueryString() == null ? path : path + '?' + request.getQueryString();
		long generation = cache.generation(userId);
		ResponseCache.Entry held = cache.get(userId, generation, key);
		if (held != null) {
			response.setStatus(HttpServletResponse.SC_OK);
			response.setContentType(held.contentType());
			response.setContentLength(held.body().length);
			response.setHeader("X-Cache", "HIT");
			response.getOutputStream().write(held.body());
			return;
		}

		ContentCachingResponseWrapper capture = new ContentCachingResponseWrapper(response);
		try {
			chain.doFilter(request, capture);
			String type = capture.getContentType();
			if (capture.getStatus() == HttpServletResponse.SC_OK && type != null
					&& MediaType.parseMediaType(type).isCompatibleWith(MediaType.APPLICATION_JSON)) {
				cache.put(userId, generation, key, capture.getContentAsByteArray(), type);
			}
		}
		finally {
			capture.copyBodyToResponse();
		}
	}

}
