// Dexvra's premium emoji as the ICON of an inline button — what the Fourtis bot
// shows on its menu ("saya ingin semua fitur bot kaya gni emojinya juga harus
// premium"), for the main bot, the admin bot and the trade bot alike.
//
// Bot API 9.4 gave InlineKeyboardButton an `icon_custom_emoji_id`: the client
// draws that custom emoji in front of the button's text. A bot may use it on the
// same terms as a custom emoji in a message's text — in a private chat, a group
// or a supergroup, when the bot's OWNER (@BotFather) has Telegram Premium (or
// the bot owns a Fragment username). A channel is in neither half of the rule,
// so a channel post's buttons stay plain (channels/postButtons.js says so).
//
// What this module does, and nothing else: a button whose label STARTS with an
// emoji the pack has ("🤝 Crew +10") becomes { text: "Crew +10",
// icon_custom_emoji_id: <Dexvra's 🤝> }. The emoji leaves the text, or a reader
// would see the icon and the same emoji beside it.
//
//   • a label that is ONLY an emoji ("◀", "🔼") is left alone: a button must
//     carry text, and an icon over a copy of itself is the doubling above;
//   • a trailing emoji ("Next ▶") is left alone: the icon is drawn in FRONT;
//   • a button that already has an icon keeps it;
//   • which emoji: BUTTON_KEYS first (what a character means on a button, where
//     that differs from the text — "✖ Close" is the red cross, while in a
//     sentence the bots keep ✖ plain because the pack's ✖ is the X logo), then
//     the calling bot's own meaning (the main bot's idInContext, the trade bot's
//     tradeIdForChar), so 🟢 is a status dot on a button exactly as in text.
//
// ⚠️ A BUTTON THAT LOST ITS ICON HAS LOST ITS EMOJI TOO. If the owner has no
// Premium, Telegram strips the icon — or keeps it and draws nothing — and the
// label then reads "Crew +10" with nothing in front. So the caller reads the
// message Telegram ECHOES (`verdict`): custom emoji the text carried that came
// back stripped, or icons that came back missing, both mean "this bot may not
// use custom emoji" — and the caller puts the plain labels back on that message
// and stops decorating buttons for a while (`gate`). The text signal matters as
// much as the icon one: it is the one Telegram is known to strip.
//
// Pure apart from the published ids (shared/emoji/dexvraIds.js). Nothing
// published → every markup comes back exactly as given.

const dexvra = require("./dexvraIds");

const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;
const EMOJI = /\p{Extended_Pictographic}|⃣|[\u{1F1E6}-\u{1F1FF}]/u;
const strip = (s) => String(s == null ? "" : s).replace(/️/g, "");

// What a character means ON A BUTTON, where that is not what the bot means by
// it in a sentence (or where the sentence never needs it). Keyed stripped, by
// pack id — resolved through dexvra.idOf, so a new entry is live after a deploy
// with no `npm run emoji:ids`.
const BUTTON_KEYS = {
  "✖": "cross",   // "✖ Close", "✖ Cancel" — the pack's ✖ is the X logo
  "◀": "back",    // "◀ Prev"
  "🕘": "clock",  // "🕘 Post time"
  "🙋": "crew",   // "🙋 Count me in" — joining the raid crew
  "↕": "ruler",   // "↕️ H−" — the banner editor's height nudge (as 📏 the box size)
};

/** A label that starts with an emoji → { g, rest }; null when it does not, or when nothing would be left. */
function lead(text) {
  if (typeof text !== "string" || !seg) return null;
  const t = text.replace(/^\s+/, "");
  if (!t) return null;
  const first = seg.segment(t)[Symbol.iterator]().next().value;
  // a stand-in (𝕏 ✓ ◎ ⧫ ⟠) is an icon too: "𝕏 Open the post", "✓ Ethereum"
  if (!first || !(EMOJI.test(first.segment) || dexvra.STAND_INS[strip(first.segment)])) return null;
  const rest = t.slice(first.segment.length).replace(/^[\s️]+/, "");
  if (!rest.trim()) return null;
  return { g: first.segment, rest };
}

/** The icon for a button's leading emoji: BUTTON_KEYS, then the bot's own lookup. */
function buttonIdFor(g, rest, idFor) {
  const key = BUTTON_KEYS[strip(g)];
  if (key) {
    const id = dexvra.idOf(key);
    if (id) return id;
  }
  // a stand-in means what its key says, whichever bot is asking (an icon
  // replaces the character, so nothing here swaps it)
  const sub = dexvra.standIn(g);
  if (sub) return sub.id;
  return typeof idFor === "function" ? idFor(g, rest) || null : null;
}

