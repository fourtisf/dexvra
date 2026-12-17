/**
 * Website login with a one-time code sent by the bot (no Login Widget, so no
 * BotFather /setdomain: the widget answered "Bot domain invalid" on dexvra.io).
 *
 *   site  → start()                   { code, secret }  code goes in t.me/<bot>?start=dvlogin_<code>
 *   bot   → issue(code, user)         the 6-digit OTP the bot sends to that person's Telegram
 *   site  → claim(code, secret, otp)  once: the Telegram user, to be signed into a session
 *
 * The SECRET never leaves the browser that started the login, and the OTP only
 * reaches the Telegram account: a session needs both. Five wrong codes end the
 * login. Held in memory: the `dexvote` process is both the API and the bot, and a
 * login lives 10 minutes.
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

const MAX_TRIES = 5;

/** The bot's side: make (or remake) the OTP for this login. → "123456", or null when the login is gone. */
function issue(code, user, now, extra) {
  const l = live(code, now);
  if (!l) return null;
  l.user = user;
  l.extra = extra || null; // what the caller wants back with the session (an account to create)
  l.otp = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  l.tries = 0;
  l.status = "sent";
  return l.otp;
}

/**
 * → { status: "pending" }            nobody opened the bot yet
 *   { status: "sent" }               the code is in their Telegram (no otp given: a status check)
 *   { status: "wrong", left }        a wrong code; `left` tries remain
 *   { status: "expired" }            gone: too old, too many wrong codes, or not this browser's login
 *   { status: "ok", user }           once
 */
function claim(code, secret, otp, now) {
  const l = live(code, now);
  if (!l || !same(l.secret, secret || "")) return { status: "expired" };
  if (l.status !== "sent") return { status: "pending" };
  const given = String(otp || "").replace(/\D/g, "");
  if (!given) return { status: "sent" };
  if (!same(l.otp, given)) {
    l.tries += 1;
    if (l.tries >= MAX_TRIES) {
      logins.delete(String(code));
      return { status: "expired" };
    }
    return { status: "wrong", left: MAX_TRIES - l.tries };
  }
  logins.delete(String(code));
  return { status: "ok", user: l.user, extra: l.extra || null };
}

module.exports = { start, issue, claim, TTL_MS, MAX_TRIES, _reset: () => logins.clear() };
