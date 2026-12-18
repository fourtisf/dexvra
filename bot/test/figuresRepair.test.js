// "bagaimana agar masalah ini tidak terjadi lgi".
//
// `$FID` went out reading "Market cap: TBA · Liquidity: — · Price: TBA" over a
// token GMGN was pricing in the same minute, `$SFX` and `$WROTE` before it.
// Every earlier fix made the post's ONE market read likelier to succeed; none
// could make it certain, because whether an indexer answers this box inside one
// post's window is a fact about somebody else's quota. So the post is REPAIRED
// afterwards: re-read on a widening schedule, its caption edited in place.
//
// Everything here is DRIVEN — the queue through `runOnce`, the edit through the
// real `post.replaceCaption` over a stubbed Telegram, the wiring through the
// real `fulfillListing` / `fulfillTrending`. A wiring that does nothing refuses
// beautifully (the `curveBuyPath` scar), and a source scan cannot see one.
const path = require("node:path");
const os = require("node:os");
const fss = require("node:fs");
process.env.BOT_DATA_DIR = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-figrepair-"));
process.env.POST_MARKET_PAUSE_MS = "0";
// fulfilment races the tweet against a timer it never clears, and that timer
// holds this process open for its whole length after the last test has passed.
process.env.X_POST_TIMEOUT_MS = "5000";

const test = require("node:test");
const assert = require("node:assert");
const repair = require("../src/services/figuresRepair");
const logoRepair = require("../src/services/logoRepair");
const postFigures = require("../src/postFigures");
const post = require("../src/channels/post");
const gramjs = require("../src/gramjs");
const fulfil = require("../src/fulfillment");
const log = require("../src/helpers/logger");
const { CHANNELS } = require("../src/config/constants");

const FID = "0x60fabB10244037718b907De9ec7E17A622A8B482";
const D = repair.DELAYS_MS;

/** The caption's own input, as `coinFrom` builds it — published with holes. */
const coin = (over = {}) => ({
  name: "FIDURIS", symbol: "FID", chain: "bsc", address: FID, tier: "XPRESS",
  price: null, mcap: null, liq: null,
  links: {}, siteUrl: `https://dexvra.io/token/bsc/${FID}`, xUrl: "https://x.com/i/status/1",
  ...over,
});

const job = (over = {}) => ({
  kind: "listing", chain: "bsc", address: FID, sym: "$FID", name: "FIDURIS", coin: coin(),
  why: "the market read passed 8000ms — the shared GeckoTerminal queue",
  posts: [
    { channel: "@dexvraio", message_id: 11, via: "gramjs", media: true, tpl: "listing" },
    { channel: "@dexvratrending", message_id: 12, via: null, media: true, tpl: "trending" },
  ],
  ...over,
});

const FULL = { priceUsd: 0.000382, mcap: 3816, liq: 1128, poolAddress: "0xpool" };

/** Collaborators with everything observable. `reads` is consumed one per look. */
function deps(reads, over = {}) {
  const calls = { read: 0, edits: [], alerts: [], recaptions: [], inFileDuringEdit: [] };
  const queue = Array.isArray(reads) ? [...reads] : null;
  const d = {
    readMarket: async () => {
      calls.read++;
      const r = queue ? (queue.length > 1 ? queue.shift() : queue[0]) : reads;
      if (r instanceof Error) throw r;
      return r;
    },
    keyMissingOf: postFigures.keyMissingOf, // the REAL rule — the watch's own
    listingPost: (c) => ({ text: `LISTING price=${c.price} mcap=${c.mcap} liq=${c.liq} x=${c.xUrl}`, entities: [] }),
    trendingPost: (c) => ({ text: `TRENDING price=${c.price} mcap=${c.mcap} liq=${c.liq}`, entities: [] }),
    replaceCaption: async (channel, msg, payload) => {
      calls.inFileDuringEdit.push(repair._load().length);
      calls.edits.push({ channel, id: msg.message_id, via: msg.via, media: msg.media, text: payload.text });
      return { ok: true, via: "bot", payload };
    },
    recaption: async (channel, id, payload) => calls.recaptions.push({ channel, id, text: payload.text }),
    alert: (h) => calls.alerts.push(h),
    ...over,
  };
  return { d, calls };
}

// ── 1. the repair ───────────────────────────────────────────────────────────

