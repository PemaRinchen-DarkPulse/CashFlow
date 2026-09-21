const config = require('../config/env');
const ApiError = require('../utils/ApiError');

const EU_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const US_ENDPOINT = 'https://api.us.brevo.com/v3/smtp/email';

let workingEndpoint = null;

function endpointsToTry() {
  const preferred = workingEndpoint || config.brevo.endpoint || EU_ENDPOINT;
  const next = preferred.includes('api.us.brevo.com') ? EU_ENDPOINT : US_ENDPOINT;
  return preferred === next ? [preferred] : [preferred, next];
}

function messageForBrevo(status, body) {
  const code = body?.code || '';
  const detail = String(body?.message || '').toLowerCase();
  if (status === 401 || code === 'unauthorized') {
    return 'Could not send the email';
  }
  if (detail.includes('sender') || code === 'invalid_parameter') {
    return 'The sending address is not verified in Brevo';
  }
  return 'Could not send the email';
}

/**
 * Brevo's transactional endpoint, called directly. Node 24 ships fetch, so the
 * SDK would only add a dependency to build the same request.
 *
 * EU and US accounts use different hosts. A 401 on one is tried on the other
 * before giving up — that is the usual cause of "Could not send the email"
 * with a key that looks valid.
 */
async function send({ to, name, subject, html, text, replyTo }) {
  const payload = {
    sender: { email: config.brevo.fromEmail, name: config.brevo.fromName },
    to: [{ email: to, name }],
    ...(replyTo ? { replyTo: { email: replyTo.email, name: replyTo.name } } : {}),
    subject,
    htmlContent: html,
    textContent: text,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let lastStatus = 0;
  let lastBody = {};

  try {
    for (const url of endpointsToTry()) {
      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'api-key': config.brevo.apiKey,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } catch (error) {
        console.error('Brevo request failed:', url, error.message);
        lastBody = { message: error.message };
        continue;
      }

      if (response.ok) {
        workingEndpoint = url;
        return;
      }

      const raw = await response.text();
      try {
        lastBody = raw ? JSON.parse(raw) : {};
      } catch {
        lastBody = { message: raw };
      }
      lastStatus = response.status;
      console.error('Brevo rejected the message:', url, response.status, raw);

      // Wrong data-centre for this key — try the other host.
      if (response.status === 401) continue;
      break;
    }
  } finally {
    clearTimeout(timer);
  }

  throw new ApiError(502, 'email_send_failed', messageForBrevo(lastStatus, lastBody));
}

