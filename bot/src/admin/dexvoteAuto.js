// ⚡ DexVote System Auto — the ONE switch for DexVote's system auto.
//
// "AUTO VOTE IS A SYSTEM NOT ABOUT THE ADMIN" (operator, 2026-12-18). There is
// no per-admin auto vote any more and no list of admins: any Dexvra admin turns
// the SYSTEM on or off here, and once ON it runs by itself in the dexvote
// process (dexvote/server/src/services/systemAuto.js), with the mechanics of
// Fourtis' FourVote auto voter:
//   - a boost every 100–300 s, of +1..5, to one active token, drawn on a
//     staircase (each token its own rung, the top rung up to +5, the bottom +1)
//   - the boost goes INTO the token's score (operator: "bost d hitung = score"):
//     DexRank, trending and the round results read it
//
// This panel is for operators, so it shows how much of each score the boost
// added. The public surfaces show one number, the score.
//
// The panel talks to DexVote's POST /internal/autovote on this box (the path
// kept its name), with the relay secret the DexVote relay already uses
// (bot/src/dexvoteRelay.js):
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
      if (res.status === 404 && !j) throw new Error("DexVote has no system auto route yet: deploy main (npm run deploy)");
      throw new Error(why);
    }
    return j;
  };
}

const sym = (s) => `$${escapeHtml(String(s || "TOKEN").replace(/^\$+/, ""))}`;
const num = (n) => Math.max(0, Math.floor(Number(n) || 0)).toLocaleString("en-US");
const TITLE = "⚡ <b>DexVote System Auto</b>";
const OLD_BUILD = "DexVote is still on the old auto vote build: deploy main (npm run deploy), then tap Try again";

function fmtUtc(d) {
  if (!d) return "";
  const t = new Date(d);
  return Number.isFinite(t.getTime()) ? `${t.toISOString().slice(0, 16).replace("T", " ")} UTC` : "";
}

/** The system's part of DexVote's answer. An older DexVote build has none, and says so. */
function systemOf(data) {
  const s = data && data.system;
  if (!s || typeof s.enabled !== "boolean") throw new Error(OLD_BUILD);
  return s;
}

function panelText(data) {
  const s = systemOf(data);
  const [minS, maxS] = Array.isArray(s.interval) && s.interval.length === 2 ? s.interval : [100, 300];
  const [minP, maxP] = Array.isArray(s.points) && s.points.length === 2 ? s.points : [1, 5];
  const top = Number(s.top) || 10;
  const lines = [TITLE, ""];
  if (s.enabled) {
    lines.push("✅ <b>System auto: ON</b> · it runs by itself");
    if (s.last && s.last.symbol) lines.push(`👉 Last boost: ${sym(s.last.symbol)}`);
    const next = s.nextAt ? Math.max(0, Math.round((new Date(s.nextAt) - Date.now()) / 1000)) : null;
    lines.push(next != null ? `⏳ Next boost in about ${next}s.` : "⏳ The first boost goes in within a minute.");
  } else {
    lines.push("▫️ <b>System auto: OFF.</b> Nothing is added.");
  }
  if (s.switchedBy) {
    const at = fmtUtc(s.switchedAt);
    lines.push(`Turned ${s.enabled ? "ON" : "OFF"} by ${escapeHtml(s.switchedBy)}${at ? ` · ${at}` : ""}`);
  }
  const ends = fmtUtc(data.roundEndsAt);
  lines.push("", `<b>Round ${escapeHtml(String(data.round))}</b>${ends ? ` · resets ${ends}` : ""}`, `Boost this round: <b>+${num(s.total)}</b>`);

  const tokens = (data.tokens || []).slice(0, top);
  if (tokens.length) {
    lines.push("", `<b>DexRank top ${tokens.length}</b> · score (boost part)`);
    for (const t of tokens) {
      const score = Number(t.score != null ? t.score : t.votes) || 0;
      const boost = Number(t.system) || 0;
      // "← last": text, not an emoji. Every emoji this bot prints must be in the Dexvra pack (emojiPackCoverage.test.js).
      const here = s.enabled && s.last && s.last.tokenKey === t.tokenKey ? " ← last" : "";
      lines.push(`${escapeHtml(String(t.rank))}. ${sym(t.symbol)} — score ${num(score)}${boost > 0 ? ` (boost +${num(boost)})` : ""}${t.paused ? " · paused" : ""}${here}`);
    }
  } else {
    lines.push("", "No token is on DexRank yet.");
  }
  lines.push(
    "",
    "<b>How it works</b>",
    "• ONE switch for the whole system. Turn it ON once and it runs by itself until somebody turns it OFF.",
    `• Every ${minS}–${maxS} seconds (random) the system boosts ONE active token by +${minP} to +${maxP}, weighted like Fourtis: every token gets boosts, some more often and bigger than others.`,
    "• The boost goes into the token's score: DexRank, trending and the round results count it. A new round starts every score at zero.",
    "• Every boost is posted in the DexVote channel and in every group that runs the token (the DexVote GIF, the vote post's layout).",
    "• The auto channel gets a line when it is switched and a summary every hour."
  );
  return lines.join("\n");
}

function panelKb(data) {
  const on = Boolean(data && data.system && data.system.enabled);
  return Markup.inlineKeyboard([
    [on ? Markup.button.callback("❌ Turn system auto OFF", "dva:off") : Markup.button.callback("✅ Turn system auto ON", "dva:on")],
    [Markup.button.callback("🔄 Refresh", "dva:r"), Markup.button.callback("⬅️ Back", "home")],
  ]);
}

/** Who tapped, for the "Turned ON by" line. A label, not an owner: the switch is the system's. */
const tapper = (f) => ({ id: String(f.id), username: f.username || "", first_name: f.first_name || "" });

/** Registers the panel on the admin bot. `guard` = admin + private chat. */
function register(bot, { guard, edit, call = createClient() }) {
  const paint = (ctx, data) => edit(ctx, panelText(data), panelKb(data));
  const fail = (ctx, e) =>
    edit(ctx, `${TITLE}\n\n❌ ${escapeHtml(e.message)}`, Markup.inlineKeyboard([[Markup.button.callback("🔄 Try again", "dva:r"), Markup.button.callback("⬅️ Back", "home")]]));
  bot.action(["dva", "dva:r"], async (ctx) => {
    if (!guard(ctx)) return;
    ctx.answerCbQuery().catch(() => {});
    try {
      await paint(ctx, await call({ action: "panel" }));
    } catch (e) {
      await fail(ctx, e);
    }
  });
  const flip = (on) => async (ctx) => {
    if (!guard(ctx)) return;
    let data;
    try {
      // `by`, never `voter`: a DexVote still on the old build must refuse this, not cast a vote for the admin.
      data = await call({ action: on ? "on" : "off", by: tapper(ctx.from) });
      systemOf(data);
    } catch (e) {
      ctx.answerCbQuery(`❌ ${e.message}`.slice(0, 190), { show_alert: true }).catch(() => {});
      return fail(ctx, e);
    }
    ctx.answerCbQuery(on ? "✅ System auto is ON. It runs by itself." : "System auto is OFF.").catch(() => {});
    return paint(ctx, data);
  };
  bot.action("dva:on", flip(true));
  bot.action("dva:off", flip(false));
}

module.exports = { register, createClient, panelText, panelKb, urlFrom, systemOf, DEFAULT_URL, OLD_BUILD };
