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

function otpMail(otp, brand = "DexVote") {
  const text = `Your ${brand} code is ${otp}\n\nIt works once and expires in 10 minutes. Never share it.\nIf you did not ask for it, ignore this email.`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;background:#090c12;padding:32px">
<div style="max-width:420px;margin:0 auto;background:#101624;border:1px solid #232b3d;border-radius:16px;padding:28px;color:#f1f5fb">
<div style="font-size:18px;font-weight:700;color:#22d3ee">${brand}</div>
<p style="margin:18px 0 8px;font-size:14px;color:#9aa6bc">Your login code</p>
<div style="font-size:34px;font-weight:700;letter-spacing:8px">${otp}</div>
<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#9aa6bc">It works once and expires in 10 minutes. Never share it. If you did not ask for it, ignore this email.</p>
</div></div>`;
  return { subject: `${otp} is your ${brand} code`, text, html };
}

/** Log in to the SMTP server without sending (scripts/mail-check.js). */
async function verify() {
  return tx().verify();
}

async function sendOtp(to, otp) {
  await tx().sendMail({ from: from() || "DexVote <no-reply@localhost>", to, ...otpMail(otp) });
}

module.exports = { enabled, verify, sendOtp, otpMail, _setTransport: (t) => (forced = t) };
