// public/sw.js is RUN here, not read: it once served the first DexVote
// leaderboard a browser ever fetched for ever (cache-first), so the website
// showed 1 token while the channel pinned 13.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const SRC = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");
const ORIGIN = "https://dexvra.io";

/** Load the worker and return a function that asks it about one request. */
function worker() {
  const handlers: Record<string, (e: any) => void> = {};
  const self = { addEventListener: (n: string, f: (e: any) => void) => (handlers[n] = f), skipWaiting() {}, clients: { claim() {} } };
  const caches = { open: async () => ({ addAll: async () => {}, put: async () => {} }), keys: async () => [], match: async () => undefined, delete: async () => true };
  vm.runInNewContext(SRC, { self, caches, location: { origin: ORIGIN }, URL, fetch: async () => ({ ok: true, clone: () => ({}) }), Promise });
  return (p: string, mode = "cors", method = "GET") => {
    let handled = false;
    handlers.fetch({ request: { url: ORIGIN + p, method, mode }, respondWith: (r: Promise<unknown>) => ((handled = true), Promise.resolve(r).catch(() => {})) });
    return handled;
  };
}

test("the service worker never answers for DexVote", () => {
  const handles = worker();
  for (const p of ["/dexvote/api/leaderboard?limit=100", "/dexvote/api/period", "/dexvote/api/live", "/dexvote/app?embed=1", "/dexvote/assets/index-abc.js", "/dexvote"]) {
    assert.equal(handles(p), false, `${p} went through the service worker`);
  }
  assert.equal(handles("/dexvote/app?embed=1", "navigate"), false);
});

test("it still serves the site itself (this test is not vacuous)", () => {
  const handles = worker();
  assert.equal(handles("/api/tokens"), true);
  assert.equal(handles("/icons/icon.svg"), true);
  assert.equal(handles("/dexvoter"), true); // a prefix test, not a substring test
  assert.equal(handles("/_next/static/chunk.js"), false);
});

test("the cache name moved on from the one that held DexVote's answers", () => {
  assert.match(SRC, /const CACHE = "app-cache-v(\d+)"/);
  assert.ok(Number(SRC.match(/app-cache-v(\d+)/)![1]) >= 3);
});
