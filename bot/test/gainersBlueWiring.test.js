// 💎 SAPPHIRE on the admin panel — "ok all good tambahkan ke admin bot with
// carwfullly" (2026-12). The ten blue designs (gainersBlue/) are wired in the
// way 💠 Prism is, and what is pinned here is that wiring, end to end:
//   • it is ADDED — its own row UNDER Prism's; the premium still set stays the
//     front set and the 🎲 random default;
//   • the render door knows it (count, label, button, mark), and the settings
//     accept it as the daily layout and in the rotation;
//   • a Sapphire board posts as an ANIMATION through every door (the panel
//     preview, 📤 Post through the queue, the daily post), with its frame 0 as
//     the still for X;
//   • no clip on this host → its still frame goes out instead of nothing.
// The designs themselves (seams, figures, switches) are gainersBlue.test.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-gainers-sapphire-"));
process.env.BOT_DATA_DIR = DIR;
process.env.ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN || "123456:TEST_ADMIN_SAPPHIRE";

const blue = require("../src/gainersBlue");
const pr = require("../src/gainersPrism");
const gr = require("../src/gainersRender");
const cfg = require("../src/services/gainersConfig");
const kit = require("../src/helpers/canvasKit");

const coin = (i) => ({
  chain: "solana", address: "So" + i, symbol: "TOK" + i, name: "Token " + i,
  pct: 220 - i * 17, price: 0.0123456, mcap: 7_654_321, liq: 90_000,
});
const many = (n) => Array.from({ length: n }, (_, i) => coin(i + 1));
const canDraw = () => Boolean(kit.canvasLib());
const canClip = () => {
  try { return canDraw() && Boolean(require("@ffmpeg-installer/ffmpeg").path); } catch { return false; }
};
const isMp4 = (b) => Buffer.isBuffer(b) && b.length > 1000 && b.subarray(4, 8).toString("latin1") === "ftyp";
const isPng = (b) => Buffer.isBuffer(b) && b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
const meanDiff = (a, b) => {
  let d = 0;
  for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return d / (a.length / 4) / 3;
};

// ── the render door ─────────────────────────────────────────────────────────

test("the render door knows every Sapphire board: its count, label, button and mark", () => {
  assert.deepStrictEqual(gr.SAPPHIRE_IDS, blue.IDS);
  for (const id of blue.IDS) {
    assert.ok(gr.TEMPLATE_IDS.includes(id), `${id} is not a template the panel may pick or store`);
    assert.ok(gr.isTemplate(id) && gr.isSapphire(id) && gr.isAnimated(id), `${id} is not reachable through the render door`);
    assert.ok(!gr.isPrism(id), `${id} reads as a Prism board`);
    assert.ok(!gr.PREMIUM_IDS.includes(id) && !gr.CLASSIC_IDS.includes(id), `${id} leaked into a still set`);
    assert.strictEqual(gr.countOf(id), blue.countOf(id));
    assert.strictEqual(gr.labelOf(id), blue.labelOf(id));
    assert.strictEqual(gr.buttonOf(id), blue.buttonOf(id));
    assert.strictEqual(gr.markOf(id), "💎");
  }
  // the Prism answers did not move
  for (const id of pr.IDS) {
    assert.ok(gr.isPrism(id) && gr.isAnimated(id) && !gr.isSapphire(id));
    assert.strictEqual(gr.buttonOf(id), pr.buttonOf(id));
    assert.strictEqual(gr.markOf(id), "💠");
  }
  // a still is not animated and carries no mark
  for (const id of gr.PREMIUM_IDS) assert.ok(!gr.isAnimated(id) && gr.markOf(id) === "", `${id} reads as a clip`);
  assert.deepStrictEqual(gr.SAPPHIRE_IDS.map((id) => gr.buttonOf(id)), ["💎1", "💎2", "💎3", "💎4", "💎5", "💎6", "💎7", "💎8", "💎9", "💎10"]);
  assert.strictEqual(new Set(gr.TEMPLATE_IDS).size, gr.TEMPLATE_IDS.length, "two sets share an id");
});

