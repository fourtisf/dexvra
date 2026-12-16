"use strict";
/**
 * Telegram identity — three ways a voter proves who they are:
 *
 *  1. Mini App:    `Telegram.WebApp.initData`, HMAC'd with
 *                  key = HMAC_SHA256("WebAppData", BOT_TOKEN).
 *  2. Login Widget (the website in a normal browser): the widget's fields,
 *                  HMAC'd with key = SHA256(BOT_TOKEN).
 *  3. Session:     after (2) the API hands out its own short HMAC token so
 *                  the browser does not resend widget data on every vote.
 *
 * Every voter identity is a TELEGRAM user id. Unlike FourVote there is no
 * second account system (FourVote's `web:<jwtId>` voters each got their own
 * cooldown, so one person with a site account and a Telegram account voted
 * twice per window). One human, one id, one cooldown.
 *
 * Spec: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *       https://core.telegram.org/widgets/login#checking-authorization
 */
const crypto = require("crypto");

class AuthError extends Error {
  constructor(message, status = 401) {
    super(message);
    this.status = status;
    this.code = "AUTH";
  }
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), "hex");
  const y = Buffer.from(String(b), "hex");
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function checkFresh(authDate, maxAgeSec, nowSec) {
  const d = parseInt(authDate, 10);
  if (!d) throw new AuthError("auth_date missing");
  if (nowSec - d > maxAgeSec) throw new AuthError("Login expired, please sign in again");
  // A date far in the future is a forged/clock-broken payload.
  if (d - nowSec > 300) throw new AuthError("auth_date in the future");
}

/** 1. Mini App initData → { id, username, first_name, ... } */
function verifyInitData(initData, { botToken, maxAgeSec = 86400, nowSec = Date.now() / 1000 } = {}) {
  if (!botToken) throw new AuthError("Bot token not configured", 500);
  if (!initData || typeof initData !== "string") throw new AuthError("Missing initData");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) throw new AuthError("Missing hash");
  params.delete("hash");
  const dataCheck = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = crypto.createHmac("sha256", secret).update(dataCheck).digest("hex");
  if (!safeEqualHex(computed, hash)) throw new AuthError("initData signature invalid");
  checkFresh(params.get("auth_date"), maxAgeSec, nowSec);
  let user = null;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch (_) {
    user = null;
  }
  if (!user || !user.id) throw new AuthError("initData has no user");
  return normalizeUser(user);
}

/** 2. Login Widget payload (object of strings) → user */
function verifyLoginWidget(data, { botToken, maxAgeSec = 86400, nowSec = Date.now() / 1000 } = {}) {
  if (!botToken) throw new AuthError("Bot token not configured", 500);
  if (!data || typeof data !== "object") throw new AuthError("Missing login data");
  const { hash, ...rest } = data;
  if (!hash) throw new AuthError("Missing hash");
  const dataCheck = Object.keys(rest)
    .filter((k) => rest[k] !== undefined && rest[k] !== null && rest[k] !== "")
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join("\n");
  const secret = crypto.createHash("sha256").update(botToken).digest();
  const computed = crypto.createHmac("sha256", secret).update(dataCheck).digest("hex");
  if (!safeEqualHex(computed, hash)) throw new AuthError("Login signature invalid");
  checkFresh(rest.auth_date, maxAgeSec, nowSec);
  if (!rest.id) throw new AuthError("Login has no user");
  return normalizeUser(rest);
}

function normalizeUser(u) {
  return {
    id: String(u.id),
    username: String(u.username || ""),
    first_name: String(u.first_name || ""),
    photo_url: String(u.photo_url || ""),
  };
}

/** 3. Session token: base64url(json).hex(hmac). Stateless, expiring. */
function b64u(s) {
  return Buffer.from(s).toString("base64url");
}
function signSession(user, { secret, ttlSec = 7 * 86400, nowSec = Date.now() / 1000 }) {
  if (!secret || secret.length < 16) throw new AuthError("SESSION_SECRET not configured", 500);
  const body = b64u(
    JSON.stringify({ id: user.id, u: user.username, f: user.first_name, exp: Math.floor(nowSec + ttlSec) })
  );
  const sig = crypto.createHmac("sha256", secret).update(body).digest("hex");
  return `${body}.${sig}`;
}
function verifySession(token, { secret, nowSec = Date.now() / 1000 }) {
  if (!secret || secret.length < 16) throw new AuthError("SESSION_SECRET not configured", 500);
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) throw new AuthError("Invalid session");
  const want = crypto.createHmac("sha256", secret).update(body).digest("hex");
  if (!safeEqualHex(want, sig)) throw new AuthError("Invalid session");
  let p;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch (_) {
    throw new AuthError("Invalid session");
  }
  if (!p.id || !p.exp || p.exp < nowSec) throw new AuthError("Session expired, please sign in again");
  return { id: String(p.id), username: p.u || "", first_name: p.f || "", photo_url: "" };
}

module.exports = { AuthError, verifyInitData, verifyLoginWidget, signSession, verifySession };
