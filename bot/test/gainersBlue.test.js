// 💎 SAPPHIRE — ten animated Top-Gainers designs, one per count, all Dexvra blue
// ("buatkan 10 media gif berbedaa dengan konsep berbeda piwarna biru premium").
// Renderers only, shown to the operator as previews: not on the admin panel
// until the set is approved. What is pinned, for EVERY design:
//   • render never throws and draws nothing for nothing;
//   • frame 0 IS the still, the loop has no seam, and it moves in between;
//   • every card prints its own gain, MC and price; 📈 / 🏦 / 💲 off remove them;
//   • a short board draws the design for its count;
//   • a count-up settles on exactly the caption's label and never counts down.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-gainers-blue-"));

const blue = require("../src/gainersBlue");
const K = require("../src/gainersBlue/kit");
const kit = require("../src/helpers/canvasKit");
const { fmtPct, fmtCap, fmtPrice } = require("../src/helpers/format");

// Distinct figures per coin, so "the cap is drawn" can only pass if EVERY card drew its own.
const coin = (i, extra = {}) => ({ symbol: "TK" + i, name: "Token " + i, pct: 240 - i * 19, price: 0.0011 * i, mcap: 1_000_000 * i + 123_000, ...extra });
const many = (n, extra) => Array.from({ length: n }, (_, i) => coin(i + 1, extra));
const canDraw = () => Boolean(kit.canvasLib());
const isPng = (b) => Buffer.isBuffer(b) && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 12) n++; return n; };
const DATE = "Friday · December 11 · 2026";

function seen(fn) {
  const cv = kit.canvasLib();
  const texts = [];
  const proto = Object.getPrototypeOf(cv.createCanvas(1, 1).getContext("2d"));
  const orig = proto.fillText;
  proto.fillText = function (t, ...r) { texts.push(String(t)); return orig.call(this, t, ...r); };
  return Promise.resolve(fn()).then(() => texts).finally(() => { proto.fillText = orig; });
}

test("ten templates, Top 1 → Top 10, each its OWN concept", () => {
  assert.deepEqual(blue.IDS, Array.from({ length: 10 }, (_, i) => `blue${i + 1}`));
  for (const id of blue.IDS) assert.equal(blue.countOf(id), Number(id.slice(4)));
  const names = blue.IDS.map((id) => blue.TEMPLATES[id].name);
  assert.equal(new Set(names).size, 10, `ten different designs: ${names.join(", ")}`);
  assert.equal(blue.isTemplate("prism5"), false);
});

test("nothing to draw → null, never a throw", async () => {
  assert.equal(await blue.still({ template: "blue5", coins: [] }), null);
  assert.equal(await blue.still({ template: "nope", coins: many(5) }), null);
  assert.equal(await blue.render({ template: "blue5", coins: null }), null);
});

test("prepare: the hidden figures are removed on COPIES, and the % label is the caption's own", () => {
  const coins = many(3);
  const out = blue._internals.prepare(coins, 3, { showPct: false, showMcap: false, showPrice: false });
  assert.ok(out.every((c) => c.pctLabel === "" && c.mcap === null && c.price === null));
  assert.equal(coins[0].mcap, 1_123_000, "the caller's coins are untouched");
  assert.equal(blue._internals.prepare(coins, 3, { showPct: true })[0].pctLabel, fmtPct(coins[0].pct));
});

test("a short board draws the design for ITS count", { skip: !canDraw() && "no canvas on this host" }, async () => {
  const b = await blue._internals.board({ template: "blue10", coins: many(6) });
  assert.equal(b.n, 6);
  assert.equal(b.design.name, blue.designFor(6).name);
  assert.equal(blue.designFor(6).n, 6);
});

test("a count-up settles on exactly the label, and the exit never counts down", () => {
  const c = { pct: 204.4, pctLabel: fmtPct(204.4) };
  assert.equal(K.countLabel(c, 1, 0.95), c.pctLabel);
  assert.notEqual(K.countLabel(c, 0.5, 0.9), c.pctLabel, "mid-entrance shows a smaller figure");
  assert.equal(K.countLabel(c, 0.3, 0.68), c.pctLabel, "fading out shows the real figure, not a count-down");
  assert.equal(K.countLabel({ pct: 5, pctLabel: "" }, 0.5, 0.9), "", "📈 off: nothing to count");
});

