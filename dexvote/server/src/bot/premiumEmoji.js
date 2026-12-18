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
 * (those stay plain).
 */
const { DEFAULT_EMOJI } = require("./render");

const VS16 = /️/g;
const norm = (s) => String(s || "").replace(VS16, "");
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SKIP = new Set(["tg-emoji", "code", "pre"]);
// Characters the Dexvra pack draws as something else (✖ is the X logo, 🔢 the
// number 11): never taken from the pack as themselves. The main bot keeps the
// same list (scripts/emoji/emoji.js MAIN_BOT).
const NEVER = new Set(["✖", "🔢"]);

/**
 * plain char (no VS16) → custom_emoji_id: every emoji of the imported pack
 * (`cfg.packIds`), then every slot that has a premium id on top — an operator's
 * slot choice wins over the pack's own emoji for that character.
 */
function premiumMap(cfg) {
  const map = new Map();
  for (const [char, id] of Object.entries((cfg && cfg.packIds) || {})) {
    if (char && !NEVER.has(norm(char)) && /^\d+$/.test(String(id || ""))) map.set(norm(char), String(id));
  }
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

// ── Button icons ────────────────────────────────────────────────────────
// Bot API 9.4: InlineKeyboardButton.icon_custom_emoji_id draws a custom emoji in
// front of the label, on the same terms as custom emoji in text (private chats,
// groups and supergroups; never a channel). A button whose label STARTS with an
// emoji the map knows ("📊 Leaderboard") becomes { text: "Leaderboard",
// icon_custom_emoji_id }. The emoji leaves the text, or it would show twice.
// A label that is only an emoji, a trailing emoji, or a button that already
// has an icon is left alone. Same rule as the main bot (shared/emoji/buttonIcons.js).
const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
const PICTO = /\p{Extended_Pictographic}|\u20E3/u;

function leadEmoji(text) {
  if (typeof text !== "string" || !seg) return null;
  const t = text.replace(/^\s+/, "");
  const first = t && seg.segment(t)[Symbol.iterator]().next().value;
  if (!first || !PICTO.test(first.segment)) return null;
  const rest = t.slice(first.segment.length).replace(/^[\s\uFE0F]+/, "");
  return rest.trim() ? { g: first.segment, rest } : null;
}

/** Pure: `{ markup, n }`, the inline keyboard with an icon on every button it could give one. */
function decorateMarkup(markup, cfg) {
  let m = markup;
  if (typeof m === "string") {
    try {
      m = JSON.parse(m);
    } catch {
      return { markup, n: 0 };
    }
  }
  if (!m || typeof m !== "object" || !Array.isArray(m.inline_keyboard)) return { markup, n: 0 };
  const map = premiumMap(cfg);
  if (!map.size) return { markup, n: 0 };
  let n = 0;
  const rows = m.inline_keyboard.map((row) =>
    Array.isArray(row)
      ? row.map((b) => {
          if (!b || typeof b !== "object" || b.icon_custom_emoji_id) return b;
          const l = leadEmoji(b.text);
          const id = l && map.get(norm(l.g));
          if (!id) return b;
          n++;
          return { ...b, text: l.rest, icon_custom_emoji_id: id };
        })
      : row
  );
  return n ? { markup: { ...m, inline_keyboard: rows }, n } : { markup, n: 0 };
}

/** A chat whose buttons may carry icons: not a channel (an @name, or a configured channel). */
function iconChat(chatId, channels) {
  if (chatId === undefined || chatId === null) return true; // inline_message_id edits
  const c = String(chatId);
  if (c.startsWith("@")) return false;
  return !channels.some((ch) => ch && String(ch) === c);
}

const WRAPPED = Symbol.for("dexvote.premiumEmoji");
const BUTTON_METHODS = new Set([
  "sendMessage",
  "editMessageText",
  "editMessageReplyMarkup",
  "sendPhoto",
  "sendAnimation",
  "sendVideo",
  "sendDocument",
  "editMessageCaption",
  "editMessageMedia",
  "copyMessage",
]);
const ICON_PAUSE_MS = 60 * 60 * 1000;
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
function installPremiumEmoji(TelegramClass, getCfg, { log = console, channels = () => [] } = {}) {
  const proto = TelegramClass.prototype;
  const current = proto.callApi;
  if (current[WRAPPED]) {
    current[WRAPPED].getCfg = getCfg;
    current[WRAPPED].channels = channels;
    return;
  }
  const state = { getCfg, channels, iconsPausedUntil: 0 };
  const wrapped = async function (method, payload, ...rest) {
    const given = payload;
    let iconed = 0;
    let cfg = null;
    const getOnce = async () => (cfg = cfg || (await state.getCfg()));
    if (METHODS.has(method) && payload && (payload.parse_mode === "HTML" || (payload.media && payload.media.parse_mode === "HTML"))) {
      try {
        payload = premiumizePayload(payload, await getOnce());
      } catch (e) {
        log.warn(`[emoji] premium emoji skipped: ${e.message}`);
      }
    }
    if (
      BUTTON_METHODS.has(method) &&
      payload &&
      payload.reply_markup &&
      Date.now() >= state.iconsPausedUntil &&
      iconChat(payload.chat_id, state.channels() || [])
    ) {
      try {
        const r = decorateMarkup(payload.reply_markup, await getOnce());
        if (r.n) {
          payload = { ...payload, reply_markup: r.markup };
          iconed = r.n;
        }
      } catch (e) {
        log.warn(`[emoji] button icons skipped: ${e.message}`);
      }
    }
    try {
      return await current.call(this, method, payload, ...rest);
    } catch (e) {
      // A refusal over the icons may never cost the message: send it as given,
      // and leave buttons plain for an hour (the bot's owner may lack Premium).
      const why = String((e && (e.description || e.message)) || "");
      if (iconed && /emoji|icon|button/i.test(why)) {
        state.iconsPausedUntil = Date.now() + ICON_PAUSE_MS;
        log.warn(`[emoji] Telegram refused button icons (${why}); buttons stay plain for an hour`);
        return current.call(this, method, { ...payload, reply_markup: given.reply_markup }, ...rest);
      }
      throw e;
    }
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
 * The pack's number badges 1–20 → { "1": id, …, "20": id }. 1️⃣…9️⃣ and 🔟 are
 * found by character; 11–20 were all uploaded under 🔢, so the k-th 🔢 of the
 * set is 10+k (manifest n11…n20, uploaded in that order). The same rule as the
 * main bot's `npm run emoji:ids` (a character used twice goes to its uploads in
 * turn), so both bots read the same badge for the same number.
 */
function numberIdsOf(stickers) {
  const list = (stickers || []).filter((s) => s && /^\d+$/.test(String(s.custom_emoji_id || "")) && s.emoji);
  const out = {};
  for (let d = 1; d <= 9; d++) {
    const hit = list.find((s) => norm(s.emoji) === norm(`${d}\uFE0F\u20E3`));
    if (hit) out[String(d)] = String(hit.custom_emoji_id);
  }
  const ten = list.find((s) => norm(s.emoji) === norm("🔟"));
  if (ten) out["10"] = String(ten.custom_emoji_id);
  list
    .filter((s) => norm(s.emoji) === norm("🔢"))
    .slice(0, 10)
    .forEach((s, k) => {
      out[String(11 + k)] = String(s.custom_emoji_id);
    });
  return out;
}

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
  const packIds = {};
  for (const [k, v] of byChar) if (!NEVER.has(k)) packIds[k] = v.id;
  return { emojis, rankEmojis, packIds, numberIds: numberIdsOf(stickers), missing, packChars: [...byChar.values()].map((v) => v.char) };
}

/**
 * Read a custom-emoji pack from Telegram and store its emoji in the slots.
 * Throws when Telegram cannot open the pack. Slots the pack has no match for
 * keep what they had.
 */
async function importPack(telegram, name, Config) {
  const set = await telegram.getStickerSet(name);
  const r = mapPack(set && set.stickers);
  const $set = { emojiPack: name, packIds: r.packIds, numberIds: r.numberIds };
  for (const [k, v] of Object.entries(r.emojis)) $set[`emojis.${k}`] = v;
  for (const [k, v] of Object.entries(r.rankEmojis)) $set[`rankEmojis.${k}`] = v;
  await Config.get();
  await Config.updateOne({ _id: "dexvote" }, { $set });
  return { name, ...r };
}

/**
 * Every emoji of the stored pack, for an install that imported its pack before
 * `packIds` existed: reads the pack again and stores only that map, never the
 * slots (operator choices are kept). Does nothing once `packIds` is stored.
 */
async function ensurePackIds(telegram, Config) {
  const cfg = await Config.get();
  const has = (o) => o && Object.keys(o).length;
  if (!cfg.emojiPack || (has(cfg.packIds) && cfg.numberIds != null)) return null;
  const set = await telegram.getStickerSet(cfg.emojiPack);
  const { packIds, numberIds } = mapPack(set && set.stickers);
  await Config.updateOne({ _id: "dexvote" }, { $set: { packIds, numberIds } });
  return packIds;
}

module.exports = {
  numberIdsOf,
  premiumize,
  premiumizePayload,
  installPremiumEmoji,
  packName,
  mapPack,
  premiumMap,
  importPack,
  ensurePackIds,
  decorateMarkup,
  leadEmoji,
};
