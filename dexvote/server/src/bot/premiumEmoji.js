"use strict";
/**
 * Dexvra premium emoji everywhere.
 *
 * Every emoji the bot writes has a slot (render.DEFAULT_EMOJI). Once an
 * operator gives a slot a premium emoji (one by one, or all at once by
 * importing the Dexvra emoji pack), EVERY HTML text and caption the bot sends
 * or edits gets it: premiumize() swaps the slot's plain character for
 * <tg-emoji emoji-id="…">. It runs on the Telegram client itself, so captions,
 * DMs, acks, errors, channel posts, reports and the admin panel all follow
 * without each message having to ask for it.
 *
 * Left alone: text inside <tg-emoji>, <code> and <pre>, tag attributes,
 * messages that are not parse_mode HTML, button labels and pop-up toasts
 * (Telegram shows only plain emoji there).
 */
const { DEFAULT_EMOJI } = require("./render");

const VS16 = /️/g;
const norm = (s) => String(s || "").replace(VS16, "");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SKIP = new Set(["tg-emoji", "code", "pre"]);

/** plain char (no VS16) → custom_emoji_id, for every slot that has a premium id. */
function premiumMap(cfg) {
  const map = new Map();
  const set = (char, entry) => {
    const id = entry && entry.id;
    if (char && /^\d+$/.test(String(id || ""))) map.set(norm(char), String(id));
  };
  for (const [slot, char] of Object.entries(DEFAULT_EMOJI)) set(char, cfg && cfg.emojis && cfg.emojis[slot]);
  const ranks = (cfg && cfg.rankEmojis) || {};
  set("🥇", ranks["1"]);
  set("🥈", ranks["2"]);
  set("🥉", ranks["3"]);
  return map;
}

function premiumize(html, cfg) {
  if (typeof html !== "string" || !html) return html;
  const map = premiumMap(cfg);
  if (!map.size) return html;
  const re = new RegExp(
    [...map.keys()]
      .sort((a, b) => b.length - a.length)
      .map((k) => `${escRe(k)}\\uFE0F?`)
      .join("|"),
    "gu"
  );
  const out = [];
  const open = [];
  for (const part of html.split(/(<[^>]*>)/)) {
    if (part.startsWith("<") && part.endsWith(">")) {
      const m = /^<\s*(\/)?\s*([a-zA-Z-]+)/.exec(part);
      if (m && SKIP.has(m[2].toLowerCase())) {
        if (m[1]) {
          const i = open.lastIndexOf(m[2].toLowerCase());
          if (i >= 0) open.splice(i, 1);
        } else if (!/\/>$/.test(part)) {
          open.push(m[2].toLowerCase());
        }
      }
      out.push(part);
    } else if (open.length) {
      out.push(part);
    } else {
      out.push(part.replace(re, (ch) => `<tg-emoji emoji-id="${map.get(norm(ch))}">${ch}</tg-emoji>`));
    }
  }
  return out.join("");
}

/** Apply premiumize() to the HTML fields of one Bot API call's payload. */
function premiumizePayload(payload, cfg) {
  if (!payload || typeof payload !== "object") return payload;
  let next = payload;
  const fix = (obj, field) => {
    if (obj && obj.parse_mode === "HTML" && typeof obj[field] === "string") {
      const v = premiumize(obj[field], cfg);
      if (v !== obj[field]) return { ...obj, [field]: v };
    }
    return obj;
  };
  next = fix(next, "text");
  next = fix(next, "caption");
  if (next.media && typeof next.media === "object" && !Array.isArray(next.media) && next.media.caption) {
    const media = fix(next.media, "caption");
    if (media !== next.media) next = { ...next, media };
  }
  return next;
}

const WRAPPED = Symbol.for("dexvote.premiumEmoji");
const METHODS = new Set([
  "sendMessage",
  "editMessageText",
  "sendPhoto",
  "sendAnimation",
  "sendVideo",
  "sendDocument",
  "editMessageCaption",
  "editMessageMedia",
  "copyMessage",
]);

/**
 * Wrap Telegram.prototype.callApi (Telegraf builds a client per update, so
 * the prototype is the one place every call passes). Idempotent.
 */
