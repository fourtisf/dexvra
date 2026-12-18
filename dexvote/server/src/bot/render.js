"use strict";
/**
 * Text/keyboard builders (HTML parse mode) in FourVote's format, with
 * DexVote's words: "Dexvote It!", DexRank, DexTrending. No I/O.
 *
 * Every message checks for an operator-saved template first
 * (templates.apply); the code below is the built-in default.
 * Every value from outside (token name, symbol, usernames) goes through
 * esc(): a token can be NAMED "<b>".
 */
const config = require("../config");
const tpl = require("./templates");

const esc = (s) =>
  String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const fmt = (n) => (Number(n) || 0).toLocaleString("en-US");
const sym = (t) => `$${esc(String(t.symbol || "TOKEN").replace(/^\$+/, ""))}`;

// ── emoji slots (FourVote's premiumEmojiIds) ─────────────────────────────
// Every emoji the bot writes has a slot: give a slot a premium emoji (or
// import the Dexvra emoji pack) and every HTML message uses it (premiumEmoji.js).
const DEFAULT_EMOJI = {
  vote: "⚡", rank: "📊", total: "🚀", cooldown: "⏱", trending: "🔥", gem: "💎", timer: "⏳",
  brand: "🗳", success: "✅", error: "❌", warning: "⚠️", info: "ℹ️", search: "🔎", question: "❓",
  point: "👉", down: "👇", ca: "📜", user: "👤", group: "👥", round: "🏁", sparkle: "✨", shield: "🛡",
  trash: "🗑", live: "🟢", stats: "📈", pause: "⏸", resume: "▶️", wave: "🏄", expired: "⌛", card: "💳", money: "💰",
};
const EMOJI_SLOTS = Object.keys(DEFAULT_EMOJI);

function premium(entry, fallbackChar) {
  const char = (entry && entry.char) || fallbackChar;
  const id = entry && entry.id;
  return /^\d+$/.test(String(id || "")) ? `<tg-emoji emoji-id="${id}">${esc(char)}</tg-emoji>` : esc(char);
}

/** Emoji for a slot: premium when an id is set, else the char. */
function emoji(cfg, slot) {
  return premium(cfg && cfg.emojis && cfg.emojis[slot], DEFAULT_EMOJI[slot] || "•");
}

/** Position label: 🥇 🥈 🥉 then #4…, overridable for 1..20. */
function medal(rank, cfg) {
  const def = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank === 10 ? "🔟" : `#${rank}`;
  const entry = cfg && cfg.rankEmojis && cfg.rankEmojis[String(rank)];
  if (entry) return premium(entry, def);
  // 4…20: the pack's number badge rather than a plain "#7".
  if (rank > 3) {
    const id = cfg && cfg.numberIds && cfg.numberIds[String(rank)];
    if (/^\d+$/.test(String(id || ""))) return `<tg-emoji emoji-id="${id}">${esc(rank === 10 ? "🔟" : rank < 10 ? `${rank}\uFE0F\u20E3` : "🔢")}</tg-emoji>`;
  }
  return esc(def);
}

/**
 * The Dexvra pack's chain logos, by the character each was uploaded under.
 * Each is the FIRST pack emoji with that character (upload order, see
 * public/brand/emoji/manifest.json), so `cfg.packIds[char]` is that chain's logo.
 */
const CHAIN_EMOJI = {
  solana: "🟣", ethereum: "🔷", bsc: "🔶", base: "🔵", robinhood: "🪶", tron: "🔺", elysium: "🌀",
};
const CHAIN_ALIAS = { sol: "solana", eth: "ethereum", bnb: "bsc", trx: "tron" };
const VS16 = /\uFE0F/g;

/** A pack emoji by its character, premium when the stored pack has it; else null. */
function packEmoji(cfg, char) {
  const id = cfg && cfg.packIds && cfg.packIds[String(char).replace(VS16, "")];
  return /^\d+$/.test(String(id || "")) ? `<tg-emoji emoji-id="${id}">${esc(char)}</tg-emoji>` : null;
}

