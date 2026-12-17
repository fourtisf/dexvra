import { test } from "node:test";
import assert from "node:assert/strict";
import { appSrc, isTelegramLaunch, pageUrl, readMessage } from "./dexvoteEmbed.ts";

const O = "https://dexvra.io";

test("the frame gets the tab and a Login Widget redirect, nothing else", () => {
  assert.equal(appSrc(""), "/dexvote/app?embed=1");
  assert.equal(appSrc("?view=trending&utm_source=x"), "/dexvote/app?view=trending&embed=1");
  const login = appSrc("?view=round&id=7&first_name=V&auth_date=1&hash=abc");
  assert.match(login, /id=7/);
  assert.match(login, /hash=abc/);
  assert.match(login, /embed=1$/);
});

test("a Telegram launch opens the Mini App alone; a browser never does", () => {
  assert.equal(isTelegramLaunch("", "#tgWebAppData=query_id%3D1&tgWebAppVersion=8.0"), true);
  assert.equal(isTelegramLaunch("?tgWebAppStartParam=rank", ""), true);
  assert.equal(isTelegramLaunch("?view=rank", ""), false);
});

test("the address bar keeps the tab, never a login hash", () => {
  assert.equal(pageUrl("trending"), "/dexvote?view=trending");
  assert.equal(pageUrl("round"), "/dexvote");
  assert.equal(pageUrl(null), "/dexvote");
});

test("messages are read only from our own origin and in our own shape", () => {
  assert.deepEqual(readMessage(O, O, { source: "dexvote", type: "height", height: 1234.2 }), { type: "height", height: 1235 });
  assert.deepEqual(readMessage(O, O, { source: "dexvote", type: "view", view: "trending" }), { type: "view", view: "trending" });
  assert.equal(readMessage("https://evil.example", O, { source: "dexvote", type: "height", height: 10 }), null);
  assert.equal(readMessage(O, O, '{"eventType":"web_app_ready"}'), null); // Telegram's SDK talks to the parent too
  assert.equal(readMessage(O, O, { source: "dexvote", type: "view", view: "/evil?x" }), null);
  assert.equal(readMessage(O, O, { source: "dexvote", type: "height", height: 1e9 })?.type, "height");
  assert.equal((readMessage(O, O, { source: "dexvote", type: "height", height: 1e9 }) as { height: number }).height, 20000);
});
