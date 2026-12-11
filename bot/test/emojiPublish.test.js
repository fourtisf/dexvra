// npm run emoji:publish — the Dexvra emoji sets and Dexbot's stickers created by
// the bot through the Bot API, driven here against a stub Telegram that keeps
// the sets it is asked to make.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const REPO = path.join(__dirname, "..", "..");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "emoji", "manifest.json"), "utf8"));
const MASCOT = JSON.parse(fs.readFileSync(path.join(REPO, "public", "brand", "mascot", "manifest.json"), "utf8"));
const pub = require("../scripts/emoji-publish");

// a stub Telegram: remembers sets, counts calls, can refuse or flood-limit
function telegram({ sets = {}, refuse = null, floodOnce = null } = {}) {
  const calls = [];
  let flooded = false;
  let nextFile = 1;
  const reply = (status, j) => ({ status, json: async () => j });
  const fetchImpl = async (url, init) => {
    const method = url.split("/").pop();
    const body = init && init.body;
    const params = typeof body === "string" ? JSON.parse(body) : Object.fromEntries([...body.entries()].filter(([, v]) => typeof v === "string"));
    calls.push({ method, params });
    if (floodOnce === method && !flooded) { flooded = true; return reply(429, { ok: false, error_code: 429, description: "Too Many Requests: retry after 3", parameters: { retry_after: 3 } }); }
    if (refuse && refuse.method === method) return reply(400, { ok: false, error_code: 400, description: refuse.description });
    if (method === "getStickerSet") {
      const s = sets[params.name];
      return s ? reply(200, { ok: true, result: s }) : reply(400, { ok: false, error_code: 400, description: "Bad Request: STICKERSET_INVALID" });
    }
    if (method === "uploadStickerFile") return reply(200, { ok: true, result: { file_id: `F${nextFile++}` } });
    const toSticker = (s) => ({ emoji: s.emoji_list[0], file_id: s.sticker, custom_emoji_id: String(6000000000000000000n + BigInt(nextFile)) });
    if (method === "createNewStickerSet") {
      sets[params.name] = { name: params.name, title: params.title, sticker_type: params.sticker_type, stickers: params.stickers.map(toSticker) };
      return reply(200, { ok: true, result: true });
    }
    if (method === "addStickerToSet") { sets[params.name].stickers.push(toSticker(params.sticker)); return reply(200, { ok: true, result: true }); }
    if (method === "replaceStickerInSet") return reply(200, { ok: true, result: true });
    if (method === "setStickerSetTitle") { sets[params.name].title = params.title; return reply(200, { ok: true, result: true }); }
    return reply(400, { ok: false, description: `unknown ${method}` });
  };
  return { fetchImpl, calls, sets };
}
const plansAll = () => pub.plans({ manifest: MANIFEST, mascot: MASCOT });
const quiet = () => {};
const noSleep = async () => {};
const run = (tg, plan, extra = {}) => pub.publishSet({ token: "T", owner: "123456", plan, botUser: "dexvrabot", fetchImpl: tg.fetchImpl, log: quiet, sleep: noSleep, paceMs: 0, ...extra });

test("the plans: every emoji set in upload order, Dexbot's stickers, all within Telegram's limits", () => {
  const all = plansAll();
  const [one] = all, bot = all[all.length - 1];
  // "Dexvra" was full, so the eighth set is a third Telegram set: "Dexvra Extra"
  assert.deepEqual(all.map((p) => p.base), ["dexvra", "dexvratrade", "dexvraextra", "dexbot"]);
  assert.equal(all.find((p) => p.base === "dexvraextra").title, "Dexvra Extra Emoji by @dexvralisting");
  assert.equal(all.filter((p) => p.kind === "emoji").reduce((n, p) => n + p.items.length, 0), MANIFEST.emoji.length);
  assert.deepEqual(one.items.slice(0, 3).map((i) => i.key), ["n1", "n2", "n3"]);
  for (const p of plansAll()) assert.deepEqual(pub.preflight(p), [], `${p.base} would be refused`);
  assert.equal(bot.type, "regular");
  assert.equal(bot.items.length, MASCOT.poses.filter((p) => p.animated).length);
});

test("every Dexbot sticker is filed under an emoji", () => {
  for (const p of MASCOT.poses.filter((x) => x.animated)) assert.ok(pub.STICKER_EMOJI[p.id], `${p.id} has no emoji in STICKER_EMOJI`);
});

test("set names follow the Bot API rule: <short>_by_<bot>, letters/digits/single underscores, ≤ 64", () => {
  assert.equal(pub.setName("dexvra", "DexvraBot"), "dexvra_by_DexvraBot");
  assert.throws(() => pub.setName("dexvra", "_bot"), /not a set name/, "a double underscore");
  assert.throws(() => pub.setName("dexvra", "x".repeat(60)), /not a set name/);
});

