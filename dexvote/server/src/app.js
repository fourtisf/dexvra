"use strict";
const path = require("path");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const config = require("./config");

function createApp() {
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

module.exports = { createApp };
