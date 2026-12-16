"use strict";
/**
 * DexVote's channel posts with premium emoji.
 *
 * Telegram strips a BOT's custom emoji in a channel. The main Dexvra bot holds
 * a Telegram Premium USER account (GramJS) that keeps them, and only that
 * process may connect it. So in relay mode, every post and edit DexVote makes
 * in its channels (@dexvravote and the configured ones) is handed to the main
 * bot's localhost endpoint (bot/src/dexvoteChannel.js), which posts it through
 * that account, else through the Bot API.
 *
 * Installed on Telegram.prototype.callApi BELOW the premium-emoji wrapper, so
 * the HTML that arrives here already carries <tg-emoji>. If the endpoint does
 * not answer, the call goes out here as before (plain emoji, never lost), and
 * the endpoint is left alone for a minute.
 *
 * Media must be a local path (`{ source: "/abs/file.mp4" }`): GramJS uploads
 * paths, and a Bot API file_id means nothing to it. poster.js sends channel
 * media that way.
 *
 * Env: DEXVOTE_CHANNEL_PROXY=0 turns it off; DEXVOTE_CHANNEL_PROXY_URL moves it
 * (default http://127.0.0.1:8081/dexvote/channel). The secret is
 * DEXVOTE_RELAY_SECRET, the same as the relay's.
 */
const WRAPPED = Symbol.for("dexvote.channelProxy");
const METHODS = new Set(["sendMessage", "sendAnimation", "sendVideo", "sendPhoto", "editMessageText", "editMessageCaption"]);
const DOWN_MS = 60 * 1000;
const TIMEOUT_MS = 120 * 1000; // an upload through MTProto can take a while

const mediaField = { sendAnimation: "animation", sendVideo: "video", sendPhoto: "photo" };

/** True when this call can go through the proxy (HTML, and media given by path). */
function proxiable(method, payload) {
  if (!METHODS.has(method) || !payload || payload.parse_mode !== "HTML") return false;
  const f = mediaField[method];
  if (!f) return true;
  const m = payload[f];
  return Boolean(m && typeof m === "object" && typeof m.source === "string" && m.source.startsWith("/"));
}

function installChannelProxy(TelegramClass, { url, secret, channels, log = console, fetchImpl = (...a) => fetch(...a) }) {
  const proto = TelegramClass.prototype;
  const current = proto.callApi;
  const state = { url, secret, channels, downUntil: 0 };
  if (current[WRAPPED]) {
    Object.assign(current[WRAPPED], { url, secret, channels });
    return;
  }
  const isChannel = (chatId) => {
    const id = String(chatId == null ? "" : chatId);
    return Boolean(id) && (state.channels() || []).some((c) => c && String(c) === id);
  };
  const wrapped = async function (method, payload, ...rest) {
    if (state.url && state.secret && Date.now() >= state.downUntil && proxiable(method, payload) && isChannel(payload.chat_id)) {
      let r = null;
      try {
        const res = await fetchImpl(state.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-dexvote-relay-secret": state.secret },
          body: JSON.stringify({ method, payload }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        r = await res.json().catch(() => null);
        if (res.status === 401 || res.status === 404) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        state.downUntil = Date.now() + DOWN_MS;
        log.warn(`[channel] premium channel posting unavailable (${e.message}); posting plain for a minute`);
        r = null;
      }
      if (r && r.ok && r.result) return r.result;
      if (r && r.error) log.warn(`[channel] ${method} via the main bot failed (${r.error}); posting it plain`);
    }
    return current.call(this, method, payload, ...rest);
  };
  wrapped[WRAPPED] = state;
  proto.callApi = wrapped;
}

module.exports = { installChannelProxy, proxiable };
