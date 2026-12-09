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
const inPack = (ch) => BY_CHAR.has(strip(ch)) || (ALIASES[strip(ch)] && IDS.has(ALIASES[strip(ch)]));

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
// button labels (no custom emoji on a button), the ops channel (none in a
// channel) and the admin bot.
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
