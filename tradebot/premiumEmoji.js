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
//   • button labels (reply_markup): Telegram draws no custom emoji on a button;
//   • ✖, which the trade bot means as "Cancel" and the pack draws as the X logo.
//
// Nothing published (or DEXVRA_EMOJI=0, or TRADEBOT_PREMIUM_EMOJI=0) → the text
// is returned exactly as it was given.

const dexvra = require('../shared/emoji/dexvraIds');

// Telegram's own ceiling on custom emoji in one message
const MAX_PER_MESSAGE = 100;
const SKIP_TAGS = new Set(['code', 'pre', 'a', 'tg-emoji']);
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
const off = () => /^(0|false|off|no)$/i.test(String(process.env.TRADEBOT_PREMIUM_EMOJI || '').trim());

/**
 * Pure: an HTML message text → the same text with each emoji the lookup knows
 * wrapped as a custom emoji. `idFor(grapheme)` returns an id or null.
 */
function premiumize(html, idFor, max = MAX_PER_MESSAGE) {
  if (typeof html !== 'string' || !html || !seg) return html;
  const parts = html.split(/(<[^>]*>)/);
  const depth = new Map();
  let skipping = 0, used = 0, changed = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (p[0] === '<') {
      const m = /^<\s*(\/)?\s*([a-zA-Z][\w-]*)/.exec(p);
      if (m && SKIP_TAGS.has(m[2].toLowerCase())) {
        const name = m[2].toLowerCase();
        const d = depth.get(name) || 0;
        if (m[1]) { if (d > 0) { depth.set(name, d - 1); skipping--; } }
        else if (!/\/\s*>$/.test(p)) { depth.set(name, d + 1); skipping++; }
      }
      continue;
    }
    if (skipping > 0 || used >= max) continue;
    let out = '';
    for (const { segment } of seg.segment(p)) {
      const id = used < max ? idFor(segment) : null;
      if (id) { out += `<tg-emoji emoji-id="${id}">${segment}</tg-emoji>`; used++; changed = true; }
      else out += segment;
    }
    parts[i] = out;
  }
  return changed ? parts.join('') : html;
}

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

/** A refusal that is about the custom emoji (not about the message). */
function isEmojiRefusal(j) {
  return !!(j && !j.ok && j.error_code === 400 && /emoji|entit|tg-emoji/i.test(String(j.description || '')));
}

/** Telegram refused the custom emoji: say so once, and send plain for an hour. */
function pause(j) {
  pausedUntil = Date.now() + PAUSE_MS;
  if (!warned) {
    warned = true;
    console.warn(`[emoji] Telegram refused the Dexvra premium emoji (${String(j && j.description || '').slice(0, 120)}) — the trade bot sends plain emoji for an hour. A bot may send custom emoji in a private chat only when its OWNER (@BotFather) has Telegram Premium.`);
  }
}

module.exports = { premiumize, decorate, isEmojiRefusal, pause, applies, MAX_PER_MESSAGE, _reset: () => { pausedUntil = 0; warned = false; } };
