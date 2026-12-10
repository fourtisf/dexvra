// Dexvra's premium emoji in every message the main bot and the admin bot
// write IN CODE — the text no template carries.
//
// Templates already promote their own emoji at render (templates.js
// promoteTemplate). What was left plain is everything written as a string in a
// handler: "✅ Saved", "⚠️ That address is not valid", every admin-bot screen.
// This is the transport half: every send goes through Telegraf's callApi, so
// the one place to decide is there, the way the trade bot decides in its tg().
//
// What is decorated, and how:
//   • parse_mode HTML      → <tg-emoji emoji-id="…">✅</tg-emoji> (shared/emoji/premiumize)
//   • no parse_mode, no entities → a custom_emoji entity over each emoji (premium.promoteEmoji)
// The character stays the same either way, so a reader without Premium, and a
// bot whose OWNER has no Premium, still sees the plain emoji: Telegram strips a
// custom emoji it will not draw rather than refusing the message.
//
// What is NEVER decorated:
//   • a chat that may not carry a bot's custom emoji. Telegram allows them in
//     private chats, groups and supergroups when the bot's owner has Premium; a
//     CHANNEL is in neither half of the rule (channel posts go through the
//     GramJS premium account). A channel and a supergroup share the -100… id
//     shape, so a negative id is decorated only once an update from that chat
//     has said it is a group (`noteChat`); anything else is left alone;
//   • a payload that already carries entities, or Markdown — a template or a
//     project's own text, which keep the emoji they were given;
//   • a payload marked `dexvraPlainEmoji` — a template render (payloadArgs,
//     already promoted at render; its {vars} are never rewritten). The marker
//     is always stripped before the request goes out;
//   • button labels: Telegram draws no custom emoji on a button;
//   • ✖ and 🔢, which this code means as "close" and "a number" while the pack
//     draws the X logo and the number 11 (MAIN_BOT in scripts/emoji/emoji.js,
//     the one owner of what the main bot means by a character).
//
// ⚠️ A REFUSAL MAY NEVER COST THE MESSAGE. A 400 that names emoji or entities is
// answered by sending the payload exactly as the caller gave it; one that names
// EMOJI pauses the decoration for an hour, with one warning. Anything else is
// thrown exactly as before.
//
// A payload marked `dexvraContent` is a composed message — the admin broadcast
// and the paid Mass DM, with its preview: its entities are not left alone — another pack's premium
// emoji in it takes Dexvra's of the same character (templates.upgradeLegacy),
// and its plain emoji are promoted around the entities it already has.
// ("semua emoji non premium atau premium lama d ganti dengan emoji dexvra")
//
// Nothing published (shared/emoji/dexvraIds.js), DEXVRA_EMOJI=0 or
// BOT_PREMIUM_EMOJI=0 → every payload goes out exactly as given (less the marker).

const dexvra = require("../../../shared/emoji/dexvraIds");
const { premiumize, MAX_PER_MESSAGE } = require("../../../shared/emoji/premiumize");
const premium = require("../premium");

const MARK = "dexvraPlainEmoji";
const CONTENT = "dexvraContent";
const INSTALLED = Symbol.for("dexvra.premiumOut");
const TEXT_METHODS = new Set(["sendMessage", "editMessageText"]);
const CAPTION_METHODS = new Set(["sendPhoto", "sendAnimation", "sendVideo", "sendDocument", "sendAudio", "sendVoice", "editMessageCaption"]);
const PAUSE_MS = 60 * 60 * 1000;
const MAX_GROUPS = 5000;

const off = () => /^(0|false|off|no)$/i.test(String(process.env.BOT_PREMIUM_EMOJI || "").trim());

let pausedUntil = 0;
let warned = false;
const groups = new Set();

/** The main bot's meaning of a character (MAIN_BOT, then the first upload), or null.
 *  ✖ and 🔢 are null there (MAIN_BOT): this code means "close" and "a number". */
// as the main bot means the character, in its context: a cross in front of an X
// link is the X logo (templates.js idInContext — one owner for templates and code)
const idFor = (g, after, url, before) => require("../templates").idInContext(g, after, url, before);

/** Remember a chat an update came from, when it is a group (a channel never is). */
function noteChat(chat) {
  if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) return;
  const id = String(chat.id);
  if (groups.has(id)) return;
  if (groups.size >= MAX_GROUPS) groups.delete(groups.values().next().value);
  groups.add(id);
}

/** May a bot's custom emoji go to this chat? */
// (an "@channel" username and an inline message's missing chat_id are both NaN
// here, so neither needs a guard of its own)
function chatAllows(chatId) {
  const n = Number(chatId);
  if (!Number.isFinite(n) || n === 0) return false;
  return n > 0 || groups.has(String(chatId));
}

