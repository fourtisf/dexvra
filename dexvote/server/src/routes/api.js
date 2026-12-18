"use strict";
const express = require("express");
const rateLimit = require("express-rate-limit");
const config = require("../config");
const { Config, Round, Token, Account } = require("../models");
const passwords = require("../services/passwords");
const { rankRows, standing, trending24h } = require("../services/leaderboard");
const webLogin = require("../services/webLogin");
const mailer = require("../services/mailer");
const emailLogin = require("../services/emailLogin");
const { castVote, cooldownLeft, VoteError, STATUS } = require("../services/voteService");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const tgAuth = require("../lib/telegramAuth");
const live = require("../services/live");
const autoVote = require("../services/autoVote");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Live numbers: never cached by a browser, Telegram's webview or a CDN in front
// of dexvra.io. A cached /leaderboard is a website behind the pinned board.
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store, max-age=0");
  res.set("CDN-Cache-Control", "no-store");
  next();
});

const LIVE_PING_MS = 25000;
const liveClients = new Set();

/**
 * Server-Sent Events: "board" is pushed the moment a vote, a reset or a new
 * token changes DexRank (services/live.js), so the website reloads in the same
 * second the pinned channel board is re-edited. A comment line every 25 s keeps
 * proxies from closing an idle stream.
 */
router.get("/live", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-store, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write(`retry: 3000\nevent: hello\ndata: ${live.current()}\n\n`);
  const send = (v) => res.write(`event: board\ndata: ${v}\n\n`);
  const off = live.onBoard(send);
  const ping = setInterval(() => res.write(": ping\n\n"), LIVE_PING_MS);
  if (ping.unref) ping.unref();
  liveClients.add(res);
  req.on("close", () => {
    off();
    clearInterval(ping);
    liveClients.delete(res);
  });
});
router.liveClients = liveClients;

/**
 * Who is calling? Mini App initData (header) wins; else the website session
 * token from the Login Widget. Never both: one human = one Telegram id.
 */
function resolveVoter(req) {
  const initData = req.get("X-Telegram-Init-Data");
  if (initData) {
    return {
      user: tgAuth.verifyInitData(initData, { botToken: config.botToken, maxAgeSec: config.authMaxAgeSec }),
      source: "miniapp",
    };
  }
  const auth = req.get("Authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) return { user: tgAuth.verifySession(m[1], { secret: config.sessionSecret }), source: "web" };
  return null;
}

async function periodPayload() {
  await rolloverIfExpired();
  const cfg = await Config.get();
  const endsAt = roundEndsAt(cfg);
  return {
    brand: cfg.brandName,
    round: cfg.roundNumber,
    periodDays: cfg.periodDays,
    periodStartedAt: cfg.periodStartedAt,
    periodEndsAt: endsAt,
    secondsLeft: endsAt ? Math.max(0, Math.floor((endsAt - Date.now()) / 1000)) : null,
    cooldownSeconds: cfg.cooldownSeconds,
    trendingThreshold: cfg.trendingThreshold,
    trendingDurationHours: cfg.trendingDurationHours,
    serverTime: new Date(),
  };
}

router.get("/meta", (req, res) => {
  res.json({
    ok: true,
    botUsername: config.botUsername,
    miniAppShortName: process.env.MINIAPP_SHORT_NAME || "",
    channel: config.announceChannel,
    trendingChannel: config.trendingChannel,
    webLogin: Boolean(config.sessionSecret && config.botToken),
    // Email + password accounts need SMTP to mail the confirmation code; without it the site offers Telegram only.
    emailAccounts: Boolean(config.sessionSecret && mailer.enabled()),
    telegramLogin: webLoginOn(),
  });
});

router.get("/period", wrap(async (req, res) => res.json({ ok: true, ...(await periodPayload()) })));

router.get(
  "/leaderboard",
  wrap(async (req, res) => {
    await rolloverIfExpired();
    const { field, rows } = await rankRows({ limit: parseInt(req.query.limit, 10) || 50 });
    // How many of each token's votes this round were auto votes: shown, never hidden.
    const cfg = await Config.get();
    const auto = await autoVote.castThisRound(cfg.periodStartedAt);
    res.json({ ok: true, sort: field, rows: rows.map((r) => ({ ...r, autoVotes: auto[r.tokenKey] || 0 })) });
  })
);

router.get(
  "/trending",
  wrap(async (req, res) => res.json({ ok: true, rows: await trending24h({ limit: parseInt(req.query.limit, 10) || 50 }) }))
);

router.get(
  "/rounds",
  wrap(async (req, res) => {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 5));
    const rounds = await Round.find().sort({ number: -1 }).limit(limit).lean();
    res.json({ ok: true, rounds: rounds.map(({ _id, __v, ...r }) => r) });
  })
);

