/**
 * Website login through the bot (no Login Widget, so no BotFather /setdomain:
 * the widget answered "Bot domain invalid" on dexvra.io).
 *
 *   site  → start()              { code, secret }   code goes in t.me/<bot>?start=dvlogin_<code>
 *   bot   → pending(code)        is this a login somebody is waiting on?
 *   bot   → approve(code, user)  the person tapped "Yes, sign me in" in their own Telegram
 *   site  → claim(code, secret)  once: the Telegram user, to be signed into a session
 *
 * The SECRET never leaves the browser that started the login, so knowing the
 * link (the code) is not enough to collect the session. Held in memory: the
 * `dexvote` process is both the API and the bot, and a login lives 10 minutes.
 */
const crypto = require("crypto");

const TTL_MS = 10 * 60 * 1000;
const MAX = 5000;
const logins = new Map();

const rand = (n) => crypto.randomBytes(n).toString("base64url");
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function prune(now = Date.now()) {
  for (const [k, v] of logins) if (v.exp <= now) logins.delete(k);
  // Oldest first (a Map keeps insertion order): a flood cannot grow it without bound.
  while (logins.size >= MAX) logins.delete(logins.keys().next().value);
}

function start(now = Date.now()) {
  prune(now);
  const code = rand(16);
  const secret = rand(24);
  logins.set(code, { secret, status: "pending", user: null, exp: now + TTL_MS });
  return { code, secret, expiresIn: Math.floor(TTL_MS / 1000) };
}

function live(code, now = Date.now()) {
  const l = logins.get(String(code || ""));
  if (!l) return null;
  if (l.exp <= now) {
    logins.delete(String(code));
    return null;
  }
  return l;
}

const pending = (code, now) => {
  const l = live(code, now);
  return !!l && l.status === "pending";
};

function approve(code, user, now) {
  const l = live(code, now);
  if (!l || l.status !== "pending") return false;
  l.status = "ok";
  l.user = user;
  return true;
}

function deny(code) {
  return logins.delete(String(code || ""));
}

/** → { status: "pending" } | { status: "expired" } | { status: "ok", user } (once). */
function claim(code, secret, now) {
  const l = live(code, now);
  if (!l || !same(l.secret, secret || "")) return { status: "expired" };
  if (l.status !== "ok") return { status: "pending" };
  logins.delete(String(code));
  return { status: "ok", user: l.user };
}

module.exports = { start, pending, approve, deny, claim, TTL_MS, _reset: () => logins.clear() };
