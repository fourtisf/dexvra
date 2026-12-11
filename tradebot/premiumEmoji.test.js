'use strict';
// Dexvra's premium emoji in the trade bot's message text (premiumEmoji.js), and
// the one guarantee that matters more than the decoration: a message Telegram
// refuses for its custom emoji is sent again PLAIN, never lost.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, 'public', 'brand', 'emoji', 'manifest.json'), 'utf8'));
const { ALIASES, TRADE_BOT } = require(path.join(REPO, 'scripts', 'emoji', 'emoji.js'));
const { buildIds, tradeChainsFrom } = require(path.join(REPO, 'bot', 'scripts', 'emoji-ids.js'));

// a published pack: every emoji uploaded under its character, id 5…<n>
const fakeId = (n) => String(5000000000000000000n + BigInt(n));
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: fakeId(e.n) });
const { file } = buildIds({ manifest: MANIFEST, stickers, setNames: ['dexvra', 'dexvratrade'], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(__dirname, 'chains.js'), 'utf8')) });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dexvra-ids-tb-'));
fs.writeFileSync(path.join(dir, 'ids.local.json'), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;
process.env.TRADEBOT_TOKEN = process.env.TRADEBOT_TOKEN || 'x:y';

const pe = require('./premiumEmoji');
const id = (key) => fakeId(MANIFEST.emoji.find((e) => e.id === key).n);
const tag = (ch, key) => `<tg-emoji emoji-id="${id(key)}">${ch}</tg-emoji>`;
const look = (map) => (g) => map[g] || null;

test('an emoji in the text is wrapped; everything else is left byte for byte', () => {
  const out = pe.premiumize('✅ <b>Bought</b> 1,000 $PEPE', look({ '✅': '5000000000000000048' }));
  assert.equal(out, '<tg-emoji emoji-id="5000000000000000048">✅</tg-emoji> <b>Bought</b> 1,000 $PEPE');
  const plain = 'nothing here';
  assert.strictEqual(pe.premiumize(plain, look({ '✅': '1' })), plain, 'no emoji, the same string');
});

test('never inside <code>, <pre>, an existing <tg-emoji>, or a tag; a link\'s TEXT is decorated', () => {
  const m = look({ '🔥': '111111', '✅': '222222' });
  assert.equal(pe.premiumize('<code>🔥</code> 🔥', m), '<code>🔥</code> <tg-emoji emoji-id="111111">🔥</tg-emoji>');
  assert.equal(pe.premiumize('<pre>🔥\n🔥</pre>', m), '<pre>🔥\n🔥</pre>');
  // the href is an attribute and is never read; the label is text (the card's
  // "<a href>🌐 Website</a>" icons were the ones nothing reached)
  assert.equal(pe.premiumize('<a href="https://x.y/🔥">🔥 link</a> ✅', m), '<a href="https://x.y/🔥"><tg-emoji emoji-id="111111">🔥</tg-emoji> link</a> <tg-emoji emoji-id="222222">✅</tg-emoji>');
  assert.equal(pe.premiumize('<tg-emoji emoji-id="9">🔥</tg-emoji>', m), '<tg-emoji emoji-id="9">🔥</tg-emoji>');
  // nested and closed again: what follows is decorated
  assert.equal(pe.premiumize('<b><code>a🔥</code></b>🔥', m), '<b><code>a🔥</code></b><tg-emoji emoji-id="111111">🔥</tg-emoji>');
});

test('a ZWJ emoji is one emoji, and the count stops at Telegram\'s ceiling', () => {
  assert.equal(pe.premiumize('🧑‍💻 Dev', look({ '🧑‍💻': '333333' })), '<tg-emoji emoji-id="333333">🧑‍💻</tg-emoji> Dev');
  const many = '🔥'.repeat(pe.MAX_PER_MESSAGE + 5);
  const out = pe.premiumize(many, look({ '🔥': '111111' }));
  assert.equal((out.match(/<tg-emoji/g) || []).length, pe.MAX_PER_MESSAGE);
  assert.ok(out.endsWith('🔥'.repeat(5)));
});

test('stand-ins: the card\'s <a>𝕏 Twitter</a> is the X logo, ⟠ is Ethereum — swapped for an emoji inside the tag', () => {
  const body = { chat_id: 42, parse_mode: 'HTML', text: '🔗 <b>Links:</b> <a href="https://x.com/t">𝕏 Twitter</a> · ⟠ Ethereum · ✓ done' };
  const out = pe.decorate('sendMessage', body).text;
  assert.ok(!out.includes('𝕏') && !out.includes('⟠') && !out.includes('✓'), out);
  const xc = MANIFEST.emoji.find((e) => e.id === 'x').emoji;
  assert.ok(out.includes(`<a href="https://x.com/t">${tag(xc, 'x')} Twitter</a>`), out);
  assert.ok(out.includes(tag(MANIFEST.emoji.find((e) => e.id === 'chain-ethereum').emoji, 'chain-ethereum')), 'Ethereum is Ethereum, not the trade bot\'s 🔷 Arbitrum');
});

test('the trade bot\'s meanings: 🟢 its status dot, 🔷 Arbitrum, ✖ plain', () => {
  const body = { chat_id: 42, parse_mode: 'HTML', text: 'Master switch: <b>🟢 ON</b> · 🔷 Arbitrum · tap ✖ Cancel' };
  const out = pe.decorate('sendMessage', body).text;
  assert.ok(out.includes(tag('🟢', 'dot-on')), '🟢 is the status dot, not the BUY badge');
  assert.ok(!out.includes(id('buy')));
  assert.ok(out.includes(tag('🔷', 'chain-arbitrum')), '🔷 is Arbitrum for the trade bot');
  assert.ok(out.includes('✖ Cancel') && !out.includes(id('x')), '✖ is the Cancel button, never the X logo');
});

test('the TEXT half: only a private chat, only HTML; it leaves the buttons to decorateButtons', () => {
  const base = { parse_mode: 'HTML', text: '✅ done', reply_markup: { inline_keyboard: [[{ text: '✅ Yes', callback_data: 'y' }]] } };
  for (const chat_id of [-1001234567890, -42, 'abc']) assert.strictEqual(pe.decorate('sendMessage', { ...base, chat_id }).text, '✅ done', `chat ${chat_id}`);
  assert.strictEqual(pe.decorate('sendMessage', { ...base, chat_id: 7, parse_mode: undefined }).text, '✅ done', 'not HTML');
  assert.strictEqual(pe.decorate('answerCallbackQuery', { chat_id: 7, parse_mode: 'HTML', text: '✅ done' }).text, '✅ done', 'a toast');
  const out = pe.decorate('sendMessage', { ...base, chat_id: 7 });
  assert.ok(out.text.includes('<tg-emoji'));
  assert.deepEqual(out.reply_markup, base.reply_markup, 'decorate() is the text: a label carries no entities (its icon is decorateButtons\'s)');
  assert.ok(pe.decorate('sendPhoto', { chat_id: 7, parse_mode: 'HTML', caption: '✅ done' }).caption.includes('<tg-emoji'), 'a caption is text too');
});

test('a refusal of the custom emoji sends the message again PLAIN, and the trade bot stops trying', async () => {
  pe._reset();
  const tg = require('./telegram')._test.tg;
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const b = JSON.parse(init.body);
    seen.push(b.text);
    const refuse = b.text.includes('<tg-emoji');
    return { status: refuse ? 400 : 200, json: async () => (refuse ? { ok: false, error_code: 400, description: 'Bad Request: custom emoji entities can\'t be used' } : { ok: true, result: { message_id: 1 } }) };
  };
  try {
    const r = await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ Bought' });
    assert.equal(r.ok, true, 'the message still went out');
    assert.equal(seen.length, 2);
    assert.ok(seen[0].includes('<tg-emoji') && seen[1] === '✅ Bought', 'decorated, then plain');
    // paused: the next message goes plain the first time
    await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ Sold' });
    assert.equal(seen[2], '✅ Sold');
    // a refusal that is NOT about the emoji is returned as it always was
    let calls = 0;
    globalThis.fetch = async () => { calls++; return { status: 400, json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: message to edit not found' }) }; };
    pe._reset();
    const r2 = await tg('editMessageText', { chat_id: 7, message_id: 3, parse_mode: 'HTML', text: '✅ x' });
    assert.equal(r2.ok, false);
    assert.equal(calls, 1, 'not retried: that refusal is about the message, not its emoji');
  } finally { globalThis.fetch = orig; pe._reset(); }
});

test('nothing published, or switched off: the body is the body', () => {
  const body = { chat_id: 7, parse_mode: 'HTML', text: '✅ done' };
  process.env.TRADEBOT_PREMIUM_EMOJI = '0';
  try { assert.strictEqual(pe.decorate('sendMessage', body), body); } finally { delete process.env.TRADEBOT_PREMIUM_EMOJI; }
  process.env.DEXVRA_EMOJI = '0';
  try { assert.strictEqual(pe.decorate('sendMessage', body), body); } finally { delete process.env.DEXVRA_EMOJI; }
});

// "saya ingin semua fitur bot kaya gni emojinya juga harus premium": the trade
// bot's buttons carry Dexvra's icon (shared/emoji/buttonIcons.js), in the trade
// bot's own meaning, and come back plain when Telegram does not keep them.
const KB = { inline_keyboard: [
  [{ text: '🟢 Auto-buy ON', callback_data: 'a' }, { text: '⬜ Wallet 2', callback_data: 'w' }],
  [{ text: '✖ Cancel', callback_data: 'x' }, { text: '🔄 Refresh', callback_data: 'r' }],
] };

test('buttons: the leading emoji becomes the icon, in the trade bot\'s meaning; a group or a channel is untouched', () => {
  pe._reset();
  const out = pe.decorateButtons('sendMessage', { chat_id: 7, text: 'x', reply_markup: KB });
  const b = out.reply_markup.inline_keyboard;
  assert.deepEqual(b[0][0], { text: 'Auto-buy ON', callback_data: 'a', icon_custom_emoji_id: id('dot-on') });
  assert.equal(b[0][1].icon_custom_emoji_id, id('sq-off'), '⬜ is its "not selected" box, not the raid bar');
  assert.equal(b[1][0].icon_custom_emoji_id, id('cross'), '✖ Cancel is the red cross on a button, never the X logo');
  assert.notEqual(b[1][0].icon_custom_emoji_id, id('x'));
  assert.strictEqual(KB.inline_keyboard[0][0].text, '🟢 Auto-buy ON', 'the caller\'s keyboard is not mutated');
  const grp = { chat_id: -1002, text: 'x', reply_markup: KB };
  assert.strictEqual(pe.decorateButtons('sendMessage', grp), grp, 'a private chat only');
  process.env.TRADEBOT_BUTTON_ICONS = '0';
  try { const body = { chat_id: 7, reply_markup: KB }; assert.strictEqual(pe.decorateButtons('sendMessage', body), body); } finally { delete process.env.TRADEBOT_BUTTON_ICONS; }
});

test('⚠️ an echo without the custom emoji puts the plain labels back, before tg() returns, and closes the icons', async () => {
  pe._reset();
  const tg = require('./telegram')._test.tg;
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    const b = JSON.parse(init.body);
    seen.push([method, b]);
    // the revert takes its time: only an AWAITED revert finishes before tg() returns
    if (method === 'editMessageReplyMarkup') { await new Promise((r) => setTimeout(r, 15)); seen.push(['edit-done']); }
    // Telegram kept the message and stripped every custom emoji: the owner has no Premium
    return { status: 200, json: async () => ({ ok: true, result: method === 'editMessageReplyMarkup' ? true : { message_id: 9, chat: { id: b.chat_id }, text: 'Bought', reply_markup: KB } }) };
  };
  try {
    const r = await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ Bought', reply_markup: KB });
    assert.equal(r.ok, true);
    assert.deepEqual(seen.map(([m]) => m), ['sendMessage', 'editMessageReplyMarkup', 'edit-done'], 'the revert is awaited inside tg()');
    assert.ok(seen[0][1].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id, 'the send carried the icons');
    assert.deepEqual(seen[1][1], { chat_id: 7, message_id: 9, reply_markup: KB }, 'the caller\'s own labels, emoji and all');
    await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ Sold', reply_markup: KB });
    assert.deepEqual(seen[3][1].reply_markup, KB, 'closed: the next keyboard goes out plain');
    assert.equal(seen.length, 4, 'and needs no revert');
  } finally { globalThis.fetch = orig; pe._reset(); }
});

test('an echo that kept the icons changes nothing; a refusal naming the icon re-sends plain', async () => {
  pe._reset();
  const tg = require('./telegram')._test.tg;
  const seen = [];
  const orig = globalThis.fetch;
  let refuse = false;
  globalThis.fetch = async (url, init) => {
    const b = JSON.parse(init.body);
    seen.push(b);
    const iconed = JSON.stringify(b.reply_markup || {}).includes('icon_custom_emoji_id');
    if (refuse && iconed) return { status: 400, json: async () => ({ ok: false, error_code: 400, description: 'Bad Request: BUTTON_ICON_INVALID' }) };
    return { status: 200, json: async () => ({ ok: true, result: { message_id: 1, chat: { id: b.chat_id }, reply_markup: b.reply_markup } }) };
  };
  try {
    await tg('sendMessage', { chat_id: 7, text: 'pick', reply_markup: KB });
    assert.equal(seen.length, 1, 'kept → no revert');
    pe._reset();
    refuse = true;
    const r = await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ pick', reply_markup: KB });
    assert.equal(r.ok, true, 'the message still went out');
    assert.deepEqual(seen[2].reply_markup, KB, 'the retry is the caller\'s body');
    await tg('sendMessage', { chat_id: 7, parse_mode: 'HTML', text: '✅ again', reply_markup: KB });
    assert.deepEqual(seen[3].reply_markup, KB, 'the icons stopped');
    assert.ok(seen[3].text.includes('<tg-emoji'), 'the text\'s emoji did not');
  } finally { globalThis.fetch = orig; pe._reset(); }
});

test('every trade-bot button label that starts with an emoji has a Dexvra icon', () => {
  const bi = require('../shared/emoji/buttonIcons');
  const strip = (s) => String(s).replace(/️/g, '');
  const BY_CHAR = new Set(MANIFEST.emoji.map((e) => strip(e.emoji)));
  const ALIAS = new Set(Object.keys(ALIASES).map(strip));
  const TRADE = new Set(Object.entries(TRADE_BOT).filter(([, v]) => v).map(([k]) => strip(k)));
  const has = (g) => strip(g) in bi.BUTTON_KEYS || TRADE.has(strip(g)) || BY_CHAR.has(strip(g)) || ALIAS.has(strip(g));
  const BUTTON_LINE = /btn\(|rows\(|callback_data|\burl:|inline_keyboard|\{ text: /;
  const found = [];
  for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'))) {
    fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').forEach((line, i) => {
      if (!BUTTON_LINE.test(line)) return;
      for (const m of line.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)) { const l = bi.lead(m[2]); if (l) found.push({ g: l.g, at: `${f}:${i + 1}` }); }
    });
  }
  assert.ok(found.length > 100, `only ${found.length} button labels found — the scanner is blind`);
  assert.ok(found.some((f) => strip(f.g) === '✖'), 'no ✖ Cancel button found — re-check the scan');
  const missing = found.filter((f) => !has(f.g)).map((f) => `${f.g} ${f.at}`);
  assert.deepEqual(missing, [], 'draw it, alias it in ALIASES, or give it a meaning in BUTTON_KEYS');
});

test('the PnL card (a photo sent as multipart) gets its icons too, and its plain labels back if they are dropped', async () => {
  pe._reset();
  const { sendPhotoBuffer } = require('./telegram')._test;
  const seen = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    if (method === 'sendPhoto') {
      seen.push(['sendPhoto', JSON.parse(init.body.get('reply_markup'))]);
      return { status: 200, json: async () => ({ ok: true, result: { message_id: 4, chat: { id: 7 }, reply_markup: KB } }) };
    }
    seen.push([method, JSON.parse(init.body)]);
    return { status: 200, json: async () => ({ ok: true, result: true }) };
  };
  try {
    assert.equal(await sendPhotoBuffer(7, Buffer.from('png'), 'PnL', KB), true);
    assert.equal(seen[0][1].inline_keyboard[0][0].icon_custom_emoji_id, id('dot-on'), 'the card\'s buttons carried icons');
    assert.deepEqual(seen[1], ['editMessageReplyMarkup', { chat_id: 7, message_id: 4, reply_markup: KB }], 'dropped → the plain labels back');
  } finally { globalThis.fetch = orig; pe._reset(); }
});
