// DexVote shares @dexvrabot with this bot.
//
// Telegram gives ONE process the updates of a bot token: a second getUpdates
// caller gets 409 Conflict, and whichever loses goes deaf. So this bot stays
// the only poller and hands DexVote (dexvote/, its own Node app) the updates
// that are DexVote's, over a localhost POST to /internal/telegram.
//
// What goes to DexVote, and nowhere else:
//   - callback buttons whose data starts with `dv_` (DexVote's prefix; no
//     handler of this bot uses it);
//   - DexVote's commands: /dexvote /dvsetup /dexrank /dextrending /delact …
//     and every /dv… operator command (a test checks none of them is a
//     command of this bot);
//   - /start with a DexVote payload (`vote`, `dexvote`, `dv…`);
//   - the group picked in DexVote's DM picker (request_id 1001);
//   - a photo captioned /dvbanner;
//   - the next plain message of a user DexVote is waiting on (it asked them to
//     paste a CA, or an operator is mid-way through a /dvsettings step). DexVote
//     reports those waits in every answer.
// A COPY of my_chat_member and migrate_to_chat_id goes to DexVote too, and
// this bot still handles them.
//
// Everything else never leaves this process: a bare CA in a group is the buy
// bot's, and /start with no payload is this bot's menu.
//
// Forwarding never blocks this bot's update loop: the POST is not awaited.
//
// Config (bot/.env), blank means the default:
//   DEXVOTE_RELAY=0            turns it off
//   DEXVOTE_RELAY_URL          default http://127.0.0.1:8080/internal/telegram
//   DEXVOTE_RELAY_SECRET       default INTERNAL_API_TOKEN; dexvote/server/.env
//                              must carry the same value as DEXVOTE_RELAY_SECRET
const log = require("./helpers/logger");

const DEFAULT_URL = "http://127.0.0.1:8080/internal/telegram";
const COMMANDS = new Set(["dexvote", "dexsetup", "delact", "dexstop", "dexrank", "dextrending"]);
const START_PAYLOAD = /^(vote|dexvote|dv[a-z0-9_-]*)$/i;
const CHAT_PICKER_ID = 1001;
// The one DexVote button this bot shows: "⚡ DexVote" on the group /start card
// (handlers/start.js). Its press is relayed like every dv_ callback, and DexVote
// answers it with its launcher. This bot never handles a dv_ callback itself.
const HANDOFF = "dv_home";
const TIMEOUT_MS = 30000;

/** "/cmd@bot args" → { name, target, args } for a message that starts with a command. */
function parseCommand(m) {
  const text = String((m && (m.text || m.caption)) || "");
  const mm = text.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/);
  if (!mm) return null;
  return { name: mm[1].toLowerCase(), target: mm[2] ? mm[2].toLowerCase() : "", args: (mm[3] || "").trim() };
}

const isDexvoteCommand = (name) => COMMANDS.has(name) || /^dv[a-z0-9_]*$/.test(name);

// "⚡ Activate DexVote" on the buy bot's pasted-CA card (group/setup.js). The
// address rides in the callback data because DexVote, which handles the press,
// cannot see this process's memory. Telegram caps callback_data at 64 bytes, so
// a longer address (a Sui type string) simply gets no button.
const ACTIVATE_PREFIX = "dv_actca_";
function activateCallback(address) {
  const data = ACTIVATE_PREFIX + String(address || "");
  if (!address || /\s/.test(String(address)) || Buffer.byteLength(data, "utf8") > 64) return null;
  return data;
}

/** Is the relay configured in this process's env? (the same test createDexvoteRelay makes) */
function relayConfigured(env = process.env) {
  const on = !/^(0|false|no|off)$/i.test(String(env.DEXVOTE_RELAY || "").trim());
  return on && !!(env.DEXVOTE_RELAY_SECRET || env.INTERNAL_API_TOKEN);
}

