// DexVote's channel posts, sent through THIS process so they carry premium emoji.
//
// Telegram strips a bot's custom emoji in a CHANNEL (see premium.js). The only
// sender that keeps them is the GramJS premium USER account, and only this
// process may connect it (two MTProto clients on one session risk
// AUTH_KEY_DUPLICATED, which revokes the login). So DexVote (dexvote/, its own
// process) does not post to @dexvravote itself: it hands each channel post to
// this localhost endpoint, and channels/post.js sends it the way every Dexvra
// channel post goes, GramJS first and the Bot API second.
//
//   POST http://127.0.0.1:<port>/dexvote/channel
//   x-dexvote-relay-secret: <the relay secret, the same one as the other direction>
//   { method, payload }   a Bot API call as DexVote made it (HTML parse mode)
//
// Methods: sendMessage, sendAnimation, sendVideo, sendPhoto (media as a local
// path, `{ source: "/opt/dexvra/..." }`, a URL or a file_id), editMessageText,
// editMessageCaption. The answer is { ok, result } like the Bot API's, so
// DexVote reads message_id the way it always did.
//
// Config (bot/.env), blank means the default:
//   DEXVOTE_CHANNEL_PROXY=0      turns it off (DexVote then posts plain itself)
//   DEXVOTE_CHANNEL_PORT         default 8081, bound to 127.0.0.1 only
const http = require("node:http");
const log = require("./helpers/logger");

const DEFAULT_PORT = 8081;
const MAX_BODY = 256 * 1024;
const SEND = new Set(["sendMessage", "sendAnimation", "sendVideo", "sendPhoto"]);
const EDIT = new Set(["editMessageText", "editMessageCaption"]);

const TYPE_OF = {
  MessageEntityCustomEmoji: "custom_emoji",
  MessageEntityBold: "bold",
  MessageEntityItalic: "italic",
  MessageEntityUnderline: "underline",
  MessageEntityStrike: "strikethrough",
  MessageEntitySpoiler: "spoiler",
  MessageEntityCode: "code",
  MessageEntityPre: "pre",
  MessageEntityTextUrl: "text_link",
  MessageEntityUrl: "url",
  MessageEntityBlockquote: "blockquote",
};

/** DexVote's HTML → { text, entities } in Bot API form (what channels/post.js takes). */
function htmlToPayload(html) {
  const { HTMLParser } = require("telegram/extensions/html");
  const [text, ents] = HTMLParser.parse(String(html == null ? "" : html));
  const entities = [];
  for (const e of ents || []) {
    const type = TYPE_OF[e.className];
    if (!type) continue;
    const o = { type, offset: e.offset, length: e.length };
    if (type === "custom_emoji") o.custom_emoji_id = String(e.documentId);
    if (type === "text_link") o.url = e.url;
    if (type === "pre" && e.language) o.language = e.language;
    entities.push(o);
  }
  return { text, entities };
}

/**
 * The media of a Bot API send → post.js's descriptor. Only a LOCAL PATH or a URL:
 * GramJS can upload those, and a Bot API file_id means nothing to it (DexVote
 * sends its channel posts by path for that reason). Anything else → null.
 */
function mediaOf(method, payload) {
  const field = { sendAnimation: "animation", sendVideo: "video", sendPhoto: "photo" }[method];
  const m = field && payload[field];
  const src = m && typeof m === "object" && typeof m.source === "string" ? m.source : null;
  if (!src || !(/^https?:\/\//.test(src) || src.startsWith("/"))) return null;
  return field === "photo" ? { source: src } : { type: field, source: src };
}

function createDexvoteChannel({
  post = require("./channels/post"),
  secret = process.env.DEXVOTE_RELAY_SECRET || process.env.INTERNAL_API_TOKEN || "",
  logger = log,
} = {}) {
  /** One Bot API call → { ok, result } | { ok:false, error }. Never throws. */
  async function handle(method, payload) {
    if (!payload || typeof payload !== "object" || payload.chat_id == null) return { ok: false, error: "no chat_id" };
    const channel = payload.chat_id;
    const html = method === "sendMessage" || method === "editMessageText" ? payload.text : payload.caption;
    if (payload.parse_mode !== "HTML" && html) return { ok: false, error: "parse_mode must be HTML" };
    const body = htmlToPayload(html || "");
    const buttons = payload.reply_markup || undefined;
    if (SEND.has(method)) {
      let msg;
      if (method === "sendMessage") msg = await post.sendText(channel, body, { buttons });
      else {
        const media = mediaOf(method, payload);
        if (!media) return { ok: false, error: "media must be a local path or a URL" };
        msg = await post.sendMedia(channel, media, body, { buttons });
      }
      if (!msg || !msg.message_id) return { ok: false, error: "the channel post failed (see dexvra-bot logs)" };
      return { ok: true, result: { message_id: msg.message_id, chat: { id: channel }, via: msg.via || "bot" } };
    }
    if (EDIT.has(method)) {
      const id = Number(payload.message_id);
      if (!id) return { ok: false, error: "no message_id" };
      // GramJS first: a Bot API edit would strip the premium emoji again.
      const r = await post.replaceCaption(channel, { message_id: id, via: "gramjs", media: method === "editMessageCaption" }, body, { buttons });
      if (!r.ok) return { ok: false, error: r.why || "edit failed" };
      return { ok: true, result: { message_id: id, chat: { id: channel }, via: r.via } };
    }
    return { ok: false, error: `method ${method} is not proxied` };
  }

  function listener(req, res) {
    const send = (code, obj) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.method !== "POST" || req.url !== "/dexvote/channel") return send(404, { ok: false, error: "not found" });
    if (!secret || req.headers["x-dexvote-relay-secret"] !== secret) return send(401, { ok: false, error: "bad relay secret" });
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else chunks.push(c);
    });
    req.on("end", async () => {
      let j;
      try {
        j = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(400, { ok: false, error: "bad json" });
      }
      try {
        const r = await handle(String(j.method || ""), j.payload);
        send(r.ok ? 200 : 502, r);
      } catch (e) {
        logger.warn(`[dexvote-channel] ${j.method}: ${e.message}`);
        send(500, { ok: false, error: e.message });
      }
    });
  }

  function start({ port = Number(process.env.DEXVOTE_CHANNEL_PORT) || DEFAULT_PORT } = {}) {
    if (/^(0|false|no|off)$/i.test(String(process.env.DEXVOTE_CHANNEL_PROXY || "").trim())) return null;
    if (!secret) {
      logger.warn("[dexvote-channel] off: no DEXVOTE_RELAY_SECRET / INTERNAL_API_TOKEN to check DexVote's calls against");
      return null;
    }
    const server = http.createServer(listener);
    server.on("error", (e) => logger.warn(`[dexvote-channel] could not listen on 127.0.0.1:${port}: ${e.message}`));
    server.listen(port, "127.0.0.1", () => logger.info(`[dexvote-channel] DexVote channel posts go through 127.0.0.1:${port} (premium emoji)`));
    return server;
  }

  return { handle, listener, start };
}

module.exports = { createDexvoteChannel, htmlToPayload, mediaOf };
