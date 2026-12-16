// scripts/backup.sh + scripts/restore.sh, DRIVEN: a real git checkout, the real
// scripts, real openssl and tar; mongodump, mongorestore, curl and crontab are
// stubs that record what they were asked. The question every test answers is
// the operator's: "if this server is gone tomorrow, is everything back?"
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const REPO = path.resolve(import.meta.dirname, "..", "..");
const BACKUP = fs.readFileSync(path.join(REPO, "scripts", "backup.sh"), "utf8");
const RESTORE = fs.readFileSync(path.join(REPO, "scripts", "restore.sh"), "utf8");
const GITIGNORE = fs.readFileSync(path.join(REPO, ".gitignore"), "utf8");

const TOKEN = "123456:SECRET-bot-token";
const WALLET_KEY = "wallet-enc-key-that-must-not-leak-0123456789";
const PK_CHANNEL = "-1001234567890";

function sh(cwd: string, cmd: string) {
  return execFileSync("bash", ["-c", cmd], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

type Box = { dir: string; stub: string; env: Record<string, string>; run: (script: string, ...a: string[]) => { out: string; code: number } };

/** A server checkout: code in git, state git ignores, and stubbed tools. */
function box({ state = true } = {}): Box {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bk-"));
  const dir = path.join(root, "dexvra");
  const stub = path.join(root, "stub");
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(stub, "sent"), { recursive: true });
  fs.writeFileSync(path.join(dir, "scripts", "backup.sh"), BACKUP);
  fs.writeFileSync(path.join(dir, "scripts", "restore.sh"), RESTORE);
  fs.writeFileSync(path.join(dir, ".gitignore"), GITIGNORE + "\ndexvote/server/.env\nbot/.env\nbot/data/\n");
  fs.writeFileSync(path.join(dir, "README.md"), "code\n");
  sh(dir, "git init -q -b main && git config user.email t@t && git config user.name t && git add -A && git commit -qm code");
  if (state) {
    const w = (p: string, s: string) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), s); };
    w("bot/.env", `BOT_TOKEN=${TOKEN}\nPK_CHANNEL=${PK_CHANNEL}   # private\nMONGO_URI="mongodb://bot:pw@127.0.0.1:27017/dexvra"\n`);
    w("dexvote/server/.env", `MONGO_URI=mongodb://127.0.0.1:27017/dexvote\nWALLET_ENC_KEY=${WALLET_KEY}\n`);
    w(".env.local", `INTERNAL_API_TOKEN=abc\nMONGO_URI=mongodb://bot:pw@127.0.0.1:27017/dexvra\n`); // same db as the bot: dumped once
    w("data/listings.json", `{"listings":[1,2,3]}\n`);
    w("bot/data/templates.json", `{"t":"premium"}\n`);
    w("node_modules/huge/index.js", "x\n");
    w(".next/cache/x", "x\n");
    w("bot/node_modules/y.js", "x\n");
  }

  const stubs: Record<string, string> = {
    mongodump: `#!/usr/bin/env bash
uri=""; out=""
for a in "$@"; do case "$a" in --uri=*) uri="\${a#--uri=}" ;; --archive=*) out="\${a#--archive=}" ;; esac; done
echo "mongodump $uri" >> "${stub}/calls"
printf 'DUMP-OF %s' "$uri" > "$out"`,
    mongorestore: `#!/usr/bin/env bash
echo "mongorestore $* :: $(cat "$(for a in "$@"; do case "$a" in --archive=*) echo "\${a#--archive=}" ;; esac; done)")" >> "${stub}/calls"`,
    curl: `#!/usr/bin/env bash
S="${stub}"
url=""; chat=""; doc=""
while [ $# -gt 0 ]; do
  case "$1" in
    http*) url="$1" ;;
    --form-string) shift; case "$1" in chat_id=*) chat="\${1#chat_id=}" ;; esac ;;
    -F) shift; case "$1" in document=@*) doc="\${1#document=@}" ;; esac ;;
  esac
  shift
done
echo "curl $url chat=$chat doc=$(basename "$doc")" >> "$S/calls"
if [ -f "$S/tgfail" ]; then echo '{"ok":false,"error_code":400,"description":"Bad Request: chat not found (url '"$url"')"}'; exit 0; fi
cp "$doc" "$S/sent/$(basename "$doc")"
echo '{"ok":true,"result":{"message_id":1}}'`,
    crontab: `#!/usr/bin/env bash
S="${stub}"
if [ "$1" = "-l" ]; then cat "$S/tab" 2>/dev/null || exit 1; else cat > "$S/tab"; fi`,
  };
  for (const [n, s] of Object.entries(stubs)) fs.writeFileSync(path.join(stub, n), s + "\n", { mode: 0o755 });
  fs.writeFileSync(path.join(stub, "calls"), "");

  const env: Record<string, string> = {};
  const run = (script: string, ...a: string[]) => {
    try {
      const out = execFileSync("bash", [`scripts/${script}`, ...a], {
        cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 60_000,
        env: { ...process.env, BACKUP_PASSPHRASE: "", BACKUP_CHAT_ID: "", ...env, PATH: `${stub}:${process.env.PATH}` },
      });
      return { out, code: 0 };
    } catch (e: any) {
      return { out: String(e?.stdout ?? "") + String(e?.stderr ?? ""), code: e?.status ?? 1 };
    }
  };
  return { dir, stub, env, run };
}
const calls = (b: Box) => fs.readFileSync(path.join(b.stub, "calls"), "utf8");
const backups = (b: Box) => fs.readdirSync(path.join(b.dir, ".backups")).filter((f) => f.endsWith(".enc"));
const passOf = (b: Box) => /BACKUP_PASSPHRASE=(\S+)/.exec(fs.readFileSync(path.join(b.dir, ".backup.env"), "utf8"))![1];

