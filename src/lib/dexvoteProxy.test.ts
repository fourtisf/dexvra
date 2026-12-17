// DexVote is served at dexvra.io/dexvote: next.config.mjs forwards the path to
// the `dexvote` process (port 8080) with the path intact, and the site's own
// framing headers must not reach it — Telegram's web client frames the Mini App.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const load = async () =>
  (await import(pathToFileURL(path.join(process.cwd(), "next.config.mjs")).href + `?t=${Date.now()}`)).default;

/** Does a Next `source` pattern (path-to-regexp, with an inline regex) match? */
const matches = (source: string, p: string): boolean => {
  if (source === "/:path*") return true;
  const m = source.match(/^\/\((.*)\)$/);
  assert.ok(m, `unexpected source shape: ${source}`);
  return new RegExp(`^/(?:${m[1]})$`).test(p);
};
const headersFor = async (p: string) => {
  const rules = await (await load()).headers();
  return rules.filter((r: any) => matches(r.source, p)).flatMap((r: any) => r.headers.map((h: any) => h.key));
};

test("everything UNDER /dexvote is forwarded to DexVote, path intact; /dexvote itself is the site's page", async () => {
  const delete_ = process.env.DEXVOTE_ORIGIN;
  delete process.env.DEXVOTE_ORIGIN;
  const r = await (await load()).rewrites();
  assert.deepEqual(r.beforeFiles, [
    { source: "/dexvote/:path+", destination: "http://127.0.0.1:8080/dexvote/:path+" },
  ]);
  // The page that frames DexVote inside the site shell exists, and frames /dexvote/app.
  const fs = await import("node:fs");
  assert.ok(fs.existsSync(path.join(process.cwd(), "src/app/(site)/dexvote/page.tsx")));
  if (delete_ !== undefined) process.env.DEXVOTE_ORIGIN = delete_;
});

test("DexVote is not sent X-Frame-Options or frame-ancestors 'self' (it is a Mini App)", async () => {
  for (const p of ["/dexvote", "/dexvote/assets/a.js", "/dexvote/api/meta"]) {
    const keys = await headersFor(p);
    assert.ok(!keys.includes("X-Frame-Options"), `${p} got X-Frame-Options`);
    assert.ok(!keys.includes("Content-Security-Policy"), `${p} got the site's CSP`);
    assert.ok(keys.includes("X-Content-Type-Options"), `${p} lost nosniff`);
  }
});

test("every other page still cannot be framed", async () => {
  for (const p of ["/", "/trending", "/dexvoter", "/token/abc"]) {
    const keys = await headersFor(p);
    assert.ok(keys.includes("X-Frame-Options"), `${p} lost X-Frame-Options`);
    assert.ok(keys.includes("Content-Security-Policy"), `${p} lost frame-ancestors`);
  }
  // /api/ keeps its own CSP but is still unframeable.
  assert.ok((await headersFor("/api/tokens")).includes("X-Frame-Options"));
});