test("it is ADDED: its own row UNDER Prism's; the premium set stays the front set and the 🎲 default", () => {
  const menu = require("../src/admin/gainersMenu");
  const home = JSON.stringify(menu._panels.homeKb());
  for (const id of gr.PREMIUM_IDS) assert.ok(home.includes(`gn_t:${id}"`), `${id} left the front screen`);
  for (const id of pr.IDS) assert.ok(home.includes(`gn_t:${id}"`), `${id} left the panel`);
  for (const id of blue.IDS) assert.ok(home.includes(`gn_t:${id}"`), `${id} has no button`);
  assert.ok(home.indexOf(`gn_t:${pr.IDS[9]}"`) < home.indexOf(`gn_t:${blue.IDS[0]}"`), "Sapphire must sit UNDER Prism");
  assert.ok(home.indexOf(`gn_t:${blue.IDS[9]}"`) < home.indexOf("gn_img"), "Sapphire must sit above the classic layouts");
  assert.deepStrictEqual(menu._panels.sapphireRows().map((r) => r.length), [5, 5], "two rows of five, as Prism");
  assert.match(menu._panels.homeText(), /Sapphire/);
  // the random default never rolls a clip by itself…
  for (const r of [0, 0.13, 0.5, 0.77, 0.999]) {
    assert.ok(gr.PREMIUM_IDS.includes(gr.pickTemplate("random", { pool: [], rng: () => r })), `rng ${r}`);
  }
  // …but an operator can pick one, as the default or in the rotation
  assert.strictEqual(gr.pickTemplate("blue7"), "blue7");
  assert.ok(blue.IDS.includes(gr.pickTemplate("random", { pool: ["blue3", "blue4"], rng: () => 0.5 })));
});

test("the settings accept a Sapphire board as the daily layout and in the rotation", async () => {
  await cfg.set({ template: "blue6", pool: ["blue2", "prism3", "p3_arc", "blue11"] });
  assert.strictEqual(cfg.get().template, "blue6");
  assert.deepStrictEqual(cfg.get().pool, ["blue2", "prism3", "p3_arc"], "an id outside every set must still be dropped");
  const pick = JSON.stringify(require("../src/admin/gainersMenu")._panels.tplPickKb());
  for (const id of blue.IDS) {
    assert.ok(pick.includes(`gn_dt:${id}"`), `${id} cannot be made the daily layout`);
    assert.ok(pick.includes(`gn_pool:${id}"`), `${id} cannot join the rotation`);
  }
  await cfg.reset();
});

test("a Sapphire board renders to a looping MP4 with its frame 0 as the still", async () => {
  if (!canClip()) return;
  const o = { template: "blue3", coins: many(3), dateText: "Friday · December 11 · 2026" };
  const out = await gr.render(o);
  assert.ok(out, "nothing rendered");
  assert.strictEqual(out.kind, "animation");
  assert.strictEqual(out.mediaType, "animation");
  assert.strictEqual(out.ext, "mp4");
  assert.ok(isMp4(out.media), "media is not an MP4");
  assert.ok(isPng(out.still), "the still (X, thumbnails) is not a PNG");
  const CV = kit.canvasLib();
  const img = await CV.loadImage(out.still);
  const c = CV.createCanvas(blue.OUT_W, blue.OUT_H);
  c.getContext("2d").drawImage(img, 0, 0);
  const still = c.getContext("2d").getImageData(0, 0, blue.OUT_W, blue.OUT_H).data;
  const [f0] = await blue._internals.frames(o, [0]);
  assert.ok(meanDiff(still, f0) < 0.5, "the still is not the clip's first frame");
});

test("the render door hands Sapphire the figure switches (a Prism-only route would lose them)", async () => {
  if (!canDraw()) return;
  const real = blue.render;
  const seen = [];
  blue.render = async (o) => { seen.push(o); return null; };
  try {
    await gr.render({ template: "blue5", coins: many(5), dateText: "d", showPct: false, showMcap: false, showPrice: false });
  } finally {
    blue.render = real;
  }
  assert.strictEqual(seen.length, 1, "Sapphire was not asked for the clip");
  assert.strictEqual(seen[0].template, "blue5");
  assert.strictEqual(seen[0].showPct, false);
  assert.strictEqual(seen[0].showMcap, false);
  assert.strictEqual(seen[0].showPrice, false);
});

