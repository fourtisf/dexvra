"use strict";
/**
 * Pure text/keyboard builders (HTML parse mode), in FourVote's format with
 * DexVote's words: "Dexvote It!", DexRank, DexTrending. No I/O.
 * Every value from outside (token name, symbol, usernames) goes through
 * esc(): a token can be NAMED "<b>".
 */
const config = require("../config");

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const fmt = (n) => (Number(n) || 0).toLocaleString("en-US");
const medal = (rank) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`);
const sym = (t) => `$${esc(String(t.symbol || "TOKEN").replace(/^\$+/, ""))}`;

function safeUrl(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" ? x.toString() : "";
  } catch (_) {
    return "";
  }
}

function symbolLink(t) {
  const u = safeUrl(t.pairUrl);
  return u ? `<a href="${esc(u)}">${sym(t)}</a>` : sym(t);
}

function fmtDateUtc(d) {
  if (!d) return "";
  const x = new Date(d);
  const mon = x.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const hh = String(x.getUTCHours()).padStart(2, "0");
  const mm = String(x.getUTCMinutes()).padStart(2, "0");
  return `${x.getUTCDate()} ${mon} ${hh}:${mm} UTC`;
}

function duration(sec) {
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m`;
}

/** DexRank button: the Mini App when registered, else the website. */
function leaderboardUrl(view = "rank") {
  const short = process.env.MINIAPP_SHORT_NAME;
  if (short) return `https://t.me/${config.botUsername}/${short}?startapp=${encodeURIComponent(view)}`;
  return `${config.publicUrl}/?view=${encodeURIComponent(view)}`;
}

/** DexTrending button: the trending channel when set (FourVote: @FourtisTrending). */
function trendingUrl() {
  const ch = String(config.trendingChannel || "");
  if (/^@[A-Za-z0-9_]{4,}$/.test(ch)) return `https://t.me/${ch.slice(1)}`;
  return leaderboardUrl("trending");
}

function top3Block(rows) {
  if (!rows || !rows.length) return "";
  const lines = rows
    .slice(0, 3)
    .map((r, i) => `${medal(i + 1)} ${symbolLink(r)} <code>[${esc(r.chain)}]</code> — ${fmt(r.totalVotes)} ⚡`);
  return `<blockquote>📊 <b>Top 3 on DexRank</b>\n${lines.join("\n")}</blockquote>`;
}

function statsLines(standing) {
  return [
    `🚀 <u><b>Total Dexvotes:</b></u> ${fmt(standing.totalVotes)} 💎`,
    `📊 <u><b>DexRank:</b></u> ${standing.rank ? `#${standing.rank}` : "#—"}`,
    standing.toTop > 0 ? `<i>(${fmt(standing.toTop)} more votes to break into DexRank!)</i>` : "",
  ].filter(Boolean);
}

function captionFor(head, { standing, cfg, top, footer }) {
  const parts = [
    head,
    "",
    ...statsLines(standing),
    "",
    `⏱ <i>Each user gets to dexvote every ${cfg.cooldownSeconds || 60} seconds</i>`,
  ];
  const block = top3Block(top);
  if (block) parts.push("", block);
  if (footer && cfg.brandHandle) parts.push("", `<i>${esc(cfg.brandHandle)}</i>`);
  return parts.join("\n");
}

/** Pinned activation banner (its caption is re-edited after each vote). */
const activationCaption = ({ token, standing, cfg, top }) =>
  captionFor(`⚡ <b>DexVote is now ACTIVATED for ${symbolLink(token)}</b>`, { standing, cfg, top, footer: true });

/** Posted as a NEW message after every vote. */
const voteCaption = ({ token, standing, cfg, top }) =>
  captionFor(`🔥 <b>${symbolLink(token)} has received a new Dexvote!</b>`, { standing, cfg, top });

/** Idle reminder. */
const reminderCaption = ({ token, standing, cfg, top }) =>
  captionFor(`⚡ <b>${symbolLink(token)} is waiting for your dexvote!</b>`, { standing, cfg, top, footer: true });