test("⚠️ THE POSITIVE TEST: once a source prices the token, EVERY post's caption is edited in place, each as its own card", async () => {
  await repair._reset();
  assert.strictEqual(await repair.enqueue(job(), 0), true);
  const { d, calls } = deps({ live: FULL, why: null });
  const r = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r.repaired, 1);
  assert.deepStrictEqual(
    calls.edits.map((e) => [e.channel, e.id, e.via, e.media]),
    [["@dexvraio", 11, "gramjs", true], ["@dexvratrending", 12, null, true]],
    "the author and the media flag travel — the edit asks the account that posted, with the right limit",
  );
  assert.match(calls.edits[0].text, /^LISTING price=0\.000382 mcap=3816 liq=1128 x=https:\/\/x\.com\/i\/status\/1$/, "the listing card, with the figures AND everything it was sent with");
  assert.match(calls.edits[1].text, /^TRENDING price=0\.000382 mcap=3816 liq=1128$/, "the trending post is rendered as the trending card, not the listing one");
  assert.strictEqual(repair._load().length, 0, "a repaired job leaves the queue");
  assert.match(calls.alerts.join("\n"), /Figures repaired[\s\S]*2\/2[\s\S]*price · market cap · liquidity/, "a recovery is an alert too, and it names what was filled");
});

test("⚠️ it fills HOLES and never restates a figure the post published", async () => {
  await repair._reset();
  await repair.enqueue(job({ coin: coin({ price: 0.0005 }) }), 0);
  const { d, calls } = deps({ live: FULL });
  await repair.runOnce({ now: D[0], deps: d });
  assert.match(calls.edits[0].text, /price=0\.0005 mcap=3816/, "the published price was measured at post time — a later reading may not replace it");
  assert.doesNotMatch(calls.alerts.join("\n"), /<b>price ·/, "and the alert does not claim to have filled a figure that was never a hole");
});

test("⚠️ the job is CLAIMED before the first edit — a crash mid-repair cannot re-edit on every boot", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d, calls } = deps({ live: FULL });
  await repair.runOnce({ now: D[0], deps: d });
  assert.deepStrictEqual(calls.inFileDuringEdit, [0, 0], "the job must be out of the file while its posts are edited");
});

test("a job that is not due yet is left alone — the schedule decides, not the tick", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d, calls } = deps({ live: FULL });
  const r = await repair.runOnce({ now: D[0] - 1, deps: d });
  assert.strictEqual(r.due, 0);
  assert.strictEqual(calls.read, 0, "a look before its time is a request spent for nothing");
  assert.strictEqual(repair._load().length, 1);
});

test("⚠️ 'we could not ask' is never 'done' — the job is RESCHEDULED on the widening schedule, and persisted", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d, calls } = deps({ live: null, why: "geckoterminal: rate limited" });
  const r = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r.rescheduled, 1);
  assert.strictEqual(calls.edits.length, 0, "nothing was read, so nothing may be edited");
  const [j] = repair._load();
  assert.strictEqual(j.attempts, 1);
  assert.strictEqual(j.nextAt, D[0] + D[1], "the next look is further away than the last");
  assert.strictEqual(j.why, "geckoterminal: rate limited", "the reason travels with the job");
  assert.strictEqual(calls.alerts.length, 0, "a look that taught nothing pages nobody");
});

test("⚠️ a LIQUIDITY-only job is not closed by a read that returned nothing — no pool named is not 'not ours'", async () => {
  await repair._reset();
  await repair.enqueue(job({ coin: coin({ price: 0.0005, mcap: 5000 }) }), 0);
  const { d } = deps({ live: null, why: "no answer" });
  const r = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r.rescheduled, 1, "judged against nothing, the hole reads as nobody's and the job would close unanswered");
  assert.strictEqual(repair._load().length, 1);
});

test("a read that THROWS reschedules too — and never takes the pass down", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d } = deps(new Error("socket hang up"));
  const r = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r.rescheduled, 1);
  assert.match(repair._load()[0].why, /socket hang up/);
});

test("⚠️ the schedule ENDS, and giving up names what is still missing, the last reason and the check to run — with real values", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d, calls } = deps({ live: null, why: "geckoterminal: rate limited — cooling down" });
  let now = 0;
  for (let i = 0; i < D.length; i++) {
    now = repair._load()[0].nextAt;
    await repair.runOnce({ now, deps: d });
  }
  assert.strictEqual(repair._load().length, 0, "a job retried for ever is a request per tick for nothing");
  assert.strictEqual(calls.read, D.length);
  const a = calls.alerts.join("\n");
  assert.match(a, /Figures repair gave up/);
  assert.match(a, /price · market cap · liquidity/, "which figures the posts still lack");
  assert.match(a, /rate limited — cooling down/, "the last reason");
  assert.ok(a.includes(`npm run post:check -- bsc ${FID}`), "a command an operator can paste carries only real values");
  assert.doesNotMatch(a, /<[a-z_]+>\s*$|&lt;/m, "and no bracketed blank");
});