test("no clip on this host → the approved still goes out instead of nothing", async () => {
  if (!canDraw()) return;
  const real = blue.render;
  blue.render = async () => null; // ffmpeg missing / the encoder died
  try {
    const out = await gr.render({ template: "blue4", coins: many(4), dateText: "" });
    assert.ok(out, "a failed clip took the whole post with it");
    assert.strictEqual(out.mediaType, "photo");
    assert.ok(isPng(out.media) && out.still.equals(out.media));
  } finally {
    blue.render = real;
  }
  assert.strictEqual(await gr.render({ template: "blue5", coins: [] }), null, "an empty board must draw nothing");
});

// ── end to end, through the panel and the poster ────────────────────────────

const { Telegram } = require("telegraf");
const REAL_CALL_API = Telegram.prototype.callApi;
const ADMIN_ID = Number(require("../src/config/constants").ADMIN_IDS[0]);
const ADMIN = { id: ADMIN_ID, is_bot: false, first_name: "Owner", username: "owner" };
const CHAT = { id: 4344, type: "private" };

function harness() {
  const bot = require("../src/admin/adminBot").build();
  bot.botInfo = { id: 777, is_bot: true, first_name: "Dexvra Admin", username: "dexvraadminbot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false };
  bot.catch((e) => {
    throw e;
  });
  const calls = [];
  let mid = 100;
  let uid = 0;
  Telegram.prototype.callApi = async function stubbed(method, payload) {
    calls.push({ method, payload });
    if (["sendMessage", "sendPhoto", "sendAnimation"].includes(method)) return { message_id: ++mid, date: 0, chat: CHAT, text: payload && payload.text };
    return true;
  };
  const tap = (data) => bot.handleUpdate({
    update_id: ++uid,
    callback_query: { id: String(++uid), from: ADMIN, chat_instance: "1", data, message: { message_id: ++mid, date: 0, chat: CHAT, from: ADMIN, text: "panel" } },
  });
  const sent = () => calls.filter((c) => c.method === "sendMessage" || c.method === "editMessageText").map((c) => String(c.payload.text || ""));
  return { calls, tap, sent };
}

const BOARD = {
  live: true,
  tokens: ["HOODRAT", "KOMA", "GTAVI", "ESPRESSO", "IFHOOD"].map((symbol, i) => ({
    chain: "solana", address: "So" + symbol, symbol: "$" + symbol, name: symbol + " Token", logoUrl: null,
    links: { twitter: `https://x.com/${symbol.toLowerCase()}` }, priceUsd: 0.0042, mcap: 12_400_000 - i * 1e6,
    liq: 300_000, vol: { "24h": 1e5 }, chg: { "24h": 204 - i * 40 }, source: "live", tier: "DIAMOND",
  })),
};
function stubBoardFetch() {
  const real = global.fetch;
  global.fetch = async (url) => (String(url).endsWith("/api/tokens")
    ? { ok: true, status: 200, json: async () => BOARD, headers: { get: () => "application/json" } }
    : { ok: false, status: 404, json: async () => ({}), headers: { get: () => "text/plain" } });
  return () => {
    global.fetch = real;
  };
}

test.afterEach(() => {
  Telegram.prototype.callApi = REAL_CALL_API;
});
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));

