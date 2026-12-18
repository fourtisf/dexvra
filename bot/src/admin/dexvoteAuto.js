// ⚡ DexVote System Auto — the ONE switch for DexVote's system auto.
//
// "AUTO VOTE IS A SYSTEM NOT ABOUT THE ADMIN" (operator, 2026-12-18). There is
// no per-admin auto vote any more and no list of admins: any Dexvra admin turns
// the SYSTEM on or off here, and once ON it runs by itself in the dexvote
// process (dexvote/server/src/services/systemAuto.js):
//   - every minute it adds ONE system point to ONE token of the DexRank top 10
//   - the token is drawn at random and it stays on it for a random 1–5 minutes,
//     then moves to another one, so every token ends up with a different number
//
// A SYSTEM POINT IS NOT A VOTE. It is shown BESIDE the votes, labelled
// "system +N", on the pinned board, in /dexrank and in the auto channel (the
// website shows votes only, no system number: operator, 2026-12-18). It is never
// added to a vote count and never moves DexRank, trending or the round results.
// This panel says so and shows the two numbers apart. Do not word it as votes.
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
  const [min, max] = Array.isArray(s.stint) && s.stint.length === 2 ? s.stint : [1, 5];
  const top = Number(s.top) || 10;
  const lines = [TITLE, ""];
  if (s.enabled) {
    lines.push("✅ <b>System auto: ON</b> · it runs by itself");
    if (s.focus && s.focus.symbol) {
      const left = Number(s.focus.minutesLeft) || 0;
      lines.push(`👉 Now on ${sym(s.focus.symbol)}${left > 0 ? ` for ${left} more min` : ""}, then it moves to another token.`);
    } else {
      lines.push("⏳ The next system point goes in within a minute.");
    }
  } else {
    lines.push("▫️ <b>System auto: OFF.</b> Nothing is added.");
  }
  if (s.switchedBy) {
    const at = fmtUtc(s.switchedAt);
    lines.push(`Turned ${s.enabled ? "ON" : "OFF"} by ${escapeHtml(s.switchedBy)}${at ? ` · ${at}` : ""}`);
  }
  const ends = fmtUtc(data.roundEndsAt);
  lines.push("", `<b>Round ${escapeHtml(String(data.round))}</b>${ends ? ` · resets ${ends}` : ""}`, `System points this round: <b>+${num(s.total)}</b> (not votes)`);

  const tokens = (data.tokens || []).slice(0, top);
  if (tokens.length) {
    lines.push("", `<b>DexRank top ${tokens.length}</b> · votes and system points, apart`);
    for (const t of tokens) {
      const v = Number(t.votes) || 0;
      // "← now": text, not an emoji. Every emoji this bot prints must be in the Dexvra pack (emojiPackCoverage.test.js).
      const here = s.enabled && s.focus && s.focus.tokenKey === t.tokenKey ? " ← now" : "";
      lines.push(`${escapeHtml(String(t.rank))}. ${sym(t.symbol)} — ${num(v)} ${v === 1 ? "vote" : "votes"} · system +${num(t.system)}${t.paused ? " · paused" : ""}${here}`);
    }
  } else {
    lines.push("", "No token is on DexRank yet.");
  }
  lines.push(
    "",
    "<b>How it works</b>",
    "• ONE switch for the whole system. Turn it ON once and it runs by itself until somebody turns it OFF.",
    `• Every minute the system adds +1 to ONE token of the DexRank top ${top}.`,
    `• The token is drawn at random and the system stays on it for a random ${min}–${max} minutes, then moves to another one. So every token ends up with a different number (about 1,440 a day in all).`,
    '• <b>System points are NOT votes.</b> They are shown beside the votes, labelled "boost +N", on the pinned board and in /dexrank. The website shows votes only.',
    '• Every point is announced as a "Dexvra Boost", written like a vote post (with the DexVote GIF, never the token\'s "+1 vote" video), in the DexVote channel and in every group that runs the token.',
    "• They never change a vote count, the DexRank order, trending or the round results. A new round starts them at zero.",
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
