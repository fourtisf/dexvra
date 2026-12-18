const dotenv = require("dotenv");
const { providerFor, upsertEnv, quote, why } = require("../scripts/mailSetupLib");

describe("mail:setup helpers", () => {
  test("finds the SMTP server from MX records", () => {
    expect(providerFor("a@gmail.com").host).toBe("smtp.gmail.com");
    expect(providerFor("a@x.io", [{ exchange: "aspmx.l.google.com" }]).host).toBe("smtp.gmail.com");
    expect(providerFor("a@x.io", [{ exchange: "mx.zoho.com" }]).host).toBe("smtp.zoho.com");
    expect(providerFor("a@x.io", [{ exchange: "mx1.hostinger.com" }]).host).toBe("smtp.hostinger.com");
    expect(providerFor("a@x.io", [{ exchange: "x-io.mail.protection.outlook.com" }])).toMatchObject({ host: "smtp.office365.com", port: 587 });
    expect(providerFor("a@x.io", [{ exchange: "route1.mx.cloudflare.net" }]).forwardOnly).toBe(true);
    expect(providerFor("a@x.io", [{ exchange: "mx.other.net" }])).toMatchObject({ host: "mail.x.io", guessed: true });
  });

  test("writes .env values dotenv reads back exactly", () => {
    const pass = `p#a ss'w"o\\rd`;
    const before = "PORT=8080\nSMTP_HOST=old\nSMTP_URL=smtps://u:p@h\nSMTP_HOST=dup\n";
    const out = upsertEnv(before, { SMTP_HOST: "smtp.gmail.com", SMTP_PASS: pass, MAIL_FROM: "Dexvra <s@x.io>" }, ["SMTP_URL"]);
    const parsed = dotenv.parse(out);
    expect(parsed).toMatchObject({ PORT: "8080", SMTP_HOST: "smtp.gmail.com", SMTP_PASS: pass, MAIL_FROM: "Dexvra <s@x.io>" });
    expect(parsed.SMTP_URL).toBeUndefined();
    expect(out.match(/^SMTP_HOST=/gm)).toHaveLength(1);
    expect(quote(`a'b"c\`d`)).toBeNull();
    for (const v of ["abcd efgh", "a'b", "x$y", "#hash", "a'b`c", "x\\y"]) expect(dotenv.parse(`K=${quote(v)}`).K).toBe(v);
  });

  test("explains a refused Gmail password", () => {
    expect(why(new Error("Invalid login: 535-5.7.8 Username and Password not accepted"))).toMatch(/APP PASSWORD/);
  });
});