test("one command: every database once, every state file, encrypted, and sent off the box", () => {
  const b = box();
  const r = b.run("backup.sh");
  assert.equal(r.code, 0, r.out);
  const c = calls(b);
  assert.equal((c.match(/^mongodump mongodb:\/\/bot:pw@127\.0\.0\.1:27017\/dexvra$/gm) || []).length, 1, "the same URI in two .env files is dumped once:\n" + c);
  assert.match(c, /^mongodump mongodb:\/\/127\.0\.0\.1:27017\/dexvote$/m, "DexVote's database");
  assert.match(c, new RegExp(`curl https://api\\.telegram\\.org/bot${TOKEN}/sendDocument chat=${PK_CHANNEL} doc=dexvra-\\d{8}-\\d{6}\\.tar\\.gz\\.enc`), "sent to PK_CHANNEL by the main bot:\n" + c);
  assert.match(r.out, /done and is off this server/);
  // The passphrase is made, shown once, and kept private.
  const conf = path.join(b.dir, ".backup.env");
  assert.equal(fs.statSync(conf).mode & 0o777, 0o600);
  assert.ok(r.out.includes(passOf(b)), "the new passphrase is shown so it can be saved off the box");
  // Encrypted: no secret is readable in what left the box.
  const sent = fs.readdirSync(path.join(b.stub, "sent"))[0];
  const bytes = fs.readFileSync(path.join(b.stub, "sent", sent));
  for (const secret of [WALLET_KEY, TOKEN, "mongodb://", "listings"]) assert.ok(!bytes.includes(secret), `${secret} readable in the backup`);
  assert.ok(!sh(b.dir, "git status --porcelain").trim(), "the backup leaves the checkout clean (the deploy refuses a dirty tree)");
});

