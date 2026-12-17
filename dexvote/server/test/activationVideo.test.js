const fs = require("fs");
const os = require("os");
const path = require("path");
const { createActivationVideo } = require("../src/bot/activationVideo");

const quiet = { log() {}, warn() {}, error() {} };
const token = { tokenKey: "bsc:0xabc", symbol: "$ONE", logoUrl: "https://img/x.png" };
let tmp, generic;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dexvote-video-"));
  generic = path.join(tmp, "generic.mp4");
  fs.writeFileSync(generic, "generic");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("generic video until the token's own render exists; one render for concurrent asks", async () => {
  const asked = [];
  const v = createActivationVideo({
    dir: path.join(tmp, "videos"),
    generic,
    renderEnabled: true,
    log: quiet,
    renderImpl: async (o) => {
      asked.push(o);
      await new Promise((r) => setTimeout(r, 20));
      fs.writeFileSync(o.out, "own");
    },
  });
  expect(v.pick(token)).toBe(generic);
  const [a, b] = await Promise.all([v.render(token), v.render(token)]);
  expect(a).toBe(v.pathFor(token));
  expect(b).toBe(a);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ ticker: "ONE", logo: "https://img/x.png" });
  expect(v.pick(token)).toBe(a);
  expect(fs.readdirSync(path.join(tmp, "videos"))).toEqual([path.basename(a)]); // no temp file left
  // A different logo is a different video.
  expect(v.pathFor({ ...token, logoUrl: "https://img/y.png" })).not.toBe(a);
});

test("bytes first, the Telegram file_id once Telegram has the file", () => {
  const v = createActivationVideo({ generic, renderEnabled: false, log: quiet });
  expect(v.media(generic).source.toString()).toBe("generic");
  v.remember(generic, { animation: { file_id: "AAA" } });
  expect(v.media(generic)).toBe("AAA");
});

test("no renderer on the server: logged once, paused, then tried again (a fixed box recovers without a restart)", async () => {
  const warns = [];
  let calls = 0;
  let clock = 1000;
  let fixed = false;
  const v = createActivationVideo({
    dir: path.join(tmp, "videos"),
    generic,
    renderEnabled: true,
    retryMs: 60000,
    now: () => clock,
    log: { ...quiet, warn: (m) => warns.push(m) },
    renderImpl: async (o) => {
      calls += 1;
      if (!fixed) throw new Error("Cannot find module 'playwright'");
      fs.writeFileSync(o.out, "own");
    },
  });
  expect(await v.render(token)).toBeNull();
  expect(await v.render({ ...token, tokenKey: "bsc:0xdef" })).toBeNull();
  expect(calls).toBe(1);
  expect(v.renderEnabled).toBe(false);
  expect(warns).toHaveLength(1);
  expect(warns[0]).toMatch(/run check/);
  expect(v.pick(token)).toBe(generic);
  // The operator fixes the box; after the pause the next ask renders.
  fixed = true;
  clock += 60000;
  expect(v.renderEnabled).toBe(true);
  expect(await v.renderVote(token)).toBe(v.votePathFor(token));
  expect(v.pickVote(token)).toBe(v.votePathFor(token));
});

test("Playwright refusing this Node (needs 20) counts as no renderer, not as one failed render", async () => {
  const warns = [];
  let calls = 0;
  const v = createActivationVideo({
    dir: path.join(tmp, "videos"),
    generic,
    renderEnabled: true,
    log: { ...quiet, warn: (m) => warns.push(m) },
    renderImpl: async () => {
      calls += 1;
      throw new Error("Playwright requires Node.js 20 or higher. Your current version is 18.19.1.");
    },
  });
  expect(await v.renderVote(token)).toBeNull();
  expect(await v.renderVote({ ...token, tokenKey: "bsc:0xdef" })).toBeNull();
  expect(calls).toBe(1);
  expect(warns[0]).toMatch(/paused/);
});

test("a failed render leaves no file and is tried again next time", async () => {
  let fail = true;
  const v = createActivationVideo({
    dir: path.join(tmp, "videos"),
    generic,
    renderEnabled: true,
    log: quiet,
    renderImpl: async (o) => {
      fs.writeFileSync(o.out, "half");
      if (fail) throw new Error("timeout");
      fs.writeFileSync(o.out, "own");
    },
  });
  expect(await v.render(token)).toBeNull();
  expect(fs.readdirSync(path.join(tmp, "videos"))).toEqual([]);
  fail = false;
  expect(await v.render(token)).toBe(v.pathFor(token));
});

test("the shipped generic video is there", () => {
  const { GENERIC } = require("../src/bot/activationVideo");
  expect(fs.statSync(GENERIC).size).toBeGreaterThan(100000);
});

test("pickVote: the vote clip when it exists, else the ACTIVATED video", () => {
  const voteClip = path.join(tmp, "vote.mp4");
  const v = createActivationVideo({ dir: path.join(tmp, "videos"), generic, voteClip, renderEnabled: false, log: quiet });
  expect(v.pickVote(token)).toBe(generic);
  fs.writeFileSync(voteClip, "vote");
  expect(v.pickVote(token)).toBe(voteClip);
  expect(v.pick(token)).toBe(generic);
});

test("the shipped vote clip exists", () => {
  const { VOTE } = require("../src/bot/activationVideo");
  expect(fs.statSync(VOTE).size).toBeGreaterThan(10000);
});

test("the token's own vote video: the intro scene with its card, rendered once; preferred once ready", async () => {
  const voteClip = path.join(tmp, "vote.mp4");
  fs.writeFileSync(voteClip, "vote");
  const asked = [];
  const v = createActivationVideo({
    dir: path.join(tmp, "videos"),
    generic,
    voteClip,
    renderEnabled: true,
    log: quiet,
    renderImpl: async (o) => {
      asked.push(o);
      fs.writeFileSync(o.out, "own vote");
    },
  });
  const t = { ...token, name: "One Token", chain: "solana" };
  expect(v.pickVote(t)).toBe(voteClip); // generic until rendered
  const [a, b] = await Promise.all([v.renderVote(t), v.renderVote(t)]);
  expect(a).toBe(v.votePathFor(t));
  expect(b).toBe(a);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ scene: "intro", ticker: "ONE", name: "One Token", chain: "Solana", logo: "https://img/x.png" });
  expect(v.pickVote(t)).toBe(a);
  expect(v.pick(t)).toBe(generic); // the activation keeps ACTIVATED
  expect(v.votePathFor(t)).not.toBe(v.pathFor(t));
  // No logo: the card would be empty, so no render.
  expect(await v.renderVote({ ...t, logoUrl: "" })).toBeNull();
});