test("a hole the fresh read says is NOT ours ends the job quietly — a curve that publishes no reserve", async () => {
  await repair._reset();
  await repair.enqueue(job({ coin: coin({ price: 0.0005, mcap: 5000 }) }), 0);
  // Answered, on a curve, no reserve published and no reason of ours: honest.
  const { d, calls } = deps({ live: { priceUsd: 0.0006, mcap: 6000, onCurve: true, poolAddress: "0xcurve" } });
  const r = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r.rescheduled, 0);
  assert.strictEqual(repair._load().length, 0);
  assert.strictEqual(calls.edits.length, 0, "there was nothing to fill");
  assert.strictEqual(calls.alerts.length, 0, "and a job that had nothing to do pages nobody");
});

test("⚠️ a PARTIAL answer is published at once, and the job stays open for the rest", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  // Look 1: price + cap, and a pool whose depth we failed to read (ours).
  // Look 2: the depth.
  const { d, calls } = deps([{ live: { priceUsd: 0.000382, mcap: 3816, poolAddress: "0xpool" } }, { live: FULL }]);
  const r1 = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r1.rescheduled, 1, "a pool with no depth reading is still ours to fill");
  assert.strictEqual(calls.edits.length, 2, "the price and the cap do not wait for the liquidity");
  assert.match(calls.edits[0].text, /price=0\.000382 mcap=3816 liq=null/);
  const [j] = repair._load();
  assert.strictEqual(j.coin.price, 0.000382, "what the post now says is what the next look starts from");
  assert.deepStrictEqual(j.filled, ["priceUsd", "mcap"]);
  assert.strictEqual(calls.alerts.length, 0, "one order is one report — at the end");

  await repair.runOnce({ now: j.nextAt, deps: d });
  assert.strictEqual(calls.edits.length, 4);
  assert.match(calls.edits[2].text, /price=0\.000382 mcap=3816 liq=1128/, "the second edit adds the depth and restates nothing");
  assert.strictEqual(repair._load().length, 0);
  assert.match(calls.alerts.join("\n"), /Figures repaired[\s\S]*price · market cap · liquidity/, "the report names everything filled across both looks");
});

test("⚠️ figures no post would TAKE are not recorded as published — the edit is retried on the next look", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  let refuse = true;
  const { d, calls } = deps({ live: FULL }, {
    replaceCaption: async (channel, msg, payload) => {
      calls.edits.push({ channel, id: msg.message_id, text: payload.text });
      return refuse ? { ok: false, why: "bot: Too Many Requests: retry after 30" } : { ok: true, via: "bot", payload };
    },
  });
  const r1 = await repair.runOnce({ now: D[0], deps: d });
  assert.strictEqual(r1.rescheduled, 1, "a flood wait is not a reason to give the post up");
  const [j] = repair._load();
  assert.strictEqual(j.coin.price, null, "nothing was published, so nothing is recorded as published");
  assert.deepStrictEqual(j.filled, []);
  assert.match(j.why, /no post took the edit — bot: Too Many Requests/);
  assert.strictEqual(calls.recaptions.length, 0, "and the artwork repair is not told about a caption that never landed");

  refuse = false;
  await repair.runOnce({ now: j.nextAt, deps: d });
  assert.strictEqual(repair._load().length, 0);
  assert.match(calls.alerts.join("\n"), /Figures repaired[\s\S]*2\/2/);
});

test("an edit ONE channel refuses is named in the report, not dropped", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  const { d, calls } = deps({ live: FULL }, {
    replaceCaption: async (channel, msg, payload) =>
      channel === "@dexvratrending" ? { ok: false, why: "bot: message to edit not found" } : { ok: true, via: "gramjs", payload },
  });
  await repair.runOnce({ now: D[0], deps: d });
  const a = calls.alerts.join("\n");
  assert.match(a, /Figures repaired[\s\S]*1\/2/);
  assert.match(a, /Not edited: @dexvratrending\/12: bot: message to edit not found/);
});

test("the alert is safe HTML — a ticker or an upstream reason with a bare < cannot make Telegram drop it", async () => {
  await repair._reset();
  await repair.enqueue(job({ sym: "<FID>", name: "a<b" }), 0);
  const { d, calls } = deps({ live: null, why: "upstream said <html>503</html>" });
  let now = 0;
  for (let i = 0; i < D.length; i++) {
    now = repair._load()[0].nextAt;
    await repair.runOnce({ now, deps: d });
  }
  const stripped = calls.alerts.join("\n").replace(/<\/?(b|code)>/g, "");
  assert.doesNotMatch(stripped, /</, "one unescaped < is a 400, and a 400 is never retried — the alert simply vanishes");
});

