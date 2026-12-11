// The Telegram custom-emoji ids of the PUBLISHED Dexvra emoji sets — the one
// place every bot asks "is there a Dexvra emoji for this?".
//
// The pack is drawn in this repo (scripts/emoji, public/brand/emoji) and
// uploaded by hand in @Stickers, and only Telegram knows the id each emoji gets.
// `npm run emoji:ids` in bot/ reads the published sets (getStickerSet) and
// writes the answer next to this file:
//
//   ids.json        committed: every box gets it with `git pull`
//   ids.local.json  gitignored: what `npm run emoji:ids` writes on a server,
//                   live after a restart, with no commit and no dirty tree
//
// Both are read, the local file last. Neither present means "not published
// yet": every caller then keeps the ids it shipped with (fourtis's, on the
// board and the post icons) or plain emoji — exactly today's behaviour.
//
// ⚠️ A BAD ID IS WORSE THAN NO ID. Telegram rejects a whole message over one
// custom-emoji id it does not know (EMOJI_INVALID), so only a run of digits is
// believed, and only from a file the fetch script wrote (it checks every id
// came back from Telegram for the right set). A file that cannot be read is
// said once and ignored. DEXVRA_EMOJI=0 turns every lookup off.

const fs = require("fs");
const path = require("path");

// DEXVRA_EMOJI_DIR moves both files (the tests use it; nothing else should)
const DIR = process.env.DEXVRA_EMOJI_DIR || __dirname;
const FILES = [path.join(DIR, "ids.json"), path.join(DIR, "ids.local.json")];
const ID_RE = /^\d{6,25}$/;
const strip = (s) => String(s == null ? "" : s).replace(/️/g, "").trim();
const off = () => /^(0|false|off|no)$/i.test(String(process.env.DEXVRA_EMOJI || "").trim());

let cache = null;
const said = new Set();

function empty() {
  return { byKey: new Map(), byChar: new Map(), tradeByChar: new Map(), tradePlain: new Set(), mainPlain: new Set(), ids: new Set(), sets: [] };
}

// keep only {key: {id, char}} whose id is digits; a value that is not is dropped
function take(map, obj, valueIsEntry) {
  for (const [k, v] of Object.entries(obj || {})) {
    const id = valueIsEntry ? v && v.id : v;
    if (typeof id === "string" && ID_RE.test(id)) map.set(valueIsEntry ? k : strip(k), valueIsEntry ? { id, char: String((v && v.char) || "") } : id);
  }
}

function load() {
  if (cache) return cache;
  const out = empty();
  for (const f of FILES) {
    let j;
    try { j = JSON.parse(fs.readFileSync(f, "utf8")); }
    catch (err) {
      if (err.code !== "ENOENT" && !said.has(f)) { said.add(f); console.warn(`[emoji] ${path.basename(f)} could not be read and is ignored: ${err.message}`); }
      continue;
    }
    take(out.byKey, j.byKey, true);
    take(out.byChar, j.byChar, false);
    take(out.tradeByChar, j.tradeByChar, false);
    for (const ch of Array.isArray(j.tradePlain) ? j.tradePlain : []) out.tradePlain.add(strip(ch));
    for (const ch of Array.isArray(j.mainPlain) ? j.mainPlain : []) out.mainPlain.add(strip(ch));
    if (Array.isArray(j.sets)) out.sets.push(...j.sets);
  }
  for (const v of out.byKey.values()) out.ids.add(v.id);
  cache = out;
  return out;
}

/** The custom-emoji id of a pack emoji by its pack id ("n1", "chain-solana", "x"), or null. */
const idOf = (key) => (off() || !key ? null : (load().byKey.get(String(key)) || {}).id || null);
/** The character a pack emoji was uploaded under, or "". */
const charOf = (key) => (off() || !key ? "" : (load().byKey.get(String(key)) || {}).char || "");
/** The custom-emoji id for a character as the MAIN bot means it (the first pack emoji uploaded under it, or an alias). */
const idForChar = (ch) => {
  if (off()) return null;
  const k = strip(ch), d = load();
  if (d.mainPlain.has(k)) return null; // the main bot means something else by it (✖ is "Close", 🔢 "a number")
  return d.byChar.get(k) || null;
};
/** Is this custom-emoji id one of the published Dexvra emoji? (Anything else is another pack's.) */
const isDexvraId = (id) => !off() && load().ids.has(String(id || ""));
/** The same, as the TRADE bot means it: 🟢 🔴 ⚪ are its status dots, its chain emoji are matched by chain. */
const tradeIdForChar = (ch) => {
  if (off()) return null;
  const k = strip(ch), d = load();
  if (d.tradePlain.has(k)) return null; // it means something else in the trade bot (✖ is "Cancel", the pack's ✖ the X logo)
  return d.tradeByChar.get(k) || d.byChar.get(k) || null;
};
/** Have any Dexvra ids been published to this box? */
const loaded = () => !off() && load().byKey.size > 0;
/** The pack ids of every chain the published sets carry a mark for ("solana", …). */
const chains = () => (off() ? [] : [...load().byKey.keys()].filter((k) => k.startsWith("chain-")).map((k) => k.slice(6)));

