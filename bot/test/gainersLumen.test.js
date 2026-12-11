// ✨ LUMEN — the clean animated Top-Gainers board ("buatkan viido top gainer lgi
// yang lebih premium bagus clean"). A renderer only, shown to the operator as a
// preview: it is not on the admin panel until the design is approved. What is
// pinned now, the rules every gainers board keeps:
//   • render never throws and draws nothing for nothing;
//   • frame 0 IS the still, and the loop has no seam;
//   • 📈 / 🏦 / 💲 off remove the figure, on copies (the caller's coins untouched);
//   • the gain counts up to EXACTLY the caption's label.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-gainers-lumen-"));

const lm = require("../src/gainersLumen");
const kit = require("../src/helpers/canvasKit");
const { fmtPct } = require("../src/helpers/format");

const coin = (i, extra = {}) => ({ symbol: "TOK" + i, name: "Token " + i, pct: 220 - i * 17, price: 0.0123, mcap: 7_654_321, ...extra });
const many = (n, extra) => Array.from({ length: n }, (_, i) => coin(i + 1, extra));
const canDraw = () => Boolean(kit.canvasLib());
const isPng = (b) => Buffer.isBuffer(b) && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 12) n++; return n; };

test("ten templates, Top 1 → Top 10, each its own count", () => {
  assert.deepEqual(lm.IDS, Array.from({ length: 10 }, (_, i) => `lumen${i + 1}`));
  for (const id of lm.IDS) assert.equal(lm.countOf(id), Number(id.slice(5)));
  assert.equal(lm.isTemplate("prism5"), false);
});

test("nothing to draw → null, never a throw", async () => {
  assert.equal(await lm.still({ template: "lumen5", coins: [] }), null);
  assert.equal(await lm.still({ template: "nope", coins: many(5) }), null);
  assert.equal(await lm.render({ template: "lumen5", coins: null }), null);
});

test("prepare: the hidden figures are removed on COPIES, and the % label is the caption's own", () => {
  const coins = many(3);
  const out = lm._internals.prepare(coins, 3, { showPct: false, showMcap: false, showPrice: false });
  assert.ok(out.every((c) => c.pctLabel === "" && c.mcap === null && c.price === null));
  assert.equal(coins[0].mcap, 7_654_321, "the caller's coins are untouched");
  const on = lm._internals.prepare(coins, 3, { showPct: true });
  assert.equal(on[0].pctLabel, fmtPct(coins[0].pct));
});

test("frame 0 is the still, and the loop has no seam", { skip: !canDraw() && "no canvas on this host" }, async () => {
  for (const n of [1, 4, 10]) {
    const o = { template: `lumen${n}`, coins: many(n), dateText: "Friday · December 11 · 2026" };
    const png = await lm.still(o);
    assert.ok(isPng(png), `lumen${n} still is a PNG`);
    const [a, b, mid] = await lm._internals.frames(o, [0, 1 - 1e-9, 0.8]);
    assert.equal(diff(a, b), 0, `lumen${n}: the last frame is the first`);
    assert.ok(diff(a, mid) > 1000, `lumen${n}: and it moves in between`);
  }
});

test("the gain counts up to exactly its label, and 📈 off draws no gain at all", { skip: !canDraw() && "no canvas on this host" }, async () => {
  const cv = kit.canvasLib();
  const seen = (fn) => {
    const texts = [];
    const proto = Object.getPrototypeOf(cv.createCanvas(1, 1).getContext("2d"));
    const orig = proto.fillText;
    proto.fillText = function (t, ...r) { texts.push(String(t)); return orig.call(this, t, ...r); };
    return Promise.resolve(fn()).then(() => texts).finally(() => { proto.fillText = orig; });
  };
  const coins = many(5);
  const on = await seen(() => lm.still({ template: "lumen5", coins }));
  for (const c of coins) assert.ok(on.includes(fmtPct(c.pct)), `${fmtPct(c.pct)} drawn`);
  const off = await seen(() => lm.still({ template: "lumen5", coins, showPct: false }));
  for (const c of coins) assert.ok(!off.includes(fmtPct(c.pct)), `${fmtPct(c.pct)} not drawn with 📈 off`);
});
