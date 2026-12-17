// Website accounts: email + password. The address is proved once with a mailed 6-digit code
// (create account, reset password); after that, email + password log in.
const request = require("supertest");
const { connectTestDb, closeTestDb } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);

jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { createApp } = require("../src/app");
const { Account } = require("../src/models");
const mailer = require("../src/services/mailer");
const emailLogin = require("../src/services/emailLogin");
const webLogin = require("../src/services/webLogin");
const passwords = require("../src/services/passwords");
const tgAuth = require("../src/lib/telegramAuth");

const mails = [];
let fail = false;
const transport = {
  sendMail: async (m) => {
    if (fail) throw new Error("smtp down");
    mails.push(m);
  },
};
const otpOf = (m) => m.text.match(/\b(\d{6})\b/)[1];
const PW = "correct horse 9";

let app;
beforeAll(async () => {
  await connectTestDb("emaillogin");
  app = createApp();
});
afterAll(closeTestDb);
beforeEach(async () => {
  ip += 1;
  mails.length = 0;
  fail = false;
  mailer._setTransport(transport);
  emailLogin._reset();
  webLogin._reset();
  passwords._reset();
  await Account.deleteMany({});
});

// Each test calls from its own address: the per-IP limiter (6 a minute) is not what these tests are about.
let ip = 0;
const post = (path, body) => request(app).post(`/api${path}`).set("X-Forwarded-For", `10.0.0.${ip}`).send(body);
/** Create an account the way the site does: email + password, then the mailed code. */
async function signup(email, password = PW) {
  const s = await post("/auth/email", { email, password, mode: "signup" });
  if (s.status !== 200) return s;
  return post("/auth/link/claim", { code: s.body.code, secret: s.body.secret, otp: otpOf(mails[mails.length - 1]) });
}

test("normalising folds one mailbox's many spellings and refuses throwaway mail", () => {
  expect(emailLogin.normalize(" A.n.A+vote2@GoogleMail.com ")).toBe("ana@gmail.com");
  expect(emailLogin.normalize("ana+x@proton.me")).toBe("ana@proton.me");
  expect(emailLogin.normalize("a.b@proton.me")).toBe("a.b@proton.me");
  for (const bad of ["", "ana", "ana@", "ana@host", "a b@x.com", "x@mailinator.com", "+tag@gmail.com"]) expect(emailLogin.normalize(bad)).toBe(null);
  const u = emailLogin.userOf("ana@gmail.com", "k".repeat(32));
  expect(u.id).toMatch(/^em_[0-9a-f]{24}$/);
  expect(JSON.stringify(u)).not.toContain("ana@gmail.com");
  expect(emailLogin.mask("alfapangestu@gmail.com")).toBe("al•••@gmail.com");
});

test("create account: email + password, and the account exists only once the mailed code is given", async () => {
  const s = await post("/auth/email", { email: "Ana@Example.org", password: PW, mode: "signup" });
  expect(s.status).toBe(200);
  expect(s.body.to).toBe("an•••@example.org");
  expect(s.body.otp).toBeUndefined();
  expect(mails).toHaveLength(1);
  expect(mails[0].to).toBe("ana@example.org");
  expect(await Account.countDocuments()).toBe(0);
  expect((await post("/auth/login", { email: "ana@example.org", password: PW })).status).toBe(401);

  const otp = otpOf(mails[0]);
  const wrong = await post("/auth/link/claim", { code: s.body.code, secret: s.body.secret, otp: otp === "000000" ? "111111" : "000000" });
  expect(wrong.body.status).toBe("wrong");
  expect(await Account.countDocuments()).toBe(0);

  const ok = await post("/auth/link/claim", { code: s.body.code, secret: s.body.secret, otp });
  expect(ok.body.status).toBe("ok");
  const id = emailLogin.userOf("ana@example.org", process.env.SESSION_SECRET).id;
  expect(tgAuth.verifySession(ok.body.token, { secret: process.env.SESSION_SECRET }).id).toBe(id);

  const acc = await Account.findById(id).lean();
  expect(acc.passHash).toMatch(/^s1\$/);
  expect(JSON.stringify(acc)).not.toContain(PW);
  expect(JSON.stringify(acc)).not.toContain("ana@example.org");
});