/** DM to the voter. */
function voteSuccessCaption({ token, standing, cfg }) {
  return [
    `💎 <b>You Have Successfully Dexvoted ${symbolLink(token)}</b>`,
    "",
    `🚀 <u><b>Total Dexvotes:</b></u> ${fmt(standing.totalVotes)} 💎`,
    `📊 <u><b>DexRank:</b></u> ${standing.rank ? `#${standing.rank}` : "#—"}`,
    "",
    `⏱ <i>Each user gets to dexvote every ${cfg.cooldownSeconds || 60} seconds</i>`,
  ].join("\n");
}

/**
 *   [⚡ Dexvote It!]
 *   [⚡ Buy Votes]
 *   [📊 DexRank] [🔥 DexTrending]
 */
function voteKeyboard(token) {
  return {
    inline_keyboard: [
      [{ text: "⚡ Dexvote It!", callback_data: `dv_vote_${token._id}` }],
      [{ text: "⚡ Buy Votes", callback_data: `dv_buy_${token._id}` }],
      [
        { text: "📊 DexRank", url: leaderboardUrl("rank") },
        { text: "🔥 DexTrending", url: trendingUrl() },
      ],
    ],
  };
}

function voteSuccessKeyboard(token, returnGroupUrl) {
  const rows = [];
  if (returnGroupUrl) rows.push([{ text: "↗ Return to Group", url: returnGroupUrl }]);
  rows.push([{ text: "⚡ Dexvote Again", callback_data: `dv_vote_${token._id}` }]);
  rows.push([
    { text: "📊 DexRank", url: leaderboardUrl("rank") },
    { text: "🔥 DexTrending", url: trendingUrl() },
  ]);
  return { inline_keyboard: rows };
}

function rankRow(r, i, field = "totalVotes") {
  return `${medal(i + 1)} ${symbolLink(r)} <code>[${esc(r.chain)}]</code> — ${fmt(r[field])} ⚡`;
}

/** DexRank — Top N, with the round countdown. */
function leaderboardText({ rows, cfg, endsAt, title, limit = 50 }) {
  const head = title || `📊 <b>DexRank — Top ${limit}</b>`;
  const body = rows.length
    ? rows.map((r, i) => rankRow(r, i)).join("\n")
    : "<i>No tokens have been Dexvoted yet. Activate one to start the race!</i>";
  const tail = endsAt ? `\n\n⏳ Resets in ${duration((new Date(endsAt) - Date.now()) / 1000)}` : "";
  return `${head}\n\n${body}${tail}`;
}

function trendingText({ rows }) {
  const head = "🔥 <b>DexTrending — last 24h</b>";
  if (!rows.length) return `${head}\n\n<i>No votes in the last 24 hours.</i>`;
  return `${head}\n\n${rows.map((r, i) => rankRow(r, i, "votes24h")).join("\n")}`;
}

/** /dexvote launcher. */
function launcherText({ cfg, top, token, endsAt }) {
  const parts = [`🗳 <b>${esc(cfg.brandName || "DexVote")}</b> — vote for your favourite tokens.`];
  const block = top3Block(top);
  parts.push("", block || "<i>No tokens have been Dexvoted yet.</i>");
  if (token) parts.push("", `This group votes for ${symbolLink(token)}.`);
  if (endsAt) parts.push("", `⏳ Round ${cfg.roundNumber} resets in ${duration((new Date(endsAt) - Date.now()) / 1000)}`);
  return parts.join("\n");
}

function buyerHandle(b) {
  if (!b) return "the community";
  if (b.username) return `@${esc(b.username)}`;
  if (b.userId) return `<a href="tg://user?id=${esc(b.userId)}">${esc(b.firstName || "an admin")}</a>`;
  return "the community";
}

