#!/usr/bin/env node
"use strict";
/**
 * Is email sign-up ready? Reads dexvote/server/.env the way the server does,
 * says which SMTP settings are present (names only, never values), and logs in
 * to the SMTP server WITHOUT sending anything.
 *
 * Given an email address as its one argument, it also sends a test code to it,
 * the same mail Create account sends.
 *
 * Without SMTP, Create account on dexvra.io answers "Accounts are not set up yet."
 */
const config = require("../src/config");
const mailer = require("../src/services/mailer");

const has = (k) => Boolean(String(process.env[k] || "").trim());
const line = (ok, text) => console.log(`${ok ? "✓" : "✗"} ${text}`);

function why(e) {
  const m = String((e && (e.response || e.message)) || e);
  if (/535|Username and Password not accepted|BadCredentials|Invalid login/i.test(m)) {
    return `${m}\n  → the SMTP server refused the user or password. With Gmail, SMTP_PASS must be an APP PASSWORD (Google Account → Security → App passwords, needs 2-Step Verification), not the normal Gmail password.`;
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return `${m}\n  → SMTP_HOST is not a host this server can find. For Gmail it is smtp.gmail.com.`;
  if (/ETIMEDOUT|ECONNREFUSED|ESOCKET|Greeting never received/i.test(m)) {
    return `${m}\n  → could not reach the SMTP server on that port. For Gmail use SMTP_PORT=465; some hosting providers block outgoing mail ports, then ask them to open 465 or 587.`;
  }
  return m;
}

(async () => {
  console.log("DexVote email sign-up check (dexvote/server/.env)\n");
  const viaUrl = has("SMTP_URL");
  line(Boolean(config.sessionSecret), `SESSION_SECRET is ${config.sessionSecret ? "set" : "missing"}`);
  if (viaUrl) line(true, "SMTP_URL is set");
  else {
    for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"]) line(has(k), `${k} is ${has(k) ? "set" : "missing"}`);
  }
  line(has("MAIL_FROM") || has("SMTP_USER"), has("MAIL_FROM") ? "MAIL_FROM is set" : has("SMTP_USER") ? "MAIL_FROM not set: SMTP_USER is the sender" : "MAIL_FROM is missing");

  if (!config.sessionSecret || !mailer.enabled()) {
    console.log("\n✗ Email sign-up is OFF: the settings above marked ✗ are missing from dexvote/server/.env.");
    console.log("  Add them, then restart DexVote with: pm2 restart dexvote");
    process.exit(1);
  }

  try {
    await mailer.verify();
    line(true, "logged in to the SMTP server");
  } catch (e) {
    line(false, `the SMTP server refused: ${why(e)}`);
    process.exit(1);
  }

  const to = String(process.argv[2] || "").trim();
  if (to) {
    try {
      await mailer.sendOtp(to, "123456");
      line(true, `test code sent to ${to}: check the inbox (and the spam folder)`);
    } catch (e) {
      line(false, `sending failed: ${why(e)}`);
      process.exit(1);
    }
  } else {
    console.log("  (to also send a test email, run this again with your email address after the command)");
  }
  console.log("\n✓ Email sign-up is ready. If DexVote was running before .env changed, restart it: pm2 restart dexvote");
  process.exit(0);
})();
