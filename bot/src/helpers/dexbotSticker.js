// Dexbot, the mascot, says something at three moments in a buyer's DM:
//
//   welcome   GM!          the first /start a user ever sends
//   listing   NEW LISTING  their listing is live
//   trending  LFG!         their trending slot is live
//
// The stickers are the mascot pack's own video stickers
// (public/brand/mascot/animated/dexbot-<pose>.webm), so this works before any
// sticker set is published: the first send UPLOADS the file and every later
// one sends the file_id Telegram gave back (kept in DATA_DIR/dexbotStickers.json
// with the file's size and time, so a re-rendered sticker is uploaded again).
//
// ⚠️ A STICKER IS DECORATION. It is sent after the message it decorates, it is
// never awaited by a handler (Telegraf fetches no updates until a handler
// returns — "mengapa bot tidak bisa merespon lagi"), it is bounded, and every
// failure is a debug line and nothing else. DEXBOT_STICKERS=0 turns it off.

const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("../config/constants");
const log = require("./logger");

const DIR = path.join(__dirname, "..", "..", "..", "public", "brand", "mascot", "animated");
const MOMENTS = { welcome: "hello", listing: "newlisting", trending: "lfg" };
const CACHE = path.join(DATA_DIR, "dexbotStickers.json");
const TIMEOUT_MS = 15000;

const off = () => /^(0|false|off|no)$/i.test(String(process.env.DEXBOT_STICKERS || "").trim());
const readCache = () => { try { return JSON.parse(fs.readFileSync(CACHE, "utf8")) || {}; } catch { return {}; } };
function writeCache(c) {
  try {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE + ".tmp", JSON.stringify(c));
    fs.renameSync(CACHE + ".tmp", CACHE);
  } catch (e) { log.debug(`[dexbot] sticker cache not written: ${e.message}`); }
}

/**
 * Send the moment's sticker to a chat. Resolves true when it went, false
 * otherwise — never rejects. `telegram` is a Telegraf Telegram instance.
 */
async function send(telegram, chatId, moment) {
  try {
    const pose = MOMENTS[moment];
    if (off() || !pose || !telegram || !chatId) return false;
    const file = path.join(DIR, `dexbot-${pose}.webm`);
    let st;
    try { st = fs.statSync(file); } catch { return false; }
    const cache = readCache();
    const hit = cache[pose];
    const fresh = hit && hit.fileId && hit.size === st.size && hit.mtimeMs === st.mtimeMs;
    const go = (sticker) => Promise.race([
      telegram.sendSticker(chatId, sticker),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`no answer in ${TIMEOUT_MS}ms`)), TIMEOUT_MS).unref()),
    ]);
    let msg;
    try { msg = await go(fresh ? hit.fileId : { source: file }); }
    catch (e) {
      // a file_id Telegram no longer knows: upload the file once more
      if (!fresh) throw e;
      msg = await go({ source: file });
    }
    const fileId = msg && msg.sticker && msg.sticker.file_id;
    if (fileId && (!fresh || fileId !== hit.fileId)) writeCache({ ...readCache(), [pose]: { fileId, size: st.size, mtimeMs: st.mtimeMs } });
    return true;
  } catch (e) {
    log.debug(`[dexbot] ${moment} sticker to ${chatId} not sent: ${e && e.message}`);
    return false;
  }
}

/** Fire and forget: for a handler, which must never wait on a sticker. */
function later(telegram, chatId, moment) {
  send(telegram, chatId, moment).catch(() => {});
}

module.exports = { send, later, MOMENTS, _cachePath: CACHE };
