"use strict";
/**
 * Admin-editable message templates (FourVote's textTemplates).
 *
 * An operator sends the new wording to the bot as a normal Telegram message;
 * it is saved as { text, entities } so bold, links and premium emoji survive.
 * At render time the entities become HTML and every {placeholder} is filled.
 * No saved template → the built-in default in render.js is used.
 */

/** One entry per editable message. `placeholders` documents what the renderer fills. */
const TEMPLATE_DEFS = [
  {
    key: "autoActivateConfirm",
    label: "❓ Activation Confirm Prompt",
    description: "Asked before DexVote activates for a pasted contract address.",
    placeholders: ["address", "askedBy"],
  },
  {
    key: "setupActiveList",
    label: "📋 Setup — Active Tokens List",
    description: "Shown on 🗳 Setup New DexVote when the group already has DexVotes running.",
    placeholders: ["count", "plural", "tokens"],
  },
  {
    key: "activation",
    label: "🎬 Activation Banner Caption",
    description: "Caption of the pinned activation banner (re-edited after every vote).",
    placeholders: ["symbolLink", "symbol", "chain", "totalVotes", "rank", "breakIn", "cooldownSec", "top3", "brandHandle"],
  },
  {
    key: "vote",
    label: "🎉 Vote Received Caption",
    description: "Caption of the new banner posted in the group after every vote.",
    placeholders: ["symbolLink", "symbol", "chain", "totalVotes", "rank", "breakIn", "cooldownSec", "top3"],
  },
  {
    key: "voteSuccess",
    label: "💎 Vote Success DM",
    description: "DM sent to the voter after a vote.",
    placeholders: ["symbolLink", "symbol", "chain", "totalVotes", "rank", "cooldownSec"],
  },
  {
    key: "cooldown",
    label: "⏱ Cooldown Hit",
    description: "Pop-up shown when a voter taps again too early (plain text, max ~200 characters).",
    placeholders: ["symbol", "secondsLeft"],
  },
  {
    key: "dexvote",
    label: "🗳 /dexvote Launcher",
    description: "The /dexvote launcher message.",
    placeholders: ["title", "body", "top3"],
  },
  {
    key: "leaderboard",
    label: "📊 /dexrank Caption",
    description: "The /dexrank leaderboard.",
    placeholders: ["title", "rows"],
  },
  {
    key: "trending",
    label: "🔥 /dextrending Caption",
    description: "The /dextrending list (last 24h).",
    placeholders: ["title", "rows"],
  },
  {
    key: "wizard",
    label: "🗳 Setup Wizard",
    description: "Shown on /dvsetup without an address.",
    placeholders: ["miniAppUrl"],
  },
  {
    key: "pasteCA",
    label: "👇 Paste Token Address Prompt",
    description: "Asks the admin to paste the contract address.",
    placeholders: [],
  },
  {
    key: "reminder",
    label: "🕐 Reminder (long idle)",
    description: "Posted when a group has not voted for the reminder interval.",
    placeholders: ["symbolLink", "symbol", "chain", "totalVotes", "rank", "breakIn", "cooldownSec", "top3", "brandHandle"],
  },
  {
    key: "trendingChannel",
    label: "🔥 Trending — Channel Caption",
    description: "Posted to the trending channel when a token crosses each vote threshold.",
    placeholders: ["symbolLink", "symbol", "chain", "totalVotes", "durationHours", "buyerHandle", "ca", "groupLink"],
  },
  {
    key: "trendingGroup",
    label: "🔥 Trending — Group Alert",
    description: "Posted and pinned in the group when its token starts trending.",
    placeholders: ["symbolLink", "symbol", "totalVotes", "durationHours", "buyerHandle", "channelHandle"],
  },
  {
    key: "buyVotesInvoice",
    label: "💰 Buy Votes — DM Package Picker",
    description: "Header of the package picker sent in DM.",
    placeholders: ["symbolLink", "symbol", "chain", "nativeLabel", "threshold", "durationHours"],
  },
  {
    key: "ownerBypass",
    label: "🛡 Owner Bypass — Free Votes Confirmation",
    description: "Shown to an operator after a free package is credited.",
    placeholders: ["symbol", "packageSize", "totalVotes"],
  },
  {
    key: "publicCallout",
    label: "📣 Group Callout — \"Open your DMs\"",
    description: "Posted in the group when an admin taps ⚡ Buy Votes.",
    placeholders: ["buyerHandle", "botHandle", "symbol"],
  },
  {
    key: "votesLanded",
    label: "✨ Group Announce — \"+N votes just landed\"",
    description: "Posted in the group after a paid package is credited.",
    placeholders: ["symbolLink", "symbol", "packageSize", "totalVotes", "buyerHandle"],
  },
];

