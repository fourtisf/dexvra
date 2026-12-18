"use strict";
/**
 * Sends the website's login code by email, through any SMTP provider.
 *
 *   SMTP_URL    smtps://user:pass@host:465   (one line), or
 *   SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS
 *   MAIL_FROM   the sender, e.g. the address the provider verified
 *
 * Without SMTP settings email login is OFF and the API says so: a code that
 * could not be sent must never read as "sent".
 */
const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");

const env = (k) => String(process.env[k] || "").trim();
let transport = null;
let forced = null; // tests

function settings() {
  if (env("SMTP_URL")) return env("SMTP_URL");
  if (!env("SMTP_HOST")) return null;
  const port = Number(env("SMTP_PORT")) || 587;
  return {
    host: env("SMTP_HOST"),
    port,
    secure: port === 465,
    auth: env("SMTP_USER") ? { user: env("SMTP_USER"), pass: env("SMTP_PASS") } : undefined,
  };
}

const from = () => env("MAIL_FROM") || env("SMTP_USER");
const enabled = () => Boolean(forced || (settings() && from()));

function tx() {
  if (forced) return forced;
  if (!transport) transport = nodemailer.createTransport(settings(), { connectionTimeout: 10000, socketTimeout: 15000 });
  return transport;
}

const MARK = path.join(__dirname, "..", "..", "assets", "mail-mark.png");
const SITE = "https://dexvra.io";

const COPY = {
  signup: {
    subject: (otp) => `${otp} is your Dexvra verification code`,
    title: "Confirm your email",
    lead: "Enter this code on dexvra.io to finish creating your Dexvra account.",
  },
  reset: {
    subject: (otp) => `${otp} is your Dexvra password reset code`,
    title: "Reset your password",
    lead: "Enter this code on dexvra.io to set a new password for your Dexvra account.",
  },
};

/**
 * The verification email. Light, table-based HTML (what every mail client
 * renders), the Dexvra diamond as an inline image (cid, so it never depends on
 * a remote host), and a plain-text part with the same words.
 */
function otpMail(otp, { mode = "signup", year = new Date().getUTCFullYear() } = {}) {
  const c = COPY[mode] || COPY.signup;
  const code = String(otp);
  const text = [
    c.title,
    "",
    c.lead,
    "",
    `    ${code}`,
    "",
    "This code expires in 10 minutes and can be used once.",
    "",
    "Didn't ask for this? You can ignore this email: nobody can use your email on Dexvra without this code.",
    "Dexvra will never ask you to share this code.",
    "",
    `Dexvra · ${SITE}`,
  ].join("\n");
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif";
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${c.title}</title>
<style>@media (max-width:480px){.dx-card{padding:28px 22px 24px !important}.dx-code{font-size:30px !important;letter-spacing:7px !important}}</style></head>
<body style="margin:0;padding:0;background:#f3f5f9;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">Your Dexvra code is ${code}. It expires in 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f9">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 20px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle"><img src="cid:dexvra-mark" width="30" height="26" alt="" style="display:block;border:0"></td>
<td style="vertical-align:middle;padding-left:10px;font-family:${font};font-size:20px;font-weight:700;letter-spacing:-0.3px;color:#0b0d26">Dexvra</td>
</tr></table></td></tr>
<tr><td class="dx-card" style="background:#ffffff;border:1px solid #e3e7ef;border-radius:14px;padding:36px 36px 32px">
<h1 style="margin:0 0 12px;font-family:${font};font-size:22px;line-height:30px;font-weight:700;color:#0b0d26">${c.title}</h1>
<p style="margin:0 0 28px;font-family:${font};font-size:15px;line-height:24px;color:#4a5568">${c.lead}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td align="center" style="background:#f5f8fc;border:1px solid #dbe4ef;border-radius:10px;padding:22px 12px">
<div style="font-family:${font};font-size:11px;line-height:16px;font-weight:600;letter-spacing:1.6px;text-transform:uppercase;color:#64748b;padding-bottom:8px">Verification code</div>
<div class="dx-code" style="font-family:'SF Mono',Menlo,Consolas,'Courier New',monospace;font-size:34px;line-height:42px;font-weight:700;letter-spacing:10px;color:#0b0d26;padding-left:10px">${code}</div>
</td></tr></table>
<p style="margin:20px 0 0;font-family:${font};font-size:14px;line-height:22px;color:#4a5568">This code expires in <strong style="color:#0b0d26">10 minutes</strong> and can be used once.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:28px 0 0"><div style="border-top:1px solid #e9edf3;font-size:0;line-height:0">&nbsp;</div></td></tr></table>
<p style="margin:20px 0 0;font-family:${font};font-size:13px;line-height:21px;color:#64748b">Didn't ask for this? You can safely ignore this email: nobody can use your email on Dexvra without this code. Dexvra will never ask you to share it.</p>
</td></tr>
<tr><td align="center" style="padding:24px 16px 0;font-family:${font};font-size:12px;line-height:19px;color:#94a3b8">
<a href="${SITE}" style="color:#2563eb;text-decoration:none;font-weight:600">dexvra.io</a> &nbsp;·&nbsp; Multi-chain token listing &amp; discovery<br>
© ${year} Dexvra. You received this email because this address was entered on dexvra.io.
</td></tr>
</table></td></tr></table>
</body></html>`;
  const attachments = fs.existsSync(MARK) ? [{ filename: "dexvra.png", path: MARK, cid: "dexvra-mark", contentDisposition: "inline" }] : [];
  return { subject: c.subject(code), text, html, attachments };
}

/** Log in to the SMTP server without sending (scripts/mail-check.js). */
async function verify() {
  return tx().verify();
}

function sender() {
  const f = from();
  if (!f) return "Dexvra <no-reply@localhost>";
  return /</.test(f) ? f : `Dexvra <${f}>`;
}

async function sendOtp(to, otp, opts = {}) {
  await tx().sendMail({ from: sender(), to, ...otpMail(otp, opts) });
}

module.exports = { enabled, verify, sendOtp, otpMail, _setTransport: (t) => (forced = t) };
