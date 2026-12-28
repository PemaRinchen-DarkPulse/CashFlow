const jwt = require('jsonwebtoken');
const { invalid } = require('../errors');

/**
 * Three kinds of token share one key, told apart by the "kind" claim: a session, and the short passes
 * that only finish a sign-up or a password reset. Same shape as the Spring Boot server's, so sessions
 * opened there stay open here.
 */
function createTokens(secret) {
  const key = Buffer.from(secret, 'utf8');

  function issue(claims, seconds) {
    const iat = Math.floor(Date.now() / 1000);
    const exp = iat + seconds;
    return { token: jwt.sign({ ...claims, iat, exp }, key, { algorithm: 'HS256' }), expiresAt: new Date(exp * 1000) };
  }

  /** The claims of a token of this kind, or null. */
  function read(token, kind) {
    try {
      const claims = jwt.verify(token, key, { algorithms: ['HS256'], clockTolerance: 60 });
      return claims.kind === kind && typeof claims.sub === 'string' ? claims : null;
    } catch {
      return null;
    }
  }

  const invalidReset = () => invalid('invalid_reset_token', 'Verify your email again');

  return {
    session: (userId) => issue({ sub: userId, kind: 'session' }, 24 * 60 * 60),
    readSession: (token) => read(token, 'session')?.sub ?? null,

    signUpPass: (email, name) => issue({ sub: email, kind: 'sign_up', name }, 600).token,
    readSignUpPass(token) {
      const claims = read(token, 'sign_up');
      if (!claims) throw invalid('invalid_otp_token', 'Verify your email again');
      return { email: claims.sub, name: claims.name };
    },

    resetPass: (userId) => issue({ sub: userId, kind: 'password_reset' }, 600).token,
    readResetPass(token) {
      const claims = read(token, 'password_reset');
      if (!claims) throw invalidReset();
      return { userId: claims.sub, issuedAt: new Date(claims.iat * 1000) };
    },
    invalidReset,
  };
}

module.exports = { createTokens };
