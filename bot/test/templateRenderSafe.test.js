// A template that cannot render costs the TEMPLATE, never the action.
//
// "mengapa susah banget add buybot??" came with "⚡ Finding your token" followed
// by "⚠️ Something went wrong on our side": a saved copy whose shape a later
// change did not expect threw straight out of the handler — the person got the
// generic error instead of the answer, and nothing said which template it was.
// templates.render now falls back to the shipped default and says so once.
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
process.env.BOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dx-tplsafe-"));
const test = require("node:test");
const assert = require("node:assert");
const tpl = require("../src/templates");
const log = require("../src/helpers/logger");

test("a saved template that throws renders the shipped default, and the operator is told once", async (t) => {
  const warned = [];
  const orig = log.warn;
  log.warn = (m) => warned.push(String(m));
  t.after(() => { log.warn = orig; });
  // a stored shape no renderer expects (entities that are not an array)
  await tpl.setTemplate("settoken_not_found", { text: "broken", entities: "bad" });
  const out = tpl.render("settoken_not_found");
  const text = typeof out === "string" ? out : out.text;
  assert.match(text, /No live pool/, "the shipped default went out instead");
  tpl.render("settoken_not_found");
  assert.equal(warned.filter((w) => w.includes('"settoken_not_found"')).length, 1, "said once, naming the template");
  assert.ok(warned[0].includes("Reset default"), "and how to fix it");
  await tpl.resetTemplate("settoken_not_found");
});

test("a default that throws is still a bug and still throws — the fallback is not a hiding place", () => {
  assert.throws(() => tpl.renderValue({ text: "x", entities: "bad" }));
});