test("every design: frame 0 is the still, the loop has no seam, and it moves", { skip: !canDraw() && "no canvas on this host" }, async () => {
  for (const id of blue.IDS) {
    const o = { template: id, coins: many(blue.countOf(id)), dateText: DATE };
    assert.ok(isPng(await blue.still(o)), `${id} still is a PNG`);
    // the FIRST frame drawn on a fresh context is the still; the video's frames are
    // drawn on a used one — so frame 0 is drawn twice and the two must agree
    const [a, a2, b, mid] = await blue._internals.frames(o, [0, 0, 1 - 1e-9, 0.85]);
    assert.equal(diff(a, a2), 0, `${id} (${blue.TEMPLATES[id].name}): no state leaks from one frame into the next`);
    assert.equal(diff(a, b), 0, `${id} (${blue.TEMPLATES[id].name}): the last frame is the first`);
    assert.ok(diff(a, mid) > 1000, `${id}: it moves in between`);
  }
});

// Blocks of 16×16 whose mean brightness moved by more than 6: blind to the sub-pixel
// shifts motion makes between two frames 0.0002 of a loop apart, not to a JUMP.
function coarse(a, b) {
  const W = blue.OUT_W, H = blue.OUT_H, S = 16;
  let n = 0;
  for (let by = 0; by + S <= H; by += S) {
    for (let bx = 0; bx + S <= W; bx += S) {
      let sa = 0, sb = 0;
      for (let y = by; y < by + S; y++) {
        for (let x = bx; x < bx + S; x++) {
          const i = (y * W + x) * 4;
          sa += a[i] + a[i + 1] + a[i + 2];
          sb += b[i] + b[i + 1] + b[i + 2];
        }
      }
      if (Math.abs(sa - sb) / (S * S * 3) > 6) n++;
    }
  }
  return n;
}

test("every design: nothing jumps where one phase hands over to the next", { skip: !canDraw() && "no canvas on this host" }, async () => {
  for (const id of blue.IDS) {
    const o = { template: id, coins: many(blue.countOf(id)) };
    for (const at of [K.HOLD_END, K.EXIT_END]) {
      const [a, b] = await blue._internals.frames(o, [at - 1e-4, at + 1e-4]);
      assert.ok(coarse(a, b) <= 4, `${id} (${blue.TEMPLATES[id].name}) jumps at u=${at}: ${coarse(a, b)} blocks`);
    }
  }
});

test("every design: every card prints its own gain, MC and price; the switches remove them", { skip: !canDraw() && "no canvas on this host" }, async () => {
  for (const id of blue.IDS) {
    const coins = many(blue.countOf(id));
    const on = (await seen(() => blue.still({ template: id, coins, dateText: DATE }))).join("\n");
    for (const c of coins) {
      assert.ok(on.includes(fmtPct(c.pct)), `${id}: ${fmtPct(c.pct)} drawn`);
      assert.ok(on.includes(`MC ${fmtCap(c.mcap)}`), `${id}: MC ${fmtCap(c.mcap)} drawn`);
      assert.ok(on.includes(fmtPrice(c.price)), `${id}: ${fmtPrice(c.price)} drawn`);
    }
    const off = (await seen(() => blue.still({ template: id, coins, showPct: false, showMcap: false, showPrice: false }))).join("\n");
    for (const c of coins) {
      assert.ok(!off.includes(fmtPct(c.pct)), `${id}: no gain with 📈 off`);
      assert.ok(!off.includes(`MC ${fmtCap(c.mcap)}`), `${id}: no MC with 🏦 off`);
      assert.ok(!off.includes(fmtPrice(c.price)), `${id}: no price with 💲 off`);
    }
  }
});

test("Top 1 says TOP GAINER, never TOP 1 GAINERS", { skip: !canDraw() && "no canvas on this host" }, async () => {
  const t = (await seen(() => blue.still({ template: "blue1", coins: many(1) }))).join("\n");
  assert.ok(t.includes("GAINER") && !t.includes("GAINERS"));
});
