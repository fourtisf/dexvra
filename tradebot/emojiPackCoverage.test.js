// The Dexvra premium emoji pack (public/brand/emoji) covers everything the
// trade bot prints.
//
// "trade bot intinya harus semua lengkap": every emoji in the trade bot's code
// — receipts, the snipe panel, the wallet screens, the admin and health
// screens, the button labels — has a counterpart in the pack: the same
// character, or an entry in scripts/emoji/emoji.js ALIASES (the same thing,
// uploaded under another character). An emoji added to the trade bot later is
// then a decision, not a gap.
//
// The source is read as GRAPHEMES, not code points: 🧑‍💻 (the dev snipe) is one
// emoji made of three, and reading it as 🧑 + 💻 would ask the pack for two
// emoji nobody prints. Comments are left out — they quote emoji, they do not
// print them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'brand', 'emoji', 'manifest.json'), 'utf8'));
const { ALIASES, TRADE_BOT } = require(path.join(ROOT, 'scripts', 'emoji', 'emoji.js'));
const strip = (s) => String(s).replace(/️/g, '');
const HAVE = new Set(MANIFEST.emoji.map((e) => strip(e.emoji)));
const IDS = new Set(MANIFEST.emoji.map((e) => e.id));
const BY_ID = new Map(MANIFEST.emoji.map((e) => [e.id, e]));
const inPack = (ch) => HAVE.has(strip(ch)) || (ALIASES[strip(ch)] && IDS.has(ALIASES[strip(ch)]));

// a line comment is // at the start of a line or after whitespace (a URL's // is neither)
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const emojiIn = (src) => {
  const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
  return [...seg.segment(code(src))].map((s) => s.segment).filter((s) => /\p{Extended_Pictographic}/u.test(s));
};

test('every emoji the trade bot prints is in the pack', () => {
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
  assert.ok(files.includes('i18n.js') && files.includes('telegram.js'), 'the trade bot sources were not found');
  const missing = new Map();
  let seen = 0;
  for (const f of files) {
    for (const ch of emojiIn(fs.readFileSync(path.join(__dirname, f), 'utf8'))) {
      seen++;
      if (!inPack(ch)) missing.set(strip(ch), [...(missing.get(strip(ch)) || []), f]);
    }
  }
  assert.ok(seen > 200, `only ${seen} emoji found in the trade bot — the scan is not reading it`);
  assert.deepEqual([...missing].map(([ch, fs_]) => `${ch} (${[...new Set(fs_)].join(', ')})`), [], 'draw it (scripts/emoji/set5.js is the pattern), or map it in ALIASES');
});

test('a ZWJ emoji is read whole', () => {
  // the scan must see the dev snipe's 🧑‍💻 as one emoji, and find it in the pack as one
  assert.deepEqual(emojiIn("'🧑‍💻 Dev snipe'"), ['🧑‍💻']);
  assert.ok(inPack('🧑‍💻'), 'the pack has no 🧑‍💻');
  // and a comment's emoji is not counted; a URL's // does not start one
  assert.deepEqual(emojiIn("// 🧂 in a comment\nconst u = 'https://x.y/🔗';"), ['🔗']);
});

test('a status dot is a status dot, not a trade or a chain', () => {
  // the trade bot prints 🟢 🔴 ⚪ as a STATE (ON/OFF, profit/loss, healthy/stale);
  // the pack's first 🟢 🔴 are the BUY and SELL badges and its ⚪ is Sonic's mark
  const src = fs.readFileSync(path.join(__dirname, 'telegram.js'), 'utf8');
  assert.match(src, /'🟢 ON' : '⚪ OFF'/, 'the trade bot no longer prints 🟢/⚪ as a switch state — re-check TRADE_BOT');
  for (const [ch, id] of Object.entries(TRADE_BOT)) {
    const e = BY_ID.get(id);
    assert.ok(e, `TRADE_BOT maps ${ch} to "${id}", which is not in the pack`);
    assert.equal(strip(e.emoji), strip(ch), `"${id}" is uploaded under ${e.emoji}, not ${ch}`);
    assert.equal(e.group, 'icon', `"${id}" is not an icon`);
    assert.match(e.use, /status dot/, `"${id}" does not say it is a status dot`);
  }
  assert.deepEqual(Object.keys(TRADE_BOT).sort(), ['⚪', '🔴', '🟢'].sort());
});

test('every chain the trade bot trades has its own mark in the pack, by KEY', () => {
  // matched by key, never by character: the trade bot writes 🔷 for Arbitrum
  // (the pack's 🔷 is Ethereum) and ⟠ for Ethereum (not an emoji at all)
  const src = fs.readFileSync(path.join(__dirname, 'chains.js'), 'utf8');
  const keys = [...src.matchAll(/key: '([a-z0-9]+)', name: '[^']+', emoji: '/g)].map((m) => m[1]);
  assert.ok(keys.length >= 6 && keys.includes('robinhood') && keys.includes('solana'), `chains.js read as ${keys}`);
  const missing = keys.filter((k) => !BY_ID.has(`chain-${k}`));
  assert.deepEqual(missing, [], 'a chain the trade bot trades has no chain-<key> mark in the pack');
});
