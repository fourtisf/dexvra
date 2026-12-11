// The Dexvra premium emoji pack (public/brand/emoji) covers what the bot prints.
//
// "anda cek emoji premium apa saja yang kita pake dan anda tambahkan agar
// paham": the pack was audited against the bot's own templates and built-in
// premium emoji, and the gaps were drawn (scripts/emoji/set4.js). This keeps it
// that way: an emoji added to a public template, or a built-in premium emoji
// the bot ships, must have a counterpart in the pack — the same character, or
// an entry in scripts/emoji/emoji.js ALIASES (the same thing, uploaded under
// another character). A new one is a decision, not a gap found in a screenshot.
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-emojicov-"));

const test = require("node:test");
const assert = require("node:assert");
const tpl = require("../src/templates");
const pe = require("../src/config/premiumEmoji");

const ROOT = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES } = require(path.join(ROOT, "scripts", "emoji", "emoji.js"));
const strip = (s) => String(s).replace(/️/g, "");
const BY_CHAR = new Map(MANIFEST.emoji.map((e) => [strip(e.emoji), e.id]));
const IDS = new Set(MANIFEST.emoji.map((e) => e.id));
// ALIASES is keyed as written ("↩️", with its variation selector) and looked up
// stripped, as emoji-ids.js buildIds reads it — so the map is stripped here too
const ALIAS = new Map(Object.entries(ALIASES).map(([ch, id]) => [strip(ch), id]));
const inPack = (ch) => BY_CHAR.has(strip(ch)) || IDS.has(ALIAS.get(strip(ch)));

// What a reader sees: channel posts, the buy alert, the raid card, the board,
// the pay / review / listing cards, the buyer's Mass DM cards.
const PUBLIC = /^(post_|group_|buybot_|raid_|pump|rank|trending|board|listing_|review|pay_card|massdm_done|massdm_intro|massdm_preview|tier_|liq_|chain_|upsell)/;
const textOf = (v) => (typeof v === "string" ? v : (v && v.text) || "");

test("every emoji a public template prints is in the pack", () => {
  const keys = tpl.keys().filter((k) => PUBLIC.test(k));
  assert.ok(keys.length > 50, `only ${keys.length} public templates found — the filter no longer matches the template names`);
  const missing = [];
  for (const k of keys) {
    for (const ch of textOf(tpl.baseValue(k)).match(/\p{Extended_Pictographic}/gu) || []) {
      if (!inPack(ch)) missing.push(`${ch} (${k})`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], "draw it (scripts/emoji/set4.js is the pattern), or map it in ALIASES");
});

test("every built-in premium emoji the bot ships has a Dexvra counterpart", () => {
  // the trending board's rank badges (all ten — rank 10 has never had one) and chain logos
  pe.RANK_CHARS.forEach((ch, i) => assert.ok(IDS.has(`n${i + 1}`), `no Dexvra emoji for rank ${i + 1} (${ch})`));
  for (const chain of Object.keys(pe.CHAIN_EMOJI)) assert.ok(IDS.has(`chain-${chain}`), `no Dexvra emoji for the ${chain} logo`);
  // the icons templates.js marks up with a premium id of its own (em(char, E.key))
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "templates.js"), "utf8");
  const marked = [...src.matchAll(/em\("([^"]+)", E\.[a-zA-Z0-9]+\)/g)].map((m) => m[1]);
  assert.ok(marked.length >= 10, "templates.js's premium-marked icons were not found");
  for (const ch of marked) assert.ok(inPack(ch), `templates.js marks ${ch} premium and the pack has no ${ch}`);
  // the board's title, "just entered" mark and fallback logo
  // (the title and the mark are read from the module: once the sets are published
  // they are Dexvra's own fire and mark as markup, so a source literal is gone)
  const tb = require("../src/services/trendingBoard");
  for (const name of ["DEFAULT_TITLE_EMOJI", "DEFAULT_NEW_EMOJI"]) {
    assert.ok(tb[name], `${name} is not exported by trendingBoard.js`);
    assert.ok(inPack(pe.charOf(tb[name])), `the board's ${name} is ${tb[name]} and the pack has none`);
  }
  const board = fs.readFileSync(path.join(__dirname, "..", "src", "services", "trendingBoard.js"), "utf8");
  const fb = /const FALLBACK_LOGO = "([^"]+)"/.exec(board);
  assert.ok(fb && inPack(fb[1]), "the board's FALLBACK_LOGO is not in the pack");
});

test("every alias points at an emoji that exists", () => {
  for (const [ch, id] of Object.entries(ALIASES)) assert.ok(IDS.has(id), `${ch} is mapped to ${id}, which is not in the pack`);
});