/**
 * Pure apart from the published ids: what to send for (method, payload).
 * `{ body, plain, decorated }` — `plain` is the caller's payload less the marker.
 */
function prepare(method, payload) {
  if (!payload || typeof payload !== "object") return { body: payload, plain: payload, decorated: false };
  let plain = payload;
  const content = payload[CONTENT] === true;
  if (MARK in payload || CONTENT in payload) {
    plain = { ...payload };
    delete plain[MARK];
    delete plain[CONTENT];
    if (MARK in payload) return { body: plain, plain, decorated: false };
  }
  const isText = TEXT_METHODS.has(method), isCap = CAPTION_METHODS.has(method);
  if (!isText && !isCap) return { body: plain, plain, decorated: false };
  if (off() || Date.now() < pausedUntil || !dexvra.loaded()) return { body: plain, plain, decorated: false };
  if (!chatAllows(payload.chat_id)) return { body: plain, plain, decorated: false };
  const field = isText ? "text" : "caption";
  const entField = isText ? "entities" : "caption_entities";
  const value = payload[field];
  if (typeof value !== "string" || !value) return { body: plain, plain, decorated: false };
  const mode = plain.parse_mode;
  const upgrade = (v) => (content ? require("../templates").upgradeLegacy(v) : v);
  if (mode === "HTML") {
    const next = premiumize(upgrade(value), idFor, MAX_PER_MESSAGE);
    return next === value ? { body: plain, plain, decorated: false } : { body: { ...plain, [field]: next }, plain, decorated: true };
  }
  if (mode) return { body: plain, plain, decorated: false }; // Markdown / MarkdownV2
  const ents = plain[entField];
  const has = Array.isArray(ents) ? ents.length > 0 : ents != null;
  if (has && !content) return { body: plain, plain, decorated: false };
  const r = premium.promoteEmoji(upgrade({ text: value, entities: has ? ents : [] }), idFor, MAX_PER_MESSAGE);
  if (!r || !Array.isArray(r.entities) || !r.entities.length || r.entities === ents) return { body: plain, plain, decorated: false };
  return { body: { ...plain, [entField]: r.entities }, plain, decorated: true };
}

const describe = (err) => {
  const r = (err && err.response) || err || {};
  return { code: r.error_code || (err && err.code), text: String(r.description || (err && err.message) || "") };
};
/** A 400 about the custom emoji or the entities we added (not about the message itself). */
const isRefusal = (err) => {
  const d = describe(err);
  return d.code === 400 && /emoji|entit/i.test(d.text);
};

function pause(err) {
  pausedUntil = Date.now() + PAUSE_MS;
  if (warned) return;
  warned = true;
  const msg = `[emoji] Telegram refused the Dexvra premium emoji (${describe(err).text.slice(0, 120)}) — the bots send plain emoji for an hour. A bot may send custom emoji in private chats and groups only when its OWNER (@BotFather) has Telegram Premium.`;
  try { require("./logger").warn(msg); } catch { console.warn(msg); }
}

/** Route one Telegraf Telegram client's sends through the decorator (idempotent). */
function install(telegram) {
  if (!telegram || typeof telegram.callApi !== "function" || telegram[INSTALLED]) return telegram;
  const orig = telegram.callApi.bind(telegram);
  telegram.callApi = async function (method, payload, opts) {
    const p = prepare(method, payload);
    if (!p.decorated) return orig(method, p.body, opts);
    try {
      return await orig(method, p.body, opts);
    } catch (err) {
      if (!isRefusal(err)) throw err;
      if (/emoji/i.test(describe(err).text)) pause(err);
      return orig(method, p.plain, opts);
    }
  };
  telegram[INSTALLED] = true;
  return telegram;
}

/** First middleware: note group chats, and decorate this update's own client. */
function middleware() {
  return (ctx, next) => {
    try {
      noteChat(ctx.chat || (ctx.myChatMember && ctx.myChatMember.chat));
      install(ctx.telegram);
    } catch { /* decoration is never a reason to drop an update */ }
    return next();
  };
}

/** Mark an extra as content the decorator must leave alone. */
const keepPlain = (extra = {}) => ({ ...extra, [MARK]: true });
/** Mark an extra as the operator's own composition: its emoji all become Dexvra's. */
const dexvraContent = (extra = {}) => ({ ...extra, [CONTENT]: true });

module.exports = { install, middleware, prepare, noteChat, chatAllows, keepPlain, dexvraContent, idFor, MARK, CONTENT, isRefusal, _reset: () => { pausedUntil = 0; warned = false; groups.clear(); } };