/**
 * Chain tag: the operator's emoji for that chain (/dvsettings), else the
 * Dexvra pack's chain logo, else <code>[bsc]</code>.
 */
function chainLabel(cfg, chain) {
  if (!chain) return "";
  const c = String(chain).toLowerCase();
  const entry = cfg && cfg.chainEmojis && cfg.chainEmojis[c];
  if (entry) return premium(entry, "⛓");
  const key = CHAIN_ALIAS[c] || c;
  return (CHAIN_EMOJI[key] && packEmoji(cfg, CHAIN_EMOJI[key])) || `<code>[${esc(chain)}]</code>`;
}

/** The pack's number badge for 1–20, premium; else null. */
function numberBadge(cfg, n) {
  const id = cfg && cfg.numberIds && cfg.numberIds[String(n)];
  if (!/^\d+$/.test(String(id || ""))) return null;
  const char = n === 10 ? "🔟" : n < 10 ? `${n}\uFE0F\u20E3` : "🔢";
  return `<tg-emoji emoji-id="${id}">${esc(char)}</tg-emoji>`;
}

/**
 * A number in the pack's premium badges: 1–20 as ONE badge (the pack has 1…20),
 * above that digit by digit (1️⃣…9️⃣). The pack has no 0, so a number above 20
 * with a 0 in it stays plain. Older installs without numberIds use the digits.
 */
function countEmoji(cfg, n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  if (v >= 1 && v <= 20) {
    const badge = numberBadge(cfg, v);
    if (badge) return badge;
  }
  if (v === 10) return packEmoji(cfg, "🔟") || fmt(v);
  const digits = String(v);
  if (!v || digits.includes("0")) return fmt(v);
  const parts = [...digits].map((d) => (cfg && cfg.numberIds && numberBadge(cfg, Number(d))) || packEmoji(cfg, `${d}\uFE0F\u20E3`));
  return parts.every(Boolean) ? parts.join("") : fmt(v);
}

/** DexRank position: the premium badge (#1 → 1️⃣ …), else "#N". */
function rankLabel(cfg, rank) {
  if (!rank) return "#—";
  const e = countEmoji(cfg, rank);
  return e.startsWith("<tg-emoji") ? e : `#${rank}`;
}

function safeUrl(u) {
  try {
    const x = new URL(String(u || ""));
    return x.protocol === "https:" ? x.toString() : "";
  } catch (_) {
    return "";
  }
}

/**
 * The token's page on dexvra.io (https://dexvra.io/token/<chain>/<address>).
 * It works for any token, listed or not. DEXVRA_SITE_URL moves it; else the
 * origin of PUBLIC_URL.
 */
function tokenPageUrl(t) {
  const address = t && (t.tokenAddress || t.address);
  if (!t || !t.chain || !address) return "";
  let base = String(process.env.DEXVRA_SITE_URL || "").replace(/\/+$/, "");
  if (!base) {
    try {
      base = new URL(config.publicUrl).origin;
    } catch {
      return "";
    }
  }
  return safeUrl(`${base}/token/${encodeURIComponent(String(t.chain).toLowerCase())}/${encodeURIComponent(address)}`);
}