test("a NEW server gets everything back: files, secrets, databases — and nothing rebuilt by an install", () => {
  const old = box();
  assert.equal(old.run("backup.sh").code, 0);
  const pass = passOf(old);
  const file = backups(old)[0];

  const fresh = box({ state: false }); // a clean clone on the new server
  fs.mkdirSync(path.join(fresh.dir, ".backups"));
  fs.copyFileSync(path.join(old.stub, "sent", file), path.join(fresh.dir, ".backups", file)); // downloaded from Telegram
  fresh.env.BACKUP_PASSPHRASE = pass;
  const r = fresh.run("restore.sh", "--yes");
  assert.equal(r.code, 0, r.out);
  for (const p of ["bot/.env", "dexvote/server/.env", ".env.local", "data/listings.json", "bot/data/templates.json"]) {
    assert.equal(fs.readFileSync(path.join(fresh.dir, p), "utf8"), fs.readFileSync(path.join(old.dir, p), "utf8"), p);
  }
  for (const p of ["node_modules", ".next", "bot/node_modules"]) assert.ok(!fs.existsSync(path.join(fresh.dir, p)), `${p} is rebuilt by an install, never backed up`);
  const c = calls(fresh);
  assert.match(c, /mongorestore --uri=mongodb:\/\/127\.0\.0\.1:27017\/dexvote .*--drop.* :: DUMP-OF mongodb:\/\/127\.0\.0\.1:27017\/dexvote/, "each dump goes back to the database it came from:\n" + c);
  assert.match(c, /mongorestore --uri=mongodb:\/\/bot:pw@127\.0\.0\.1:27017\/dexvra .*:: DUMP-OF mongodb:\/\/bot:pw@127\.0\.0\.1:27017\/dexvra/);
  assert.match(r.out, /restore complete/);
});

test("a file already on the new server is moved aside, never overwritten in place", () => {
  const old = box();
  assert.equal(old.run("backup.sh").code, 0);
  const fresh = box({ state: false });
  fs.mkdirSync(path.join(fresh.dir, ".backups"));
  fs.copyFileSync(path.join(old.dir, ".backups", backups(old)[0]), path.join(fresh.dir, ".backups", backups(old)[0]));
  fs.mkdirSync(path.join(fresh.dir, "bot"), { recursive: true });
  fs.writeFileSync(path.join(fresh.dir, "bot", ".env"), "BOT_TOKEN=typed-on-the-new-box\n");
  fresh.env.BACKUP_PASSPHRASE = passOf(old);
  const r = fresh.run("restore.sh", "--yes");
  assert.equal(r.code, 0, r.out);
  const aside = fs.readdirSync(fresh.dir).find((f) => f.startsWith(".restore-old-"))!;
  assert.equal(fs.readFileSync(path.join(fresh.dir, aside, "bot", ".env"), "utf8"), "BOT_TOKEN=typed-on-the-new-box\n");
  assert.match(fs.readFileSync(path.join(fresh.dir, "bot", ".env"), "utf8"), /SECRET-bot-token/);
});

test("the wrong passphrase changes nothing", () => {
  const old = box();
  assert.equal(old.run("backup.sh").code, 0);
  old.env.BACKUP_PASSPHRASE = "not-the-passphrase-at-all";
  fs.writeFileSync(path.join(old.dir, "data", "listings.json"), "CHANGED\n");
  const r = old.run("restore.sh", "--yes");
  assert.notEqual(r.code, 0);
  assert.match(r.out, /wrong passphrase/);
  assert.equal(fs.readFileSync(path.join(old.dir, "data", "listings.json"), "utf8"), "CHANGED\n");
  assert.ok(!/mongorestore/.test(calls(old)));
});

test("--check opens and lists the backup and changes nothing", () => {
  const b = box();
  assert.equal(b.run("backup.sh").code, 0);
  fs.writeFileSync(path.join(b.dir, "data", "listings.json"), "CHANGED\n");
  const r = b.run("restore.sh", "--check");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /dexvote\/server\/\.env/);
  assert.match(r.out, /nothing was changed/);
  assert.equal(fs.readFileSync(path.join(b.dir, "data", "listings.json"), "utf8"), "CHANGED\n");
});