// ── 2. the artwork repair is told ───────────────────────────────────────────

test("⚠️ the ARTWORK repair re-sends the NEW caption — or it would put TBA straight back", async () => {
  await repair._reset();
  await logoRepair._reset();
  const TBA = { text: "Market cap: TBA · Price: TBA", entities: [] };
  await logoRepair.enqueue({
    kind: "listing", chain: "bsc", address: FID, sym: "FID", urls: ["https://ipfs.io/ipfs/x"],
    posts: [{ channel: "@dexvraio", message_id: 11, via: "gramjs", media: "listing", badge: null, caption: TBA }],
  }, 0);
  await repair.enqueue(job(), 0);
  // The REAL recaption, so this is the two services meeting.
  const { d } = deps({ live: FULL }, { recaption: logoRepair.recaption });
  await repair.runOnce({ now: D[0], deps: d });
  const queued = logoRepair._load()[0].posts[0];
  assert.match(queued.caption.text, /^LISTING price=0\.000382/, "a job still QUEUED picks the new caption up — across a restart too, it is in the file");

  // …and a job that was CLAIMED (out of the file, mid-fetch) when the caption
  // changed still re-sends the new one: that window is the in-memory half.
  const claimed = { channel: "@dexvraio", message_id: 11, caption: TBA };
  assert.match(logoRepair._captionFor(claimed).text, /^LISTING price=0\.000382/);
  assert.strictEqual(logoRepair._captionFor({ channel: "@dexvraio", message_id: 999, caption: TBA }), TBA, "a post nobody recaptioned keeps its own");
});

test("the artwork repair's media edit is DRIVEN with the new caption — the end of the path, not a helper", async () => {
  await logoRepair._reset();
  const TBA = { text: "Market cap: TBA", entities: [] };
  const NEW = { text: "Market cap: $3.8K", entities: [] };
  await logoRepair.enqueue({
    kind: "listing", chain: "bsc", address: FID, sym: "FID", urls: ["https://ipfs.io/ipfs/x"],
    posts: [{ channel: "@dexvraio", message_id: 11, via: null, media: "listing", badge: null, caption: TBA }],
  }, 0);
  const sent = [];
  let recaptioned = false;
  await logoRepair.runOnce({
    now: logoRepair.DELAYS_MS[0],
    deps: {
      // The figures repair lands WHILE this job is claimed and fetching.
      readArtwork: async () => {
        await logoRepair.recaption("@dexvraio", 11, NEW);
        recaptioned = true;
        return { bytes: Buffer.from("89504e47", "hex"), url: "https://ipfs.io/ipfs/x" };
      },
      pinLogo: async (row, u) => u,
      postMedia: async () => ({ source: Buffer.from("x") }),
      replaceMedia: async (channel, msg, media, caption) => (sent.push(caption), { ok: true, via: "bot" }),
      alert: () => {},
    },
  });
  assert.ok(recaptioned);
  assert.deepStrictEqual(sent, [NEW], "the stored caption alone would have been TBA again");
});

// ── 3. the queue ────────────────────────────────────────────────────────────

test("a second enqueue for the same post kind MERGES — one repair, never two edits of one post", async () => {
  await repair._reset();
  await repair.enqueue(job(), 0);
  await repair.enqueue(job({ posts: [{ channel: "@dexvraio", message_id: 11, tpl: "listing" }, { channel: "@dexvraann", message_id: 13, tpl: "listing" }] }), 5);
  const jobs = repair._load();
  assert.strictEqual(jobs.length, 1);
  assert.deepStrictEqual(jobs[0].posts.map((p) => `${p.channel}/${p.message_id}`), ["@dexvraio/11", "@dexvratrending/12", "@dexvraann/13"]);
});

test("nothing that went out, or nothing to render it from, means nothing is queued", async () => {
  await repair._reset();
  assert.strictEqual(await repair.enqueue(job({ posts: [null, null] }), 0), false);
  assert.strictEqual(await repair.enqueue(job({ coin: null }), 0), false);
  assert.strictEqual(await repair.enqueue(job({ posts: [{ channel: "@dexvraio", message_id: 11 }] }), 0), false, "a post that does not say which card it is cannot be rendered again");
  assert.strictEqual(repair._load().length, 0);
});