function createDexvoteRelay({
  url = process.env.DEXVOTE_RELAY_URL || DEFAULT_URL,
  secret = process.env.DEXVOTE_RELAY_SECRET || process.env.INTERNAL_API_TOKEN || "",
  enabled = !/^(0|false|no|off)$/i.test(String(process.env.DEXVOTE_RELAY || "").trim()),
  fetchImpl = (...a) => fetch(...a),
  now = Date.now,
  logger = log,
} = {}) {
  const waits = new Map(); // `${chat}:${user}` → until (ms)
  let lastFailLogged = 0;

  function setWaits(list) {
    if (!Array.isArray(list)) return;
    waits.clear();
    for (const w of list) {
      const until = Number(w && w.until);
      if (w && w.chat != null && w.user != null && until > now()) waits.set(`${w.chat}:${w.user}`, until);
    }
  }
  const waiting = (chatId, userId) => (waits.get(`${chatId}:${userId}`) || 0) > now();

  /** "dexvote" (DexVote's alone), "copy" (both bots), or null (this bot's alone). */
  function routeOf(update, botUsername = "") {
    if (!update) return null;
    const cq = update.callback_query;
    if (cq) return typeof cq.data === "string" && cq.data.startsWith("dv_") ? "dexvote" : null;
    if (update.my_chat_member) return "copy";
    const m = update.message;
    if (!m) return null;
    if (m.migrate_to_chat_id) return "copy";
    if (m.chat_shared && m.chat_shared.request_id === CHAT_PICKER_ID) return "dexvote";
    const cmd = parseCommand(m);
    if (cmd) {
      // "/start@otherbot" is not for us at all.
      if (cmd.target && botUsername && cmd.target !== String(botUsername).toLowerCase()) return null;
      if (cmd.name === "start") return START_PAYLOAD.test(cmd.args.split(/\s+/)[0] || "") ? "dexvote" : null;
      if (isDexvoteCommand(cmd.name)) return "dexvote";
      // A user DexVote is waiting on can still cancel there.
      if ((cmd.name === "cancel" || cmd.name === "clear") && m.from && waiting(m.chat.id, m.from.id)) return "dexvote";
      return null;
    }
    if (m.from && m.chat && waiting(m.chat.id, m.from.id)) return "dexvote";
    return null;
  }

  function send(update) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    if (timer.unref) timer.unref();
    return Promise.resolve()
      .then(() =>
        fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-dexvote-relay-secret": secret },
          body: JSON.stringify(update),
          signal: ctl.signal,
        })
      )
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`HTTP ${res.status}${body && body.error ? ` — ${body.error}` : ""}`);
        setWaits(body.awaiting);
        return body;
      })
      .catch((e) => {
        // One line per minute at most: DexVote down is one condition, not one per tap.
        if (now() - lastFailLogged > 60000) {
          lastFailLogged = now();
          const cause = e && e.cause && e.cause.code ? ` (${e.cause.code})` : "";
          logger.warn(`[dexvote] relay to ${url} failed: ${(e && e.message) || e}${cause} — DexVote commands and buttons get no answer until it is reachable`);
        }
        return null;
      })
      .finally(() => clearTimeout(timer));
  }

  async function middleware(ctx, next) {
    if (!enabled || !secret) return next();
    const route = routeOf(ctx.update, ctx.botInfo && ctx.botInfo.username);
    if (!route) return next();
    send(ctx.update); // never awaited: DexVote's work must not hold this bot's loop
    if (route === "copy") return next();
    return undefined;
  }

  if (enabled && !secret) {
    logger.warn("[dexvote] relay is OFF: neither DEXVOTE_RELAY_SECRET nor INTERNAL_API_TOKEN is set in bot/.env");
  }

  return { middleware, routeOf, send, setWaits, waiting, get enabled() { return enabled && !!secret; }, url };
}

module.exports = { createDexvoteRelay, parseCommand, isDexvoteCommand, activateCallback, relayConfigured, COMMANDS, START_PAYLOAD, HANDOFF };
