"use strict";
/**
 * Pure text/keyboard builders (HTML parse mode). No I/O — unit tested.
 * Every value that came from outside (token name, symbol, group title,
 * usernames) goes through esc(): a token can be NAMED "<b>".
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
const sym = (t) => `$${esc(t.symbol || "?")}`;

function safeUrl(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" ? x.toString() : "";
  } catch (_) {
    return "";
  }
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

/** Where the "Leaderboard" button goes: the Mini App when registered. */
function leaderboardUrl(view = "rank") {
  const short = process.env.MINIAPP_SHORT_NAME;
  if (short) return `https://t.me/${config.botUsername}/${short}?startapp=${encodeURIComponent(view)}`;
  return `${config.publicUrl}/?view=${encodeURIComponent(view)}`;
}

function top3Block(rows, field) {
  if (!rows || !rows.length) return "";
  const lines = rows
    .slice(0, 3)
    .map((r) => `${medal(r.rank)} ${sym(r)} <code>[${esc(r.chain)}]</code> — ${fmt(r[field])}`);
  return `<blockquote>🏆 <b>Top 3</b>\n${lines.join("\n")}</blockquote>`;
}

/**
 * The pinned live card for one token in one group.
 * @param {object} p
 * @param {object} p.token   Token doc
 * @param {object} p.standing leaderboard.standing()
 * @param {object} p.cfg     Config
 * @param {Date|null} p.endsAt round end
 * @param {Array} p.top      rankRows rows
 * @param {string} p.field   rank field
 */
function cardText({ token, standing, cfg, endsAt, top, field }) {
  const brand = esc(cfg.brandName || "DexVote");
  const pair = safeUrl(token.pairUrl);
  const title = pair ? `<a href="${esc(pair)}">${sym(token)}</a>` : sym(token);
  const roundOn = field === "periodVotes";
  const out = [];
  out.push(`🗳 <b>${brand} is LIVE for ${title}</b>`);
  if (token.name) out.push(`<i>${esc(token.name)}</i> · ${esc(String(token.chain).toUpperCase())}`);
  out.push("");
  if (roundOn) {
    out.push(`🔥 <b>Votes this round:</b> ${fmt(standing.periodVotes)}`);
    out.push(`🚀 <b>All-time votes:</b> ${fmt(standing.totalVotes)}`);
  } else {
    out.push(`🚀 <b>Total votes:</b> ${fmt(standing.totalVotes)}`);
  }
  out.push(`📊 <b>Rank:</b> #${standing.rank}`);
  if (standing.toTop > 0) out.push(`<i>(${fmt(standing.toTop)} more votes to enter the Top ${standing.topN})</i>`);
  if (endsAt) out.push(`⏳ <b>Round ${cfg.roundNumber} ends:</b> ${fmtDateUtc(endsAt)}`);
  out.push("");
  const block = top3Block(top, field);
  if (block) out.push(block);
  out.push(`⏱ <i>Everyone can vote once every ${cfg.cooldownSeconds}s</i>`);
  return out.join("\n");
}

function cardKeyboard(token) {
  const rows = [[{ text: `🗳 Vote ${token.symbol ? "$" + token.symbol : ""}`.trim(), callback_data: `v:${token._id}` }]];
  const second = [{ text: "🏆 Leaderboard", url: leaderboardUrl("rank") }];
  const pair = safeUrl(token.pairUrl);
  if (pair) second.push({ text: "📈 Chart", url: pair });
  rows.push(second);
  return { inline_keyboard: rows };
}

/** Link preview showing the token logo above nothing — small and cheap. */
function cardPreview(token) {
  const logo = safeUrl(token.logoUrl);
  return logo ? { url: logo, prefer_small_media: true } : { is_disabled: true };
}

function leaderboardText({ rows, field, cfg, endsAt, title }) {
  const brand = esc(cfg.brandName || "DexVote");
  const head = title || (field === "periodVotes" ? `🏆 <b>${brand} — Round ${cfg.roundNumber}</b>` : `🏆 <b>${brand} — All-time</b>`);
  if (!rows.length) return `${head}\n\nNo votes yet. A group admin can start with /dexvote &lt;contract address&gt;.`;
  const lines = rows.map((r) => `${medal(r.rank)} ${sym(r)} <code>[${esc(r.chain)}]</code> — ${fmt(r[field])}`);
  const tail = endsAt ? `\n\n⏳ Round ends in ${duration((new Date(endsAt) - Date.now()) / 1000)}` : "";
  return `${head}\n\n${lines.join("\n")}${tail}`;
}

function trendingText({ rows, cfg }) {
  const head = `🔥 <b>${esc(cfg.brandName || "DexVote")} — Trending (24h)</b>`;
  if (!rows.length) return `${head}\n\nNo votes in the last 24 hours.`;
  const lines = rows.map((r) => `${medal(r.rank)} ${sym(r)} <code>[${esc(r.chain)}]</code> — ${fmt(r.votes24h)} votes · ${fmt(r.voters24h)} voters`);
  return `${head}\n\n${lines.join("\n")}`;
}

function milestoneText({ token, milestone, standing }) {
  return [
    `🎉 <b>${sym(token)} just hit ${fmt(milestone)} votes!</b>`,
    "",
    `📊 Rank #${standing.rank} · 🚀 ${fmt(standing.totalVotes)} all-time`,
    token.groupUsername ? `👉 Vote in @${esc(token.groupUsername)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function roundResultText({ round, cfg }) {
  const brand = esc(cfg.brandName || "DexVote");
  if (!round.top.length) return `🏁 <b>${brand} Round ${round.number} has ended.</b>\n\nNo votes this round. Round ${round.number + 1} has started!`;
  const lines = round.top.map((t, i) => `${medal(i + 1)} $${esc(t.symbol)} <code>[${esc(t.chain)}]</code> — ${fmt(t.votes)}`);
  return `🏁 <b>${brand} Round ${round.number} — final results</b>\n\n${lines.join("\n")}\n\n🗳 Round ${round.number + 1} is live now. Keep voting!`;
}

module.exports = {
  esc,
  fmt,
  medal,
  safeUrl,
  duration,
  fmtDateUtc,
  leaderboardUrl,
  cardText,
  cardKeyboard,
  cardPreview,
  leaderboardText,
  trendingText,
  milestoneText,
  roundResultText,
};