test("⚠️ a base58 mint is CASE-SENSITIVE — two mints differing only in case are two repairs; a 0x address folds", async () => {
  await repair._reset();
  const m = "FMqh25isHFLt6bFACBKwSZ66xkUpbpCi4Gdiik1Gpump";
  await repair.enqueue(job({ chain: "solana", address: m, coin: coin({ chain: "solana", address: m }) }), 0);
  await repair.enqueue(job({ chain: "solana", address: m.toLowerCase(), coin: coin({ chain: "solana", address: m.toLowerCase() }) }), 0);
  assert.strictEqual(repair._load().length, 2, "a lowercased mint is a different account");
  await repair.enqueue(job(), 0);
  await repair.enqueue(job({ address: FID.toLowerCase() }), 0);
  assert.strictEqual(repair._load().length, 3, "an explorer's checksum spelling is the same contract");
});

test("the queue is BOUNDED — the oldest repair is dropped, and said", async () => {
  await repair._reset();
  const warns = [];
  const real = log.warn;
  log.warn = (m) => warns.push(String(m));
  try {
    for (let i = 0; i <= repair.MAX_JOBS; i++) {
      const a = "0x" + String(i).padStart(40, "0");
      await repair.enqueue(job({ address: a, coin: coin({ address: a }) }), i);
    }
  } finally {
    log.warn = real;
  }
  const jobs = repair._load();
  assert.strictEqual(jobs.length, repair.MAX_JOBS);
  assert.ok(!jobs.some((j) => j.address.endsWith("0000")), "the oldest went");
  assert.match(warns.join("\n"), /queue full — dropped the oldest repair/);
});

// ── 4. the edit itself: post.replaceCaption over a stubbed Telegram ─────────

const CAP = { text: "FIDURIS · Market cap: $3.8K", entities: [{ type: "bold", offset: 0, length: 7 }] };

function stubTg(over = {}) {
  const calls = [];
  const saved = post.telegram();
  post.attach({
    editMessageCaption: async (chat, id, inline, caption, extra) => {
      calls.push({ via: "bot", how: "caption", chat, id, caption, extra });
      if (over.captionFails) throw new Error(over.captionFails);
      return true;
    },
    editMessageText: async (chat, id, inline, text, extra) => {
      calls.push({ via: "bot", how: "text", chat, id, text, extra });
      if (over.textFails) throw new Error(over.textFails);
      return true;
    },
  });
  const realAvail = gramjs.available;
  const realEdit = gramjs.editChannelMessage;
  gramjs.available = () => over.gram !== false;
  gramjs.editChannelMessage = async (chat, id, args) => {
    calls.push({ via: "gramjs", chat, id, args });
    if (over.gramFails) throw new Error(over.gramFails);
    return { message_id: id };
  };
  return {
    calls,
    restore: () => {
      post.attach(saved);
      gramjs.available = realAvail;
      gramjs.editChannelMessage = realEdit;
    },
  };
}

test("⚠️ a media post's CAPTION is edited, with its entities — never re-uploaded, never re-posted", async () => {
  const s = stubTg();
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: true }, CAP);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.via, "bot");
    assert.deepStrictEqual(s.calls.map((c) => c.how), ["caption"]);
    assert.strictEqual(s.calls[0].caption, CAP.text);
    assert.deepStrictEqual(s.calls[0].extra.caption_entities, CAP.entities);
  } finally {
    s.restore();
  }
});

test("⚠️ a caption past Telegram's 1024 is CUT where the original was — an over-long caption is refused outright", async () => {
  const s = stubTg();
  try {
    const long = { text: "word ".repeat(400), entities: [{ type: "bold", offset: 1900, length: 4 }] };
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: true }, long);
    assert.ok(s.calls[0].caption.length <= post.CAPTION_LIMIT);
    assert.deepStrictEqual(s.calls[0].extra, {}, "an entity past the cut is dropped, not sent pointing at nothing");
    assert.strictEqual(r.payload.text, s.calls[0].caption, "what the post now SAYS is what travels on — the artwork repair re-sends it");
  } finally {
    s.restore();
  }
});

test("a post that fell back to TEXT (its banner had failed) has its text edited, whole", async () => {
  const s = stubTg();
  try {
    const long = { text: "word ".repeat(400), entities: [] };
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: false }, long);
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(s.calls.map((c) => c.how), ["text"]);
    assert.strictEqual(s.calls[0].text, long.text, "a text post takes 4096 — cutting it to a caption's 1024 would delete most of the card");
    assert.strictEqual(s.calls[0].extra.disable_web_page_preview, true);
  } finally {
    s.restore();
  }
});