test("log in: the right password gives the same voter; a wrong one and an unknown email get ONE answer", async () => {
  expect((await signup("ana@example.org")).body.status).toBe("ok");
  const ok = await post("/auth/login", { email: " ANA+x@example.org ", password: PW });
  expect(ok.status).toBe(200);
  expect(ok.body.user.id).toBe(emailLogin.userOf("ana@example.org", process.env.SESSION_SECRET).id);
  const me = await request(app).get("/api/me/cooldowns").set("Authorization", `Bearer ${ok.body.token}`);
  expect(me.body.user.id).toBe(ok.body.user.id);

  const bad = await post("/auth/login", { email: "ana@example.org", password: "not the password" });
  const none = await post("/auth/login", { email: "nobody@example.org", password: PW });
  expect(bad.status).toBe(401);
  expect(none.status).toBe(401);
  expect(bad.body).toEqual(none.body);
});

test("five wrong passwords lock the account, even for the right one; a reset opens it", async () => {
  await signup("bo@example.org");
  for (let i = 0; i < passwords.LOCK_AFTER; i++) expect((await post("/auth/login", { email: "bo@example.org", password: "wrong-" + i })).status).toBe(401);
  const locked = await post("/auth/login", { email: "bo@example.org", password: PW });
  expect(locked.status).toBe(429);
  expect(locked.body.code).toBe("LOCKED");

  emailLogin._reset();
  const r = await post("/auth/email", { email: "bo@example.org", password: "a brand new one", mode: "reset" });
  expect(r.status).toBe(200);
  const done = await post("/auth/link/claim", { code: r.body.code, secret: r.body.secret, otp: otpOf(mails[mails.length - 1]) });
  expect(done.body.status).toBe("ok");
  expect((await post("/auth/login", { email: "bo@example.org", password: "a brand new one" })).status).toBe(200);
  expect((await post("/auth/login", { email: "bo@example.org", password: PW })).status).toBe(401);
});

test("an email with an account cannot be signed up again; a reset needs an account; a short password is refused", async () => {
  await signup("cy@example.org");
  emailLogin._reset();
  const again = await post("/auth/email", { email: "c.y+2@example.org".replace("c.y", "cy"), password: "another password", mode: "signup" });
  expect(again.status).toBe(409);
  expect((await post("/auth/email", { email: "new@example.org", password: PW, mode: "reset" })).status).toBe(404);
  const short = await post("/auth/email", { email: "new@example.org", password: "1234567", mode: "signup" });
  expect(short.status).toBe(400);
  expect(short.body.code).toBe("BAD_PASSWORD");
  expect(mails).toHaveLength(1);
  // …and the first account's password is untouched by the refused sign-up
  expect((await post("/auth/login", { email: "cy@example.org", password: PW })).status).toBe(200);
});

test("one address is not mailed twice in a minute; a bad address is not mailed at all", async () => {
  expect((await post("/auth/email", { email: "di@example.org", password: PW })).status).toBe(200);
  const r = await post("/auth/email", { email: "DI+1@example.org", password: PW });
  expect(r.status).toBe(429);
  expect(r.body.secondsLeft).toBeGreaterThan(0);
  expect((await post("/auth/email", { email: "nope", password: PW })).status).toBe(400);
  expect(mails).toHaveLength(1);
});

test("a mail that could not be sent is an error, never a 'sent'; no SMTP settings = off", async () => {
  fail = true;
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  expect((await post("/auth/email", { email: "ed@example.org", password: PW })).status).toBe(502);
  warn.mockRestore();
  mailer._setTransport(null);
  const off = await post("/auth/email", { email: "fa@example.org", password: PW });
  expect(off.status).toBe(503);
  expect(off.body.code).toBe("EMAIL_OFF");
});
