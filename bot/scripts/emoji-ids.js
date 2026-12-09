#!/usr/bin/env node
// Reads the PUBLISHED Dexvra emoji sets back from Telegram and writes the id of
// every emoji, so the bots use Dexvra's own premium emoji instead of the ids
// they shipped with (another project's pack, on the board and the post icons).
//
//   npm run emoji:ids                    the sets "dexvra" and "dexvratrade"
//   npm run emoji:ids -- --sets a,b      set names in the order of emoji.js PACKS
//   npm run emoji:ids -- --dry           read and report, write nothing
//   npm run emoji:ids -- --print         also print the file, to commit it as ids.json
//
// It writes shared/emoji/ids.local.json (gitignored: live after a restart, with
// no commit and no dirty tree for the deploy to refuse). Restart all three bot
// processes afterwards. The set names are the short names chosen at /publish in
// @Stickers — the last part of the set's t.me/addemoji link.
//
// ⚠️ EVERY ID COMES FROM TELEGRAM, FOR THE RIGHT SET, OR IT IS NOT WRITTEN. A
// custom-emoji id Telegram does not know makes it reject the whole message, so
// nothing here guesses: each pack emoji is matched to a sticker of ITS set by
// the emoji it was uploaded under, in upload order (a character used twice in a
// set — 🔥 is the fire and the HOT badge — goes to its uploads in turn). A pack
// emoji with no sticker is reported and left out: that one keeps the old id.

const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..", "..");
const OUT = path.join(REPO, "shared", "emoji", "ids.local.json");
const strip = (s) => String(s == null ? "" : s).replace(/️/g, "").trim();
const ID_RE = /^\d{6,25}$/;

/**
 * Pure: the manifest, each set's stickers as Telegram returned them, the
 * aliases, what the trade bot means by a character, and the trade bot's chain
 * emoji → the file to write and a report.
 */
function buildIds({ manifest, stickers, setNames, aliases = {}, tradeBot = {}, tradeChains = [] }) {
  const byKey = {};
  const report = [];
  for (const set of manifest.sets) {
    const list = (stickers[set.n] || []).filter((s) => s && ID_RE.test(String(s.custom_emoji_id || "")));
    const want = manifest.emoji.filter((e) => e.set === set.n);
    const used = new Set();
    const missing = [];
    for (const e of want) {
      const i = list.findIndex((s, j) => !used.has(j) && strip(s.emoji) === strip(e.emoji));
      if (i < 0) { missing.push(e); continue; }
      used.add(i);
      byKey[e.id] = { id: String(list[i].custom_emoji_id), char: e.emoji };
    }
    const extra = list.filter((_, j) => !used.has(j));
    report.push({ set: set.n, name: setNames[set.n - 1] || set.short, want: want.length, got: list.length, matched: want.length - missing.length, missing, extra });
  }
  // a character → the FIRST pack emoji uploaded under it (the icon it stands
  // for, as scripts/emoji/usage.js reads it), then the aliases
  const byChar = {};
  for (const e of manifest.emoji) if (byKey[e.id] && !byChar[strip(e.emoji)]) byChar[strip(e.emoji)] = byKey[e.id].id;
  for (const [ch, key] of Object.entries(aliases)) if (byKey[key] && !byChar[strip(ch)]) byChar[strip(ch)] = byKey[key].id;
  // the trade bot: its status dots, and its chains matched by chain, not character
  const tradeByChar = {};
  const tradePlain = [];
  for (const [ch, key] of Object.entries(tradeBot)) {
    if (key === null) tradePlain.push(strip(ch)); // the trade bot means something else: keep it plain
    else if (byKey[key]) tradeByChar[strip(ch)] = byKey[key].id;
  }
  for (const { key, emoji } of tradeChains) if (byKey[`chain-${key}`]) tradeByChar[strip(emoji)] = byKey[`chain-${key}`].id;
  const file = {
    source: "npm run emoji:ids (bot/scripts/emoji-ids.js) — Telegram getStickerSet",
    sets: report.map((r) => ({ n: r.set, name: r.name, matched: r.matched, of: r.want })),
    byKey, byChar, tradeByChar, tradePlain,
  };
  return { file, report };
}