test("an UNKNOWN post is tried as a caption first, and one with no caption gets its text edited", async () => {
  const s = stubTg({ captionFails: "400: Bad Request: there is no caption in the message to edit", gram: false });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: null }, CAP);
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(s.calls.map((c) => c.how), ["caption", "text"]);
    assert.deepStrictEqual(s.calls[1].extra.entities, CAP.entities);
  } finally {
    s.restore();
  }
});

test("⚠️ …and only THAT refusal — a rights error on an unknown post is reported as itself, not buried under a text edit's", async () => {
  // Falling to the text edit on ANY error spends a second call proving the same
  // refusal, and reports "there is no text in the message to edit" over the
  // rights error that actually stopped it — the wrong layer.
  const s = stubTg({ captionFails: "400: Bad Request: message can't be edited", gram: false });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: null }, CAP);
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(s.calls.map((c) => c.how), ["caption"]);
    assert.match(r.why, /message can't be edited/);
  } finally {
    s.restore();
  }
});

test("…but a post KNOWN to carry media is not turned into a text edit by a refusal", async () => {
  const s = stubTg({ captionFails: "400: Bad Request: there is no caption in the message to edit", gram: false });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: true }, CAP);
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(s.calls.map((c) => c.how), ["caption"]);
  } finally {
    s.restore();
  }
});

test("⚠️ a post the PREMIUM account sent is edited by that account FIRST — a bot edit drops its custom emoji", async () => {
  const s = stubTg();
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, via: "gramjs", media: true }, CAP);
    assert.deepStrictEqual(r.via, "gramjs");
    assert.deepStrictEqual(s.calls.map((c) => c.via), ["gramjs"], "the bot is never asked when the author can");
    assert.deepStrictEqual(s.calls[0].args, { text: CAP.text, entities: CAP.entities });
  } finally {
    s.restore();
  }
});

test("…and when the author cannot, the OTHER account is tried — both reasons travel when neither can", async () => {
  const a = stubTg({ gramFails: "CHAT_ADMIN_REQUIRED" });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, via: "gramjs", media: true }, CAP);
    assert.strictEqual(r.via, "bot");
    assert.deepStrictEqual(a.calls.map((c) => c.via), ["gramjs", "bot"]);
  } finally {
    a.restore();
  }
  const b = stubTg({ gramFails: "CHAT_ADMIN_REQUIRED", captionFails: "400: message can't be edited" });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, via: "gramjs", media: true }, CAP);
    assert.strictEqual(r.ok, false);
    assert.match(r.why, /gramjs: CHAT_ADMIN_REQUIRED; bot: 400: message can't be edited/);
  } finally {
    b.restore();
  }
});

test("'not modified' is the outcome we wanted, not a failure", async () => {
  const s = stubTg({ captionFails: "400: Bad Request: message is not modified" });
  try {
    const r = await post.replaceCaption("@dexvraio", { message_id: 5, media: true }, CAP);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.via, "unchanged");
  } finally {
    s.restore();
  }
});

test("carriesMedia reads what was actually sent — a GramJS stamp, a Bot API message, or nothing known", () => {
  assert.strictEqual(post.carriesMedia({ message_id: 1, hasMedia: true }), true);
  assert.strictEqual(post.carriesMedia({ message_id: 1, hasMedia: false }), false);
  assert.strictEqual(post.carriesMedia({ message_id: 1, animation: {} }), true);
  assert.strictEqual(post.carriesMedia({ message_id: 1, photo: [{}] }), true);
  assert.strictEqual(post.carriesMedia({ message_id: 1, text: "card" }), false);
  assert.strictEqual(post.carriesMedia({ message_id: 1 }), null);
  assert.strictEqual(post.carriesMedia(null), null);
});

test("⚠️ DRIVEN: a post the premium account SENT says whether it carries media — its message object says nothing else", async () => {
  // GramJS returns a bare { message_id }. Without the stamp every such post is
  // "unknown", and a text-only fallback post would be cut to a caption's 1024.
  const realAvail = gramjs.available;
  const realSend = gramjs.sendToChannel;
  const saved = post.telegram();
  post.attach({ pinChatMessage: async () => true });
  gramjs.available = () => true;
  gramjs.sendToChannel = async () => ({ message_id: 77, via: "gramjs" });
  try {
    const withBanner = await post.sendMedia("@dexvraio", { type: "animation", source: Buffer.from("x") }, CAP);
    assert.strictEqual(post.carriesMedia(withBanner), true);
    const textOnly = await post.sendText("@dexvraio", CAP);
    assert.strictEqual(post.carriesMedia(textOnly), false);
  } finally {
    gramjs.available = realAvail;
    gramjs.sendToChannel = realSend;
    post.attach(saved);
  }
});