test("a big backup goes in parts, and a restore from the parts needs every one", () => {
  const old = box();
  fs.writeFileSync(path.join(old.dir, "data", "big.bin"), crypto.randomBytes(300_000));
  old.env.BACKUP_PART_SIZE = "100k";
  const r = old.run("backup.sh");
  assert.equal(r.code, 0, r.out);
  const parts = fs.readdirSync(path.join(old.stub, "sent")).sort();
  assert.ok(parts.length >= 3 && parts.every((p) => /\.part\d\d$/.test(p)), parts.join(" "));
  assert.match(r.out, new RegExp(`part ${parts.length}/${parts.length} sent`));

  const fresh = box({ state: false });
  fs.mkdirSync(path.join(fresh.dir, ".backups"));
  fresh.env.BACKUP_PASSPHRASE = passOf(old);
  for (const p of parts.slice(0, -1)) fs.copyFileSync(path.join(old.stub, "sent", p), path.join(fresh.dir, ".backups", p));
  const partial = fresh.run("restore.sh", "--yes");
  assert.notEqual(partial.code, 0, "a missing LAST part cannot be detected by numbering, so the decrypt must catch it");
  assert.match(partial.out, /could not open|missing/);
  const last = parts[parts.length - 1];
  fs.copyFileSync(path.join(old.stub, "sent", last), path.join(fresh.dir, ".backups", last));
  fs.rmSync(path.join(fresh.dir, ".backups", parts[1]));
  const gap = fresh.run("restore.sh", "--yes");
  assert.match(gap.out, /part 01 of this backup is missing/);
  fs.copyFileSync(path.join(old.stub, "sent", parts[1]), path.join(fresh.dir, ".backups", parts[1]));
  const full = fresh.run("restore.sh", "--yes");
  assert.equal(full.code, 0, full.out);
  assert.equal(fs.readFileSync(path.join(fresh.dir, "data", "big.bin")).length, 300_000);
});

test("a backup that never left the box ends RED, and names how to fix it", () => {
  const b = box();
  fs.writeFileSync(path.join(b.dir, "bot", ".env"), `BOT_TOKEN=${TOKEN}\n`); // no PK_CHANNEL, no BACKUP_CHAT_ID
  const r = b.run("backup.sh");
  assert.notEqual(r.code, 0);
  assert.match(r.out, /ONLY on this server/);
  assert.match(r.out, /BACKUP_CHAT_ID/);
  assert.equal(backups(b).length, 1, "the local copy is still made");
});

test("Telegram refusing ends RED, with its reason and WITHOUT the bot token", () => {
  const b = box();
  fs.writeFileSync(path.join(b.stub, "tgfail"), "");
  const r = b.run("backup.sh");
  assert.notEqual(r.code, 0);
  assert.match(r.out, /chat not found/);
  assert.ok(!r.out.includes(TOKEN), "the bot token leaked into the output");
});

test("a placeholder chat id is refused, not 'sent to'", () => {
  const b = box();
  b.env.BACKUP_CHAT_ID = "-100xxxxxxxxxx";
  const r = b.run("backup.sh");
  assert.notEqual(r.code, 0);
  assert.match(r.out, /not a Telegram chat id/);
  assert.ok(!/curl/.test(calls(b)));
});

test("the daily schedule is installed once, however often it is asked", () => {
  const b = box();
  assert.equal(b.run("backup.sh", "--install-cron").code, 0);
  const again = b.run("backup.sh", "--install-cron");
  assert.equal(again.code, 0);
  assert.match(again.out, /already in crontab/);
  const tab = fs.readFileSync(path.join(b.stub, "tab"), "utf8");
  assert.equal((tab.match(/scripts\/backup\.sh/g) || []).length, 1);
  assert.ok(tab.includes(`cd ${b.dir} && bash scripts/backup.sh`), "the real path, never a placeholder");
});

test("only the newest BACKUP_KEEP local copies are kept", () => {
  const b = box();
  b.env.BACKUP_KEEP = "2";
  for (let i = 0; i < 3; i++) {
    assert.equal(b.run("backup.sh").code, 0);
    execFileSync("sleep", ["1.1"]); // names are per second
  }
  assert.equal(backups(b).length, 2);
});
