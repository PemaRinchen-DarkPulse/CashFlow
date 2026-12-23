package com.cashflow.server.auth;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import com.cashflow.server.cache.CacheFilter;
import com.cashflow.server.cache.ResponseCache;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
class SecurityConfig {

	/** Everything is private unless listed here. */
	@Bean
	SecurityFilterChain securityFilterChain(HttpSecurity http, ResponseCache cache) throws Exception {
		AuthenticationEntryPoint unauthorized = SecurityConfig::unauthorized;

		return http
			// Right behind the token check, so it knows who is asking. Built here, not as a bean, so Spring
			// does not also register it a second time outside the security chain.
			.addFilterAfter(new CacheFilter(cache), BearerTokenAuthenticationFilter.class)
			// Bearer tokens, no cookies, so there is nothing for CSRF to ride on.
			.csrf(csrf -> csrf.disable())
			.cors(Customizer.withDefaults())
			.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
			.authorizeHttpRequests(requests -> requests
				.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
				.requestMatchers(HttpMethod.GET, "/").permitAll()
				.requestMatchers(HttpMethod.POST, "/api/auth/login", "/api/auth/register/start",
						"/api/auth/register/verify", "/api/auth/register/complete", "/api/auth/password/start",
						"/api/auth/password/verify", "/api/auth/password/complete")
				.permitAll()
				.anyRequest().authenticated())
			.oauth2ResourceServer(server -> server
				.jwt(jwt -> {
				})
				.authenticationEntryPoint(unauthorized))
			.exceptionHandling(errors -> errors.authenticationEntryPoint(unauthorized))
			.build();
	}

	private static void unauthorized(HttpServletRequest request, HttpServletResponse response,
			AuthenticationException e) throws IOException {
		boolean sentToken = request.getHeader("Authorization") != null;
		response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
		response.setContentType("application/json");
		response.getWriter()
			.write(sentToken ? "{\"error\":\"invalid_session\",\"message\":\"Session expired\"}"
					: "{\"error\":\"no_session\",\"message\":\"Sign in to continue\"}");
	}

	/** For the web build, which runs on another origin. Open to any: no cookies are involved. */
	@Bean
	CorsConfigurationSource corsConfigurationSource() {
		CorsConfiguration cors = new CorsConfiguration();
		cors.setAllowedOrigins(List.of("*"));
		cors.setAllowedMethods(List.of("GET", "POST", "PATCH", "DELETE"));
		cors.setAllowedHeaders(List.of("Authorization", "Content-Type"));
		UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
		source.registerCorsConfiguration("/**", cors);
		return source;
	}

	@Bean
	PasswordEncoder passwordEncoder() {
		// Cost 10 keeps a login fast on a small host. Hashes stored at cost 12 still verify, because the
		// cost is part of each hash; AuthController.login re-hashes them at this cost after a good login.
		return new BCryptPasswordEncoder(10);
	}

	@Bean
	SecretKey jwtKey(@Value("${JWT_SECRET}") String secret) {
		return new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
	}

	@Bean
	JwtEncoder jwtEncoder(SecretKey jwtKey) {
		return new NimbusJwtEncoder(new ImmutableSecret<>(jwtKey));
	}

	@Bean
	JwtDecoder jwtDecoder(SecretKey jwtKey) {
		return Tokens.decoder(jwtKey, Tokens.SESSION);
	}

}