// ── 5. fulfilment queues the repair ─────────────────────────────────────────

function stubWorld({ live }) {
  const api = require("../src/api/dexvra");
  const market = require("../src/marketdata");
  const x = require("../src/twitter");
  const br = require("../src/bannerRender");
  const bt = require("../src/bannerTemplate");
  const postids = require("../src/channels/postids");
  const te = require("../src/tokenEmoji");
  const saved = {
    api: { ...api }, market: { ...market }, x: { ...x }, send: post.sendMedia,
    br: [br.renderListingBanner, br.renderTrendingBanner], bt: bt.compose, ids: postids.set, te: te.ensureTokenEmoji,
    alert: log.alert,
  };
  const alerts = [];
  let n = 100;
  api.createListing = async () => ({ id: "L1", ok: true });
  api.bookTrending = async (chain, address) => ({ chain, address, sym: "FID", name: "FIDURIS" });
  api.uploadImage = async () => null;
  market.fetchMarket = async () => live;
  x.postListing = async () => "777";
  x.postTrending = async () => null;
  post.sendMedia = async (channel) => ({ message_id: n++, via: channel === CHANNELS.listing ? "gramjs" : undefined, hasMedia: true });
  br.renderListingBanner = async () => null;
  br.renderTrendingBanner = async () => null;
  bt.compose = async () => null;
  postids.set = async () => {};
  te.ensureTokenEmoji = async () => null;
  log.alert = (h) => alerts.push(h);
  return {
    alerts,
    restore: () => {
      Object.assign(api, saved.api);
      Object.assign(market, saved.market);
      Object.assign(x, saved.x);
      post.sendMedia = saved.send;
      [br.renderListingBanner, br.renderTrendingBanner] = saved.br;
      bt.compose = saved.bt;
      postids.set = saved.ids;
      te.ensureTokenEmoji = saved.te;
      log.alert = saved.alert;
    },
  };
}

const ctx = () => ({ from: { id: 9 }, chat: { id: 9 }, telegram: { sendMessage: async () => ({}) }, reply: async () => ({}) });
const listingOrder = () => ({
  id: "o1",
  kind: "xpress_listing",
  payload: { listingInput: { chain: "bsc", address: FID, sym: "FID", name: "FIDURIS", tier: "XPRESS" }, logoFileId: null, trendHours: 0 },
});

test("⚠️ DRIVEN: a listing that published TBA QUEUES its posts — with the card's own input, the author and the media flag", async () => {
  await repair._reset();
  const w = stubWorld({ live: null });
  try {
    await fulfil.fulfillListing(ctx(), listingOrder());
  } finally {
    w.restore();
  }
  const [j] = repair._load();
  assert.ok(j, "the post went out reading TBA — nothing now would ever fix it");
  assert.strictEqual(j.kind, "listing");
  assert.strictEqual(j.address, FID);
  assert.deepStrictEqual(j.posts.map((p) => [p.channel, p.via, p.media, p.tpl]), [[CHANNELS.listing, "gramjs", true, "listing"]]);
  assert.strictEqual(j.coin.symbol, "FID");
  assert.strictEqual(j.coin.tier, "XPRESS", "the tier picks the card — without it the Xpress post is rendered as a tiered one");
  assert.strictEqual(j.coin.xUrl, "https://x.com/i/status/777", "the 'Announce On X' line the post went out with is rendered again");
  assert.ok(!(j.coin.price > 0) && !(j.coin.mcap > 0));
  assert.match(w.alerts.join("\n"), /Repair: the bot keeps re-reading the market/, "the ops alert says a repair is coming, so nobody races it");
});

test("…and the queued job is REPAIRABLE with the real renderer — the card comes back with its figures in it", async () => {
  // Continues from the job above: the real caption builders, a stubbed edit.
  const [j] = repair._load();
  assert.ok(j);
  const fmt = require("../src/channels/format");
  const edits = [];
  await repair.runOnce({
    now: j.nextAt,
    deps: {
      readMarket: async () => ({ live: FULL }),
      keyMissingOf: postFigures.keyMissingOf,
      listingPost: fmt.listingPost,
      trendingPost: fmt.trendingPost,
      replaceCaption: async (channel, msg, payload) => (edits.push(payload), { ok: true, via: "gramjs", payload }),
      recaption: async () => {},
      alert: () => {},
    },
  });
  assert.strictEqual(edits.length, 1);
  const text = edits[0].text || edits[0].html;
  assert.doesNotMatch(text, /TBA/, "the hole the buyer's post published is gone");
  assert.match(text, /3[.,]8K|3,816/, "and the market cap it now reads is the one a source measured");
  assert.match(text, /FIDURIS/);
  assert.strictEqual(repair._load().length, 0);
});

