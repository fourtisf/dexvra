// The buttons under a channel post about one token:
//
//   [ 🔥 Trending            ]   → our bot, straight into booking a trending
//   [ 👀 View Token ] [ 🚀 List your token ]   slot for THIS token; the token's
//                                              page on dexvra.io; the bot's
//                                              ordinary /start, sent for them
//
// Asked for with a Moontok post beside it ("Trending otomatis trending untuk
// token dengan CA postingan itu, terus website dan list your token sama aja
// kayak /start biasa"), then "list your token harusnya arahin ke bot sama
// otomatis kirim command /start dan website ganti ke view token". Labels are
// admin-editable (`post_buttons`, Channel Posts), field by field, like
// `group_start_buttons`.
//
// ⚠️ ONLY A BOT CAN PUT BUTTONS ON A MESSAGE. The premium userbot (GramJS)
// posts our premium-emoji posts and cannot attach any — Premium or not. So
// every post is sent as it always was, and the BOT then adds the buttons with
// editMessageReplyMarkup (channels/post.js `attachButtons`). Measured on the
// box: Telegram lets it.
//
// ⚠️ THE PREMIUM ICONS ARE OFF BY DEFAULT, AND THAT WAS MEASURED TOO. The first
// live post carried the keyboard with `icon_custom_emoji_id` on every button,
// Telegram accepted the edit without a word — and drew NO icon at all, so the
// buttons read "Trending" / "Website" with nothing in front. Bot API 9.4
// allows the icon only to a bot that owns a Fragment username, or, with an
// owner on Telegram Premium, in messages the bot sends DIRECTLY to a private
// chat, group or supergroup. A channel post is neither half of the second rule
// (the same rule as custom emoji in text), so in a channel it takes a Fragment
// username. Until the bot has one, the labels carry the plain emoji, which every
// client draws. `POST_BUTTON_ICONS=1` turns the icons on, for a bot that does.
const { SITE_URL, BOT_USERNAME } = require("../config/constants");
const dexvra = require("../../../shared/emoji/dexvraIds");

// Blank is ON (the raid/sourceFlag rule): only an explicit 0/false/off turns
// the buttons off.
const enabled = () => !/^(0|false|off|no)$/i.test(String(process.env.POST_BUTTONS == null ? "" : process.env.POST_BUTTONS).trim());

// Only an explicit 1/true/on/yes turns the premium icons on (see the header:
// a channel needs a Fragment username for them, and a bot without one gets a
// keyboard with no emoji at all).
const iconsOn = () => /^(1|true|on|yes)$/i.test(String(process.env.POST_BUTTON_ICONS == null ? "" : process.env.POST_BUTTON_ICONS).trim());

// key → [the Dexvra pack emoji shown as the icon, the plain emoji in the label
// when no icon is shown, the default label]. One table, so the icon and its
// fallback cannot drift apart.
const BUTTONS = {
  trending: { icon: "fire", plain: "🔥", label: "Trending" },
  website: { icon: "eyes", plain: "👀", label: "View Token" },
  list: { icon: "rocket", plain: "🚀", label: "List your token" },
};
const ORDER = ["trending", "website", "list"];

// The labels the template shipped with before "View Token". A saved copy still
// reading exactly that is the old default saved with the rest, and gives way —
// anything else an operator wrote is kept.
const OLD_DEFAULT = "Trending|Website|List your token";

function labels() {
  let parts = [];
  try {
    const saved = String(require("../templates").t("post_buttons") || "");
    parts = (saved.trim() === OLD_DEFAULT ? "" : saved).split("|");
  } catch (_) {}
  const out = {};
  ORDER.forEach((k, i) => {
    out[k] = String(parts[i] || "").trim().slice(0, 48) || BUTTONS[k].label;
  });
  return out;
}

const botName = () => {
  const b = String(BOT_USERNAME || "").replace(/^@/, "").trim();
  return /^[A-Za-z0-9_]{4,32}$/.test(b) ? b : null;
};

// ── The trending deep link ──────────────────────────────────────────────────
// t.me/<bot>?start=tr_<chain>_<address>. Telegram allows only [A-Za-z0-9_-] in
// a start payload, at most 64 characters. ⚠️ NEVER LOWERCASED: a base58 mint is
// case-sensitive, and start.js lowercases every other payload — so this one is
// matched on the RAW payload, before that. An address that does not fit (a Sui
// coin type carries "::") falls back to the plain trending screen, which asks
// for the CA: a button that opens the right screen one step early beats none.
const TREND_PREFIX = "tr_";
const PAYLOAD_RE = /^[A-Za-z0-9_-]{1,64}$/;