router.get(
  "/token/:key",
  wrap(async (req, res) => {
    const key = String(req.params.key);
    const doc = await Token.findOne({ tokenKey: key, active: true }).sort({ totalVotes: -1 }).lean();
    if (!doc) return res.status(404).json({ ok: false, error: "Not found", code: "NOT_FOUND" });
    const st = await standing(key);
    res.json({
      ok: true,
      token: {
        tokenKey: key,
        chain: doc.chain,
        address: doc.tokenAddress,
        name: doc.name,
        symbol: doc.symbol,
        logoUrl: doc.logoUrl,
        pairUrl: doc.pairUrl,
        ...st,
      },
    });
  })
);

// Website login (Telegram Login Widget) → short session token.
router.post(
  "/auth/telegram",
  rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }),
  wrap(async (req, res) => {
    const user = tgAuth.verifyLoginWidget(req.body || {}, { botToken: config.botToken, maxAgeSec: config.authMaxAgeSec });
    const token = tgAuth.signSession(user, { secret: config.sessionSecret });
    res.json({ ok: true, token, user });
  })
);

// Website login through the bot (services/webLogin.js): no Login Widget, so no
// BotFather domain. The site starts a login, the bot sends that person a 6-digit
// code in Telegram, and the site trades the code (plus the secret only it holds) for a session.
const webLoginOn = () => Boolean(config.sessionSecret && config.botToken && config.botUsername);
router.post(
  "/auth/link",
  rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }),
  (req, res) => {
    if (!webLoginOn()) return res.status(503).json({ ok: false, error: "Website login is not enabled." });
    const l = webLogin.start();
    res.json({ ok: true, ...l, url: `https://t.me/${config.botUsername}?start=dvlogin_${l.code}` });
  }
);
router.post(
  "/auth/link/claim",
  rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }),
  wrap(async (req, res) => {
    const { code, secret, otp } = req.body || {};
    const r = webLogin.claim(code, secret, otp);
    if (r.status !== "ok") return res.json({ ok: true, ...r });
    // An email code that proves the address also carries what it was sent FOR: a new account, or a new password.
    if (r.extra && r.extra.passHash) {
      await Account.updateOne({ _id: r.user.id }, { $set: { passHash: r.extra.passHash, name: r.user.first_name || "" } }, { upsert: true });
      passwords.passed(r.user.id);
    }
    res.json({ ok: true, status: "ok", user: r.user, token: tgAuth.signSession(r.user, { secret: config.sessionSecret }) });
  })
);

// Website accounts: email + password. The address is proved once with a 6-digit code:
//   POST /auth/email {email, password, mode: "signup"|"reset"}  mails the code; the account is made (or its password
//        changed) when the site trades code + secret + OTP at /auth/link/claim
//   POST /auth/login {email, password}                           the session, for an account that exists
router.post(
  "/auth/email",
  rateLimit({ windowMs: 60000, limit: 6, standardHeaders: true, legacyHeaders: false }),
  wrap(async (req, res) => {
    if (!config.sessionSecret || !mailer.enabled()) return res.status(503).json({ ok: false, code: "EMAIL_OFF", error: "Accounts are not set up yet." });
    const b = req.body || {};
    const mode = b.mode === "reset" ? "reset" : "signup";
    const email = emailLogin.normalize(b.email);
    if (!email) return res.status(400).json({ ok: false, code: "BAD_EMAIL", error: "Enter a valid email address." });
    const bad = passwords.problem(b.password);
    if (bad) return res.status(400).json({ ok: false, code: "BAD_PASSWORD", error: bad });
    const user = emailLogin.userOf(email, config.sessionSecret);
    const exists = await Account.exists({ _id: user.id });
    if (mode === "signup" && exists) return res.status(409).json({ ok: false, code: "EXISTS", error: "This email already has an account. Log in instead." });
    if (mode === "reset" && !exists) return res.status(404).json({ ok: false, code: "NO_ACCOUNT", error: "No account with this email. Create one first." });
    const may = emailLogin.maySend(email);
    if (!may.ok) return res.status(429).json({ ok: false, code: "WAIT", secondsLeft: may.wait, error: `A code was just sent. Try again in ${may.wait}s.` });
    const l = webLogin.start();
    const otp = webLogin.issue(l.code, user, undefined, { passHash: await passwords.hash(b.password) });
    try {
      await mailer.sendOtp(email, otp);
    } catch (e) {
      emailLogin.unsend(email);
      console.warn(`[auth] login email not sent: ${e.message}`);
      return res.status(502).json({ ok: false, code: "SEND_FAILED", error: "We could not send the email. Try again in a moment." });
    }
    res.json({ ok: true, ...l, to: emailLogin.mask(email) });
  })
);