function trendingChannelCaption({ token, cfg, by }) {
  const parts = [
    `🔥 <b>${symbolLink(token)} is now TRENDING for ${cfg.trendingDurationHours || 24}h!</b>`,
    "",
    `Pushed past <b>${fmt(token.totalVotes)}</b> votes by ${buyerHandle(by)} on DexVote.`,
    `Chain: <code>${esc(token.chain)}</code>`,
    "",
    `📜 <b>CA:</b> <code>${esc(token.tokenAddress)}</code>`,
  ];
  if (token.groupUsername) parts.push("", `👉 Vote in @${esc(token.groupUsername)}`);
  return parts.join("\n");
}

function trendingGroupCaption({ token, cfg, by }) {
  const where = config.trendingChannel ? `on ${esc(config.trendingChannel)} ` : "";
  return [
    `🔥 <b>${symbolLink(token)} is TRENDING!</b>`,
    "",
    `Boosted past <b>${fmt(token.totalVotes)}</b> votes by ${buyerHandle(by)} on DexVote — you're now featured ${where}for the next <b>${cfg.trendingDurationHours || 24}h</b>.`,
  ].join("\n");
}

function votesLandedText({ token, packageSize }) {
  return [
    `✨ <b>+${fmt(packageSize)} votes</b> just landed for <b>${sym(token)}</b>!`,
    "",
    `<b>Total Dexvotes:</b> ${fmt(token.totalVotes)}`,
    "<i>An admin boosted the count — keep voting to ride the wave 🏄</i>",
  ].join("\n");
}

function roundResultText({ round, cfg }) {
  const brand = esc(cfg.brandName || "DexVote");
  if (!round.top.length) return `🏁 <b>${brand} Round ${round.number} has ended.</b>\n\nNo votes this round. Round ${round.number + 1} has started!`;
  const lines = round.top.map((t, i) => `${medal(i + 1)} $${esc(t.symbol)} <code>[${esc(t.chain)}]</code> — ${fmt(t.votes)} ⚡`);
  return `🏁 <b>${brand} Round ${round.number} — final DexRank</b>\n\n${lines.join("\n")}\n\n🗳 Every count is back to zero. Round ${round.number + 1} is live — start dexvoting!`;
}

/** Reports channel: one line per vote. */
function reportVoteText({ token, voter, source, standing }) {
  const who = voter.username ? `@${esc(voter.username)}` : esc(voter.first_name || voter.firstName || "user");
  return [
    `🗳 <b>${sym(token)}</b> <code>[${esc(token.chain)}]</code> +1`,
    `👤 ${who} <code>${esc(voter.id)}</code> · via ${esc(source)}`,
    `🚀 ${fmt(standing.totalVotes)} · DexRank #${standing.rank || "—"}`,
    token.groupTitle ? `👥 ${esc(token.groupTitle)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function reportsSummaryText({ windows, sources, generatedAt }) {
  const row = (label, w) => `${label}: <b>${fmt(w.votes)}</b> votes · ${fmt(w.voters)} voters`;
  return [
    "📈 <b>DexVote — live summary</b>",
    "",
    row("Today (UTC)", windows.today),
    row("Last 24h", windows.d1),
    row("Last 7d", windows.d7),
    row("Last 30d", windows.d30),
    "",
    `By source (24h): button ${fmt(sources.button)} · miniapp ${fmt(sources.miniapp)} · web ${fmt(sources.web)}`,
    "",
    `<i>Updated ${fmtDateUtc(generatedAt)}</i>`,
  ].join("\n");
}

module.exports = {
  esc,
  fmt,
  medal,
  sym,
  safeUrl,
  symbolLink,
  duration,
  fmtDateUtc,
  leaderboardUrl,
  trendingUrl,
  top3Block,
  activationCaption,
  voteCaption,
  reminderCaption,
  voteSuccessCaption,
  voteKeyboard,
  voteSuccessKeyboard,
  leaderboardText,
  trendingText,
  launcherText,
  trendingChannelCaption,
  trendingGroupCaption,
  votesLandedText,
  roundResultText,
  reportVoteText,
  reportsSummaryText,
  buyerHandle,
};
