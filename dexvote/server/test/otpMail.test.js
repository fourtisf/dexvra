const mailer = require("../src/services/mailer");

describe("verification email", () => {
  test("signup and reset have their own subject and title, with the code", () => {
    const a = mailer.otpMail("987283", { mode: "signup" });
    expect(a.subject).toBe("987283 is your Dexvra verification code");
    expect(a.html).toContain("Confirm your email");
    expect(a.html).toContain("987283");
    expect(a.text).toContain("987283");
    const b = mailer.otpMail("111222", { mode: "reset" });
    expect(b.subject).toBe("111222 is your Dexvra password reset code");
    expect(b.html).toContain("Reset your password");
  });

  test("the logo travels inside the mail (cid), not from a remote host", () => {
    const m = mailer.otpMail("123456");
    expect(m.html).toContain("cid:dexvra-mark");
    expect(m.attachments).toEqual([expect.objectContaining({ cid: "dexvra-mark", contentDisposition: "inline" })]);
    expect(require("fs").existsSync(m.attachments[0].path)).toBe(true);
  });

  test("sendOtp sends as Dexvra and passes the mode through", async () => {
    const sent = [];
    mailer._setTransport({ sendMail: async (m) => sent.push(m) });
    process.env.MAIL_FROM = "supported@dexvra.io";
    await mailer.sendOtp("x@example.com", "654321", { mode: "reset" });
    process.env.MAIL_FROM = "Team <a@b.io>";
    await mailer.sendOtp("x@example.com", "654321");
    delete process.env.MAIL_FROM;
    mailer._setTransport(null);
    expect(sent[0].from).toBe("Dexvra <supported@dexvra.io>");
    expect(sent[0].subject).toMatch(/password reset/);
    expect(sent[1].from).toBe("Team <a@b.io>");
  });
});