test("…and a listing that published its figures queues nothing — a healthy post pays nothing", async () => {
  await repair._reset();
  const w = stubWorld({ live: { priceUsd: 1, mcap: 1000, liq: 100 } });
  try {
    await fulfil.fulfillListing(ctx(), listingOrder());
  } finally {
    w.restore();
  }
  assert.strictEqual(repair._load().length, 0);
  assert.doesNotMatch(w.alerts.join("\n"), /re-reading the market/);
});

test("the ops alert promises a figures repair ONLY for a hole in the figures — never over a post whose only loss was its artwork", () => {
  const base = { kind: "listing", chain: "bsc", address: FID, sym: "FID", name: "FIDURIS", figuresRepair: true };
  const artOnly = postFigures.figureAlert({ ...base, live: { priceUsd: 1, mcap: 1000, liq: 100 }, art: { wanted: true, got: false, reached: true, status: 404, why: "ipfs.io: no answer" } });
  assert.ok(artOnly, "the artwork half still pages");
  assert.doesNotMatch(artOnly, /re-reading the market/, "a 📊 line was promised for a post nothing will be queued for");
  const figs = postFigures.figureAlert({ ...base, live: null });
  assert.match(figs, /Repair: the bot keeps re-reading the market/);
  assert.doesNotMatch(postFigures.figureAlert({ ...base, live: null, figuresRepair: false }), /re-reading the market/, "and never when the repair is switched off");
});

test("a missing liquidity that is NOT ours queues nothing — a curve with no reserve is the post being honest", async () => {
  await repair._reset();
  const w = stubWorld({ live: { priceUsd: 1, mcap: 1000, onCurve: true } });
  try {
    await fulfil.fulfillListing(ctx(), listingOrder());
  } finally {
    w.restore();
  }
  assert.strictEqual(repair._load().length, 0, "a repair that can never succeed is five reads and a false alarm");
});

test("⚠️ DRIVEN: the trending sibling queues its repair too — a trending slot is a purchase", async () => {
  await repair._reset();
  const w = stubWorld({ live: null });
  try {
    await fulfil.fulfillTrending(ctx(), { id: "o2", kind: "trending", payload: { chain: "bsc", address: FID, hours: 24 } });
  } finally {
    w.restore();
  }
  const [j] = repair._load();
  assert.ok(j, "a trending slot that published TBA must be repaired as well");
  assert.strictEqual(j.kind, "trending");
  assert.deepStrictEqual(j.posts.map((p) => [p.channel, p.tpl]), [[CHANNELS.trending, "trending"], [CHANNELS.announce, "trending"]]);
});

// ── 6. the service is started, and the read is the post's own ───────────────

test("a service nobody starts repairs nothing — and blank means ON", () => {
  const attach = fss.readFileSync(path.join(__dirname, "../src/services/attach.js"), "utf8");
  assert.match(attach, /add\("figuresRepair", \(\) => require\("\.\/figuresRepair"\)\.start\(\)\)/);
  const { spawnSync } = require("node:child_process");
  const ask = (v) =>
    spawnSync(process.execPath, ["-e", "process.stdout.write(String(require('./src/config/constants').FIGURES_REPAIR_ENABLED))"], {
      cwd: path.join(__dirname, ".."),
      env: { ...process.env, FIGURES_REPAIR: v },
      encoding: "utf8",
    }).stdout;
  assert.strictEqual(ask(""), "true", "a bare FIGURES_REPAIR= in .env is 'never decided', not 'refused'");
  assert.strictEqual(ask("0"), "false");
  assert.strictEqual(ask("off"), "false");
});

test("⚠️ the repair reads through the POST's own read, retries included — one bounded attempt can never reach a GT-only token", () => {
  const src = fss.readFileSync(path.join(__dirname, "../src/services/figuresRepair.js"), "utf8").replace(/\/\/[^\n]*/g, "");
  const body = src.slice(src.indexOf("function realDeps("), src.indexOf("async function attempt("));
  assert.match(body, /readMarket: \(chain, address\) => f\.readPostMarket\(chain, address, "figures-repair"\)/, "a second reader would judge a different stack from the one that published the hole");
  assert.doesNotMatch(body, /tries:\s*1/, "the retries JOIN the request in flight; a single attempt is abandoned before the queue releases it");
  assert.match(body, /keyMissingOf: require\("\.\.\/postFigures"\)\.keyMissingOf/, "one owner of 'which hole is ours'");
});