/**
 * The pack emoji named by `key` as the main bot's premium markup —
 * "[🔥](emoji/<id>)" — or `plain` when the sets are not published.
 *
 * By KEY, never by character, and that is the whole reason this exists beside
 * idForChar: in a slot the character often means something the first upload
 * under it does not (🟢 in the buy row is a green dot, the pack's first 🟢 is the
 * BUY badge; 💎 as a tier is the Diamond badge, the pack's first 💎 is the gem).
 * The character inside the brackets — what a reader without Premium sees — is
 * the slot's own `plain` when that is an emoji: an operator's 😀 Swap emoji is
 * recorded against the character the default ships (templates.emoji.json
 * {i, from, to}), and changing it would quietly drop their swap. When `plain`
 * is NOT an emoji (▰ ▱ 𝕏), it is the character the emoji was uploaded under: a
 * custom-emoji entity over a non-emoji is not something to bet a whole message
 * on, since Telegram rejects the message rather than the emoji.
 */
const EMOJI_CHAR = /\p{Extended_Pictographic}/u;
const markupOf = (key, plain = "") => {
  const id = idOf(key);
  if (!id) return String(plain);
  const shown = EMOJI_CHAR.test(String(plain)) ? String(plain) : charOf(key) || String(plain);
  return `[${shown}](emoji/${id})`;
};

// ── Stand-ins: characters that are NOT emoji but are used as an icon ─────────
// "emoji logo x harusnya dari emoji dexvra": the gainers caption read
// "𝕏 X Alerts" with every other icon Dexvra's. 𝕏 (U+1D54F) is a LETTER to
// Unicode, not Extended_Pictographic, so every walker that looks for emoji —
// the template promotion, the outgoing decorator, the HTML walker, the button
// icons, and the guard tests — walked straight past it. The same is true of ◎
// and ⧫ in front of SOL and ETH prices, ⟠ as the trade bot's Ethereum, and ✓ as
// a done mark.
//
// Each stands for one pack emoji, by KEY (resolved through idOf, so a new entry
// is live after a deploy with no `npm run emoji:ids`). A walker swaps the
// character for the one that pack emoji was uploaded under and lays the custom
// emoji over THAT: a custom emoji over a non-emoji is not something to bet a
// whole message on (Telegram rejects the message, not the emoji — markupOf's
// rule above). So a reader without Premium sees ✖️ where 𝕏 was, the character
// the X logo was uploaded under, exactly as the social_emojis slot already does.
//
// Only characters whose meaning is not in doubt. ◆ ◈ ● ★ are the tier glyphs
// and a bullet, ▰ ▱ the raid bar (its own slot, by key), ─ a rule: none of them
// is a stand-in for an icon the pack draws.
const STAND_INS = {
  "𝕏": "x",                // the X logo
  "◎": "chain-solana",     // "◎ {sol}" — the SOL symbol
  "⧫": "chain-ethereum",   // "⧫ {eth}" — the ETH symbol
  "⟠": "chain-ethereum",   // the trade bot's Ethereum (tradebot/chains.js)
  "✓": "check",            // a done mark ("Logo: added ✓", "✓ Ethereum")
};
/**
 * A stand-in character → `{ id, char }`: the pack emoji's id and the character
 * it was uploaded under (an emoji), or null — not a stand-in, nothing published,
 * or an upload character that is not itself an emoji.
 */
function standIn(g) {
  const key = STAND_INS[strip(g)];
  if (!key) return null;
  const id = idOf(key);
  const char = charOf(key);
  return id && char && EMOJI_CHAR.test(char) ? { id, char } : null;
}

module.exports = { idOf, charOf, idForChar, isDexvraId, tradeIdForChar, markupOf, loaded, chains, standIn, STAND_INS, FILES, ID_RE, _reset: () => { cache = null; said.clear(); } };
