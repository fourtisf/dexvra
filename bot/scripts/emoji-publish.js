#!/usr/bin/env node
// Creates the Dexvra emoji sets — and Dexbot's sticker set — AS THE BOT, through
// the Bot API, so nobody uploads 212 files one at a time in @Stickers.
//
//   npm run emoji:publish                 every emoji set + the Dexbot stickers
//   npm run emoji:publish -- --dry        what it would create or add; writes nothing
//   npm run emoji:publish -- --no-stickers   the emoji sets only
//   npm run emoji:publish -- --owner N    the Telegram account that will own the sets
//   npm run emoji:publish -- --replace a,b   re-upload those pack emoji (by id) where
//                                         their picture changed (replaceStickerInSet)
//
// A set already published under an older title is renamed in place
// (setStickerSetTitle) — its stickers and their ids stay as they are.
//
// Then it reads the sets back and writes shared/emoji/ids.local.json, the file
// every bot reads (emoji-ids.js fetchIds), so the last step is a restart.
//
// ⚠️ THREE RULES OF TELEGRAM'S, AND EACH ONE IS A WAY THIS FAILS:
//   • A set the bot creates must be NAMED <short>_by_<bot username>. So the sets
//     are dexvra_by_<bot>, dexvratrade_by_<bot>, dexvraextra_by_<bot>, dexbot_by_<bot> — not "dexvra".
//   • The set belongs to a USER (--owner), and that user must have STARTED the
//     bot: Telegram refuses a user who never opened it. The default owner is the
//     first built-in admin id (config/constants.js), and the refusal says which
//     account to open the bot from.
//   • Emoji sets hold at most 200, sticker sets 120 — which is why the pack is several
//     emoji sets (scripts/emoji/emoji.js PACKS), and why each set is checked here
//     before anything is uploaded.
//
// ⚠️ IT RESUMES, IT NEVER DUPLICATES. A set that already exists is read first,
// and its stickers must be the pack's, in upload order, emoji for emoji. Then
// only the rest is added — so a run stopped by a flood wait or a dropped
// connection is finished by running it again. A set whose stickers are NOT a
// prefix of the pack (somebody added one by hand) stops the run with the
// position, and nothing is added after it: numbering is what every bot's ids
// are matched by.
//
// The Bot API spellings here (uploadStickerFile, createNewStickerSet with
// sticker_type and InputSticker.format, addStickerToSet, replaceStickerInSet)
// are Bot API 7.2+. core.telegram.org and api.telegram.org are both unreachable
// from the sandbox this was written in, so the first run on the box is the
// measurement — and every Telegram refusal is printed whole.

const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..", "..");
const EMOJI_DIR = path.join(REPO, "public", "brand", "emoji");
const MASCOT_DIR = path.join(REPO, "public", "brand", "mascot");
const strip = (s) => String(s == null ? "" : s).replace(/️/g, "").trim();

// The emoji a Dexbot sticker is filed under in Telegram (what a sticker search
// and the emoji keyboard suggest it for). The mascot table has captions, not
// emoji, so this is the one place they are chosen; a test fails on a pose with
// an animated file and no emoji here.
const STICKER_EMOJI = {
  hello: "👋", thumbsup: "👍", lfg: "🚀", gem: "💎", moon: "🌕", alert: "🚨", sad: "😢", love: "❤️",
  sleep: "😴", think: "🤔", wagmi: "🤝", hodl: "✊", gg: "🏆", ser: "🎩", bignews: "📢", lol: "😂",
  wow: "🤩", buythedip: "🛒", rugpulled: "😵", thankyou: "🙏", newlisting: "🆕", pumpit: "📈",
  apein: "🦍", bullish: "🐂",
};

// Every set's title says whose it is — "Dexvra Emoji by @dexvralisting" ("dan
// namanya tambahkan dexvra emoji by @dexvralisting"). A title Telegram already
// holds is changed in place on the next run (setStickerSetTitle), so renaming is
// this line and `npm run emoji:publish`, never a new set: a new set is new ids,
// and every bot's ids are what it is matched by.
const BY = "@dexvralisting";
const TITLE_MAX = 64; // Telegram's limit on a set title

