// The GT-only memory across a RESTART.
//
// The bug this pins: everything `indexedMarket` knows about the tokens only
// GeckoTerminal carries lived in one process's memory, and this box is
// redeployed constantly. After every deploy each of those tokens went back to
// a dash — one cycle to re-learn that DexScreener has nothing for it, then its
// turn in a two-requests-a-minute rotation. For $FID that is "PRICE —" again,
// a few minutes at a time, for ever.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GT_ONLY_FRESH_MS,
  GT_ONLY_MISS_MS,
  GT_ONLY_TTL_MS,
  _resetGtOnly,
  exportGtOnly,
  gtOnlyTokens,
  importGtOnly,
  noteDsAnswer,
  planGtOnly,
  priceGtOnly,
} from "./indexedMarket.ts";
import { LAST_GOOD_TTL_MS, fillFromLastGood, lastGoodOf, rememberGood, resetLastGood } from "./lastGood.ts";
import { _resetGtOnlyFile, restoreGtOnly, saveGtOnly } from "./gtOnlyFile.ts";
import type { LiveMarket } from "./geckoterminal.ts";

const FID = "0x60fabB10244037718b907De9ec7E17A622A8B482";
const OTHER = "0x1111111111111111111111111111111111111111";
const reading = (price: number): LiveMarket => ({
  priceUsd: price, mcap: 3815.99, liq: 1128.68,
  chg: { "5m": 0, "1h": 0, "6h": 0, "24h": 3.5 } as LiveMarket["chg"],
  vol: { "5m": 0, "1h": 0, "6h": 0, "24h": 39.8 } as LiveMarket["vol"],
  txns: { "5m": { buys: 0, sells: 0 }, "1h": { buys: 0, sells: 0 }, "6h": { buys: 0, sells: 0 }, "24h": { buys: 6, sells: 0 } },
  ageMinutes: 1, logoUrl: null, poolAddress: "0x8bfd",
});

/** A process restarting: everything in memory is gone. */
const restart = () => {
  _resetGtOnly();
  resetLastGood();
  _resetGtOnlyFile();
};
/** One process that has learnt the token is GT-only and has priced it. */
function learnt(now: number, price = 0.00038) {
  restart();
  noteDsAnswer("bsc", [FID.toLowerCase()], new Map(), now);
  rememberGood("bsc", FID, reading(price), now);
}

test("⚠️ what one process learnt is there for the next — the token AND its last reading", () => {
  const t0 = 1_800_000_000_000;
  learnt(t0);
  const saved = JSON.parse(JSON.stringify(exportGtOnly(t0 + 1000))); // through JSON, as the file is
  restart();
  assert.deepEqual(gtOnlyTokens("bsc", [FID], t0 + 2000), [], "this fixture is not a restart — it proves nothing");

  assert.equal(importGtOnly(saved, t0 + 60_000), 1);
  assert.deepEqual(gtOnlyTokens("bsc", [FID], t0 + 60_000), [FID], "the next process has to re-learn that DexScreener has nothing");
  const hit = lastGoodOf("bsc", FID, t0 + 60_000);
  assert.equal(hit?.m.priceUsd, 0.00038, "the row goes back to a dash on every deploy");
  assert.equal(hit?.at, t0, "the reading claims to have been taken at the RESTART, not when it was");
  // …and the board's own fill serves it on the first cycle, before any request.
  const cycle = new Map<string, LiveMarket>();
  assert.deepEqual(fillFromLastGood("bsc", cycle, [FID], t0 + 60_000), [FID.toLowerCase()]);
});

test("the restored token is asked about FIRST, from the first cycle — once its reading is no longer fresh", async () => {
  const t0 = 1_800_000_000_000;
  learnt(t0);
  const saved = exportGtOnly(t0);
  restart();
  importGtOnly(saved, t0 + 30_000);
  assert.deepEqual(planGtOnly({ bsc: [FID, OTHER] }, t0 + 30_000), [], "a reading thirty seconds old was re-asked");
  const later = t0 + GT_ONLY_FRESH_MS + 1;
  let asked: string[] = [];
  await priceGtOnly({ bsc: [FID, OTHER] }, async (_c, addrs) => { asked = addrs; return new Map(); }, later);
  assert.deepEqual(asked, [FID], "a restart sent the token back into the ordinary race");
});

