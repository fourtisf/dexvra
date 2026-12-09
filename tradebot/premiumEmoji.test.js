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

test('never inside <code>, <pre>, <a>, an existing <tg-emoji>, or a tag', () => {
  const m = look({ '🔥': '111111', '✅': '222222' });
  assert.equal(pe.premiumize('<code>🔥</code> 🔥', m), '<code>🔥</code> <tg-emoji emoji-id="111111">🔥</tg-emoji>');
  assert.equal(pe.premiumize('<pre>🔥\n🔥</pre>', m), '<pre>🔥\n🔥</pre>');
  assert.equal(pe.premiumize('<a href="https://x.y/🔥">🔥 link</a> ✅', m), '<a href="https://x.y/🔥">🔥 link</a> <tg-emoji emoji-id="222222">✅</tg-emoji>');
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

test('the trade bot\'s meanings: 🟢 its status dot, 🔷 Arbitrum, ✖ plain', () => {
  const body = { chat_id: 42, parse_mode: 'HTML', text: 'Master switch: <b>🟢 ON</b> · 🔷 Arbitrum · tap ✖ Cancel' };
  const out = pe.decorate('sendMessage', body).text;
  assert.ok(out.includes(tag('🟢', 'dot-on')), '🟢 is the status dot, not the BUY badge');
  assert.ok(!out.includes(id('buy')));
  assert.ok(out.includes(tag('🔷', 'chain-arbitrum')), '🔷 is Arbitrum for the trade bot');
  assert.ok(out.includes('✖ Cancel') && !out.includes(id('x')), '✖ is the Cancel button, never the X logo');
});

test('only a private chat, only HTML, only text: a channel, a group and a button are untouched', () => {
  const base = { parse_mode: 'HTML', text: '✅ done', reply_markup: { inline_keyboard: [[{ text: '✅ Yes', callback_data: 'y' }]] } };
  for (const chat_id of [-1001234567890, -42, 'abc']) assert.strictEqual(pe.decorate('sendMessage', { ...base, chat_id }).text, '✅ done', `chat ${chat_id}`);
  assert.strictEqual(pe.decorate('sendMessage', { ...base, chat_id: 7, parse_mode: undefined }).text, '✅ done', 'not HTML');
  assert.strictEqual(pe.decorate('answerCallbackQuery', { chat_id: 7, parse_mode: 'HTML', text: '✅ done' }).text, '✅ done', 'a toast');
  const out = pe.decorate('sendMessage', { ...base, chat_id: 7 });
  assert.ok(out.text.includes('<tg-emoji'));
  assert.deepEqual(out.reply_markup, base.reply_markup, 'button labels are never touched');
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