test("keywords: at most 20, at most 64 characters in all", () => {
  const k = pub.keywordsFor("alpha beta gamma delta ".repeat(10), "omega".repeat(20));
  assert.ok(k.length <= 20 && k.join("").length <= 64);
});

test("a new set is created with the first emoji, then every other one is added, in order", async () => {
  const tg = telegram();
  const plan = plansAll()[1];
  const res = await run(tg, plan);
  assert.equal(res.created, true);
  assert.equal(res.added, plan.items.length);
  const writes = tg.calls.filter((c) => ["createNewStickerSet", "addStickerToSet"].includes(c.method));
  assert.equal(writes[0].method, "createNewStickerSet");
  assert.equal(writes[0].params.sticker_type, "custom_emoji");
  assert.equal(writes[0].params.name, "dexvratrade_by_dexvrabot");
  assert.equal(writes.length, plan.items.length);
  assert.deepEqual(tg.sets["dexvratrade_by_dexvrabot"].stickers.map((s) => s.emoji), plan.items.map((i) => i.emoji));
  assert.equal(writes[1].params.sticker.format, "video");
  assert.equal(tg.calls.filter((c) => c.method === "uploadStickerFile").every((c) => c.params.sticker_format === "video" && c.params.user_id === "123456"), true);
});

test("a run that stopped part way is finished by running it again — nothing is added twice", async () => {
  const plan = plansAll()[1];
  const name = "dexvratrade_by_dexvrabot";
  const tg = telegram({ sets: { [name]: { name, sticker_type: "custom_emoji", stickers: plan.items.slice(0, 7).map((i, n) => ({ emoji: i.emoji, file_id: `old${n}` })) } } });
  const res = await run(tg, plan);
  assert.equal(res.created, false);
  assert.equal(res.added, plan.items.length - 7);
  assert.equal(tg.calls.filter((c) => c.method === "createNewStickerSet").length, 0);
  assert.equal(tg.sets[name].stickers.length, plan.items.length);
});

test("a set whose stickers are not the pack's, in order, stops the run with the position — and adds nothing", async () => {
  const plan = plansAll()[1];
  const name = "dexvratrade_by_dexvrabot";
  const stickers = plan.items.slice(0, 5).map((i) => ({ emoji: i.emoji }));
  stickers[3] = { emoji: "🦄" };
  const tg = telegram({ sets: { [name]: { name, sticker_type: "custom_emoji", stickers } } });
  await assert.rejects(run(tg, plan), /sticker 4 is 🦄.*nothing was added/);
  assert.equal(tg.calls.filter((c) => /add|create|upload/i.test(c.method)).length, 0);
});

test("a flood limit is waited out, not reported as a failure", async () => {
  const tg = telegram({ floodOnce: "addStickerToSet" });
  const waits = [];
  const res = await run(tg, plansAll()[1], { sleep: async (ms) => waits.push(ms) });
  assert.equal(res.added, plansAll()[1].items.length);
  assert.ok(waits.includes(4000), "retry_after 3 → waited 4s");
});

test("an owner who never started the bot is told which account to open it from", async () => {
  const tg = telegram({ refuse: { method: "uploadStickerFile", description: "Bad Request: PEER_ID_INVALID" } });
  await assert.rejects(run(tg, plansAll()[1]), /Telegram id 123456\) has never started @dexvrabot.*tap Start/s);
});

test("a refusal mid-way says how far it got and that running again carries on", async () => {
  const tg = telegram({ refuse: { method: "addStickerToSet", description: "Bad Request: STICKER_VIDEO_BIG" } });
  await assert.rejects(run(tg, plansAll()[1]), /STICKER_VIDEO_BIG[\s\S]*1\/31 are in\. Run the same command again/);
});

test("--dry reads and reports, and sends nothing that writes", async () => {
  const tg = telegram();
  const res = await run(tg, plansAll()[0], { dry: true });
  assert.equal(res.todo, plansAll()[0].items.length);
  assert.deepEqual([...new Set(tg.calls.map((c) => c.method))], ["getStickerSet"]);
});

test("--replace re-uploads a changed picture in place, at its own position", async () => {
  const plan = plansAll()[0];
  const name = "dexvra_by_dexvrabot";
  const tg = telegram({ sets: { [name]: { name, sticker_type: "custom_emoji", stickers: plan.items.map((i, n) => ({ emoji: i.emoji, file_id: `old${n}` })) } } });
  const res = await run(tg, plan, { replace: ["tier-gold", "not-in-this-set"] });
  assert.equal(res.added, 0);
  assert.equal(res.replaced, 1);
  const r = tg.calls.find((c) => c.method === "replaceStickerInSet");
  const i = plan.items.findIndex((it) => it.key === "tier-gold");
  assert.equal(r.params.old_sticker, `old${i}`);
});