// The sixth set: lines the main bot builds in CODE, not in a template, so the
// template scans above cannot see them — the Mass DM receipt and report, and
// the buy bot's setup reply. The audit of bot/src that found them left out
// button labels (their leading emoji is an icon, held by buttonIcons.test.js),
// the ops channel (none in a channel) and the admin bot.
test("the emoji the bot builds in code are in the pack (the Mass DM receipt, the setup reply)", () => {
  // every emoji in these files' MESSAGE text — a button label is skipped, it
  // cannot carry a custom emoji anyway — and comments, which quote, not print
  const BUTTON = /Markup\.button|\.callback\(|callback_data|\btext:\s*["'`]/;
  const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
  const where = { "massdm/sender.js": ["📬", "📭"], "group/setup.js": ["📃"] };
  for (const [f, must] of Object.entries(where)) {
    const src = fs.readFileSync(path.join(__dirname, "..", "src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
    const printed = new Set();
    for (const line of src.split("\n")) {
      if (BUTTON.test(line)) continue;
      for (const { segment } of seg.segment(line)) if (/\p{Extended_Pictographic}/u.test(segment)) printed.add(strip(segment));
    }
    for (const ch of must) assert.ok(printed.has(strip(ch)), `${f} no longer prints ${ch} — re-check the sixth set`);
    const missing = [...printed].filter((ch) => !inPack(ch));
    assert.deepEqual(missing, [], `${f} prints emoji the pack does not have`);
  }
});

// The eighth set: "semua ecosystem dexvra pake emoji dexvra premium". Every
// emoji written as MESSAGE text anywhere in bot/src — a handler's reply, an
// admin-bot screen, an alert — must be in the pack, because the transport
// (helpers/premiumOut.js) turns it into the Dexvra emoji only if there is one.
// ⚠️ Every TEMPLATE, not only the public ones: the operator screens animate too.
// Left out, each for its reason:
//   • a button label: its LEADING emoji becomes the button's icon, and that is
//     held to the pack by buttonIcons.test.js; the rest of a label carries none;
//   • the internal tables (tokenEmoji's letters, the premium-id config, the
//     template defaults, which the template scan reads through their own API);
//   • NOT_PRINTED: a character that stands for something that is not ours.
const NOT_PRINTED = new Set([
  "🐶", // adminBot's preview sample of a TOKEN's own logo emoji — that one is the project's
  // the site-price alert, which goes to the ops channel (no custom emoji there). The
  // pack draws no red SQUARE, and aliasing it to the red DOT would also turn an
  // operator's own 🟥⬛ bar into circles — a different picture, not its twin
  "🟥",
]);
const BUTTON_LINE = /callback\(|cb\(|Markup\.button|callback_data|\burl:|button\(|btn\(|kb\(|keyboard|inline_keyboard|\{ text: |\[\s*["'`][^"'`]*["'`]\s*,\s*["'`][a-z_:]/i;
const TABLES = /tokenEmoji\.js$|config[\\/]premiumEmoji\.js$|templates\.js$/;
function codeEmoji(dir, out = []) {
  const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (f !== "node_modules") codeEmoji(p, out); continue; }
    if (!/\.js$/.test(f) || TABLES.test(p)) continue;
    const src = fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    src.split("\n").forEach((line, i) => {
      const code = line.replace(/(^|[^:"'`])\/\/.*$/, "$1"); // a comment quotes, it does not print (a url's // is kept)
      if (BUTTON_LINE.test(code)) return;
      for (const { segment } of seg.segment(code)) {
        if (/\p{Extended_Pictographic}/u.test(segment)) out.push({ ch: segment, at: `${path.relative(path.join(__dirname, ".."), p)}:${i + 1}` });
      }
    });
  }
  return out;
}

test("every emoji the main and admin bots print in code is in the pack", () => {
  const found = codeEmoji(path.join(__dirname, "..", "src"));
  assert.ok(found.length > 200, `only ${found.length} emoji found in bot/src — the scanner is blind`);
  // a vacuity check: the eighth set's own reasons are still there to be found
  for (const ch of ["🧲", "🎲", "🚦"]) assert.ok(found.some((f) => strip(f.ch) === strip(ch)), `bot/src no longer prints ${ch} — re-check the eighth set`);
  const missing = found.filter((f) => !NOT_PRINTED.has(f.ch) && !inPack(f.ch)).map((f) => `${f.ch} ${f.at}`);
  assert.deepEqual(missing, [], "draw it (scripts/emoji/set8.js is the pattern), map it in ALIASES, or — if it is not ours — say why in NOT_PRINTED");
});

test("every template's emoji is in the pack — the operator's screens too", () => {
  const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
  const missing = [];
  for (const k of tpl.keys()) {
    const v = tpl.baseValue(k);
    const text = typeof v === "string" ? v : (v && (v.text || v.html)) || "";
    for (const { segment } of seg.segment(text)) {
      if (/\p{Extended_Pictographic}/u.test(segment) && !inPack(segment)) missing.push(`${segment} (${k})`);
    }
  }
  assert.ok(tpl.keys().length > 150, "the template list is not being read");
  assert.deepEqual([...new Set(missing)], [], "draw it, or map it in ALIASES");
});
