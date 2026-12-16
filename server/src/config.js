"use strict";
/**
 * Environment configuration — read ONCE, validated, frozen.
 *
 * Nothing here has a secret fallback on purpose: a missing BOT_TOKEN must
 * stop the bot (and the initData verifier) rather than run with a dummy.
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });

function list(v) {
  return String(v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
function int(v, def, min, max) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

const config = Object.freeze({
  env: process.env.NODE_ENV || "development",
  port: int(process.env.PORT, 8080, 1, 65535),
  mongoUri: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/dexvote",

  botToken: (process.env.BOT_TOKEN || "").trim(),
  // Without the leading "@". Used for deep links and the Login Widget.
  botUsername: (process.env.BOT_USERNAME || "dexvrabot").replace(/^@/, ""),
  // Set to 0 to run the API + website without the bot (e.g. a 2nd instance).
  runBot: !/^(0|false|no|off)$/i.test(String(process.env.RUN_BOT ?? "1")),

  // Public URL of the website, used for the Mini App button and links.
  publicUrl: (process.env.PUBLIC_URL || "https://dexvote.xyz").replace(/\/+$/, ""),
  // Telegram user ids allowed to run owner commands in @dexvrabot.
  adminIds: list(process.env.ADMIN_IDS),
  // Optional public channel that gets milestone posts + round results.
  announceChannel: (process.env.DEXVOTE_CHANNEL || "").trim(),

  corsOrigins: list(process.env.CORS_ORIGINS),
  // Max age of Mini App initData / Login Widget auth, seconds.
  authMaxAgeSec: int(process.env.AUTH_MAX_AGE_SEC, 86400, 60, 30 * 86400),
  // Secret for the website session cookie-less token (HMAC). Required for
  // website (non-Telegram) voting; generate with `openssl rand -hex 32`.
  sessionSecret: (process.env.SESSION_SECRET || "").trim(),

  dexscreenerBase: (process.env.DEXSCREENER_API_BASE || "https://api.dexscreener.com").replace(/\/+$/, ""),
  webDist: process.env.WEB_DIST || require("path").join(__dirname, "..", "..", "web", "dist"),
});

module.exports = config;