test("💎 on the panel previews an ANIMATION, says it is Sapphire, and 📤 Post publishes it as one", async () => {
  if (!canClip()) return;
  const post = require("../src/channels/post");
  const poster = require("../src/services/gainersPoster");
  const store = require("../src/gainerspost/store");
  const restore = stubBoardFetch();
  const h = harness();
  try {
    await h.tap("gn_t:blue3");
    const anims = h.calls.filter((c) => c.method === "sendAnimation");
    assert.strictEqual(anims.length, 1, "the Sapphire preview must be the clip itself");
    assert.strictEqual(h.calls.filter((c) => c.method === "sendPhoto").length, 0, "an MP4 sent as a photo is refused by Telegram");
    assert.match(String(anims[0].payload.caption), /HOODRAT/, "the caption is the one the channel will get");
    const out = h.sent().join("\n");
    assert.match(out, /💎 animated preview/, "the tap said nothing (or the wrong set) while the clip encoded");
    assert.match(out, /💎 Podium · Top 3/, "the card does not name the Sapphire board");
    assert.match(out, /💎 animated/, "the card does not say this one moves");
    assert.doesNotMatch(out, /💠/, "a Sapphire preview is labelled as Prism");

    const realMedia = post.sendMedia;
    const realPhoto = post.sendPhoto;
    const seen = [];
    post.sendMedia = async (channel, media, caption) => {
      seen.push({ channel, media, caption, existed: fs.existsSync(media.source) });
      return { message_id: 9912 };
    };
    post.sendPhoto = async () => assert.fail("a Sapphire board was published as a photo");
    // A Sapphire clip encodes for several seconds BEFORE it is queued, so the
    // drain polls for longer than the encode.
    const drain = (async () => {
      for (let i = 0; i < 200; i++) {
        await new Promise((r) => setTimeout(r, 200));
        await poster._drainQueue();
        if (seen.length) return;
      }
    })();
    try {
      await Promise.all([h.tap("gn_post"), drain]);
    } finally {
      post.sendMedia = realMedia;
      post.sendPhoto = realPhoto;
    }
    assert.strictEqual(seen.length, 1, "the main bot never published the queued clip");
    assert.strictEqual(seen[0].media.type, "animation");
    assert.ok(seen[0].existed && /\.mp4$/.test(seen[0].media.source), "published from the queued .mp4");
    assert.match(String(seen[0].caption.text), /HOODRAT/);
    assert.match(h.sent().join("\n"), /Posted/);
    const jobs = fs.readdirSync(store.GP_DIR).filter((n) => n.endsWith(".json")).map((n) => JSON.parse(fs.readFileSync(path.join(store.GP_DIR, n), "utf8")));
    const job = jobs.find((j) => j.template === "blue3");
    assert.ok(job && job.mediaType === "animation" && job.stillPath, "the queued job lost its still frame");
  } finally {
    restore();
  }
});

test("the daily post sends a Sapphire board as an animation, from a temp .mp4 it then removes", async () => {
  if (!canClip()) return;
  const post = require("../src/channels/post");
  const poster = require("../src/services/gainersPoster");
  const restore = stubBoardFetch();
  const realMedia = post.sendMedia;
  const realPhoto = post.sendPhoto;
  const seen = [];
  post.sendMedia = async (channel, media) => {
    seen.push({ channel, media, existed: fs.existsSync(media.source) });
    return { message_id: 5151 };
  };
  post.sendPhoto = async () => assert.fail("a Sapphire board was posted as a photo");
  try {
    await cfg.set({ minGainPct: 1 });
    const res = await poster.postNow({ template: "blue4", by: "test" });
    assert.ok(res.ok, `the daily post failed: ${res.reason}`);
    assert.strictEqual(res.template, "blue4");
  } finally {
    post.sendMedia = realMedia;
    post.sendPhoto = realPhoto;
    restore();
    await cfg.reset();
  }
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].media.type, "animation");
  assert.ok(seen[0].existed && /\.mp4$/.test(seen[0].media.source), "GramJS names a Buffer photo.png — the clip must travel as a .mp4 file");
  assert.ok(!fs.existsSync(seen[0].media.source), "the temp clip was left on disk");
});

test("the 🎲 rotation may roll a Sapphire board, and the daily post then sends it as an animation", async () => {
  if (!canDraw()) return;
  const post = require("../src/channels/post");
  const poster = require("../src/services/gainersPoster");
  const restore = stubBoardFetch();
  const realMedia = post.sendMedia;
  const realPhoto = post.sendPhoto;
  const realRender = blue.render;
  const seen = [];
  // a fake clip: this test is about the ROUTE, not the encode
  blue.render = async () => ({ media: Buffer.from("00000020667479706d703432", "hex"), mediaType: "animation", ext: "mp4", still: Buffer.from("89504e470d0a1a0a", "hex") });
  post.sendMedia = async (channel, media) => {
    seen.push(media.type);
    return { message_id: 5152 };
  };
  post.sendPhoto = async () => assert.fail("a rolled Sapphire board was posted as a photo");
  try {
    await cfg.set({ minGainPct: 1, template: "random", pool: ["blue5"] });
    const res = await poster.postNow({ by: "test" });
    assert.ok(res.ok, `the daily post failed: ${res.reason}`);
    assert.strictEqual(res.template, "blue5", "the rotation did not roll the only id in it");
  } finally {
    blue.render = realRender;
    post.sendMedia = realMedia;
    post.sendPhoto = realPhoto;
    restore();
    await cfg.reset();
  }
  assert.deepStrictEqual(seen, ["animation"]);
});