// the trade bot's chain emoji, read from tradebot/chains.js the way its test reads them
function tradeChainsFrom(src) {
  return [...String(src).matchAll(/key: '([a-z0-9]+)', name: '[^']+', emoji: '([^']+)'/g)].map((m) => ({ key: m[1], emoji: m[2] }));
}

async function getStickerSet(token, name, fetchImpl = fetch) {
  const r = await fetchImpl(`https://api.telegram.org/bot${token}/getStickerSet?name=${encodeURIComponent(name)}`);
  let j = null;
  try { j = await r.json(); } catch { /* not JSON */ }
  if (!j || !j.ok) throw new Error(`Telegram answered ${r.status}${j && j.description ? ` — ${j.description}` : ""}`);
  return j.result;
}

async function main(argv = process.argv.slice(2)) {
  require("../src/config/loadEnv").loadEnv();
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
  const { ALIASES, TRADE_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
  const setNames = (opt("--sets") || manifest.sets.map((s) => s.short.toLowerCase()).join(",")).split(",").map((s) => s.trim()).filter(Boolean);
  const token = process.env.BOT_TOKEN || "";
  if (!token) { console.error("BOT_TOKEN is not set (bot/.env) — any bot's token can read a public set."); process.exit(1); }

  const stickers = {};
  let failed = 0;
  for (const set of manifest.sets) {
    const name = setNames[set.n - 1];
    if (!name) { console.log(`· set ${set.n} (${set.name}): no name given — skipped`); continue; }
    try {
      const res = await getStickerSet(token, name);
      if (res.sticker_type && res.sticker_type !== "custom_emoji") throw new Error(`"${name}" is a ${res.sticker_type} set, not an emoji set`);
      stickers[set.n] = res.stickers || [];
      console.log(`✓ set ${set.n} "${res.title}" (t.me/addemoji/${name}): ${stickers[set.n].length} emoji`);
    } catch (err) {
      failed++;
      console.log(`✗ set ${set.n} (${set.name}) as "${name}": ${err.message}`);
      console.log(`  If it was published under another short name, pass the names in order with --sets (the last part of its t.me/addemoji link).`);
    }
  }
  const tradeChains = tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8"));
  const { file, report } = buildIds({ manifest, stickers, setNames, aliases: ALIASES, tradeBot: TRADE_BOT, tradeChains });
  for (const r of report) {
    if (!stickers[r.set]) continue;
    console.log(`  set ${r.set}: ${r.matched}/${r.want} matched${r.extra.length ? ` · ${r.extra.length} sticker(s) in the set that match no pack emoji` : ""}`);
    for (const e of r.missing.slice(0, 12)) console.log(`    missing ${String(e.n).padStart(3, "0")} ${e.emoji} ${e.label} — not uploaded, or uploaded under another emoji`);
    if (r.missing.length > 12) console.log(`    … and ${r.missing.length - 12} more`);
  }
  const n = Object.keys(file.byKey).length;
  if (!n) { console.log("\nNothing matched — nothing written."); process.exit(1); }
  if (argv.includes("--print")) console.log(JSON.stringify(file, null, 1));
  if (argv.includes("--dry")) return console.log(`\n${n} id(s) read; --dry: nothing written.`);
  fs.writeFileSync(OUT + ".tmp", JSON.stringify(file, null, 1) + "\n");
  fs.renameSync(OUT + ".tmp", OUT);
  console.log(`\n${n} id(s) → ${path.relative(REPO, OUT)}${failed ? ` (${failed} set(s) could not be read; those keep their old ids)` : ""}`);
  console.log("Restart the bots so they read it:");
  console.log("  cd /opt/dexvra/bot && pm2 restart ecosystem.config.js --update-env && pm2 restart dexvra-tradebot --update-env");
}

if (require.main === module) main().catch((err) => { console.error(err); process.exit(1); });
module.exports = { buildIds, tradeChainsFrom, getStickerSet };