function wrap(title, bodyHtml, bodyText) {
  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#05090b;padding:32px;color:#ffffff">
      <div style="max-width:440px;margin:0 auto;background:#101a1f;border-radius:16px;padding:32px">
        <h1 style="margin:0 0 8px;font-size:20px;color:#ffffff">${title}</h1>
        ${bodyHtml}
      </div>
    </div>
  `;
  return { html, text: bodyText };
}

function otpTemplate(name, code, minutes, purpose) {
  const resetting = purpose === 'password_reset';
  const title = resetting ? 'Reset your password' : 'Verify your email';
  const intro = resetting
    ? `Hi ${name}, use this code to choose a new CashFlow password.`
    : `Hi ${name}, use this code to finish setting up your CashFlow account.`;
  const ignore = resetting
    ? 'If you did not ask to reset your password, you can ignore this email.'
    : 'If you did not ask to create an account, you can ignore this email.';

  const { html, text } = wrap(
    title,
    `<p style="margin:0 0 24px;font-size:14px;line-height:22px;color:#9ba7b4">${intro}</p>
        <div style="font-size:34px;font-weight:700;letter-spacing:10px;color:#1dd75b;text-align:center;padding:18px 0;background:#17242b;border-radius:12px">
          ${code}
        </div>
        <p style="margin:24px 0 0;font-size:12px;line-height:20px;color:#65727e">
          The code expires in ${minutes} minutes. ${ignore}
        </p>`,
    `Hi ${name},\n\n` +
      (resetting
        ? `Your CashFlow password-reset code is ${code}.\n`
        : `Your CashFlow verification code is ${code}.\n`) +
      `It expires in ${minutes} minutes.\n\n${ignore}`
  );

  return { text, html };
}

/** Never log `code` — it is the whole secret. */
async function sendOtpEmail({ to, name, code, purpose }) {
  const minutes = Math.round(config.otp.ttlSeconds / 60);
  const { text, html } = otpTemplate(name, code, minutes, purpose);
  const resetting = purpose === 'password_reset';
  await send({
    to,
    name,
    subject: resetting
      ? `${code} is your CashFlow password-reset code`
      : `${code} is your CashFlow verification code`,
    html,
    text,
  });
}

/**
 * Operator-facing mail. Failures are the caller's to swallow — a feedback row
 * or recovery request that landed in Mongo is enough even if this bounce.
 */
async function sendOperatorEmail({ subject, text, html, replyTo }) {
  const to = config.operatorEmail;
  if (!to) return;
  await send({ to, name: 'CashFlow operator', subject, html, text, replyTo });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendFeedbackNotice({ fromName, fromEmail, message, context, screenshotUrl }) {
  const screen = context?.screen || 'unknown';
  const os = context?.os || 'unknown';
  const version = context?.appVersion || 'unknown';
  const shot = screenshotUrl ? `\nScreenshot: ${screenshotUrl}\n` : '';
  const text =
    `${fromName} (${fromEmail}) sent feedback from ${screen}.\n` +
    `App ${version} on ${os}.\n\n${message}${shot}`;
  const { html } = wrap(
    'New CashFlow feedback',
    `<p style="margin:0 0 16px;font-size:14px;line-height:22px;color:#9ba7b4">
          ${escapeHtml(fromName)} (${escapeHtml(fromEmail)}) · ${escapeHtml(screen)} ·
          ${escapeHtml(version)} · ${escapeHtml(os)}
        </p>
        <p style="margin:0;font-size:14px;line-height:22px;color:#ffffff;white-space:pre-wrap">${escapeHtml(message)}</p>
        ${
          screenshotUrl
            ? `<p style="margin:16px 0 0;font-size:12px;line-height:20px;color:#65727e"><a href="${escapeHtml(screenshotUrl)}" style="color:#1dd75b">Open screenshot</a></p>`
            : ''
        }`
  );
  await sendOperatorEmail({
    subject: `CashFlow feedback from ${fromName}`,
    text,
    html,
    replyTo: fromEmail ? { email: fromEmail, name: fromName } : undefined,
  });
}

async function sendRecoveryRequestNotice({ name, email, howToReach }) {
  const text =
    `${name} asked for help getting back into ${email}.\n` +
    `How to reach them: ${howToReach}\n\n` +
    `Verify out of band, then POST /api/auth/recovery/complete with X-Recovery-Secret.`;
  const { html } = wrap(
    'Account recovery request',
    `<p style="margin:0 0 16px;font-size:14px;line-height:22px;color:#9ba7b4">
          ${escapeHtml(name)} · ${escapeHtml(email)}
        </p>
        <p style="margin:0;font-size:14px;line-height:22px;color:#ffffff;white-space:pre-wrap">${escapeHtml(howToReach)}</p>
        <p style="margin:16px 0 0;font-size:12px;line-height:20px;color:#65727e">
          Verify out of band, then POST /api/auth/recovery/complete with X-Recovery-Secret.
        </p>`
  );
  await sendOperatorEmail({
    subject: `CashFlow recovery request: ${email}`,
    text,
    html,
  });
}

async function sendRecoveryCodeNotice({ email, howVerified, code }) {
  const text =
    `Recovery code for ${email} (verified: ${howVerified}): ${code}\n` +
    `Tell them this code out of band. It expires in 30 minutes. Never email it to their old inbox.`;
  const { html } = wrap(
    'Recovery code issued',
    `<p style="margin:0 0 16px;font-size:14px;line-height:22px;color:#9ba7b4">${escapeHtml(email)} · ${escapeHtml(howVerified)}</p>
        <div style="font-size:34px;font-weight:700;letter-spacing:10px;color:#1dd75b;text-align:center;padding:18px 0;background:#17242b;border-radius:12px">
          ${escapeHtml(code)}
        </div>
        <p style="margin:16px 0 0;font-size:12px;line-height:20px;color:#65727e">
          Tell them this code out of band. It expires in 30 minutes.
        </p>`
  );
  await sendOperatorEmail({
    subject: `CashFlow recovery code for ${email}`,
    text,
    html,
  });
}

module.exports = {
  sendOtpEmail,
  sendFeedbackNotice,
  sendRecoveryRequestNotice,
  sendRecoveryCodeNotice,
};