test("the ROTATION survives too — a restart does not put the same chunk first again", () => {
  const t0 = 1_800_000_000_000;
  restart();
  noteDsAnswer("bsc", [FID.toLowerCase(), OTHER.toLowerCase()], new Map(), t0);
  const snap = exportGtOnly(t0);
  snap.tokens.find((t) => t.addr === FID.toLowerCase())!.triedAt = t0 - 1000; // FID had its turn; OTHER never did
  restart();
  importGtOnly(snap, t0 + 5000);
  assert.deepEqual(planGtOnly({ bsc: [FID, OTHER] }, t0 + 5000, () => null)[0].addrs, [OTHER, FID]);
});

test("⚠️ a stamp from the FUTURE is not trusted — the entry, the reading, the turn or the back-off", () => {
  const now = 1_800_000_000_000;
  const tok = (over: Record<string, unknown>) => ({ chain: "bsc", addr: FID.toLowerCase(), seenAt: now - 1000, triedAt: 0, missUntil: 0, ...over });
  // An entry dated tomorrow would never expire.
  restart();
  assert.equal(importGtOnly({ v: 1, at: now, tokens: [tok({ seenAt: now + 86_400_000 })] }, now), 0);
  assert.deepEqual(gtOnlyTokens("bsc", [FID], now), []);
  // A reading dated tomorrow would be served as fresh for hours past the day it claims.
  restart();
  importGtOnly({ v: 1, at: now, tokens: [tok({ reading: { at: now + 86_400_000, m: reading(9) } })] }, now);
  assert.deepEqual(gtOnlyTokens("bsc", [FID], now), [FID], "the token itself is still known");
  assert.equal(lastGoodOf("bsc", FID, now), null, "a reading from the future was restored");
  assert.equal(lastGoodOf("bsc", FID, now + 2 * 86_400_000), null);
  // A turn or a back-off from the future parks the token at the back for ever.
  restart();
  importGtOnly({ v: 1, at: now, tokens: [tok({ triedAt: now + 86_400_000, missUntil: now + 30 * 86_400_000 }), { chain: "bsc", addr: OTHER.toLowerCase(), seenAt: now - 1000, triedAt: now - 500, missUntil: 0 }] }, now);
  const plan = planGtOnly({ bsc: [FID, OTHER] }, now, () => null);
  assert.deepEqual(plan[0]?.addrs, [FID, OTHER], "a future stamp kept the token out of the pass, or at the back of it");
});

test("a back-off the file legitimately holds is kept — GeckoTerminal is not re-asked the moment we restart", () => {
  const now = 1_800_000_000_000;
  restart();
  importGtOnly({ v: 1, at: now, tokens: [{ chain: "bsc", addr: FID.toLowerCase(), seenAt: now - 1000, triedAt: now - 1000, missUntil: now + GT_ONLY_MISS_MS - 5000 }] }, now);
  assert.deepEqual(planGtOnly({ bsc: [FID] }, now, () => null), [], "every restart spends a slot hearing 'no pool' again");
});

test("a reading past its TTL is not a reading — but the token still comes back", () => {
  const t0 = 1_800_000_000_000;
  learnt(t0);
  const saved = exportGtOnly(t0);
  restart();
  const later = t0 + LAST_GOOD_TTL_MS + 60_000;
  assert.equal(importGtOnly(saved, later), 1);
  assert.equal(lastGoodOf("bsc", FID, later), null, "a three-hour-old price was restored as current");
  assert.deepEqual(gtOnlyTokens("bsc", [FID], later), [FID]);
});

test("an entry DexScreener has not been heard about for too long is not restored at all", () => {
  const t0 = 1_800_000_000_000;
  learnt(t0);
  const saved = exportGtOnly(t0);
  restart();
  assert.equal(importGtOnly(saved, t0 + GT_ONLY_TTL_MS + 1), 0);
});

test("⚠️ MEMORY BEATS THE FILE — a process that already knows more is not rolled back", () => {
  const t0 = 1_800_000_000_000;
  learnt(t0, 0.0001);
  const old = exportGtOnly(t0);
  // This process has since taken a NEWER reading and had a newer DexScreener answer.
  rememberGood("bsc", FID, reading(0.0009), t0 + 120_000);
  noteDsAnswer("bsc", [FID.toLowerCase()], new Map(), t0 + 120_000);
  importGtOnly(old, t0 + 130_000);
  assert.equal(lastGoodOf("bsc", FID, t0 + 130_000)?.m.priceUsd, 0.0009, "an older reading from disk replaced a newer one");
  assert.equal(exportGtOnly(t0 + 130_000).tokens[0].seenAt, t0 + 120_000, "an older DexScreener answer replaced a newer one");
});