function installPremiumEmoji(TelegramClass, getCfg, { log = console } = {}) {
  const proto = TelegramClass.prototype;
  const current = proto.callApi;
  if (current[WRAPPED]) {
    current[WRAPPED].getCfg = getCfg;
    return;
  }
  const state = { getCfg };
  const wrapped = async function (method, payload, ...rest) {
    if (METHODS.has(method) && payload && (payload.parse_mode === "HTML" || (payload.media && payload.media.parse_mode === "HTML"))) {
      try {
        payload = premiumizePayload(payload, await state.getCfg());
      } catch (e) {
        log.warn(`[emoji] premium emoji skipped: ${e.message}`);
      }
    }
    return current.call(this, method, payload, ...rest);
  };
  wrapped[WRAPPED] = state;
  proto.callApi = wrapped;
}

/** "https://t.me/addemoji/Name", "t.me/addemoji/Name" or "Name" → "Name". */
function packName(input) {
  const s = String(input || "").trim();
  const m = /(?:t(?:elegram)?\.me\/(?:addemoji|addstickers)\/)([A-Za-z0-9_]{1,64})/i.exec(s);
  if (m) return m[1];
  return /^[A-Za-z0-9_]{1,64}$/.test(s) ? s : "";
}

// Other characters a pack may use for a slot's meaning.
const ALIASES = {
  vote: ["⚡"],
  rank: ["📊", "📈"],
  total: ["🚀"],
  cooldown: ["⏱", "⏰", "⌛", "⏳"],
  trending: ["🔥"],
  gem: ["💎", "💠"],
  timer: ["⏳", "⌛", "⏰"],
  brand: ["🗳", "💎", "💠"],
  success: ["✅", "✔", "☑"],
  error: ["❌", "✖", "🚫"],
  warning: ["⚠", "❗", "‼"],
  info: ["ℹ", "💡"],
  search: ["🔎", "🔍"],
  question: ["❓", "❔"],
  point: ["👉", "➡"],
  down: ["👇", "⬇"],
  ca: ["📜", "📄", "📋"],
  user: ["👤", "🙋"],
  group: ["👥", "👪"],
  round: ["🏁", "🏆"],
  sparkle: ["✨", "🌟", "⭐"],
  shield: ["🛡", "🔒"],
  trash: ["🗑", "❌"],
  live: ["🟢", "🟩"],
  stats: ["📈", "📊"],
  pause: ["⏸"],
  resume: ["▶", "⏯"],
  wave: ["🏄", "🌊"],
  expired: ["⌛", "⏳"],
  card: ["💳"],
  money: ["💰", "💵", "🤑"],
};

/**
 * Map a custom-emoji pack onto the slots: a slot takes the pack's emoji whose
 * character is the slot's own (or an alias). Returns what to store and a report.
 */
function mapPack(stickers) {
  const byChar = new Map();
  for (const s of stickers || []) {
    if (!s || !s.custom_emoji_id || !s.emoji) continue;
    const k = norm(s.emoji);
    if (!byChar.has(k)) byChar.set(k, { char: s.emoji, id: String(s.custom_emoji_id) });
  }
  const emojis = {};
  const missing = [];
  for (const [slot, def] of Object.entries(DEFAULT_EMOJI)) {
    const hit = [def, ...(ALIASES[slot] || [])].map((c) => byChar.get(norm(c))).find(Boolean);
    if (hit) emojis[slot] = hit;
    else missing.push(slot);
  }
  const rankEmojis = {};
  ["🥇", "🥈", "🥉"].forEach((c, i) => {
    const hit = byChar.get(norm(c));
    if (hit) rankEmojis[String(i + 1)] = hit;
  });
  return { emojis, rankEmojis, missing, packChars: [...byChar.values()].map((v) => v.char) };
}

/**
 * Read a custom-emoji pack from Telegram and store its emoji in the slots.
 * Throws when Telegram cannot open the pack. Slots the pack has no match for
 * keep what they had.
 */
async function importPack(telegram, name, Config) {
  const set = await telegram.getStickerSet(name);
  const r = mapPack(set && set.stickers);
  const $set = { emojiPack: name };
  for (const [k, v] of Object.entries(r.emojis)) $set[`emojis.${k}`] = v;
  for (const [k, v] of Object.entries(r.rankEmojis)) $set[`rankEmojis.${k}`] = v;
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set });
  return { name, ...r };
}

module.exports = { premiumize, premiumizePayload, installPremiumEmoji, packName, mapPack, premiumMap, importPack };
