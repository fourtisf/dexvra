// premium.promoteEmoji — a template's PLAIN emoji wrapped as premium emoji,
// which is what makes every emoji the bot prints animate once the Dexvra sets
// are published. Pure: the id lookup is passed in.
const test = require("node:test");
const assert = require("node:assert");
const premium = require("../src/premium");

const IDS = { "🚀": "111", "🔥": "222", "🟢": "333", "❤️": "444" };
const idFor = (c) => IDS[c] || IDS[c + "️"] || null;
const ce = (v) => premium.parse(v).entities.filter((e) => e.type === "custom_emoji");

test("a plain emoji becomes premium; one already premium is never touched", () => {
  assert.equal(premium.promoteEmoji("🚀 go", idFor), "[🚀](emoji/111) go");
  assert.equal(premium.promoteEmoji("[🚀](emoji/9) go 🔥", idFor), "[🚀](emoji/9) go [🔥](emoji/222)", "the operator's own id wins");
  assert.equal(premium.promoteEmoji("✨ no id", idFor), "✨ no id", "an emoji with no id stays plain");
  assert.equal(premium.promoteEmoji("{name} 🚀", idFor), "{name} [🚀](emoji/111)");
});

test("inside a link label or bold it is nested; inside code it keeps its character and no entity", () => {
  const out = premium.parse(premium.promoteEmoji("**🔥 hot** [🚀 go](https://x.y) `🟢`", idFor));
  assert.equal(out.text, "🔥 hot 🚀 go 🟢");
  const kinds = out.entities.map((e) => e.type + ":" + e.offset).sort();
  assert.deepEqual(kinds, ["bold:0", "code:13", "custom_emoji:0", "custom_emoji:7", "text_link:7"].sort());
});

test("a variation selector and a ZWJ sequence stay whole", () => {
  assert.equal(premium.promoteEmoji("❤️", idFor), "[❤️](emoji/444)");
  assert.equal(premium.promoteEmoji("🧑‍💻", idFor), "🧑‍💻", "no id for the whole sequence: untouched, never split");
});

test("at most `max` custom emoji in the result, counting the ones already there", () => {
  const out = premium.promoteEmoji("[🚀](emoji/9) 🔥 🔥 🔥", idFor, 3);
  assert.equal(ce(out).length, 3);
});

test("an admin-pasted {text, entities} template gets entities over its plain emoji", () => {
  const v = { text: "🚀 hi 🔥 `🟢` 🟢", entities: [{ type: "bold", offset: 0, length: 5 }, { type: "code", offset: 9, length: 4 }, { type: "custom_emoji", offset: 14, length: 2, custom_emoji_id: "9" }] };
  const out = premium.promoteEmoji(v, idFor);
  const added = out.entities.filter((e) => e.type === "custom_emoji" && e.custom_emoji_id !== "9");
  assert.deepEqual(added.map((e) => [e.offset, e.custom_emoji_id]), [[0, "111"], [6, "222"]], "not inside code, not over an existing custom emoji");
  assert.equal(out.text, v.text);
  assert.ok(out.entities.every((e, i, a) => !i || a[i - 1].offset <= e.offset), "kept in offset order");
});

test("an entity whose edge falls INSIDE an emoji blocks it — a crossing entity is rejected by Telegram", () => {
  const v = { text: "🚀x", entities: [{ type: "bold", offset: 1, length: 2 }] };
  assert.deepEqual(premium.promoteEmoji(v, idFor), v);
});

test("no lookup → the value exactly as given", () => {
  const v = { text: "🚀", entities: [] };
  assert.equal(premium.promoteEmoji(v, null), v);
  assert.equal(premium.promoteEmoji("🚀", undefined), "🚀");
});
