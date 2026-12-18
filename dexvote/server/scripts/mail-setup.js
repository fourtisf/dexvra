#!/usr/bin/env node
"use strict";
/**
 * Sets up email sign-up in ONE command: give it the address that sends the
 * codes, type that mailbox's password when asked (it is not shown), and it
 *   1. finds the SMTP server from the domain's MX records,
 *   2. logs in and sends a test code to that same address,
 *   3. only then writes SMTP_HOST/PORT/USER/PASS and MAIL_FROM into
 *      dexvote/server/.env (a backup of the old file is kept beside it),
 *   4. restarts DexVote with pm2.
 * Nothing is written when the login fails.
 */
const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const readline = require("readline");
const { spawnSync } = require("child_process");
const nodemailer = require("nodemailer");
const { why, EMAIL_RE, providerFor, quote, upsertEnv } = require("./mailSetupLib");
const { otpMail } = require("../src/services/mailer");

const ENV = path.join(__dirname, "..", ".env");
const ok = (t) => console.log(`✓ ${t}`);
const bad = (t) => console.log(`✗ ${t}`);

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    if (hidden && process.stdin.isTTY) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) process.stdout.write(s);
        else if (s === "\r\n" || s === "\n") process.stdout.write("\n");
      };
    }
    rl.question(question, (a) => {
      rl.close();
      if (hidden && process.stdin.isTTY) process.stdout.write("\n");
      resolve(a);
    });
  });
}

(async () => {
  console.log("DexVote email sign-up setup (writes dexvote/server/.env)\n");
  let email = String(process.argv[2] || "").trim();
  if (!email) email = String(await ask("Email address that sends the codes: ")).trim();
  if (!EMAIL_RE.test(email)) {
    bad(`"${email}" is not an email address. Run this again with the real mailbox address after the command.`);
    process.exit(1);
  }
  const domain = email.split("@")[1];

  let mx = [];
  try {
    mx = await dns.resolveMx(domain);
  } catch (e) {
    console.log(`  (no MX records for ${domain}: ${e.code || e.message})`);
  }
  const p = providerFor(email, mx);
  if (p.forwardOnly) {
    bad(`mail for ${domain} goes through ${p.name}, which only FORWARDS mail: ${email} has no mailbox that can send.`);
    console.log("  Use a mailbox that can send (a Gmail address with an App password works), and run this again with it.");
    process.exit(1);
  }
  // MAIL_SETUP_HOST / MAIL_SETUP_PORT override what the MX records said.
  let host = String(process.env.MAIL_SETUP_HOST || "").trim() || p.host;
  let port = Number(process.env.MAIL_SETUP_PORT) || p.port;
  ok(`mail for ${domain}: ${p.name} → ${host}:${port}${p.guessed ? " (a guess: provider not recognised)" : ""}`);
  if (p.guessed && !process.env.MAIL_SETUP_HOST && process.stdin.isTTY) {
    const h = String(await ask(`SMTP server [${host}] (Enter keeps it; your email provider's settings page names it): `)).trim();
    if (h) host = h;
  }

  const pass = String(await ask(`Password for ${email}${/gmail/.test(host) ? " (Google APP password, 16 letters)" : ""}: `, { hidden: true }));
  if (!pass) {
    bad("no password given; nothing was changed.");
    process.exit(1);
  }

  const cleanPass = /gmail/.test(host) ? pass.replace(/\s+/g, "") : pass;
  if (quote(cleanPass) === null) {
    bad("that password mixes ' \" and ` (or a line break), which a .env file cannot hold. Change it and run this again.");
    process.exit(1);
  }
  const t = nodemailer.createTransport(
    { host, port, secure: port === 465, auth: { user: email, pass: cleanPass } },
    { connectionTimeout: 10000, socketTimeout: 15000 },
  );
  try {
    await t.verify();
    ok("logged in to the SMTP server");
    await t.sendMail({ from: `Dexvra <${email}>`, to: email, ...otpMail("123456") });
    ok(`test code sent to ${email}: check its inbox (and spam)`);
  } catch (e) {
    bad(`the SMTP server refused: ${why(e)}`);
    console.log("\n  Nothing was written to .env. Fix the above and run the same command again.");
    process.exit(1);
  }

  const before = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
  if (before) {
    const bak = `${ENV}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.writeFileSync(bak, before, { mode: 0o600 });
    ok(`old .env kept as ${path.basename(bak)}`);
  }
  const values = { SMTP_HOST: host, SMTP_PORT: String(port), SMTP_USER: email, SMTP_PASS: cleanPass, MAIL_FROM: `Dexvra <${email}>` };
  fs.writeFileSync(ENV, upsertEnv(before, values, ["SMTP_URL"]), { mode: 0o600 });
  fs.chmodSync(ENV, 0o600);
  ok("SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM written to dexvote/server/.env");

  const r = spawnSync("pm2", ["restart", "dexvote", "--update-env"], { stdio: "inherit" });
  if (r.status === 0) ok("DexVote restarted: Create account on dexvra.io now mails the code");
  else console.log("  pm2 could not restart it here. Restart DexVote yourself with: pm2 restart dexvote");
  process.exit(0);
})();