test("a file that is not what we wrote is skipped entry by entry — one bad line never costs the rest", () => {
  const now = 1_800_000_000_000;
  restart();
  assert.equal(importGtOnly(null, now), 0);
  assert.equal(importGtOnly({ v: 2, tokens: [] }, now), 0, "a future format was read as this one");
  assert.equal(importGtOnly({ v: 1, tokens: "nope" }, now), 0);
  const n = importGtOnly({ v: 1, at: now, tokens: [
    null, { chain: "bsc" }, { chain: "", addr: "0x1", seenAt: now }, { chain: "bsc", addr: "0xbad", seenAt: "yesterday" },
    { chain: "no-such-chain", addr: "0xgone", seenAt: now - 1 }, // the registry moved under the file
    { chain: "bsc", addr: FID.toLowerCase(), seenAt: now - 1, triedAt: 0, missUntil: 0, reading: { at: now - 1, m: { priceUsd: 0 } } },
  ] }, now);
  assert.equal(n, 1);
  assert.deepEqual(gtOnlyTokens("bsc", [FID], now), [FID]);
  assert.equal(lastGoodOf("bsc", FID, now), null, "a reading with no price was restored as a live $0");
});

test("only what is still KNOWN is written — an expired entry is not worth a line", () => {
  const t0 = 1_800_000_000_000;
  learnt(t0);
  assert.equal(exportGtOnly(t0 + GT_ONLY_TTL_MS + 1).tokens.length, 0);
  // A token with no reading yet is still written: the memo is the half that
  // buys the first cycle.
  restart();
  noteDsAnswer("bsc", [FID.toLowerCase()], new Map(), t0);
  const snap = exportGtOnly(t0);
  assert.equal(snap.tokens.length, 1);
  assert.equal(snap.tokens[0].reading, undefined);
});

// ── the file ────────────────────────────────────────────────────────────────

test("⚠️ DRIVEN THROUGH THE DISK: save in one process, restore in the next", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dexvra-gtonly-"));
  const file = join(dir, "gtOnly.json");
  learnt(Date.now() - 5000);
  assert.equal(await saveGtOnly(file), true);
  assert.deepEqual(readdirSync(dir), ["gtOnly.json"], "a temp file was left behind, or the write was not renamed into place");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).tokens.length, 1);

  restart();
  const logs: string[] = [];
  assert.equal(await restoreGtOnly(file, (m) => logs.push(m)), 1);
  assert.deepEqual(gtOnlyTokens("bsc", [FID]), [FID]);
  assert.equal(lastGoodOf("bsc", FID)?.m.priceUsd, 0.00038);
  assert.match(logs.join("\n"), /restored 1 token/, "a restore nobody can see working is one nobody notices failing");
});

test("it is read ONCE per process — a later cycle must not roll the memory back to the file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dexvra-gtonly-"));
  const file = join(dir, "gtOnly.json");
  learnt(Date.now() - 5000);
  await saveGtOnly(file);
  restart();
  assert.equal(await restoreGtOnly(file, () => {}), 1);
  // DexScreener starts carrying the token: it is an ordinary token again…
  noteDsAnswer("bsc", [FID.toLowerCase()], new Map([[FID.toLowerCase(), reading(1)]]));
  assert.deepEqual(gtOnlyTokens("bsc", [FID]), []);
  // …and the next board cycle's restore call must not bring the old answer back.
  assert.equal(await restoreGtOnly(file, () => {}), 1, "the settled promise is what is returned");
  assert.deepEqual(gtOnlyTokens("bsc", [FID]), [], "the file was read again and undid what the process learnt");
});

