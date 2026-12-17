// Website login by email: a 6-digit code is mailed, the site trades it for a session, and that session votes.
const request = require("supertest");
const { connectTestDb, closeTestDb } = require("./helpers");

process.env.BOT_TOKEN = "123456:TEST-token";
process.env.SESSION_SECRET = "s".repeat(40);

jest.mock("../src/lib/dexscreener", () => ({ lookupToken: async () => null, topBoostedTokens: async () => [] }));

const { createApp } = require("../src/app");
const mailer = require("../src/services/mailer");
const emailLogin = require("../src/services/emailLogin");
const webLogin = require("../src/services/webLogin");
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

let app;
beforeAll(async () => {
  await connectTestDb("emaillogin");
  app = createApp();
});
afterAll(closeTestDb);
beforeEach(() => {
  mails.length = 0;
  fail = false;
  mailer._setTransport(transport);
  emailLogin._reset();
  webLogin._reset();
});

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

test("the code reaches the mailbox, and code + secret + OTP make a session, once", async () => {
  const s = await request(app).post("/api/auth/email").send({ email: "Ana@Example.org" });
  expect(s.status).toBe(200);
  expect(s.body.to).toBe("an•••@example.org");
  expect(s.body.otp).toBeUndefined();
  expect(mails).toHaveLength(1);
  expect(mails[0].to).toBe("ana@example.org");
  const otp = otpOf(mails[0]);

  const wrong = await request(app).post("/api/auth/link/claim").send({ code: s.body.code, secret: s.body.secret, otp: otp === "000000" ? "111111" : "000000" });
  expect(wrong.body.status).toBe("wrong");
  const noSecret = await request(app).post("/api/auth/link/claim").send({ code: s.body.code, secret: "x", otp });
  expect(noSecret.body.status).toBe("expired");

  const ok = await request(app).post("/api/auth/link/claim").send({ code: s.body.code, secret: s.body.secret, otp });
  expect(ok.body.status).toBe("ok");
  const who = tgAuth.verifySession(ok.body.token, { secret: process.env.SESSION_SECRET });
  expect(who.id).toBe(emailLogin.userOf("ana@example.org", process.env.SESSION_SECRET).id);
  const again = await request(app).post("/api/auth/link/claim").send({ code: s.body.code, secret: s.body.secret, otp });
  expect(again.body.status).toBe("expired");

  const me = await request(app).get("/api/me/cooldowns").set("Authorization", `Bearer ${ok.body.token}`);
  expect(me.body.user.id).toBe(who.id);
});

test("the same mailbox under another spelling is the same voter", async () => {
  const id = (e) => emailLogin.userOf(emailLogin.normalize(e), "k".repeat(32)).id;
  expect(id("a.n.a+2@gmail.com")).toBe(id("ana@googlemail.com"));
});

test("one address is not mailed twice in a minute; a bad address is not mailed at all", async () => {
  expect((await request(app).post("/api/auth/email").send({ email: "bo@example.org" })).status).toBe(200);
  const r = await request(app).post("/api/auth/email").send({ email: "BO+1@example.org" });
  expect(r.status).toBe(429);
  expect(r.body.secondsLeft).toBeGreaterThan(0);
  expect((await request(app).post("/api/auth/email").send({ email: "nope" })).status).toBe(400);
  expect(mails).toHaveLength(1);
});

test("a mail that could not be sent is an error, never a 'sent'; no SMTP settings = off", async () => {
  fail = true;
  const r = await request(app).post("/api/auth/email").send({ email: "cy@example.org" });
  expect(r.status).toBe(502);
  mailer._setTransport(null);
  const off = await request(app).post("/api/auth/email").send({ email: "di@example.org" });
  expect(off.status).toBe(503);
  expect(off.body.code).toBe("EMAIL_OFF");
});
