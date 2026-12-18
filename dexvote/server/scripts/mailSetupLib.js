"use strict";
/**
 * Pure helpers for scripts/mail-setup.js (tested in test/mailSetup.test.js).
 */

/** Why an SMTP login or send failed, in words an operator can act on. */
function why(e) {
  const m = String((e && (e.response || e.message)) || e);
  if (/535|Username and Password not accepted|BadCredentials|Invalid login|authentication failed/i.test(m)) {
    return `${m}\n  → the SMTP server refused the user or password. With Gmail or Google Workspace the password must be an APP PASSWORD (Google Account → Security → App passwords, needs 2-Step Verification), not the normal password.`;
  }
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return `${m}\n  → that SMTP host does not exist for this server. For Gmail it is smtp.gmail.com.`;
  if (/ETIMEDOUT|ECONNREFUSED|ESOCKET|Greeting never received/i.test(m)) {
    return `${m}\n  → could not reach the SMTP server on that port. Some hosting providers block outgoing mail ports: ask them to open 465 or 587.`;
  }
  return m;
}

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;

/**
 * Which SMTP server sends for a mailbox, from the domain's MX records.
 * Returns {name, host, port} or {name, forwardOnly: true}.
 */
function providerFor(email, mx = []) {
  const domain = String(email).split("@")[1].toLowerCase();
  if (domain === "gmail.com" || domain === "googlemail.com") return { name: "Gmail", host: "smtp.gmail.com", port: 465 };
  const hosts = mx.map((r) => String(r.exchange || r).toLowerCase());
  const any = (re) => hosts.some((h) => re.test(h));
  if (any(/(^|\.)google(mail)?\.com$/)) return { name: "Google Workspace", host: "smtp.gmail.com", port: 465 };
  if (any(/zoho\.eu$/)) return { name: "Zoho Mail (EU)", host: "smtp.zoho.eu", port: 465 };
  if (any(/zoho\.in$/)) return { name: "Zoho Mail (IN)", host: "smtp.zoho.in", port: 465 };
  if (any(/zoho(mail)?\.com$/)) return { name: "Zoho Mail", host: "smtp.zoho.com", port: 465 };
  if (any(/hostinger\.com$/)) return { name: "Hostinger", host: "smtp.hostinger.com", port: 465 };
  if (any(/titan\.email$/)) return { name: "Titan", host: "smtp.titan.email", port: 465 };
  if (any(/privateemail\.com$/)) return { name: "Namecheap Private Email", host: "mail.privateemail.com", port: 465 };
  if (any(/protection\.outlook\.com$|outlook\.com$/)) return { name: "Microsoft 365", host: "smtp.office365.com", port: 587 };
  if (any(/yandex\.(net|ru)$/)) return { name: "Yandex", host: "smtp.yandex.com", port: 465 };
  if (any(/mx\.cloudflare\.net$/)) return { name: "Cloudflare Email Routing", forwardOnly: true };
  if (any(/improvmx\.com$/)) return { name: "ImprovMX", forwardOnly: true };
  if (!hosts.length) return { name: "no MX record", host: `mail.${domain}`, port: 465, guessed: true };
  return { name: hosts[0], host: `mail.${domain}`, port: 465, guessed: true };
}

/**
 * A value as dotenv reads it back literally. dotenv does no escaping, so the
 * value is wrapped in a quote character it does not contain; null when it
 * contains all three (the caller refuses it).
 */
function quote(v) {
  const s = String(v);
  if (/[\r\n]/.test(s)) return null;
  if (/^[A-Za-z0-9_.@:/+-]*$/.test(s)) return s;
  for (const q of ["'", "`"]) if (!s.includes(q)) return `${q}${s}${q}`;
  if (!s.includes('"') && !/\\[nr]/.test(s)) return `"${s}"`;
  return null;
}

/**
 * Set keys in .env text: replace an existing line, else append. Keys in
 * `disable` are commented out (SMTP_URL would outrank SMTP_HOST).
 */
function upsertEnv(text, values, disable = []) {
  const lines = String(text || "").split("\n");
  const seen = new Set();
  const out = lines.map((ln) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(ln);
    if (!m) return ln;
    const k = m[1];
    if (disable.includes(k)) return `# ${ln}  # disabled by mail:setup`;
    if (!(k in values)) return ln;
    if (seen.has(k)) return `# ${ln}  # duplicate, replaced by mail:setup`;
    seen.add(k);
    return `${k}=${quote(values[k])}`;
  });
  while (out.length && out[out.length - 1] === "") out.pop();
  const missing = Object.keys(values).filter((k) => !seen.has(k));
  if (missing.length) {
    out.push("", "# Email sign-up (written by npm run mail:setup)");
    for (const k of missing) out.push(`${k}=${quote(values[k])}`);
  }
  return out.join("\n") + "\n";
}

module.exports = { why, EMAIL_RE, providerFor, quote, upsertEnv };
