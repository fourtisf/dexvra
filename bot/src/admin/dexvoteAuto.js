// ⚡ DexVote Auto Vote — the ONE place auto vote is turned on (operator,
// 2026-12-18: "auto vote itu khusus admin di adminbot bukan untuk publik").
//
// Each admin turns THEIR OWN auto vote ON or OFF, and picks nothing: DexVote
// casts that admin's single vote once per 48 h round for the DexRank token that
// is drawn at random, weighted by √(its real votes + 1), through the same castVote() as every
// other vote (ban, cooldown, pause). It never votes for anyone else, and it
// never casts more than one vote per admin per round.
//
// The panel talks to DexVote's POST /internal/autovote on this box, with the
// relay secret the DexVote relay already uses (bot/src/dexvoteRelay.js):
//   DEXVOTE_AUTOVOTE_URL   default: DEXVOTE_RELAY_URL with /internal/telegram →
//                          /internal/autovote, else http://127.0.0.1:8080/internal/autovote
//   DEXVOTE_RELAY_SECRET   default INTERNAL_API_TOKEN (same value as dexvote/server/.env)
const { Markup } = require("telegraf");
const { escapeHtml } = require("../helpers/format");

const DEFAULT_URL = "http://127.0.0.1:8080/internal/autovote";
const TIMEOUT_MS = 10000;

function urlFrom(env = process.env) {
  if (env.DEXVOTE_AUTOVOTE_URL) return env.DEXVOTE_AUTOVOTE_URL;
  const relay = env.DEXVOTE_RELAY_URL || "";
  if (/\/internal\/telegram\/?$/.test(relay)) return relay.replace(/\/internal\/telegram\/?$/, "/internal/autovote");
  return DEFAULT_URL;
}

/** One call to DexVote. Resolves the JSON answer; throws an Error that says why. */
function createClient({ url = urlFrom(), secret = process.env.DEXVOTE_RELAY_SECRET || process.env.INTERNAL_API_TOKEN || "", fetchImpl = globalThis.fetch } = {}) {
  return async function call(body) {
    if (!secret) throw new Error("DEXVOTE_RELAY_SECRET (or INTERNAL_API_TOKEN) is not set in bot/.env");
    let res;
    try {
      res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-dexvote-relay-secret": secret },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const code = e && e.cause && e.cause.code ? ` (${e.cause.code})` : "";
      throw new Error(`DexVote did not answer at ${url}${code}: is the pm2 process dexvote running?`);
    }
    let j = null;
    try {
      j = await res.json();
    } catch (_) {}
    if (!res.ok || !j || !j.ok) {
      const why = (j && j.error) || `HTTP ${res.status}`;
      if (res.status === 401) throw new Error("DexVote refused the relay secret: DEXVOTE_RELAY_SECRET must be the same in bot/.env and dexvote/server/.env");
      if (res.status === 404 && !j) throw new Error("DexVote has no auto vote route yet: deploy main (npm run deploy)");
      throw new Error(why);
    }
    return j;
  };
}

const sym = (s) => `$${escapeHtml(String(s || "TOKEN").replace(/^\$+/, ""))}`;
const who = (d) => (d.username ? `@${escapeHtml(d.username)}` : escapeHtml(d.firstName || d.userId));

