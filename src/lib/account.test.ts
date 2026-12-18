import test from "node:test";
import assert from "node:assert/strict";
import { accountName, looksLikeEmail, parseSession, passwordProblem, PASSWORD_MIN, SESSION_KEY } from "./account.ts";
import { readFileSync } from "node:fs";

test("a stored session is read; anything else is no session", () => {
  assert.deepEqual(parseSession(JSON.stringify({ token: "t", user: { id: "em_1", first_name: "al•••" } })), {
    token: "t",
    user: { id: "em_1", first_name: "al•••" },
  });
  assert.equal(parseSession(JSON.stringify({ token: "t", user: { id: 42 } }))?.user.id, "42");
  for (const bad of [null, "", "x", "null", "{}", '{"token":""}', '{"token":"t"}', '{"token":"t","user":{}}']) assert.equal(parseSession(bad), null);
});

test("the header name: @username, else the first name", () => {
  assert.equal(accountName({ id: "1", username: "ana" }), "@ana");
  assert.equal(accountName({ id: "1", first_name: "al•••" }), "al•••");
  assert.equal(accountName({ id: "1" }), "Account");
});

test("email shape", () => {
  assert.ok(looksLikeEmail(" a@b.co "));
  for (const bad of ["", "a", "a@b", "a b@c.d"]) assert.ok(!looksLikeEmail(bad));
});

test("the site and the framed DexVote app share ONE session key", () => {
  const app = readFileSync(new URL("../../dexvote/web/src/api.js", import.meta.url), "utf8");
  assert.ok(app.includes(`const SESSION_KEY = "${SESSION_KEY}"`));
});

test("the password rule is the server's rule", () => {
  assert.equal(passwordProblem("12345678"), "");
  assert.ok(passwordProblem("1234567").includes("8"));
  assert.ok(passwordProblem("x".repeat(129)).includes("128"));
  const srv = readFileSync(new URL("../../dexvote/server/src/services/passwords.js", import.meta.url), "utf8");
  assert.ok(srv.includes(`const MIN = ${PASSWORD_MIN};`));
  assert.ok(srv.includes("const MAX = 128;"));
});
