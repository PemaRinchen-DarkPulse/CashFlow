const { ApiError } = require('../errors');

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const failed = () => new ApiError(502, 'email_send_failed', 'Could not send the email');

const MESSAGES = {
  register: {
    codeName: 'verification code',
    heading: 'Verify your email',
    intro: 'use this code to finish setting up your CashFlow account.',
    ignore: 'If you did not ask to create an account, you can ignore this email.',
  },
  reset: {
    codeName: 'password reset code',
    heading: 'Reset your password',
    intro: 'use this code to choose a new CashFlow password.',
    ignore: 'If you did not ask to reset your password, you can ignore this email. Your password is unchanged.',
  },
};

/** Brevo's transactional email endpoint, called directly. */
function createMailer(env) {
  const apiKey = (env.BREVO_API_KEY ?? '').trim();
  const from = (env.EMAIL_FROM ?? '').trim();
  const fromName = env.EMAIL_FROM_NAME || 'CashFlow';

  return {
    /** `purpose` is "register" or "reset". Never log `code`: it is the whole secret. */
    async sendCode(purpose, email, name, code, minutes) {
      const { codeName, heading, intro, ignore } = MESSAGES[purpose];
      const text = `Hi ${name},\n\nYour CashFlow ${codeName} is ${code}.\nIt expires in ${minutes} minutes.\n\n${ignore}`;
      const html = `
<div style="font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#F7F4FC;padding:32px;color:#14142B">
  <div style="max-width:440px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
    <h1 style="margin:0 0 8px;font-size:20px">${heading}</h1>
    <p style="font-size:14px;line-height:22px">Hi ${escapeHtml(name)}, ${intro}</p>
    <div style="font-size:34px;font-weight:700;letter-spacing:10px;color:#4C3BB5;text-align:center;padding:18px 0;background:#E9E4FA;border-radius:12px">${code}</div>
    <p style="font-size:12px;line-height:20px;color:#7A7A90">The code expires in ${minutes} minutes. ${ignore}</p>
  </div>
</div>
`;

      if (!apiKey || !from) {
        console.error('Email is not configured: set BREVO_API_KEY and EMAIL_FROM');
        throw failed();
      }
      try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sender: { email: from, name: fromName },
            to: [{ email, name }],
            subject: `${code} is your CashFlow ${codeName}`,
            htmlContent: html,
            textContent: text,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        // Brevo's reason (unverified sender, unknown IP, bad key) is only in the body.
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
      } catch (error) {
        console.error('Brevo rejected the message:', error.message);
        throw failed();
      }
    },
  };
}

module.exports = { createMailer };