function fmtUtc(d) {
  if (!d) return "";
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? `${t.toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
}

function panelText(data) {
  const a = data.autoVote;
  const lines = ["⚡ <b>DexVote Auto Vote</b> · admins only", ""];
  if (a && a.enabled) {
    lines.push(a.mode === "rotate" ? "✅ <b>Your auto vote: ON</b> · every DexRank token in turn" : `✅ <b>Your auto vote: ON</b> for ${sym(a.symbol)}`);
    if (a.votedThisRound) {
      lines.push(`✅ Round ${escapeHtml(data.round)}: your vote went to ${sym(a.symbol)}.`);
      const next = fmtUtc(data.roundEndsAt);
      if (next) lines.push(`⏳ Next vote: when round ${escapeHtml(Number(data.round) + 1)} starts (${next}).`);
    } else {
      lines.push("⏳ Your vote for this round goes in within a minute.");
    }
    if (a.lastError) lines.push(`⚠️ ${escapeHtml(a.lastError)}`);
  } else {
    lines.push("▫️ <b>Your auto vote: OFF.</b>");
  }
  lines.push(
    "",
    "<b>How it works</b>",
    "• Turn it ON once. You pick nothing.",
    "• Every round (48 h) DexVote casts YOUR one vote for a DexRank token drawn at random, weighted by √(its real votes + 1): busier tokens are picked more often, small ones still get some.",
    "• Every pick is a fresh draw, so the auto votes each token gets are uneven, never a fixed share.",
    "• Checked every minute: your vote goes in within a minute of turning it ON and of each new round. Never more than ONE vote per admin per round.",
    "• Each vote is shown on DexRank as an auto vote, reported in the auto vote channel, and you get a DM from @dexvrabot."
  );
  if (data.on && data.on.length) {
    lines.push("", `<b>Admins with auto vote on (${data.on.length})</b>`);
    for (const d of data.on.slice(0, 15)) {
      const what = d.mode === "rotate" ? `rotating${d.symbol ? `, last ${sym(d.symbol)}` : ""}` : sym(d.symbol);
      lines.push(`• ${who(d)} → ${what}${d.lastError ? ` ⚠️ ${escapeHtml(d.lastError)}` : ""}`);
    }
  }
  if (!data.tokens || !data.tokens.length) lines.push("", "No token is on DexRank yet.");
  return lines.join("\n");
}

function panelKb(data) {
  const a = data.autoVote;
  const on = a && a.enabled && a.mode === "rotate";
  return Markup.inlineKeyboard([
    [on ? Markup.button.callback("❌ Turn auto vote OFF", "dva:off") : Markup.button.callback("✅ Turn auto vote ON", "dva:on")],
    [Markup.button.callback("🔄 Refresh", "dva:r"), Markup.button.callback("⬅️ Back", "home")],
  ]);
}

/** Registers the panel on the admin bot. `guard` = admin + private chat. */
function register(bot, { guard, edit, call = createClient() }) {
  const show = async (ctx) => {
    try {
      const data = await call({ action: "panel", userId: String(ctx.from.id) });
      await edit(ctx, panelText(data), panelKb(data));
    } catch (e) {
      await edit(ctx, `⚡ <b>DexVote Auto Vote</b>\n\n❌ ${escapeHtml(e.message)}`, Markup.inlineKeyboard([[Markup.button.callback("🔄 Try again", "dva:r"), Markup.button.callback("⬅️ Back", "home")]]));
    }
  };
  bot.action(["dva", "dva:r"], async (ctx) => {
    if (!guard(ctx)) return;
    ctx.answerCbQuery().catch(() => {});
    await show(ctx);
  });
  bot.action("dva:on", async (ctx) => {
    if (!guard(ctx)) return;
    const f = ctx.from;
    try {
      await call({ action: "on", voter: { id: String(f.id), username: f.username || "", first_name: f.first_name || "" } });
      ctx.answerCbQuery("✅ Auto vote is ON: every DexRank token in turn").catch(() => {});
    } catch (e) {
      ctx.answerCbQuery(`❌ ${e.message}`.slice(0, 190), { show_alert: true }).catch(() => {});
    }
    await show(ctx);
  });
  bot.action("dva:off", async (ctx) => {
    if (!guard(ctx)) return;
    try {
      await call({ action: "off", userId: String(ctx.from.id) });
      ctx.answerCbQuery("Auto vote is off.").catch(() => {});
    } catch (e) {
      ctx.answerCbQuery(`❌ ${e.message}`.slice(0, 190), { show_alert: true }).catch(() => {});
    }
    await show(ctx);
  });
}

module.exports = { register, createClient, panelText, panelKb, urlFrom, DEFAULT_URL };
