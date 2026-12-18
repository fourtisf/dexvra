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
/** "@name", "name", "https://t.me/name" or a numeric id → what the Bot API takes. */
function chatRef(v) {
  const s = String(v || "").trim();
  if (!s || /^-?\d+$/.test(s)) return s;
  const m = s.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{4,})\/?$/i);
  if (m) return "@" + m[1];
  return s.startsWith("@") ? s : "@" + s;
}
/** The path part of PUBLIC_URL, e.g. "https://dexvra.io/dexvote" → "/dexvote"; "" at a bare origin. */
function basePathOf(url) {
  let p = "";
  try {
    p = new URL(url).pathname;
  } catch {
    return "";
  }
  p = p.replace(/\/+$/, "");
  return /^(\/[A-Za-z0-9._~-]+)*$/.test(p) ? p : "";
}
/**
 * DEXVOTE_SYSTEM_POSTS: where each system point is announced. Blank (the
 * default) and anything unknown mean BOTH; "channel" or "groups" keeps one;
 * 0 / off / false / no / none turns both off.
 */
function systemPostsOf(v) {
  const s = String(v == null ? "" : v).trim().toLowerCase();
  if (/^(0|off|false|no|none)$/.test(s)) return { channel: false, groups: false };
  if (s === "channel") return { channel: true, groups: false };
  if (s === "groups" || s === "group") return { channel: false, groups: true };
  return { channel: true, groups: true };
}
function int(v, def, min, max) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

const publicUrl = (process.env.PUBLIC_URL || "https://dexvra.io/dexvote").replace(/\/+$/, "");

const config = Object.freeze({
  env: process.env.NODE_ENV || "development",
  port: int(process.env.PORT, 8080, 1, 65535),
  mongoUri: process.env.MONGO_URI || "mongodb://127.0.0.1:27017/dexvote",

  botToken: (process.env.BOT_TOKEN || "").trim(),
  // Without the leading "@". Used for deep links and the Login Widget.
  botUsername: (process.env.BOT_USERNAME || "dexvrabot").replace(/^@/, ""),
  // Set to 0 to run the API + website without the bot (e.g. a 2nd instance).
  runBot: !/^(0|false|no|off)$/i.test(String(process.env.RUN_BOT ?? "1")),
  // How updates reach the bot. "relay" (default): the main Dexvra bot (bot/,
  // same @dexvrabot token) is the ONLY getUpdates caller and forwards DexVote's
  // updates to POST /internal/telegram. Two processes polling one token get
  // 409 Conflict and one of them goes deaf. "polling": DexVote polls itself
  // (only with a bot token of its own).
  botMode: /^polling$/i.test(String(process.env.DEXVOTE_BOT_MODE || (process.env.NODE_ENV === "test" ? "polling" : "relay")))
    ? "polling"
    : "relay",
  // Shared secret for the relay. The main bot sends DEXVOTE_RELAY_SECRET, or
  // its INTERNAL_API_TOKEN when that is unset; set the same value here.
  relaySecret: String(process.env.DEXVOTE_RELAY_SECRET || "").trim(),

  // Public URL of the website, used for the Mini App button and links.
  // DexVote is served at https://dexvra.io/dexvote: dexvra.io (Next.js)
  // forwards /dexvote to this server (next.config.mjs). The path part is the
  // base path every route of this server is also mounted under.
  publicUrl: publicUrl,
  basePath: basePathOf(publicUrl),
  basePathOf,
  // Telegram user ids allowed to run owner commands in @dexvrabot.
  adminIds: list(process.env.ADMIN_IDS),
  // DexVote's channel (FourVote's @fourvoted): every vote banner is mirrored
  // here, and the pinned Top-50 DexRank lives here. Default @dexvravote
  // (https://t.me/dexvravote); set DEXVOTE_CHANNEL= (empty) to turn it off.
  announceChannel: chatRef(process.env.DEXVOTE_CHANNEL ?? (process.env.NODE_ENV === "test" ? "" : "@dexvravote")),
  // Trending posts ("$X is now TRENDING for 24h!"). Optional.
  trendingChannel: chatRef(process.env.DEXVOTE_TRENDING_CHANNEL),
  // System auto reports (services/systemAuto.js): a line when the switch is
  // turned on or off, and one summary an hour while it is on (2026-12-18, the
  // operator's channel; the variable kept its name). Set
  // DEXVOTE_AUTOVOTE_CHANNEL= (empty) to turn it off.
  autoVoteChannel: chatRef(process.env.DEXVOTE_AUTOVOTE_CHANNEL ?? (process.env.NODE_ENV === "test" ? "" : "-1005712977711")),
  // Every system point is ANNOUNCED, as a system point and never as a vote
  // (poster.announceSystemPoint, operator 2026-12-18): in DexVote's channel
  // (DEXVOTE_CHANNEL) and in every group that runs the token.
  // DEXVOTE_SYSTEM_POSTS=channel keeps the groups quiet, =groups the channel,
  // =0 turns both off. Blank = both.
  systemPosts: Object.freeze(systemPostsOf(process.env.DEXVOTE_SYSTEM_POSTS)),
  systemPostsOf,
  // Per-vote audit + pinned summary dashboard. Optional, private.
  reportsChannel: chatRef(process.env.DEXVOTE_REPORTS_CHANNEL),
  // Banner bases uploaded by an operator + rendered banner cache.
  dataDir: process.env.DATA_DIR || require("path").join(__dirname, "..", "data"),
  // Render each token's own ACTIVATED video (needs Playwright/Chromium + ffmpeg,
  // see video/README.md). Off with DEXVOTE_VIDEO_RENDER=0; the generic video is used then.
  // The Dexvra premium emoji pack (https://t.me/addemoji/dexvra_by_dexvrabot).
  // Imported into the emoji slots on the bot's first start; re-import from
  // /dvsettings → Premium Emojis. Empty = no automatic import.
  emojiPack: process.env.DEXVOTE_EMOJI_PACK === undefined ? "dexvra_by_dexvrabot" : process.env.DEXVOTE_EMOJI_PACK,
  videoRender: process.env.DEXVOTE_VIDEO_RENDER !== "0" && process.env.NODE_ENV !== "test",

  // ── Buy Votes ──
  // 32-byte hex key encrypting each invoice wallet's private key at rest.
  walletEncKey: (process.env.WALLET_ENC_KEY || "").trim(),
  // Where paid funds are swept. A chain with no treasury cannot sell votes.
  treasury: Object.freeze({
    evm: (process.env.TREASURY_EVM || "").trim(),
    solana: (process.env.TREASURY_SOLANA || "").trim(),
    tron: (process.env.TREASURY_TRON || "").trim(),
  }),
  rpc: Object.freeze({
    ethereum: list(process.env.RPC_ETHEREUM || "https://ethereum-rpc.publicnode.com"),
    bsc: list(process.env.RPC_BSC || "https://bsc-rpc.publicnode.com"),
    base: list(process.env.RPC_BASE || "https://base-rpc.publicnode.com"),
    monad: list(process.env.RPC_MONAD || "https://rpc.monad.xyz"),
    robinhood: list(process.env.RPC_ROBINHOOD || "https://rpc.mainnet.chain.robinhood.com"),
    solana: list(process.env.RPC_SOLANA || "https://api.mainnet-beta.solana.com"),
    tron: list(process.env.RPC_TRON || "https://api.trongrid.io"),
  }),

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