test("a missing file is a first run and says nothing; an unreadable one is SAID and ignored", async () => {
  const dir = mkdtempSync(join(tmpdir(), "dexvra-gtonly-"));
  restart();
  const quiet: string[] = [];
  assert.equal(await restoreGtOnly(join(dir, "absent.json"), (m) => quiet.push(m)), 0);
  assert.deepEqual(quiet, [], "a first run reported a fault");

  restart();
  const bad = join(dir, "bad.json");
  writeFileSync(bad, "{ not json");
  const loud: string[] = [];
  assert.equal(await restoreGtOnly(bad, (m) => loud.push(m)), 0, "a corrupt cache took the board down");
  assert.match(loud.join("\n"), /not readable JSON/);

  // …and a file that EXISTS and cannot be read (a directory where the file
  // should be, a root-owned file after one `sudo node scripts/…`) is said too.
  // "There is no file" and "there is one and I could not read it" are
  // different facts, and only the first is a first run.
  restart();
  const unreadable: string[] = [];
  assert.equal(await restoreGtOnly(dir, (m) => unreadable.push(m)), 0);
  assert.match(unreadable.join("\n"), /could not read/, "an unreadable cache read as a first run — nothing would ever say why the head start is gone");
});

test("⚠️ the live file is never written IN PLACE — a crash mid-write must leave the previous one", async () => {
  // Observed at the file system: the bytes go to a temp name and are RENAMED
  // onto the live one. Written in place, a process killed mid-write leaves half
  // a JSON document, which the next boot reads as "not readable" and drops.
  const fsp = (await import("node:fs")).promises;
  const dir = mkdtempSync(join(tmpdir(), "dexvra-gtonly-"));
  const file = join(dir, "gtOnly.json");
  learnt(Date.now() - 5000);
  const wrote: string[] = [];
  const renamed: [string, string][] = [];
  const realWrite = fsp.writeFile;
  const realRename = fsp.rename;
  fsp.writeFile = (async (p: unknown, ...rest: unknown[]) => {
    wrote.push(String(p));
    return (realWrite as (...a: unknown[]) => Promise<void>).call(fsp, p, ...rest);
  }) as typeof fsp.writeFile;
  fsp.rename = (async (a: unknown, b: unknown) => {
    renamed.push([String(a), String(b)]);
    return (realRename as (...a: unknown[]) => Promise<void>).call(fsp, a, b);
  }) as typeof fsp.rename;
  try {
    assert.equal(await saveGtOnly(file), true);
  } finally {
    fsp.writeFile = realWrite;
    fsp.rename = realRename;
  }
  assert.equal(wrote.length, 1);
  assert.notEqual(wrote[0], file, "the live file was opened for writing");
  assert.deepEqual(renamed, [[wrote[0], file]], "the temp file was not renamed onto the live one");
});

test("a write that cannot land is reported and costs nothing else", async () => {
  restart();
  noteDsAnswer("bsc", [FID.toLowerCase()], new Map());
  const dir = mkdtempSync(join(tmpdir(), "dexvra-gtonly-"));
  const blocker = join(dir, "not-a-dir");
  writeFileSync(blocker, "x"); // a FILE where the directory should be
  const logs: string[] = [];
  assert.equal(await saveGtOnly(join(blocker, "gtOnly.json"), (m) => logs.push(m)), false);
  assert.match(logs.join("\n"), /could not save/);
  assert.equal(existsSync(join(blocker, "gtOnly.json")), false);
  // …and the next save still works: the "one writer at a time" flag was released.
  assert.equal(await saveGtOnly(join(dir, "ok.json")), true);
});

test("the board cycle restores BEFORE its first pass and saves AFTER the fill", () => {
  // Source scan — index.ts reaches for the "@/" alias. Order is the property:
  // restored after the pass, the first cycle still re-learns everything; saved
  // before the fill, the file never holds the readings this cycle took.
  const src = readFileSync(join(import.meta.dirname, "index.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const restore = src.indexOf("await restoreGtOnly();");
  const pass = src.indexOf("await priceGtOnly(");
  const fill = src.indexOf("fillFromLastGood(chain, map, addrs)");
  const save = src.indexOf("void saveGtOnly();");
  assert.ok(restore > 0 && pass > 0 && fill > 0 && save > 0, "the board cycle no longer restores or saves the GT-only memory");
  assert.ok(restore < pass, "the memory is restored after the pass that needed it");
  assert.ok(restore < src.indexOf("await Promise.allSettled(gtOnly.map(fetchOne))"), "…or after the first requests of the cycle");
  assert.ok(save > fill, "the file is written before this cycle's readings are in the memory");
  assert.ok(!/await saveGtOnly\(/.test(src), "a board render waits on the disk");
});