const BY_KEY = new Map(TEMPLATE_DEFS.map((d) => [d.key, d]));

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s) => escapeHtml(s).replace(/"/g, "&quot;");

/**
 * Telegram entities → HTML. Offsets are UTF-16 code units, which is what
 * JS string indexing uses, so slicing by offset is exact.
 */
function entitiesToHtml(text, entities) {
  text = String(text || "");
  const list = (entities || [])
    .map((e) => {
      let open = "";
      let close = "";
      switch (e.type) {
        case "bold":
          [open, close] = ["<b>", "</b>"];
          break;
        case "italic":
          [open, close] = ["<i>", "</i>"];
          break;
        case "underline":
          [open, close] = ["<u>", "</u>"];
          break;
        case "strikethrough":
          [open, close] = ["<s>", "</s>"];
          break;
        case "spoiler":
          [open, close] = ["<tg-spoiler>", "</tg-spoiler>"];
          break;
        case "code":
          [open, close] = ["<code>", "</code>"];
          break;
        case "pre":
          [open, close] = ["<pre>", "</pre>"];
          break;
        case "blockquote":
        case "expandable_blockquote":
          [open, close] = ["<blockquote>", "</blockquote>"];
          break;
        case "text_link":
          if (!/^(https?|tg):\/\//i.test(String(e.url || ""))) return null;
          [open, close] = [`<a href="${escapeAttr(e.url)}">`, "</a>"];
          break;
        case "text_mention":
          if (!e.user || !e.user.id) return null;
          [open, close] = [`<a href="tg://user?id=${Number(e.user.id)}">`, "</a>"];
          break;
        case "custom_emoji":
          if (!/^\d+$/.test(String(e.custom_emoji_id || ""))) return null;
          [open, close] = [`<tg-emoji emoji-id="${e.custom_emoji_id}">`, "</tg-emoji>"];
          break;
        default:
          return null;
      }
      return { start: e.offset, end: e.offset + e.length, open, close };
    })
    .filter(Boolean)
    // Outer entities first: earlier start, then longer.
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const opens = new Map();
  const closes = new Map();
  for (const e of list) {
    if (!opens.has(e.start)) opens.set(e.start, []);
    opens.get(e.start).push(e.open);
    if (!closes.has(e.end)) closes.set(e.end, []);
    closes.get(e.end).unshift(e.close);
  }
  let out = "";
  for (let i = 0; i <= text.length; i++) {
    if (closes.has(i)) out += closes.get(i).join("");
    if (opens.has(i)) out += opens.get(i).join("");
    if (i < text.length) out += escapeHtml(text[i]);
  }
  return out;
}

function getSaved(cfg, key) {
  const t = cfg && cfg.textTemplates && cfg.textTemplates[key];
  return t && typeof t.text === "string" && t.text.trim() ? t : null;
}

/** The saved template as HTML with placeholders filled, or null when none is saved. */
function apply(cfg, key, replacements = {}) {
  const saved = getSaved(cfg, key);
  if (!saved) return null;
  let html = entitiesToHtml(saved.text, saved.entities);
  for (const [k, v] of Object.entries(replacements)) html = html.split(`{${k}}`).join(v == null ? "" : String(v));
  // Collapse the blank lines an empty placeholder leaves behind.
  return html.replace(/\n{3,}/g, "\n\n").trim();
}

/** Plain-text version (for pop-up toasts, which cannot carry formatting). */
function applyPlain(cfg, key, replacements = {}) {
  const saved = getSaved(cfg, key);
  if (!saved) return null;
  let text = saved.text;
  for (const [k, v] of Object.entries(replacements)) text = text.split(`{${k}}`).join(v == null ? "" : String(v));
  return text.trim();
}

module.exports = { TEMPLATE_DEFS, BY_KEY, entitiesToHtml, apply, applyPlain, getSaved, escapeHtml };
