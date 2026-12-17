// DexVote's vote posts send the SAME clip to @dexvravote again and again, and
// each one was uploaded again through the premium account: the slowest step,
// and why the channel lagged the votes. The first post's media is reused.
const path = require("node:path");
const os = require("node:os");
const fss = require("node:fs");
process.env.BOT_DATA_DIR = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-gmcache-"));

const test = require("node:test");
const assert = require("node:assert");
const gramjs = require("../src/gramjs");

const dir = fss.mkdtempSync(path.join(os.tmpdir(), "dexvra-clip-"));
const clip = path.join(dir, "vote.mp4");
fss.writeFileSync(clip, "mp4-bytes");

function fakeClient({ refuseCached = false } = {}) {
  const sends = [];
  let id = 100;
  return {
    sends,
    connected: true,
    getEntity: async (c) => ({ id: 1, c }),
    sendFile: async (target, opts) => {
      sends.push(opts.file);
      if (refuseCached && typeof opts.file === "object") {
        const e = new Error("FILE_REFERENCE_EXPIRED");
        e.errorMessage = "FILE_REFERENCE_EXPIRED";
        throw e;
      }
      id += 1;
      return { id, media: { uploadedFrom: typeof opts.file === "string" ? opts.file : "cache", n: id } };
    },
  };
}

test.beforeEach(() => gramjs._mediaCache.clear());

test("the same clip is uploaded once, then sent from Telegram's copy", async () => {
  const c = fakeClient();
  gramjs._setClient(c);
  await gramjs.sendToChannel("@dexvravote", { text: "vote 1", entities: [], media: { source: clip }, mediaType: "animation" });
  await gramjs.sendToChannel("@dexvravote", { text: "vote 2", entities: [], media: { source: clip }, mediaType: "animation" });
  await gramjs.sendToChannel("@dexvravote", { text: "vote 3", entities: [], media: { source: clip }, mediaType: "animation" });
  assert.strictEqual(c.sends[0], clip, "the first post uploads the file");
  assert.strictEqual(typeof c.sends[1], "object", "the second reuses the sent media (no upload)");
  assert.strictEqual(typeof c.sends[2], "object");
});

test("a changed file (re-render) is uploaded again", async () => {
  const c = fakeClient();
  gramjs._setClient(c);
  await gramjs.sendToChannel("@c", { text: "a", entities: [], media: { source: clip }, mediaType: "animation" });
  fss.writeFileSync(clip, "a new render, longer");
  await gramjs.sendToChannel("@c", { text: "b", entities: [], media: { source: clip }, mediaType: "animation" });
  assert.deepStrictEqual(c.sends, [clip, clip]);
});

test("media Telegram no longer accepts is dropped and the file uploaded again: the post still goes out", async () => {
  const c = fakeClient({ refuseCached: true });
  gramjs._setClient(c);
  await gramjs.sendToChannel("@c", { text: "a", entities: [], media: { source: clip }, mediaType: "animation" });
  const r = await gramjs.sendToChannel("@c", { text: "b", entities: [], media: { source: clip }, mediaType: "animation" });
  assert.ok(r.message_id, "posted");
  assert.strictEqual(c.sends.length, 3, "upload, refused cached copy, upload again");
  assert.strictEqual(c.sends[2], clip);
});