/** A reply_markup given as an object or as JSON → the object, or null. */
function asObject(markup) {
  if (markup && typeof markup === "object") return markup;
  if (typeof markup !== "string" || !markup) return null;
  try { const o = JSON.parse(markup); return o && typeof o === "object" ? o : null; } catch { return null; }
}

/**
 * Pure: `{ markup, n }` — the inline keyboard with an icon on every button whose
 * label starts with an emoji the lookup knows, and how many it decorated. With
 * nothing to decorate the caller's markup comes back as the same value.
 */
function decorateMarkup(markup, idFor) {
  const m = asObject(markup);
  // (`loaded()` is a shortcut, not the guarantee: with nothing published every
  // lookup answers null anyway — dexvra.idOf and the bots' own lookups)
  if (!m || !Array.isArray(m.inline_keyboard) || !dexvra.loaded()) return { markup, n: 0 };
  let n = 0;
  const rows = m.inline_keyboard.map((row) => (Array.isArray(row) ? row.map((b) => {
    if (!b || typeof b !== "object" || b.icon_custom_emoji_id) return b;
    const l = lead(b.text);
    if (!l) return b;
    const id = buttonIdFor(l.g, l.rest, idFor);
    if (!id) return b;
    n++;
    return { ...b, text: l.rest, icon_custom_emoji_id: String(id) };
  }) : row));
  return n ? { markup: { ...m, inline_keyboard: rows }, n } : { markup, n: 0 };
}

/** How many buttons of a markup carry an icon. */
function iconCount(markup) {
  const m = asObject(markup);
  if (!m || !Array.isArray(m.inline_keyboard)) return 0;
  let n = 0;
  for (const row of m.inline_keyboard) for (const b of Array.isArray(row) ? row : []) if (b && b.icon_custom_emoji_id) n++;
  return n;
}

/** How many custom emoji a payload (or an echoed Message) carries in its text or caption. */
function customCount(o) {
  if (!o || typeof o !== "object") return 0;
  let n = 0;
  for (const f of ["entities", "caption_entities"]) for (const e of Array.isArray(o[f]) ? o[f] : []) if (e && e.type === "custom_emoji") n++;
  if (o.parse_mode === "HTML") for (const f of ["text", "caption"]) if (typeof o[f] === "string") n += (o[f].match(/<tg-emoji\b/gi) || []).length;
  return n;
}

/**
 * What Telegram's echo says about the custom emoji a send carried:
 *   "dropped" — custom emoji in the text came back stripped, or every icon came
 *               back missing: this bot may not use custom emoji here;
 *   "kept"    — they came back;
 *   "unknown" — nothing to tell from (no echo, an inline message's `true`, a
 *               send that carried neither).
 */
function verdict(sent, echo) {
  if (!echo || typeof echo !== "object") return "unknown";
  const custom = customCount(sent);
  if (custom > 0 && customCount(echo) === 0) return "dropped";
  const icons = sent && sent.reply_markup ? iconCount(sent.reply_markup) : 0;
  if (icons > 0) {
    const back = asObject(echo.reply_markup);
    if (back && Array.isArray(back.inline_keyboard)) return iconCount(back) === 0 ? "dropped" : "kept";
  }
  return custom > 0 ? "kept" : "unknown";
}

/**
 * A pause per bot (keyed by whatever the caller names it — never logged), set
 * when a bot's echo says it may not use custom emoji, so the next messages go
 * out with plain labels instead of each needing its icons taken back.
 */
function gate({ pauseMs = 60 * 60 * 1000, warn = (m) => console.warn(m) } = {}) {
  const until = new Map();
  const warned = new Set();
  return {
    open: (key = "") => Date.now() >= (until.get(String(key)) || 0),
    close(key = "", why = "") {
      until.set(String(key), Date.now() + pauseMs);
      if (warned.has(String(key))) return;
      warned.add(String(key));
      warn(`[emoji] the Dexvra icons on buttons were not kept (${String(why).slice(0, 120)}) — buttons show their plain emoji for ${Math.round(pauseMs / 60000)} min. A bot may use custom emoji on a button only when its OWNER (@BotFather) has Telegram Premium.`);
    },
    _reset() { until.clear(); warned.clear(); },
  };
}

const off = (name) => /^(0|false|off|no)$/i.test(String(process.env[name] || "").trim());

module.exports = { lead, buttonIdFor, decorateMarkup, iconCount, customCount, verdict, gate, off, BUTTON_KEYS, EMOJI };