const LIMIT = { custom_emoji: 200, regular: 120 };
const MAX_BYTES = { custom_emoji: 64 * 1024, regular: 256 * 1024 };

/** A set name the Bot API accepts: letters, digits, underscores; starts with a
 *  letter; no "__"; ends in _by_<bot>; at most 64 characters. */
function setName(base, botUser) {
  const name = `${base}_by_${botUser}`;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || name.includes("__") || name.length > 64) {
    throw new Error(`"${name}" is not a set name Telegram accepts (letters, digits, single underscores, ≤ 64 characters)`);
  }
  return name;
}

/** Search keywords for one sticker: at most 20, at most 64 characters in all. */
function keywordsFor(...parts) {
  const words = [...new Set(parts.join(" ").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1))];
  const out = [];
  let len = 0;
  for (const w of words) {
    if (out.length >= 20 || len + w.length > 64) break;
    out.push(w);
    len += w.length;
  }
  return out;
}

/** What each set should hold, in upload order. */
function plans({ manifest, mascot, stickers = true }) {
  const out = manifest.sets.map((set) => ({
    kind: "emoji",
    n: set.n,
    base: set.short.toLowerCase(),
    title: `${set.name} Emoji by ${BY}`,
    type: "custom_emoji",
    items: manifest.emoji
      .filter((e) => e.set === set.n)
      .sort((a, b) => a.n - b.n)
      .map((e) => ({ key: e.id, emoji: e.emoji, file: path.join(EMOJI_DIR, e.file), keywords: keywordsFor("dexvra", e.label || e.id, e.use || "") })),
  }));
  if (stickers) {
    out.push({
      kind: "sticker",
      base: "dexbot",
      title: `Dexbot by ${BY}`,
      type: "regular",
      items: mascot.poses
        .filter((p) => p.animated)
        .map((p) => ({ key: p.id, emoji: STICKER_EMOJI[p.id], file: path.join(MASCOT_DIR, p.animated), keywords: keywordsFor("dexvra dexbot", p.label || p.id, p.caption || "") })),
    });
  }
  return out;
}

/** Everything that can be checked before a single request: sizes, emoji, files. */
function preflight(plan) {
  const problems = [];
  if (!plan.title || plan.title.length > TITLE_MAX) problems.push(`${plan.base}: title "${plan.title}" is ${String(plan.title || "").length} characters, Telegram takes 1–${TITLE_MAX}`);
  if (plan.items.length > LIMIT[plan.type]) problems.push(`${plan.base}: ${plan.items.length} items, Telegram takes at most ${LIMIT[plan.type]}`);
  for (const it of plan.items) {
    if (!it.emoji || !/\p{Extended_Pictographic}|\u20E3|\p{Regional_Indicator}/u.test(it.emoji)) problems.push(`${plan.base}/${it.key}: no emoji to file it under`);
    let size = -1;
    try { size = fs.statSync(it.file).size; } catch { problems.push(`${plan.base}/${it.key}: ${path.relative(REPO, it.file)} is missing`); continue; }
    if (size > MAX_BYTES[plan.type]) problems.push(`${plan.base}/${it.key}: ${size} bytes, over ${MAX_BYTES[plan.type]}`);
  }
  return problems;
}

/**
 * Where to pick up in a set that already exists. Its stickers must be the
 * pack's, in order, emoji for emoji; `mismatch` is the first position where they
 * are not (−1 when they all are), `from` the first pack item still to add.
 */
function resumeFrom(existing, items) {
  const have = existing || [];
  for (let i = 0; i < have.length; i++) {
    if (i >= items.length) return { from: items.length, mismatch: i, extra: have.length - items.length };
    if (strip(have[i].emoji) !== strip(items[i].emoji)) return { from: i, mismatch: i, extra: 0 };
  }
  return { from: have.length, mismatch: -1, extra: 0 };
}

