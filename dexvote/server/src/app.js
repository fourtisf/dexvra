"use strict";
const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const config = require("./config");
const crypto = require("crypto");

/** Constant-time compare of the relay secret. */
function secretOk(got, want) {
  if (!want || want.length < 24 || typeof got !== "string") return false;
  const a = crypto.createHash("sha256").update(got).digest();
  const b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

function createApp({ relaySecret } = {}) {
  const secret = () => (relaySecret !== undefined ? relaySecret : config.relaySecret);
  const app = express();
  // Requests arrive through nginx and then dexvra.io's Next.js proxy, both on
  // this box: trust every loopback hop so req.ip (rate limits) is the visitor,
  // not 127.0.0.1 for everyone.
  app.set("trust proxy", "loopback");
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          // Telegram Mini App SDK + Login Widget live on telegram.org and the
          // widget renders in an oauth.telegram.org iframe.
          "script-src": ["'self'", "https://telegram.org"],
          "frame-src": ["https://oauth.telegram.org"],
          "img-src": ["'self'", "data:", "https:"],
          "connect-src": ["'self'"],
          // The site must be embeddable by Telegram's web client as a Mini App.
          "frame-ancestors": ["'self'", "https://web.telegram.org", "https://*.telegram.org"],
        },
      },
      crossOriginEmbedderPolicy: false,
      frameguard: false,
      // Served on dexvra.io: no includeSubDomains, the same choice as dexvra.io's
      // own HSTS (next.config.mjs) — a subdomain this app does not know about
      // must not be forced onto https by it.
      strictTransportSecurity: { maxAge: 15552000, includeSubDomains: false },
    })
  );
  // The main Dexvra bot (bot/) owns getUpdates for @dexvrabot and forwards
  // DexVote's updates here. Answers once DexVote has handled the update, with
  // the chats/users it now waits on, so the relay can route their next message.
  app.post("/internal/telegram", express.json({ limit: "256kb" }), async (req, res) => {
    if (!secretOk(req.get("x-dexvote-relay-secret"), secret())) return res.status(401).json({ ok: false, error: "bad relay secret" });
    const handle = app.get("tgRelay");
    if (!handle) return res.status(503).json({ ok: false, error: "the DexVote bot is not running here" });
    const update = req.body;
    if (!update || typeof update !== "object" || !Number.isFinite(update.update_id)) {
      return res.status(400).json({ ok: false, error: "not a Telegram update" });
    }
    try {
      const r = await handle(update);
      return res.json({ ok: true, ...r });
    } catch (e) {
      return res.status(500).json({ ok: false, error: e.message });
    }
  });

  // Auto vote is ADMINS ONLY (2026-12-18). @dexvraadminbot is the one place it
  // is set: it checks the tapping user is a Dexvra admin, then calls this with
  // the relay secret. Root only, like /internal/telegram: never reachable from
  // dexvra.io's proxy (that forwards /dexvote/* only).
  //   {action:"panel", userId}             → the admin's auto vote, top tokens, who has it on
  //   {action:"on", voter:{id,…}}           → on, rotating: each round the token that waited longest
  //   {action:"set", voter:{id,…}, tokenId} → on (or moved) for that token, the admin's own vote
  //   {action:"off", userId}               → off
  app.post("/internal/autovote", express.json({ limit: "8kb" }), async (req, res) => {
    if (!secretOk(req.get("x-dexvote-relay-secret"), secret())) return res.status(401).json({ ok: false, error: "bad relay secret" });
    const autoVote = require("./services/autoVote");
    const { Token, Config } = require("./models");
    const { rankRows } = require("./services/leaderboard");
    const { rolloverIfExpired } = require("./services/rounds");
    const b = req.body || {};
    const idOf = (v) => (/^\d{1,20}$/.test(String(v || "")) ? String(v) : null);
    try {
      if (b.action === "panel") {
        const userId = idOf(b.userId);
        if (!userId) return res.status(400).json({ ok: false, error: "userId required" });
        await rolloverIfExpired();
        const [cfg, auto, { rows }, on] = await Promise.all([Config.get(), autoVote.get(userId), rankRows({ limit: 10 }), autoVote.listOn()]);
        return res.json({
          ok: true,
          round: cfg.roundNumber,
          roundEndsAt: cfg.periodStartedAt ? new Date(new Date(cfg.periodStartedAt).getTime() + (cfg.periodDays || 2) * 86400000) : null,
          autoVote: auto,
          tokens: rows.map((r) => ({ id: String(r.id), tokenKey: r.tokenKey, symbol: r.symbol, chain: r.chain, rank: r.rank, votes: r.periodVotes })),
          on: on.map((d) => ({ userId: d._id, username: d.username, firstName: d.firstName, mode: d.mode || "token", symbol: d.symbol, lastVotedAt: d.lastVotedAt, lastError: d.lastError })),
        });
      }
      if (b.action === "set") {
        const v = b.voter || {};
        const id = idOf(v.id);
        if (!id) return res.status(400).json({ ok: false, error: "voter.id required" });
        if (!/^[a-f0-9]{24}$/.test(String(b.tokenId || ""))) return res.status(400).json({ ok: false, error: "tokenId required" });
        const doc = await Token.findById(b.tokenId).lean();
        if (!doc || !doc.active) return res.status(404).json({ ok: false, error: "This token is not on DexRank any more" });
        const voter = { id, username: String(v.username || "").slice(0, 64), first_name: String(v.first_name || "").slice(0, 64) };
        return res.json({ ok: true, autoVote: await autoVote.set(voter, doc.tokenKey) });
      }
      if (b.action === "on") {
        const v = b.voter || {};
        const id = idOf(v.id);
        if (!id) return res.status(400).json({ ok: false, error: "voter.id required" });
        const voter = { id, username: String(v.username || "").slice(0, 64), first_name: String(v.first_name || "").slice(0, 64) };
        return res.json({ ok: true, autoVote: await autoVote.setRotate(voter) });
      }
      if (b.action === "off") {
        const userId = idOf(b.userId);
        if (!userId) return res.status(400).json({ ok: false, error: "userId required" });
        return res.json({ ok: true, autoVote: await autoVote.clear(userId) });
      }
      return res.status(400).json({ ok: false, error: "unknown action" });
    } catch (e) {
      if (e instanceof autoVote.AutoVoteError) return res.status(e.code === "NOT_FOUND" ? 404 : 400).json({ ok: false, error: e.message });
      return res.status(500).json({ ok: false, error: e.message });
    }
  });
  app.use(express.json({ limit: "32kb" }));

  // Everything public is one router, mounted at the root AND at the base path
  // of PUBLIC_URL ("/dexvote"): dexvra.io forwards https://dexvra.io/dexvote/*
  // here with the path intact, while the root keeps 127.0.0.1:8080 working.
  // /internal/telegram above stays at the root only: it is for the local relay.
  const site = express.Router();
  site.get("/health", (req, res) => res.json({ ok: true, uptimeSec: Math.round(process.uptime()) }));
  if (config.corsOrigins.length) site.use("/api", cors({ origin: config.corsOrigins }));
  site.use("/api", require("./routes/api"));

  // The website (also the Mini App). SPA fallback for client routes.
  if (fs.existsSync(path.join(config.webDist, "index.html"))) {
    // redirect:false — at the base path "/dexvote" is a directory to serve-static,
    // which would 301 it to "/dexvote/" while dexvra.io 308s "/dexvote/" back
    // to "/dexvote": a redirect loop. The SPA fallback below serves it instead.
    site.use(express.static(config.webDist, { index: false, redirect: false, maxAge: "1h" }));
    site.get(/^\/(?!api\/).*/, (req, res) => {
      res.set("Cache-Control", "no-store");
      res.sendFile(path.join(config.webDist, "index.html"));
    });
  }
  // Unhandled under the base path ends there: falling through to the root
  // mount would let its SPA fallback answer /dexvote/api/<typo> with a page.
  if (config.basePath) app.use(config.basePath, site, (req, res) => res.status(404).json({ ok: false, error: "not found" }));
  app.use(site);
  return app;
}

module.exports = { createApp, secretOk };
