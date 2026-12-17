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
//   • the TEXT of a payload marked `dexvraPlainEmoji` — a template render
//     (payloadArgs), already promoted at render, {vars} included. Only an emoji
//     left plain (text a caller appended after the render) gets the same final
//     pass (templates.promoteRendered). The marker is always stripped;
//   • a button LABEL's own text (a label carries no entities). What a button gets
//     instead is an ICON: its leading emoji becomes `icon_custom_emoji_id`
//     (shared/emoji/buttonIcons.js), in the same chats and with the same owner
//     rule as the text — and if Telegram's echo says the custom emoji were not
//     kept, that message gets its plain labels back and buttons stay plain for an
//     hour (BOT_BUTTON_ICONS=0 turns the icons off);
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
const bi = require("../../../shared/emoji/buttonIcons");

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
// a pause per BOT (the admin process holds two: the admin bot and the main bot's
// client) for the icons on buttons, closed when a bot's echo says it may not use
// custom emoji — its owner has no Premium
const buttons = bi.gate({ warn: (m) => { try { require("./logger").warn(m); } catch { console.warn(m); } } });
// the bot's numeric id, the part of a token before the colon: public (it is the
// bot's user id), so it may name the bot in a log line — the secret never does
const botKey = (telegram) => String((telegram && telegram.token) || "").split(":")[0];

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
 * `{ body, plain, decorated, icons }` — `plain` is the caller's payload less the
 * marker (its buttons as the caller wrote them), `decorated` says the TEXT was
 * given custom emoji, `icons` how many buttons were given one. A template render
 * (`dexvraPlainEmoji`) keeps its text, and its buttons still get their icons:
 * the marker is about the {vars} in the text, and a label is our own words.
 */
function prepare(method, payload, key = "") {
  const t = prepareText(method, payload);
  const b = t.body;
  if (!b || typeof b !== "object" || b.reply_markup == null) return { ...t, icons: 0 };
  if (off() || bi.off("BOT_BUTTON_ICONS") || Date.now() < pausedUntil || !buttons.open(key) || !chatAllows(b.chat_id)) return { ...t, icons: 0 };
  const r = bi.decorateMarkup(b.reply_markup, idFor);
  if (!r.n) return { ...t, icons: 0 };
  return { body: { ...b, reply_markup: r.markup }, plain: t.plain, decorated: t.decorated, icons: r.n };
}

// the text half: what to send for (method, payload) before any button is looked at
function prepareText(method, payload) {
  if (!payload || typeof payload !== "object") return { body: payload, plain: payload, decorated: false };
  let plain = payload;
  const content = payload[CONTENT] === true;
  const marked = MARK in payload;
  if (marked || CONTENT in payload) {
    plain = { ...payload };
    delete plain[MARK];
    delete plain[CONTENT];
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
  // A template render: already promoted at render (templates.render's final
  // pass — its {vars} included). What can still be plain is text a caller
  // appended AFTER the render, so the same final pass runs on what is left. The
  // legacy HTML shape keeps its own rule, as at render.
  if (marked) {
    if (mode) return { body: plain, plain, decorated: false };
    const ents = Array.isArray(plain[entField]) ? plain[entField] : [];
    const r = require("../templates").promoteRendered({ text: value, entities: ents });
    if (!r || !Array.isArray(r.entities) || r.entities.length === ents.length) return { body: plain, plain, decorated: false };
    // the TEXT too: a stand-in (𝕏 → ✖️) is swapped, and the entities are measured on it
    return { body: { ...plain, [field]: String(r.text), [entField]: r.entities }, plain, decorated: true };
  }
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
  return { body: { ...plain, [field]: String(r.text), [entField]: r.entities }, plain, decorated: true };
}

const describe = (err) => {
  const r = (err && err.response) || err || {};
  return { code: r.error_code || (err && err.code), text: String(r.description || (err && err.message) || "") };
};
/** A 400 about the custom emoji or the entities we added (not about the message itself);
 *  with icons on the buttons, one that names the icon too. */
const isRefusal = (err, icons = false) => {
  const d = describe(err);
  return d.code === 400 && (/emoji|entit/i.test(d.text) || (icons && /icon/i.test(d.text)));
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
  const key = botKey(telegram);
  telegram.callApi = async function (method, payload, opts) {
    const p = prepare(method, payload, key);
    // a send that carries custom emoji of any origin (a template's, or ours) is
    // read back: Telegram's echo is the one place that says whether the owner
    // has Premium, and the icons on buttons follow the same rule
    const carries = p.icons > 0 || bi.customCount(p.body) > 0;
    if (!p.decorated && !p.icons && !carries) return orig(method, p.body, opts);
    let res;
    try {
      res = await orig(method, p.body, opts);
    } catch (err) {
      if (!(p.decorated || p.icons) || !isRefusal(err, p.icons > 0)) throw err;
      const text = describe(err).text;
      if (/emoji/i.test(text)) pause(err);
      else if (p.icons) buttons.close(key, `bot ${key}: ${text}`);
      return orig(method, p.plain, opts);
    }
    // ⚠️ ONLY WHERE A BOT MAY CARRY CUSTOM EMOJI. A channel strips a bot's custom
    // emoji whoever its owner is, so an echo from a channel says nothing about
    // Premium. Read as one, every DexVote channel post that fell back to the Bot
    // API (bot/src/dexvoteChannel.js) closed the gate and the main bot's buttons
    // went plain everywhere, an hour at a time, for as long as it kept posting.
    if (carries && chatAllows(p.body && p.body.chat_id) && bi.verdict(p.body, res) === "dropped") {
      buttons.close(key, `bot ${key}: Telegram's echo came back without the custom emoji`);
      // ⚠️ AWAITED: the caller may edit this message as soon as we return, and a
      // late revert would put this keyboard back over its newer one
      if (p.icons && res && res.chat && res.message_id != null) {
        await orig("editMessageReplyMarkup", { chat_id: res.chat.id, message_id: res.message_id, reply_markup: p.plain.reply_markup }, opts).catch(() => {});
      }
    }
    return res;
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

module.exports = { install, middleware, prepare, noteChat, chatAllows, keepPlain, dexvraContent, idFor, MARK, CONTENT, isRefusal, buttons, _reset: () => { pausedUntil = 0; warned = false; groups.clear(); buttons._reset(); } };