/** One Bot API call, waiting out a flood limit (429 retry_after) a few times. */
async function api(token, method, params, { fetchImpl = fetch, file = null, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 6 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let body;
    let headers = {};
    if (file) {
      body = new FormData();
      for (const [k, v] of Object.entries(params)) body.append(k, typeof v === "string" ? v : JSON.stringify(v));
      body.append(file.field, new Blob([fs.readFileSync(file.path)], { type: "video/webm" }), path.basename(file.path));
    } else {
      body = JSON.stringify(params);
      headers = { "content-type": "application/json" };
    }
    const r = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers, body });
    let j = null;
    try { j = await r.json(); } catch { /* not JSON */ }
    if (j && j.ok) return j.result;
    const wait = j && j.parameters && j.parameters.retry_after;
    if ((r.status === 429 || (j && j.error_code === 429)) && wait && attempt < tries) {
      await sleep((Number(wait) + 1) * 1000);
      continue;
    }
    const err = new Error(`${method}: Telegram answered ${(j && j.error_code) || r.status}${j && j.description ? ` — ${j.description}` : ""}`);
    err.description = (j && j.description) || "";
    throw err;
  }
}

// "this account never started the bot" has several spellings; all of them are
// the same instruction for the operator
const NEVER_STARTED = /PEER_ID_INVALID|USER_ID_INVALID|user not found|chat not found|bot was blocked/i;

/** Create or complete one set. Returns { name, added, created, replaced }. */
async function publishSet({ token, owner, plan, botUser, dry = false, replace = [], log = console.log, fetchImpl = fetch, sleep, paceMs = 300 }) {
  const name = setName(plan.base, botUser);
  const call = (m, p, file) => api(token, m, p, { fetchImpl, file, sleep });
  const pause = () => (sleep ? sleep(paceMs) : new Promise((r) => setTimeout(r, paceMs)));
  let existing = null;
  try {
    existing = await api(token, "getStickerSet", { name }, { fetchImpl, sleep });
  } catch (err) {
    if (!/STICKERSET_INVALID|not found|invalid/i.test(err.description || err.message)) throw err;
  }
  if (existing && existing.sticker_type && existing.sticker_type !== plan.type) {
    throw new Error(`"${name}" already exists as a ${existing.sticker_type} set, not ${plan.type}`);
  }
  const { from, mismatch, extra } = resumeFrom(existing && existing.stickers, plan.items);
  if (mismatch >= 0) {
    const have = existing.stickers[mismatch];
    throw new Error(extra
      ? `"${name}" holds ${existing.stickers.length} stickers, the pack has ${plan.items.length}: ${extra} extra at the end — remove them in @Stickers; nothing was added`
      : `"${name}" sticker ${mismatch + 1} is ${have.emoji} where the pack has ${plan.items[mismatch].emoji} (${plan.items[mismatch].key}) — fix or delete that set in @Stickers; nothing was added`);
  }
  const todo = plan.items.slice(from);
  const link = `t.me/${plan.type === "custom_emoji" ? "addemoji" : "addstickers"}/${name}`;
  // a set that exists under another title is renamed, not re-created: the ids stay
  const retitle = !!existing && String(existing.title || "") !== plan.title;
  log(`${existing ? "·" : "+"} ${name} (${link}): ${existing ? existing.stickers.length : 0} there, ${todo.length} to add${replace.length ? `, ${replace.length} to replace` : ""}${retitle ? `, title "${existing.title}" → "${plan.title}"` : ""}`);
  if (dry) return { name, added: 0, created: false, replaced: 0, todo: todo.length, retitled: false };
  let retitled = false;
  if (retitle) {
    try {
      await call("setStickerSetTitle", { name, title: plan.title });
      retitled = true;
      log(`  ${name}: title is now "${plan.title}"`);
    } catch (err) {
      // a refused title costs nothing else: the stickers are what the bots use
      log(`  ${name}: the title could not be changed (${err.message}) — the set is unchanged otherwise`);
    }
  }

  const input = async (it) => {
    const f = await call("uploadStickerFile", { user_id: owner, sticker_format: "video" }, { field: "sticker", path: it.file });
    const s = { sticker: f.file_id, format: "video", emoji_list: [it.emoji] };
    if (it.keywords && it.keywords.length) s.keywords = it.keywords;
    return s;
  };
  let created = false;
  let added = 0;
  try {
    for (const it of todo) {
      const s = await input(it);
      if (!existing && !created) {
        await call("createNewStickerSet", { user_id: owner, name, title: plan.title, sticker_type: plan.type, stickers: [s] });
        created = true;
      } else {
        await call("addStickerToSet", { user_id: owner, name, sticker: s });
      }
      added++;
      if (added % 10 === 0 || added === todo.length) log(`  ${name}: ${from + added}/${plan.items.length}`);
      await pause();
    }
  } catch (err) {
    if (NEVER_STARTED.test(err.description || err.message)) {
      throw new Error(`${err.message}\n  The owner (Telegram id ${owner}) has never started @${botUser}. Open @${botUser} from that account, tap Start, and run this again — it carries on where it stopped.`);
    }
    throw new Error(`${err.message}\n  ${name}: ${from + added}/${plan.items.length} are in. Run the same command again to carry on from there.`);
  }

  let replaced = 0;
  if (replace.length && existing) {
    for (const key of replace) {
      const i = plan.items.findIndex((it) => it.key === key);
      if (i < 0 || i >= existing.stickers.length) continue; // not in this set, or only just added (already the new picture)
      await call("replaceStickerInSet", { user_id: owner, name, old_sticker: existing.stickers[i].file_id, sticker: await input(plan.items[i]) });
      replaced++;
      log(`  ${name}: replaced ${String(i + 1).padStart(3, "0")} ${plan.items[i].emoji} ${key}`);
      await pause();
    }
  }
  return { name, added, created, replaced, todo: todo.length, retitled };
}

