const { verifyInitData, verifyLoginWidget, signSession, verifySession, AuthError } = require("../src/lib/telegramAuth");
const { makeInitData, makeWidget } = require("./helpers");

const BOT = "123456:TEST-token";
const user = { id: 42, username: "alice", first_name: "Alice" };

describe("Mini App initData", () => {
  test("a correctly signed payload yields the user", () => {
    const u = verifyInitData(makeInitData(user, BOT), { botToken: BOT });
    expect(u).toMatchObject({ id: "42", username: "alice" });
  });
  test("signed with ANOTHER bot's token is refused", () => {
    expect(() => verifyInitData(makeInitData(user, "999:other"), { botToken: BOT })).toThrow(AuthError);
  });
  test("a tampered user is refused", () => {
    const s = makeInitData(user, BOT).replace("alice", "mallory");
    expect(() => verifyInitData(s, { botToken: BOT })).toThrow(/signature/);
  });
  test("an old payload is refused", () => {
    const old = Math.floor(Date.now() / 1000) - 2 * 86400;
    expect(() => verifyInitData(makeInitData(user, BOT, old), { botToken: BOT, maxAgeSec: 86400 })).toThrow(/expired/);
  });
  test("no bot token configured is a server error, never a pass", () => {
    try {
      verifyInitData(makeInitData(user, BOT), { botToken: "" });
      throw new Error("passed");
    } catch (e) {
      expect(e.status).toBe(500);
    }
  });
});

describe("Login Widget + session", () => {
  test("widget data verifies, and the Mini App key does NOT verify it", () => {
    const w = makeWidget(user, BOT);
    expect(verifyLoginWidget(w, { botToken: BOT }).id).toBe("42");
    expect(() => verifyLoginWidget({ ...w, id: "43" }, { botToken: BOT })).toThrow(/signature/);
  });
  test("session round-trips and rejects a forged signature / expiry / missing secret", () => {
    const secret = "x".repeat(32);
    const t = signSession({ id: "42", username: "alice", first_name: "A" }, { secret });
    expect(verifySession(t, { secret }).id).toBe("42");
    expect(() => verifySession(t, { secret: "y".repeat(32) })).toThrow(AuthError);
    const [body] = t.split(".");
    expect(() => verifySession(`${body}.${"0".repeat(64)}`, { secret })).toThrow(AuthError);
    const expired = signSession({ id: "42" }, { secret, ttlSec: -10 });
    expect(() => verifySession(expired, { secret })).toThrow(/expired/);
    expect(() => signSession({ id: "1" }, { secret: "" })).toThrow(/SESSION_SECRET/);
  });
});