test("a set that exists as the other kind is never written into", async () => {
  const name = "dexvra_by_dexvrabot";
  const tg = telegram({ sets: { [name]: { name, sticker_type: "regular", stickers: [] } } });
  await assert.rejects(run(tg, plansAll()[0]), /regular set, not custom_emoji/);
});

test("emoji:ids reads the sets emoji:publish made first, then the hand-made names", async () => {
  const { defaultNames } = require("../scripts/emoji-ids");
  const fetchImpl = async () => ({ json: async () => ({ ok: true, result: { username: "DexvraBot" } }) });
  assert.deepEqual(await defaultNames("T", MANIFEST, fetchImpl), [["dexvra_by_DexvraBot", "dexvra"], ["dexvratrade_by_DexvraBot", "dexvratrade"], ["dexvraextra_by_DexvraBot", "dexvraextra"]]);
  const down = async () => { throw new Error("offline"); };
  assert.deepEqual(await defaultNames("T", MANIFEST, down), [["dexvra"], ["dexvratrade"], ["dexvraextra"]], "getMe failing still tries the plain names");
});

// "dan namanya tambahkan dexvra emoji by @dexvralisting"
test("every set's title says it is by @dexvralisting, within Telegram's 64 characters", () => {
  const titles = Object.fromEntries(plansAll().map((p) => [p.base, p.title]));
  assert.deepEqual(titles, {
    dexvra: "Dexvra Emoji by @dexvralisting",
    dexvratrade: "Dexvra Trade Emoji by @dexvralisting",
    dexvraextra: "Dexvra Extra Emoji by @dexvralisting",
    dexbot: "Dexbot by @dexvralisting",
  });
  const long = { ...plansAll()[0], title: "x".repeat(pub.TITLE_MAX + 1) };
  assert.ok(pub.preflight(long).some((p) => /title/.test(p)), "a title Telegram would refuse is caught before anything is sent");
});

test("a set published under the old title is renamed in place — no new set, nothing re-uploaded", async () => {
  const plan = plansAll()[0];
  const name = pub.setName(plan.base, "dexvrabot");
  const stickers = plan.items.map((it, i) => ({ emoji: it.emoji, file_id: `OLD${i}`, custom_emoji_id: String(7000000000000000000n + BigInt(i)) }));
  const tg = telegram({ sets: { [name]: { name, title: "Dexvra Emoji", sticker_type: "custom_emoji", stickers } } });
  const r = await run(tg, plan);
  assert.equal(r.retitled, true);
  assert.equal(tg.sets[name].title, "Dexvra Emoji by @dexvralisting");
  assert.deepEqual(tg.calls.filter((c) => c.method === "setStickerSetTitle").map((c) => c.params), [{ name, title: "Dexvra Emoji by @dexvralisting" }]);
  assert.ok(!tg.calls.some((c) => /^(createNewStickerSet|addStickerToSet|uploadStickerFile)$/.test(c.method)), "nothing re-created or re-uploaded");
  assert.deepEqual(tg.sets[name].stickers.map((s) => s.custom_emoji_id), stickers.map((s) => s.custom_emoji_id), "the ids stay");

  // run again: the title is right, so nothing is sent
  const before = tg.calls.length;
  const again = await run(tg, plan);
  assert.equal(again.retitled, false);
  assert.ok(!tg.calls.slice(before).some((c) => c.method === "setStickerSetTitle"));
});

test("--dry reports the rename and sends none; a refused rename costs nothing else", async () => {
  const plan = plansAll()[0];
  const name = pub.setName(plan.base, "dexvrabot");
  const stickers = plan.items.slice(0, 5).map((it, i) => ({ emoji: it.emoji, file_id: `OLD${i}` }));
  const lines = [];
  const dry = telegram({ sets: { [name]: { name, title: "Dexvra Emoji", sticker_type: "custom_emoji", stickers: [...stickers] } } });
  await run(dry, plan, { dry: true, log: (l) => lines.push(l) });
  assert.ok(lines.some((l) => l.includes('title "Dexvra Emoji" → "Dexvra Emoji by @dexvralisting"')), lines.join("\n"));
  assert.ok(!dry.calls.some((c) => c.method === "setStickerSetTitle"));

  const refusing = telegram({ sets: { [name]: { name, title: "Dexvra Emoji", sticker_type: "custom_emoji", stickers: [...stickers] } }, refuse: { method: "setStickerSetTitle", description: "Bad Request: STICKERSET_NOT_MODIFIED" } });
  const r = await run(refusing, plan);
  assert.equal(r.retitled, false);
  assert.equal(r.added, plan.items.length - 5, "the rest of the set was still added");
});
