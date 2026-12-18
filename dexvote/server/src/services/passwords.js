"use strict";
/** Account passwords: scrypt with a salt per password, and a lock after repeated wrong tries. */
const crypto = require("crypto");
const { promisify } = require("util");
const scrypt = promisify(crypto.scrypt);

const MIN = 8;
const MAX = 128;

/** → null when acceptable, else what is wrong with it (shown to the person). */
function problem(pw) {
  if (typeof pw !== "string" || pw.length < MIN) return `Use at least ${MIN} characters for the password.`;
  if (pw.length > MAX) return `Use at most ${MAX} characters for the password.`;
  return null;
}

async function hash(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `s1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

async function verify(pw, stored) {
  const [v, salt, key] = String(stored || "").split("$");
  if (v !== "s1" || !salt || !key || typeof pw !== "string" || pw.length > MAX) return false;
  const want = Buffer.from(key, "base64url");
  const got = await scrypt(pw, Buffer.from(salt, "base64url"), want.length);
  return crypto.timingSafeEqual(want, got);
}

// Five wrong passwords for one account lock it for 15 minutes (in memory: one process serves the API).
const fails = new Map();
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;
function lockedFor(id, now = Date.now()) {
  const f = fails.get(id);
  if (!f) return 0;
  if (f.until && f.until > now) return Math.ceil((f.until - now) / 1000);
  if (f.until || f.at < now - LOCK_MS) fails.delete(id);
  return 0;
}
function failed(id, now = Date.now()) {
  if (fails.size > 20000) fails.clear();
  const f = fails.get(id) || { n: 0, at: now };
  f.n += 1;
  f.at = now;
  if (f.n >= LOCK_AFTER) f.until = now + LOCK_MS;
  fails.set(id, f);
}
const passed = (id) => fails.delete(id);

module.exports = { problem, hash, verify, lockedFor, failed, passed, MIN, LOCK_AFTER, _reset: () => fails.clear() };