async function main(argv = process.argv.slice(2)) {
  require("../src/config/loadEnv").loadEnv();
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const token = process.env.BOT_TOKEN || "";
  if (!token) { console.error("BOT_TOKEN is not set in bot/.env — the sets are created by that bot."); process.exit(1); }
  const { ADMIN_IDS } = require("../src/config/constants");
  const owner = String(opt("--owner") || ADMIN_IDS[0] || "").trim();
  if (!/^\d{5,15}$/.test(owner)) {
    console.error(`--owner must be a Telegram user id (digits). "${owner}" is not one; with no --owner the first admin id in config/constants.js is used.`);
    process.exit(1);
  }
  const dry = argv.includes("--dry");
  const replace = String(opt("--replace") || "").split(",").map((s) => s.trim()).filter(Boolean);
  const manifest = JSON.parse(fs.readFileSync(path.join(EMOJI_DIR, "manifest.json"), "utf8"));
  const mascot = JSON.parse(fs.readFileSync(path.join(MASCOT_DIR, "manifest.json"), "utf8"));
  const all = plans({ manifest, mascot, stickers: !argv.includes("--no-stickers") });

  const problems = all.flatMap(preflight);
  if (problems.length) { console.error("Nothing was sent:\n  " + problems.join("\n  ")); process.exit(1); }

  const me = await api(token, "getMe", {});
  console.log(`bot @${me.username} · owner ${owner}${dry ? " · DRY RUN, nothing is created" : ""}`);
  const done = [];
  for (const plan of all) {
    try {
      done.push({ plan, ...(await publishSet({ token, owner, plan, botUser: me.username, dry, replace })) });
    } catch (err) {
      console.error(`✗ ${err.message}`);
      process.exit(1);
    }
  }
  if (dry) return console.log("\n--dry: nothing was created or added.");

  const { fetchIds } = require("./emoji-ids");
  const candidates = manifest.sets.map((set) => [done.find((d) => d.plan.kind === "emoji" && d.plan.n === set.n).name]);
  console.log("\nReading the emoji sets back for their ids…");
  const res = await fetchIds({ token, manifest, candidates });
  if (!res.n) { console.error("No emoji id could be read back — run `npm run emoji:ids` once Telegram shows the sets."); process.exit(1); }
  for (const d of done.filter((x) => x.plan.kind === "emoji")) console.log(`Emoji set: t.me/addemoji/${d.name}`);
  const st = done.find((d) => d.plan.kind === "sticker");
  if (st) console.log(`Dexbot's stickers: t.me/addstickers/${st.name}`);
  // (the restart line is printed once, by fetchIds above — it was printed twice)
}

if (require.main === module) main().catch((err) => { console.error(err.message || err); process.exit(1); });
module.exports = { STICKER_EMOJI, BY, TITLE_MAX, setName, keywordsFor, plans, preflight, resumeFrom, api, publishSet, NEVER_STARTED };