/** $SYM linked to its Dexvra token page (DexScreener only when that cannot be built). */
function symbolLink(t) {
  const u = tokenPageUrl(t) || safeUrl(t.pairUrl);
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

/**
 * The website at a view. At a base path (https://dexvra.io/dexvote) there is
 * no trailing slash: dexvra.io redirects "/dexvote/" to "/dexvote", and a Mini
 * App should open without a redirect. At a bare origin it stays "https://x/".
 */
function siteUrl(view) {
  const root = config.basePath ? config.publicUrl : `${config.publicUrl}/`;
  return `${root}${view ? `?view=${encodeURIComponent(view)}` : ""}`;
}

/**
 * The Mini App itself (web_app buttons). At a base path the website is a page of
 * dexvra.io that frames this app; Telegram opens the app at <base>/app directly.
 */
function appUrl(view) {
  return `${config.publicUrl}/app${view ? `?view=${encodeURIComponent(view)}` : ""}`;
}

/** DexRank / Mini App link: t.me/<bot>/<short> when registered, else the website. */
function leaderboardUrl(view = "rank") {
  const short = process.env.MINIAPP_SHORT_NAME;
  if (short) return `https://t.me/${config.botUsername}/${short}${view ? `?startapp=${encodeURIComponent(view)}` : ""}`;
  return siteUrl(view);
}

/** 📊 DexRank button: the DexVote website's DexRank (never the Mini App link). */
function rankUrl() {
  return siteUrl("rank");
}

/** ⚡ DexVote button: operator link (/dvsettings) → DEXVOTE_CHANNEL → the official @dexvravote. */
function channelUrl(cfg) {
  const custom = safeUrl(cfg && cfg.trendingUrl);
  if (custom) return custom;
  const ch = String(config.announceChannel || "");
  if (/^@[A-Za-z0-9_]{4,}$/.test(ch)) return `https://t.me/${ch.slice(1)}`;
  return "https://t.me/dexvravote";
}

/** 🔥 DexTrending target: operator link → trending channel → website. */
function trendingUrl(cfg) {
  const custom = safeUrl(cfg && cfg.trendingUrl);
  if (custom) return custom;
  const ch = String(config.trendingChannel || "");
  if (/^@[A-Za-z0-9_]{4,}$/.test(ch)) return `https://t.me/${ch.slice(1)}`;
  return leaderboardUrl("trending");
}

function rankRowHtml(cfg, r, i, field = "totalVotes") {
  const chain = chainLabel(cfg, r.chain);
  return `${medal(i + 1, cfg)} ${symbolLink(r)}${chain ? ` ${chain}` : ""} — ${countEmoji(cfg, r[field])}`;
}

function top3Block(cfg, rows) {
  if (!rows || !rows.length) return "";
  const lines = rows.slice(0, 3).map((r, i) => rankRowHtml(cfg, r, i));
  return `<blockquote>${emoji(cfg, "rank")} <b>Top 3 on DexRank</b>\n${lines.join("\n")}</blockquote>`;
}

function tokenRepl({ token, standing, cfg, top }) {
  return {
    symbol: esc(String(token.symbol || "TOKEN").replace(/^\$+/, "")),
    symbolLink: symbolLink(token),
    chain: esc(token.chain || ""),
    // The pack's premium number badges (saved templates get them too): "7" → 7️⃣, "#2" → 2️⃣.
    totalVotes: countEmoji(cfg, standing.totalVotes),
    rank: rankLabel(cfg, standing.rank),
    totalVotesEmoji: countEmoji(cfg, standing.totalVotes),
    rankEmoji: rankLabel(cfg, standing.rank),
    breakIn: standing.toTop > 0 ? fmt(standing.toTop) : "",
    cooldownSec: String((cfg && cfg.cooldownSeconds) || 60),
    top3: top3Block(cfg, top),
    brandHandle: cfg && cfg.brandHandle ? esc(cfg.brandHandle) : "",
  };
}

function captionFor(key, head, ctx, footer) {
  const repl = tokenRepl(ctx);
  const saved = tpl.apply(ctx.cfg, key, repl);
  if (saved) return saved;
  const { cfg } = ctx;
  const parts = [
    head(repl),
    "",
    `${emoji(cfg, "total")} <u><b>Total Dexvotes:</b></u> ${repl.totalVotesEmoji} ${emoji(cfg, "gem")}`,
    `${emoji(cfg, "rank")} <u><b>DexRank:</b></u> ${repl.rankEmoji}`,
    repl.breakIn ? `<i>(${repl.breakIn} more votes to break into DexRank!)</i>` : "",
    "",
    `${emoji(cfg, "cooldown")} <i>Each user gets to dexvote every ${repl.cooldownSec} seconds</i>`,
    "",
    repl.top3,
  ];
  if (footer && repl.brandHandle) parts.push("", `<i>${repl.brandHandle}</i>`);
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Pinned activation banner (its caption is re-edited after each vote). */
const activationCaption = (ctx) =>
  captionFor("activation", (r) => `${emoji(ctx.cfg, "vote")} <b>DexVote is now ACTIVATED for ${r.symbolLink}</b>`, ctx, true);

/** Posted as a NEW message after every vote. */
const voteCaption = (ctx) =>
  captionFor("vote", (r) => `${emoji(ctx.cfg, "trending")} <b>${r.symbolLink} has received a new Dexvote!</b>`, ctx, false);

/** Idle reminder. */
const reminderCaption = (ctx) =>
  captionFor("reminder", (r) => `${emoji(ctx.cfg, "vote")} <b>${r.symbolLink} is waiting for your dexvote!</b>`, ctx, true);

/** DM to the voter. */
function voteSuccessCaption({ token, standing, cfg }) {
  const r = tokenRepl({ token, standing, cfg, top: [] });
  const saved = tpl.apply(cfg, "voteSuccess", r);
  if (saved) return saved;
  return [
    `${emoji(cfg, "gem")} <b>You Have Successfully Dexvoted ${r.symbolLink}</b>`,
    "",
    `${emoji(cfg, "total")} <u><b>Total Dexvotes:</b></u> ${r.totalVotesEmoji} ${emoji(cfg, "gem")}`,
    `${emoji(cfg, "rank")} <u><b>DexRank:</b></u> ${r.rankEmoji}`,
    "",
    `${emoji(cfg, "cooldown")} <i>Each user gets to dexvote every ${r.cooldownSec} seconds</i>`,
  ].join("\n");
}

/** Cooldown pop-up (plain text: callback answers carry no formatting). */
function cooldownToast(cfg, token, secondsLeft) {
  const symbol = String(token.symbol || "TOKEN").replace(/^\$+/, "");
  const saved = tpl.applyPlain(cfg, "cooldown", { symbol, secondsLeft: String(secondsLeft) });
  return (saved || `⏱ Slow down! Try again in ${secondsLeft}s.`).slice(0, 200);
}

/**
 *   [⚡ Dexvote It!]
 *   [⚡ Buy Votes]
 *   [📊 DexRank → website] [⚡ DexVote → @dexvravote]
 */
function voteKeyboard(token, cfg) {
  return {
    inline_keyboard: [
      [{ text: "⚡ Dexvote It!", callback_data: `dv_vote_${token._id}` }],
      [{ text: "⚡ Buy Votes", callback_data: `dv_buy_${token._id}` }],
      [
        { text: "📊 DexRank", url: rankUrl() },
        { text: "⚡ DexVote", url: channelUrl(cfg) },
      ],
    ],
  };
}

function voteSuccessKeyboard(token, returnGroupUrl, cfg) {
  const rows = [];
  if (returnGroupUrl) rows.push([{ text: "↗ Return to Group", url: returnGroupUrl }]);
  rows.push([{ text: "⚡ Dexvote Again", callback_data: `dv_vote_${token._id}` }]);
  rows.push([
    { text: "📊 DexRank", url: rankUrl() },
    { text: "⚡ DexVote", url: channelUrl(cfg) },
  ]);
  return { inline_keyboard: rows };
}

function listCaption(cfg, key, title, rows, field, emptyText) {
  const body = rows.length ? rows.map((r, i) => rankRowHtml(cfg, r, i, field)).join("\n") : `<i>${emptyText}</i>`;
  return tpl.apply(cfg, key, { title, rows: body }) || `${title}\n\n${body}`;
}

/** /dexrank and the pinned channel board — Top N, optional countdown. */
function leaderboardText({ rows, cfg, endsAt, limit = 50 }) {
  // "Top 13" when 13 tokens are on the board (in the pack's premium badge), not a fixed "Top 50";
  // `limit` is only the most it shows. The board is re-edited as tokens join, so the number follows.
  const n = Math.min((rows || []).length, limit);
  const title = n ? `${emoji(cfg, "rank")} <b>DexRank — Top</b> ${countEmoji(cfg, n)}` : `${emoji(cfg, "rank")} <b>DexRank</b>`;
  const text = listCaption(cfg, "leaderboard", title, rows, "totalVotes", "No tokens have been Dexvoted yet. Activate one to start the race!");
  return endsAt ? `${text}\n\n${emoji(cfg, "timer")} Resets in ${duration((new Date(endsAt) - Date.now()) / 1000)}` : text;
}

function trendingText({ rows, cfg }) {
  const title = `${emoji(cfg, "trending")} <b>DexTrending — Last 24h</b>`;
  return listCaption(cfg, "trending", title, rows, "votes24h", "No votes in the last 24 hours.");
}

/** /dexvote launcher. */
function launcherText({ cfg, top }) {
  const title = `${emoji(cfg, "rank")} <b>DexVote</b>`;
  let body = "Vote for your favourite tokens and watch them climb the DexRank leaderboard.";
  let top3 = "";
  if (top && top.length) {
    top3 =
      "<b>Top 3 right now</b>\n" +
      top
        .slice(0, 3)
        .map((r, i) => {
          const chain = chainLabel(cfg, r.chain);
          return `${medal(i + 1, cfg)} ${symbolLink(r)}${chain ? ` ${chain}` : ""} — ${countEmoji(cfg, r.totalVotes)}`;
        })
        .join("\n");
    body += `\n\n${top3}`;
  }
  return tpl.apply(cfg, "dexvote", { title, body, top3 }) || `${title}\n\n${body}`;
}

function wizardText(cfg) {
  const miniAppUrl = leaderboardUrl("rank");
  return (
    tpl.apply(cfg, "wizard", { miniAppUrl: esc(miniAppUrl) }) ||
    "🗳 <b>Welcome to DexVote Setup</b>\n\n" +
      "You're about to activate DexVote for your token.\n\n" +
      `${emoji(cfg, "vote")} <b>DexVote</b> — Bring your token to the top of <a href="${esc(miniAppUrl)}">DexRank</a>`
  );
}

const DEFAULT_PASTE_CA =
  "👇 <b>Paste your token address below</b>\n\n" +
  "<i>Supported: EVM (0x…), Solana, Tron, TON, Sui.\n" +
  "Other bots in this chat may also see the address — that's OK, just wait for the DexVote banner.</i>";
const pasteCaText = (cfg) => tpl.apply(cfg, "pasteCA", {}) || DEFAULT_PASTE_CA;

function activateConfirmText(cfg, address, askedBy) {
  const repl = { address: `<code>${esc(address)}</code>`, askedBy };
  return (
    tpl.apply(cfg, "autoActivateConfirm", repl) ||
    `❓ <b>DexVote activation</b>\n\nActivate DexVote for this token?\n${repl.address}\n\n<i>Requested by ${askedBy}. Tap below to confirm or cancel.</i>`
  );
}

function setupActiveListText(cfg, actives) {
  const tokens = actives
    .map(
      (t) =>
        `• <b>${sym(t)}</b> on <code>${esc(t.chain)}</code> — <b>${fmt(t.totalVotes)}</b> votes\n  CA: <code>${esc(t.tokenAddress)}</code>`
    )
    .join("\n\n");
  const plural = actives.length === 1 ? "" : "s";
  return (
    tpl.apply(cfg, "setupActiveList", { count: String(actives.length), plural, tokens }) ||
    `ℹ️ <b>DexVote is active in this group for ${actives.length} token${plural}:</b>\n\n${tokens}\n\n` +
      "<i>Delete the ones you don't want before setting up a new token, or paste a fresh CA to add another in parallel.</i>"
  );
}

function buyerHandle(b) {
  if (!b) return "the community";
  if (b.username) return `@${esc(b.username)}`;
  if (b.userId) return `<a href="tg://user?id=${esc(b.userId)}">${esc(b.firstName || "an admin")}</a>`;
  return "the community";
}

function trendingChannelCaption({ token, cfg, by }) {
  const hours = String(cfg.trendingDurationHours || 24);
  const repl = {
    symbolLink: symbolLink(token),
    symbol: esc(token.symbol),
    chain: esc(token.chain),
    totalVotes: fmt(token.totalVotes),
    durationHours: hours,
    buyerHandle: buyerHandle(by),
    ca: `<code>${esc(token.tokenAddress)}</code>`,
    groupLink: token.groupUsername ? `@${esc(token.groupUsername)}` : "",
  };
  const saved = tpl.apply(cfg, "trendingChannel", repl);
  if (saved) return saved;
  const parts = [
    `${emoji(cfg, "trending")} <b>${repl.symbolLink} is now TRENDING for ${hours}h!</b>`,
    "",
    `Pushed past <b>${repl.totalVotes}</b> votes by ${repl.buyerHandle} on DexVote.`,
    `Chain: ${chainLabel(cfg, token.chain)}`,
    "",
    `📜 <b>CA:</b> ${repl.ca}`,
  ];
  if (repl.groupLink) parts.push("", `👉 Vote in ${repl.groupLink}`);
  return parts.join("\n");
}

function trendingGroupCaption({ token, cfg, by }) {
  const hours = String(cfg.trendingDurationHours || 24);
  const channelHandle = config.trendingChannel ? esc(config.trendingChannel) : "DexTrending";
  const repl = {
    symbolLink: symbolLink(token),
    symbol: esc(token.symbol),
    totalVotes: fmt(token.totalVotes),
    durationHours: hours,
    buyerHandle: buyerHandle(by),
    channelHandle,
  };
  return (
    tpl.apply(cfg, "trendingGroup", repl) ||
    [
      `${emoji(cfg, "trending")} <b>${repl.symbolLink} is TRENDING!</b>`,
      "",
      `Boosted past <b>${repl.totalVotes}</b> votes by ${repl.buyerHandle} on DexVote — you're now featured on ${channelHandle} for the next <b>${hours}h</b>.`,
    ].join("\n")
  );
}

function buyInvoiceHeader({ token, cfg, label }) {
  const repl = {
    symbolLink: symbolLink(token),
    symbol: esc(token.symbol),
    chain: esc(token.chain),
    nativeLabel: esc(label),
    threshold: fmt(cfg.trendingThreshold),
    durationHours: String(cfg.trendingDurationHours || 24),
  };
  return (
    tpl.apply(cfg, "buyVotesInvoice", repl) ||
    [
      `${emoji(cfg, "vote")} <b>Buy Votes for ${sym(token)}</b>`,
      "",
      `Chain: <code>${repl.chain}</code>`,
      `Pay with: <b>${repl.nativeLabel}</b>`,
      "",
      `<i>Pick a package — votes are credited immediately after on-chain confirmation. Crossing ${repl.threshold} votes auto-promotes the token to DexTrending for ${repl.durationHours}h.</i>`,
    ].join("\n")
  );
}

function publicCalloutText({ cfg, buyer, token }) {
  const repl = { buyerHandle: buyer, botHandle: `@${esc(config.botUsername)}`, symbol: esc(token.symbol) };
  return (
    tpl.apply(cfg, "publicCallout", repl) ||
    `${emoji(cfg, "vote")} ${buyer}, please open your private chat with ${repl.botHandle} to choose your vote package.`
  );
}

function ownerBypassText({ cfg, token, packageSize }) {
  const repl = { symbol: esc(token.symbol), packageSize: fmt(packageSize), totalVotes: fmt(token.totalVotes) };
  return (
    tpl.apply(cfg, "ownerBypass", repl) ||
    `🛡 <b>Owner bypass</b>: +${repl.packageSize} votes credited to <b>$${repl.symbol}</b> for free.\n\n${emoji(cfg, "total")} Total Dexvotes: ${repl.totalVotes}`
  );
}

function votesLandedText({ token, packageSize, cfg = {}, by }) {
  const repl = {
    symbolLink: symbolLink(token),
    symbol: esc(token.symbol),
    packageSize: fmt(packageSize),
    totalVotes: fmt(token.totalVotes),
    buyerHandle: by && by.username ? `@${esc(by.username)}` : `<i>${esc((by && by.firstName) || "an admin")}</i>`,
  };
  return (
    tpl.apply(cfg, "votesLanded", repl) ||
    [
      `✨ <b>+${repl.packageSize} votes</b> just landed for <b>${sym(token)}</b>!`,
      "",
      `<b>Total Dexvotes:</b> ${repl.totalVotes}`,
      "<i>An admin boosted the count — keep voting to ride the wave 🏄</i>",
    ].join("\n")
  );
}

function roundResultText({ round, cfg }) {
  const brand = esc(cfg.brandName || "DexVote");
  if (!round.top.length) return `🏁 <b>${brand} Round ${round.number} has ended.</b>\n\nNo votes this round. Round ${round.number + 1} has started!`;
  const lines = round.top.map(
    (t, i) => `${medal(i + 1, cfg)} $${esc(t.symbol)} ${chainLabel(cfg, t.chain)} — ${countEmoji(cfg, t.votes)}`
  );
  return `🏁 <b>${brand} Round ${round.number} — final DexRank</b>\n\n${lines.join("\n")}\n\n🗳 Votes are back to zero — keep dexvoting, round ${round.number + 1} is live!`;
}

/** Reports channel: one block per vote. */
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

/** Reports channel: a new activation. */
function reportActivationText({ token, activator }) {
  const who = activator.username ? `@${esc(activator.username)}` : esc(activator.first_name || "admin");
  return [
    `🟢 <b>DexVote activated</b> — ${sym(token)} <code>[${esc(token.chain)}]</code>`,
    `👥 ${esc(token.groupTitle || token.groupId)}${token.groupUsername ? ` (@${esc(token.groupUsername)})` : ""}`,
    `👤 ${who} <code>${esc(activator.id)}</code>`,
    `📜 <code>${esc(token.tokenAddress)}</code>`,
  ].join("\n");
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
    `By source (24h): button ${fmt(sources.button)} · miniapp ${fmt(sources.miniapp)} · web ${fmt(sources.web)} · auto ${fmt(sources.auto || 0)}`,
    "",
    `<i>Updated ${fmtDateUtc(generatedAt)}</i>`,
  ].join("\n");
}

// ── Auto vote (services/autoVote.js) ─────────────────────────────────────
/** /dvauto in a private chat: the voter's auto vote and how it works. */
function autoVoteText({ cfg, auto, token }) {
  const lines = [`${emoji(cfg, "vote")} <b>DexVote Auto Vote</b>`, ""];
  if (auto && auto.enabled) {
    lines.push(`${emoji(cfg, "success")} <b>On</b> for ${token ? symbolLink(token) : `$${esc(auto.symbol)}`}`);
    lines.push(
      auto.votedThisRound
        ? `${emoji(cfg, "round")} Your auto vote is in for this round.`
        : `${emoji(cfg, "timer")} Your auto vote goes in for this round within a minute.`
    );
    if (auto.lastError) lines.push(`${emoji(cfg, "warning")} ${esc(auto.lastError)}`);
  } else {
    lines.push(`${emoji(cfg, "info")} <b>Off.</b> Pick a token below and DexVote casts YOUR vote for it once every round, so you never miss one.`);
  }
  lines.push(
    "",
    `<i>One auto vote per account per round, from your own account only. It is shown as an auto vote on DexRank. You can still vote by hand, and turn it off or change the token at any time.</i>`
  );
  return lines.join("\n");
}

/** DM after an auto vote counted. */
function autoVoteCastText({ cfg, token, standing, round }) {
  return [
    `${emoji(cfg, "success")} <b>Your auto vote for ${symbolLink(token)} is in</b> (round ${esc(round)})`,
    "",
    `${emoji(cfg, "total")} <u><b>Total Dexvotes:</b></u> ${countEmoji(cfg, standing.totalVotes)} ${emoji(cfg, "gem")}`,
    `${emoji(cfg, "rank")} <u><b>DexRank:</b></u> ${rankLabel(cfg, standing.rank)}`,
    "",
    `<i>The next one goes in when the next round starts. /dvauto to change or turn it off.</i>`,
  ].join("\n");
}

/** DM when an auto vote could not count this round. */
function autoVoteSkipText({ cfg, symbol, why }) {
  const s = esc(String(symbol || "").replace(/^\$+/, ""));
  return `${emoji(cfg, "warning")} <b>Your auto vote for $${s} did not count this round.</b>\n\n${esc(why)}.\n\n<i>/dvauto to pick another token.</i>`;
}

/** Who, for an auto vote report: @username, a first name, or the masked id. */
function autoVoter(doc) {
  if (doc.username) return `@${esc(doc.username)}`;
  if (doc.firstName) return esc(doc.firstName);
  return esc(String(doc._id || doc.id || "").replace(/^em_.*/, "an email account"));
}

/**
 * The auto vote channel's report of one run: what was cast and what could not
 * count this round. One message per run, so a round start is one post.
 */
function autoVoteReportText({ cfg, round, cast = [], skipped = [], cap = 25 }) {
  const out = [`${emoji(cfg, "vote")} <b>Auto vote</b> · round ${esc(round)} · ${cast.length} cast${skipped.length ? `, ${skipped.length} skipped` : ""}`, ""];
  for (const c of cast.slice(0, cap)) {
    out.push(`${emoji(cfg, "success")} ${symbolLink(c.token)} ← ${autoVoter(c.doc)} · total ${esc(c.standing.totalVotes)} · DexRank #${esc(c.standing.rank)}`);
  }
  if (cast.length > cap) out.push(`… and ${cast.length - cap} more`);
  for (const s of skipped.slice(0, cap)) {
    out.push(`${emoji(cfg, "warning")} $${esc(String(s.doc.symbol || "").replace(/^\$+/, ""))} ← ${autoVoter(s.doc)}: ${esc(s.why)}`);
  }
  return out.join("\n");
}

/** The auto vote channel's note when someone turns auto vote on or off. */
function autoVoteSwitchText({ cfg, on, who, symbol }) {
  const s = esc(String(symbol || "").replace(/^\$+/, ""));
  return on
    ? `${emoji(cfg, "success")} <b>Auto vote ON</b>: ${who} → $${s} (one vote each round)`
    : `${emoji(cfg, "warning")} <b>Auto vote OFF</b>: ${who} (was $${s})`;
}

module.exports = {
  autoVoteReportText,
  autoVoteSwitchText,
  autoVoter,
  appUrl,
  esc,
  fmt,
  medal,
  sym,
  emoji,
  chainLabel,
  DEFAULT_EMOJI,
  EMOJI_SLOTS,
  safeUrl,
  symbolLink,
  duration,
  fmtDateUtc,
  leaderboardUrl,
  siteUrl,
  trendingUrl,
  rankUrl,
  tokenPageUrl,
  countEmoji,
  rankLabel,
  channelUrl,
  top3Block,
  tokenRepl,
  activationCaption,
  voteCaption,
  reminderCaption,
  voteSuccessCaption,
  cooldownToast,
  voteKeyboard,
  voteSuccessKeyboard,
  leaderboardText,
  trendingText,
  launcherText,
  wizardText,
  pasteCaText,
  activateConfirmText,
  setupActiveListText,
  trendingChannelCaption,
  trendingGroupCaption,
  buyInvoiceHeader,
  publicCalloutText,
  ownerBypassText,
  votesLandedText,
  roundResultText,
  reportVoteText,
  reportActivationText,
  reportsSummaryText,
  buyerHandle,
  autoVoteText,
  autoVoteCastText,
  autoVoteSkipText,
};
