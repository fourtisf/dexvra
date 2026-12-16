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
  app.set("trust proxy", 1);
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
    })
  );
  if (config.corsOrigins.length) app.use("/api", cors({ origin: config.corsOrigins }));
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
  app.use(express.json({ limit: "32kb" }));

  app.get("/health", (req, res) => res.json({ ok: true, uptimeSec: Math.round(process.uptime()) }));

  app.use("/api", require("./routes/api"));

  // The website (also the Mini App). SPA fallback for client routes.
  if (fs.existsSync(path.join(config.webDist, "index.html"))) {
    app.use(express.static(config.webDist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/).*/, (req, res) => {
      res.set("Cache-Control", "no-store");
      res.sendFile(path.join(config.webDist, "index.html"));
    });
  }
  return app;
}

module.exports = { createApp, secretOk };
