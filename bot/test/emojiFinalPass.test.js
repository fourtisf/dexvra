// "bagaimana agar masalah ini tidak terjadi lgi saya ingin semua emoji pakai
// emoji dexvra" — the guard. Every template, rendered with an emoji in EVERY
// placeholder, must reach the reader with each emoji Dexvra has as Dexvra's.
// templates.render's final pass is what makes that true, so a var added later —
// built in code, carrying an icon — is covered without anybody remembering to.
// The 📃 on the buy-bot receipt was exactly that var.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-finalpass-"));
const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const { ALIASES, TRADE_BOT, MAIN_BOT } = require(path.join(REPO, "scripts", "emoji", "emoji.js"));
const { buildIds, tradeChainsFrom } = require("../scripts/emoji-ids");
const stickers = {};
for (const e of MANIFEST.emoji) (stickers[e.set] = stickers[e.set] || []).push({ emoji: e.emoji, custom_emoji_id: String(5000000000000000000n + BigInt(e.n)) });
const { file } = buildIds({
  manifest: MANIFEST, stickers, setNames: ["dexvra", "dexvratrade"], aliases: ALIASES, tradeBot: TRADE_BOT,
  tradeChains: tradeChainsFrom(fs.readFileSync(path.join(REPO, "tradebot", "chains.js"), "utf8")), mainBot: MAIN_BOT,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dx-finalpass-ids-"));
fs.writeFileSync(path.join(dir, "ids.local.json"), JSON.stringify(file));
process.env.DEXVRA_EMOJI_DIR = dir;

const dexvra = require("../../shared/emoji/dexvraIds");
const tpl = require("../src/templates");
const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
const PICTO = /\p{Extended_Pictographic}/u;

/** Every emoji Dexvra has that reaches the reader plain: [{ g, at }]. */
function plainLeft(p) {
  if (!p || typeof p !== "object" || p.text == null) return [];
  const ents = p.entities || [];
  const covered = (a, b) => ents.some((e) => e.offset <= a && e.offset + e.length >= b && (e.type === "custom_emoji" || e.type === "code" || e.type === "pre"));
  const out = [];
  let off = 0;
  for (const { segment: g } of seg.segment(p.text)) {
    const a = off;
    off += g.length;
    // a stand-in (𝕏 ◎ ⧫ ⟠ ✓) is not an emoji to Unicode, and this guard walked
    // past 𝕏 exactly as the promotion did — so it is asked about by name
    if (!(PICTO.test(g) && dexvra.idForChar(g)) && !dexvra.standIn(g)) continue;
    if (!covered(a, off)) out.push({ g, at: a });
  }
  return out;
}

// one emoji the pack has in every placeholder a template could be handed
const ICONS = ["📃", "🔥", "🚀", "✅", "🔔", "⏳", "💎", "📊", "𝕏", "✓"];
function varsFor(key) {
  const vars = {};
  const names = new Set([...(tpl.meta(key).ph || []), ...[...String((tpl.getRawValue ? tpl.getRawValue(key) : tpl.DEFAULTS[key]) || "").matchAll(/\{(\w+)\}/g)].map((m) => m[1])]);
  [...names].forEach((n, i) => { vars[n] = `${ICONS[i % ICONS.length]} v${i}`; });
  return vars;
}

test("every template, with an emoji in every placeholder, reaches the reader with Dexvra's emoji only", () => {
  const leaks = [];
  let checked = 0;
  for (const key of tpl.keys()) {
    const out = tpl.render(key, varsFor(key));
    if (!out || typeof out !== "object" || out.text == null) continue; // the legacy HTML shape keeps its own rule
    checked++;
    for (const l of plainLeft(out)) leaks.push(`${key}: ${l.g} at ${l.at}`);
  }
  assert.ok(checked > 150, `only ${checked} templates checked — the sweep is blind`);
  assert.ok(tpl.keys().filter((k) => JSON.stringify(tpl.DEFAULTS[k] || "").includes("𝕏")).length > 10, "no template carries 𝕏 — re-check the sweep");
  assert.deepEqual(leaks, [], "an emoji Dexvra has went out plain");
});

test("the final pass keeps what is not plain: a token's own emoji, code, and an operator's choice", () => {
  // a token's own custom emoji, spliced in as a var, keeps its id
  const tokenFrag = "[🐸](emoji/6000000000000000001)";
  const out = tpl.renderValue("Token {logo} 🔥 `🔥 in code`", { logo: tokenFrag });
  const ids = out.entities.filter((e) => e.type === "custom_emoji").map((e) => e.custom_emoji_id);
  assert.ok(ids.includes("6000000000000000001"), "the token's own emoji stays the token's");
  assert.ok(ids.includes(dexvra.idForChar("🔥")), "the plain 🔥 became Dexvra's");
  const codeAt = out.text.indexOf("🔥 in code");
  assert.ok(!out.entities.some((e) => e.type === "custom_emoji" && e.offset === codeAt), "nothing inside code");
});

test("PREMIUM_EMOJI_PROMOTE=0 turns the final pass off with everything else", () => {
  process.env.PREMIUM_EMOJI_PROMOTE = "0";
  try {
    const out = tpl.renderValue("x {a}", { a: "🔥" });
    assert.ok(!(out.entities || []).some((e) => e.type === "custom_emoji"));
  } finally { delete process.env.PREMIUM_EMOJI_PROMOTE; }
});

// The second net: text a caller appends AFTER the render. A template render is
// marked for the transport, and its plain leftovers get the same final pass —
// in a DM or a group (helpers/premiumOut.js) and in a channel post the premium
// account sends (gramjs.sendToChannel).
test("an emoji appended to a template render after the render is Dexvra's too — DM, group and channel", async () => {
  const po = require("../src/helpers/premiumOut");
  po._reset();
  const rendered = tpl.render("settoken_ok", varsFor("settoken_ok"));
  const appended = { text: `${rendered.text}\n🔥 appended later`, entities: rendered.entities };
  const at = appended.text.lastIndexOf("🔥");
  const r = po.prepare("sendMessage", po.keepPlain({ chat_id: 42, ...appended }));
  assert.ok(r.decorated);
  assert.ok(r.body.entities.some((e) => e.type === "custom_emoji" && e.offset === at), "the transport promoted the appended 🔥");
  assert.equal(r.body.text, appended.text, "the text is untouched");
  assert.deepEqual(plainLeft(r.body), []);

  const gramjs = require("../src/gramjs");
  const posted = [];
  gramjs._setClient({ connected: true, getEntity: async () => ({ id: 1 }), sendMessage: async (target, opts) => { posted.push(opts); return { id: 9 }; } });
  await gramjs.sendToChannel("@dexvralisting", { text: appended.text, entities: appended.entities });
  gramjs._setClient(null);
  assert.equal(posted.length, 1, "the channel post went out");
  const ids = posted[0].formattingEntities.filter((e) => e.className === "MessageEntityCustomEmoji").map((e) => e.offset);
  assert.ok(ids.includes(at), "the channel post's appended 🔥 is Dexvra's");
});
