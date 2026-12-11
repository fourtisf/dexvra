// 👑 PODIUM — the animated Top-Gainers board ("saya ingin vidio animasi premium",
// after ✨ Lumen was rejected as "looks shit"). A renderer only, shown to the
// operator as a preview: it is not on the admin panel until the design is
// approved. What is pinned now, the rules every gainers board keeps:
//   • render never throws and draws nothing for nothing;
//   • frame 0 IS the still, and the loop has no seam;
//   • 📈 / 🏦 / 💲 off remove the figure, on copies (the caller's coins untouched);
//   • every card prints its MC and price, the rail included;
//   • a count-up settles on EXACTLY the caption's label, and the exit never counts down.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-gainers-podium-"));

const pd = require("../src/gainersPodium");
const kit = require("../src/helpers/canvasKit");
const { fmtPct, fmtCap, fmtPrice } = require("../src/helpers/format");

// Distinct figures per coin, so "the cap is drawn" can only pass if EVERY card drew its own.
const coin = (i, extra = {}) => ({ symbol: "TOK" + i, name: "Token " + i, pct: 220 - i * 17, price: 0.0011 * i, mcap: 1_000_000 * i + 123_000, ...extra });
const many = (n, extra) => Array.from({ length: n }, (_, i) => coin(i + 1, extra));
const canDraw = () => Boolean(kit.canvasLib());
const isPng = (b) => Buffer.isBuffer(b) && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 12) n++; return n; };

function seen(fn) {
  const cv = kit.canvasLib();
  const texts = [];
  const proto = Object.getPrototypeOf(cv.createCanvas(1, 1).getContext("2d"));
  const orig = proto.fillText;
  proto.fillText = function (t, ...r) { texts.push(String(t)); return orig.call(this, t, ...r); };
  return Promise.resolve(fn()).then(() => texts).finally(() => { proto.fillText = orig; });
}

test("ten templates, Top 1 → Top 10, each its own count", () => {
  assert.deepEqual(pd.IDS, Array.from({ length: 10 }, (_, i) => `podium${i + 1}`));
  for (const id of pd.IDS) assert.equal(pd.countOf(id), Number(id.slice(6)));
  assert.equal(pd.isTemplate("prism5"), false);
});

test("nothing to draw → null, never a throw", async () => {
  assert.equal(await pd.still({ template: "podium5", coins: [] }), null);
  assert.equal(await pd.still({ template: "nope", coins: many(5) }), null);
  assert.equal(await pd.render({ template: "podium5", coins: null }), null);
});

test("prepare: the hidden figures are removed on COPIES, and the % label is the caption's own", () => {
  const coins = many(3);
  const out = pd._internals.prepare(coins, 3, { showPct: false, showMcap: false, showPrice: false });
  assert.ok(out.every((c) => c.pctLabel === "" && c.mcap === null && c.price === null));
  assert.equal(coins[0].mcap, 1_123_000, "the caller's coins are untouched");
  const on = pd._internals.prepare(coins, 3, { showPct: true });
  assert.equal(on[0].pctLabel, fmtPct(coins[0].pct));
});

test("the clock: every entrance is over, and every flash has died, before the loop wraps", () => {
  const I = pd._internals;
  for (let place = 0; place < 3; place++) {
    for (const u of [0, 0.999999]) {
      assert.equal(I.pedestalRise(place, u), 1, `place ${place} pedestal up at u=${u}`);
      const st = I.coinState(place, u);
      assert.ok(Math.abs(st.dy) < 1e-6 && st.alpha === 1, `place ${place} coin home at u=${u}`);
      assert.equal(I.flashOf(place, u), 0, `place ${place} no flash at u=${u}`);
      assert.equal(I.plaqueOf(place, u), 1, `place ${place} plaque written at u=${u}`);
    }
  }
  for (let j = 0; j < 7; j++) assert.equal(I.railOf(j, 0.999999), 1, `tile ${j} home before the wrap`);
});

test("no visible coin ever jumps: its turn and height move continuously wherever it can be seen", () => {
  const I = pd._internals;
  const wrap = (a) => { const t = ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; return Math.abs(t); };
  for (let place = 0; place < 3; place++) {
    let prev = I.coinState(place, 0);
    for (let i = 1; i <= 2400; i++) {
      const u = (i / 2400) % 1;
      const st = I.coinState(place, u);
      if (prev.alpha > 0.05 && st.alpha > 0.05) {
        assert.ok(wrap(st.spin - prev.spin) < 0.5, `place ${place}: the coin's turn jumps at u=${u.toFixed(4)}`);
        assert.ok(Math.abs(st.dy - prev.dy) < 40, `place ${place}: the coin jumps height at u=${u.toFixed(4)}`);
      }
      prev = st;
    }
  }
});

test("a count-up settles on exactly the label, and the exit never counts down", () => {
  const I = pd._internals;
  const c = { pct: 204.4, pctLabel: fmtPct(204.4) };
  assert.equal(I.countLabel(c, 1, 0.95), c.pctLabel);
  assert.notEqual(I.countLabel(c, 0.5, 0.9), c.pctLabel, "mid-entrance shows a smaller figure");
  assert.equal(I.countLabel(c, 0.3, 0.68), c.pctLabel, "fading out shows the real figure, not a count-down");
  assert.equal(I.countLabel({ pct: 5, pctLabel: "" }, 0.5, 0.9), "", "📈 off: nothing to count");
});

test("frame 0 is the still, and the loop has no seam", { skip: !canDraw() && "no canvas on this host" }, async () => {
  for (const n of [1, 2, 3, 5, 10]) {
    const o = { template: `podium${n}`, coins: many(n), dateText: "Friday · December 11 · 2026" };
    const png = await pd.still(o);
    assert.ok(isPng(png), `podium${n} still is a PNG`);
    const [a, b, mid] = await pd._internals.frames(o, [0, 1 - 1e-9, 0.85]);
    assert.equal(diff(a, b), 0, `podium${n}: the last frame is the first`);
    assert.ok(diff(a, mid) > 1000, `podium${n}: and it moves in between`);
  }
});

test("every card prints its own MC and price, and 📈 off draws no gain at all", { skip: !canDraw() && "no canvas on this host" }, async () => {
  const coins = many(10);
  const on = await seen(() => pd.still({ template: "podium10", coins }));
  const joined = on.join("\n");
  for (const c of coins) {
    assert.ok(on.includes(fmtPct(c.pct)), `${fmtPct(c.pct)} drawn`);
    assert.ok(joined.includes(`MC ${fmtCap(c.mcap)}`), `MC ${fmtCap(c.mcap)} drawn`);
    assert.ok(joined.includes(fmtPrice(c.price)), `${fmtPrice(c.price)} drawn`);
  }
  const off = await seen(() => pd.still({ template: "podium10", coins, showPct: false, showMcap: false }));
  for (const c of coins) {
    assert.ok(!off.includes(fmtPct(c.pct)), `${fmtPct(c.pct)} not drawn with 📈 off`);
    assert.ok(!off.join("\n").includes(`MC ${fmtCap(c.mcap)}`), `MC not drawn with 🏦 off`);
  }
});