function trendingPayload(chain, address) {
  const c = String(chain || "").trim();
  const a = String(address || "").trim();
  if (!/^[a-z0-9]+$/.test(c) || !/^[A-Za-z0-9_-]+$/.test(a)) return null;
  const p = `${TREND_PREFIX}${c}_${a}`;
  return PAYLOAD_RE.test(p) ? p : null;
}

/** The raw /start payload → {chain, address}, or null. The chain is the text
 *  up to the first "_" after the prefix (no chain key has one); the rest is the
 *  address, case kept. */
function parseTrendingPayload(raw) {
  const s = String(raw || "").trim();
  if (!s.startsWith(TREND_PREFIX) || !PAYLOAD_RE.test(s)) return null;
  const rest = s.slice(TREND_PREFIX.length);
  const i = rest.indexOf("_");
  if (i < 1) return null;
  const chain = rest.slice(0, i);
  const address = rest.slice(i + 1);
  if (!/^[a-z0-9]+$/.test(chain) || !address) return null;
  return { chain, address };
}

// "List your token" opens the bot AND sends /start for them: a bare t.me/<bot>
// link only opens the chat (somebody who has used the bot before lands on the
// old conversation with nothing sent), while a ?start= link makes Telegram send
// "/start <payload>" by itself. This payload is the ordinary home screen
// (start.js DEEP_LINKS.home).
const HOME_PAYLOAD = "home";

const httpsUrl = (u) => (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u) ? u : null);

/**
 * The keyboard for a post about `coin` ({chain, address, siteUrl?}), or null
 * when the buttons are off or there is nothing valid to link. A malformed URL
 * makes Telegram reject the WHOLE edit, so every link is checked here.
 */
function forCoin(coin) {
  if (!enabled() || !coin || !coin.chain || !coin.address) return null;
  const L = labels();
  const bot = botName();
  const btn = (key, url) => {
    if (!httpsUrl(url)) return null;
    const id = iconsOn() ? dexvra.idOf(BUTTONS[key].icon) : null;
    return id
      ? { text: L[key], url, icon_custom_emoji_id: String(id) }
      : { text: `${BUTTONS[key].plain} ${L[key]}`, url };
  };
  const payload = bot ? trendingPayload(coin.chain, coin.address) : null;
  const trending = bot ? btn("trending", `https://t.me/${bot}?start=${payload || "trending"}`) : null;
  const site = btn("website", coin.siteUrl || `${String(SITE_URL || "").replace(/\/+$/, "")}/token/${coin.chain}/${coin.address}`);
  const list = bot ? btn("list", `https://t.me/${bot}?start=${HOME_PAYLOAD}`) : null;
  const rows = [];
  if (trending) rows.push([trending]);
  const second = [site, list].filter(Boolean);
  if (second.length) rows.push(second);
  return rows.length ? { inline_keyboard: rows } : null;
}

/** The same keyboard with no premium icons: each label carries its plain
 *  emoji instead. Used when Telegram refuses or drops the icons. */
function plainCopy(kb) {
  if (!kb || !Array.isArray(kb.inline_keyboard)) return kb;
  const plainOf = new Map(Object.values(BUTTONS).map((b) => [String(dexvra.idOf(b.icon) || ""), b.plain]));
  return {
    inline_keyboard: kb.inline_keyboard.map((row) =>
      row.map((b) => {
        if (!b || !b.icon_custom_emoji_id) return b;
        const { icon_custom_emoji_id: id, ...rest } = b;
        const plain = plainOf.get(String(id));
        return { ...rest, text: plain ? `${plain} ${rest.text}` : rest.text };
      }),
    ),
  };
}

const hasIcons = (kb) => !!(kb && Array.isArray(kb.inline_keyboard) && kb.inline_keyboard.some((r) => r.some((b) => b && b.icon_custom_emoji_id)));

module.exports = { forCoin, plainCopy, hasIcons, trendingPayload, parseTrendingPayload, enabled, iconsOn, BUTTONS, TREND_PREFIX, HOME_PAYLOAD, OLD_DEFAULT };
