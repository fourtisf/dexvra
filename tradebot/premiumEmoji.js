// Dexvra's premium emoji in the trade bot's messages.
//
// The trade bot writes its emoji in code (i18n.js, telegram.js…), as plain
// characters. With the Dexvra emoji sets published (shared/emoji/dexvraIds.js,
// written by `npm run emoji:ids` in bot/), each emoji in a message's TEXT is
// sent as the Dexvra custom emoji for what the trade bot means by it — 🟢 its
// status dot, 🔷 Arbitrum's mark — as <tg-emoji emoji-id="…">🟢</tg-emoji>.
// The character stays inside the tag, so a viewer without Premium, a client that
// cannot draw it, and a bot owner without Premium all still see the plain emoji.
//
// What is never touched:
//   • a message that is not to a PRIVATE chat (a bot may send custom emoji in a
//     private chat when its owner has Premium; a channel is in neither half of
//     Telegram's rule, and the trade bot's ops report goes to one);
//   • anything inside <code>, <pre>, <a> or an existing <tg-emoji> — an address,
//     a link's text, an emoji already chosen;
//   • tags and their attributes (only text between tags is read);
//   • a button LABEL's own text (a label carries no entities). A button gets an
//     ICON instead: its leading emoji becomes `icon_custom_emoji_id`
//     (shared/emoji/buttonIcons.js — "✖ Cancel" is the red cross there), in a
//     private chat, on the same owner rule; if Telegram's echo says the custom
//     emoji were not kept, that message gets its plain labels back and buttons
//     stay plain for an hour (TRADEBOT_BUTTON_ICONS=0 turns the icons off);
//   • ✖, which the trade bot means as "Cancel" and the pack draws as the X logo.
//
// Nothing published (or DEXVRA_EMOJI=0, or TRADEBOT_PREMIUM_EMOJI=0) → the text
// is returned exactly as it was given.

const dexvra = require('../shared/emoji/dexvraIds');

// the HTML walker has one owner, shared with the main and admin bots
const { premiumize, MAX_PER_MESSAGE } = require('../shared/emoji/premiumize');
const off = () => /^(0|false|off|no)$/i.test(String(process.env.TRADEBOT_PREMIUM_EMOJI || '').trim());
const bi = require('../shared/emoji/buttonIcons');
// closed when Telegram's echo says this bot may not use custom emoji (its owner
// has no Premium): the next messages go out with their plain button labels
const buttons = bi.gate();

// "this message carried custom emoji Telegram would not take": then the plain
// text is sent instead, and the trade bot stops trying for a while
let pausedUntil = 0;
let warned = false;
const PAUSE_MS = 60 * 60 * 1000;

/** Is this send a candidate: HTML, to a private chat, and anything published? */
function applies(method, body) {
  if (off() || Date.now() < pausedUntil || !dexvra.loaded()) return false;
  if (!body || body.parse_mode !== 'HTML') return false;
  if (!/^(sendMessage|editMessageText|sendPhoto|sendAnimation|sendVideo|sendDocument|editMessageCaption)$/.test(method)) return false;
  const chat = Number(body.chat_id);
  return Number.isFinite(chat) && chat > 0;
}

/** The body to send: the text (or caption) with Dexvra's emoji, or the body itself. */
function decorate(method, body) {
  if (!applies(method, body)) return body;
  const field = typeof body.text === 'string' ? 'text' : typeof body.caption === 'string' ? 'caption' : null;
  if (!field) return body;
  const next = premiumize(body[field], dexvra.tradeIdForChar);
  return next === body[field] ? body : { ...body, [field]: next };
}

/** The body with Dexvra's icon on every button whose label starts with an emoji the pack has. */
function decorateButtons(method, body) {
  if (!body || body.reply_markup == null) return body;
  if (off() || bi.off('TRADEBOT_BUTTON_ICONS') || Date.now() < pausedUntil || !buttons.open() || !dexvra.loaded()) return body;
  const chat = Number(body.chat_id);
  if (!Number.isFinite(chat) || chat <= 0) return body; // a private chat, as for the text
  const r = bi.decorateMarkup(body.reply_markup, (g) => dexvra.tradeIdForChar(g));
  return r.n ? { ...body, reply_markup: r.markup } : body;
}

/** The text and the buttons, decorated where they apply. */
const decorateAll = (method, body) => decorateButtons(method, decorate(method, body));

/**
 * What Telegram echoed for a decorated send: "dropped" closes the button icons
 * (the caller then puts the plain labels back on that message).
 */
function afterSend(sent, result) {
  const v = bi.verdict(sent, result);
  if (v === 'dropped') buttons.close('', "Telegram's echo came back without the custom emoji");
  return v;
}

/** A refusal that is about the custom emoji (not about the message), or about a button's icon. */
function isEmojiRefusal(j) {
  return !!(j && !j.ok && j.error_code === 400 && /emoji|entit|tg-emoji|icon/i.test(String(j.description || '')));
}

/** Telegram refused the custom emoji: say so once, and send plain for an hour. */
function pause(j) {
  const why = String(j && j.description || '');
  // an icon refused (and nothing said about the text's emoji): only the buttons stop
  if (/icon/i.test(why) && !/emoji|entit|tg-emoji/i.test(why)) { buttons.close('', why); return; }
  pausedUntil = Date.now() + PAUSE_MS;
  if (!warned) {
    warned = true;
    console.warn(`[emoji] Telegram refused the Dexvra premium emoji (${String(j && j.description || '').slice(0, 120)}) — the trade bot sends plain emoji for an hour. A bot may send custom emoji in a private chat only when its OWNER (@BotFather) has Telegram Premium.`);
  }
}

module.exports = { premiumize, decorate, decorateButtons, decorateAll, afterSend, isEmojiRefusal, pause, applies, buttons, MAX_PER_MESSAGE, _reset: () => { pausedUntil = 0; warned = false; buttons._reset(); } };