router.post(
  "/auth/login",
  rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }),
  wrap(async (req, res) => {
    if (!config.sessionSecret) return res.status(503).json({ ok: false, code: "EMAIL_OFF", error: "Accounts are not set up yet." });
    const b = req.body || {};
    const email = emailLogin.normalize(b.email);
    // One answer for "no such account" and "wrong password": the form must not say which emails have accounts.
    const wrong = () => res.status(401).json({ ok: false, code: "WRONG", error: "Wrong email or password." });
    if (!email || typeof b.password !== "string" || !b.password) return wrong();
    const user = emailLogin.userOf(email, config.sessionSecret);
    const wait = passwords.lockedFor(user.id);
    if (wait) return res.status(429).json({ ok: false, code: "LOCKED", secondsLeft: wait, error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} min, or reset your password.` });
    const acc = await Account.findById(user.id).lean();
    if (!acc || !(await passwords.verify(b.password, acc.passHash))) {
      if (acc) passwords.failed(user.id);
      return wrong();
    }
    passwords.passed(user.id);
    res.json({ ok: true, user, token: tgAuth.signSession(user, { secret: config.sessionSecret }) });
  })
);

router.get(
  "/me/cooldowns",
  wrap(async (req, res) => {
    const who = resolveVoter(req);
    if (!who) return res.json({ ok: true, user: null, cooldowns: {} });
    const keys = String(req.query.keys || "").split(",").filter(Boolean).slice(0, 200);
    const out = {};
    await Promise.all(
      keys.map(async (k) => {
        const s = await cooldownLeft(who.user.id, k);
        if (s > 0) out[k] = s;
      })
    );
    res.json({ ok: true, user: who.user, cooldowns: out });
  })
);

const voteLimiter = rateLimit({ windowMs: 10000, limit: 30, standardHeaders: true, legacyHeaders: false });

router.post(
  "/vote",
  voteLimiter,
  wrap(async (req, res) => {
    const who = resolveVoter(req);
    if (!who) return res.status(401).json({ ok: false, code: "NO_AUTH", error: "Log in to vote" });
    const tokenKey = String((req.body && req.body.tokenKey) || "");
    if (!tokenKey || tokenKey.length > 200) return res.status(400).json({ ok: false, code: "BAD_REQUEST", error: "tokenKey required" });
    const r = await castVote({ tokenKey, voter: who.user, source: who.source });
    req.app.emit("dexvote:vote", r, who.user, who.source);
    res.json({
      ok: true,
      token: {
        tokenKey: r.token.tokenKey,
        symbol: r.token.symbol,
        totalVotes: r.standing.totalVotes,
        periodVotes: r.standing.periodVotes,
        rank: r.standing.rank,
      },
      cooldownSeconds: r.cooldownSeconds,
    });
  })
);

// Auto vote (services/autoVote.js): the logged-in voter's OWN vote, cast for them once per round.
//   GET    /me/autovote              → { autoVote: null | {tokenKey, symbol, enabled, votedThisRound, …} }
//   PUT    /me/autovote {tokenKey}   → on, for that token
//   DELETE /me/autovote              → off
const autoLimiter = rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false });
router.get(
  "/me/autovote",
  wrap(async (req, res) => {
    const who = resolveVoter(req);
    if (!who) return res.json({ ok: true, user: null, autoVote: null });
    res.json({ ok: true, user: who.user, autoVote: await autoVote.get(who.user.id) });
  })
);
router.put(
  "/me/autovote",
  autoLimiter,
  wrap(async (req, res) => {
    const who = resolveVoter(req);
    if (!who) return res.status(401).json({ ok: false, code: "NO_AUTH", error: "Log in to use auto vote" });
    res.json({ ok: true, autoVote: await autoVote.set(who.user, req.body && req.body.tokenKey) });
  })
);
router.delete(
  "/me/autovote",
  autoLimiter,
  wrap(async (req, res) => {
    const who = resolveVoter(req);
    if (!who) return res.status(401).json({ ok: false, code: "NO_AUTH", error: "Log in to use auto vote" });
    res.json({ ok: true, autoVote: await autoVote.clear(who.user.id) });
  })
);

// Error mapping: VoteError / AuthError → their status; anything else 500.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err instanceof VoteError) {
    return res.status(STATUS[err.code] || 400).json({ ok: false, code: err.code, error: err.message, secondsLeft: err.secondsLeft });
  }
  if (err instanceof autoVote.AutoVoteError) {
    const status = { NO_AUTH: 401, BAD_REQUEST: 400, NOT_FOUND: 404 }[err.code] || 400;
    return res.status(status).json({ ok: false, code: err.code, error: err.message });
  }
  if (err instanceof tgAuth.AuthError) {
    return res.status(err.status || 401).json({ ok: false, code: "AUTH", error: err.message });
  }
  console.error("[api]", err);
  res.status(500).json({ ok: false, error: "Internal error" });
});

module.exports = router;
