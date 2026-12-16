"use strict";
const config = require("./config");
const { connect } = require("./db");
const { createApp } = require("./app");
const { rolloverIfExpired } = require("./services/rounds");

async function main() {
  await connect(config.mongoUri);
  console.log("[dexvote] MongoDB connected");

  const app = createApp();
  const server = app.listen(config.port, () => console.log(`[dexvote] API + website on :${config.port}`));

  // Rounds roll even with no traffic (idempotent; the bot also checks).
  const roller = setInterval(() => rolloverIfExpired().catch((e) => console.error("[rounds]", e.message)), 30000);
  roller.unref();

  let tg = null;
  if (config.runBot) {
    if (!config.botToken) {
      console.warn("[dexvote] BOT_TOKEN missing — running API/website only");
    } else {
      const { createBot } = require("./bot");
      tg = createBot(config.botToken);
      // Website/Mini App votes: redraw the group's card right away (the
      // sweep would catch it within 15s anyway).
      app.on("dexvote:vote", (r) => {
        tg.cards.schedule(r.token._id);
        if (r.milestone) tg.announcer.milestone(r).catch(() => {});
      });
      await tg.launch();
    }
  }

  const shutdown = (sig) => {
    console.log(`[dexvote] ${sig}, shutting down`);
    if (tg) tg.stop(sig);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error("[dexvote] fatal:", e);
  process.exit(1);
});
