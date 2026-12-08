// What the token page prints. The bug this pins: $FID's page read
// `PRICE $0 · 24H +0.0% · MCAP $0 · LIQUIDITY $0 · VOL $0 · TXNS 0` — six
// claims nobody measured, beside a chart drawing the token's live candles.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketCells, withMarket, type MarketReading } from "./tokenView.ts";
import type { BoardToken } from "./types.ts";

const flat = { "5m": 0, "1h": 0, "6h": 0, "24h": 0 };
const noTx = { buys: 0, sells: 0 };
const row = (over: Partial<BoardToken> = {}): BoardToken => ({
  key: "bsc:0xfid", chain: "bsc", address: "0xFid", symbol: "$FID", name: "FIDURIS",
  logoUrl: null, emoji: "F", gradient: ["#000", "#111", "#222"],
  priceUsd: 0, mcap: 0, liq: 0,
  chg: { ...flat }, vol: { ...flat },
  txns: { "5m": noTx, "1h": noTx, "6h": noTx, "24h": noTx },
  holders: 17, taxPct: 0, ageMinutes: null, trend: [], verified: false,
  source: "seed", tier: "XPRESS", trendingRank: null, listedMinutesAgo: 600,
  score: 29, poolAddress: null,
  links: { website: null, twitter: null, telegram: null }, overview: null,
  ...over,
} as BoardToken);

// GeckoTerminal's own answer for the token, as /api/market hands it over.
const reading: MarketReading = {
  priceUsd: 0.0003815985085,
  mcap: 3815.985085,
  liq: 1128.6781,
  chg: { "5m": 0, "1h": 0, "6h": 0, "24h": 3.5 },
  vol: { "5m": 0, "1h": 0, "6h": 0, "24h": 39.8085460059 },
  txns: { "5m": noTx, "1h": noTx, "6h": noTx, "24h": { buys: 6, sells: 0 } },
  ageMinutes: 160_000,
  poolAddress: "0x8bfd",
};

test("⚠️ a row nobody priced prints DASHES — never $0, never +0.0%", () => {
  const c = marketCells(row());
  assert.deepEqual(c, { price: "—", change: "—", up: null, mcap: "—", liq: "—", vol: "—", txns: "—" });
});

test("a LIVE zero is a reading and keeps its zero", () => {
  // A measured quiet day is a fact; refusing to print it would hide one.
  const c = marketCells(row({ source: "live", priceUsd: 0.5, mcap: 1000, liq: 0, chg: { ...flat } }));
  assert.equal(c.liq, "$0");
  assert.equal(c.vol, "$0");
  assert.equal(c.txns, "0");
  assert.equal(c.change, "+0.0%");
  assert.equal(c.up, true);
});

test("the page's own reading fills an UNPRICED row — the figures GMGN shows", () => {
  const t = withMarket(row(), reading);
  assert.equal(t.source, "live");
  const c = marketCells(t);
  assert.equal(c.price, "$0.000382", "the same figure the chart tag beside it prints");
  assert.equal(c.mcap, "$3.8K");
  assert.equal(c.liq, "$1.1K");
  assert.equal(c.vol, "$40");
  assert.equal(c.change, "+3.5%");
  assert.equal(c.txns, "6");
  assert.equal(t.poolAddress, "0x8bfd", "…and the chart gets the pool for free");
});

test("⚠️ a row the BOARD priced is left alone — a hole is filled, never a second opinion offered", () => {
  const live = row({ source: "live", priceUsd: 2, mcap: 9, liq: 9 });
  assert.equal(withMarket(live, reading), live, "two prices for one token on one site");
});

test("no reading, or one with no price, changes nothing", () => {
  const r = row();
  assert.equal(withMarket(r, null), r);
  assert.equal(withMarket(r, { ...reading, priceUsd: 0 }), r, "a reading without a price was laid over the row as live");
});

test("a figure the reading lacks falls back to a CAPTURED one above zero, never to the default 0", () => {
  // The listing post's own reading is stored on the row; the store's default
  // 0 is "nobody measured" and must not become a live "$0".
  const a = withMarket(row({ mcap: 5000, liq: 0 }), { ...reading, mcap: null, liq: null });
  assert.equal(a.mcap, 5000);
  assert.equal(a.liq, null);
  assert.equal(marketCells(a).liq, "—", "a captured 0 was published as a live $0 — the rug reading");
});

test("the score is rebuilt from the reading, not left on the captured zeros", () => {
  const t = withMarket(row({ score: 29 }), { ...reading, liq: 5_000_000, chg: { ...reading.chg, "24h": 40 } });
  assert.notEqual(t.score, 29);
});

test("a falling token is coloured as one, and an unreadable change is not coloured at all", () => {
  assert.equal(marketCells(row({ source: "live", priceUsd: 1, chg: { ...flat, "24h": -12.34 } })).change, "-12.3%");
  assert.equal(marketCells(row({ source: "live", priceUsd: 1, chg: { ...flat, "24h": -12.34 } })).up, false);
  // Above the sane bound the change is unreadable — a dash, never a record.
  const absurd = marketCells(row({ source: "live", priceUsd: 1, chg: { ...flat, "24h": 5_191_162 } }));
  assert.equal(absurd.change, "—");
  assert.equal(absurd.up, null);
});

const code = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

test("⚠️ the token page formats NO raw market field — every cell comes from marketCells", () => {
  // The board has gone through figureReading for months; this page printed
  // `fmtPrice(t.priceUsd)` and `t.chg["24h"].toFixed(1)` straight off the row.
  const page = code("../app/(site)/token/[chain]/[address]/page.tsx");
  assert.match(page, /const cells = marketCells\(t\);/);
  assert.ok(!/fmt(?:Price|Cap|Num)\(/.test(page), "the page formats a market figure itself again");
  assert.ok(!/\.chg\[/.test(page), "the page reads the raw change again");
  for (const cell of ["cells.price", "cells.change", "cells.mcap", "cells.liq", "cells.vol", "cells.txns"])
    assert.ok(page.includes(cell), `${cell} is no longer rendered`);
});

test("the page asks for its own reading ONLY while the board has none, and lays it over the row", () => {
  const page = code("../app/(site)/token/[chain]/[address]/page.tsx");
  assert.match(page, /const need = !!row && row\.source !== "live";/, "a live row still polls /api/market");
  assert.match(page, /withMarket\(row, own\)/);
  assert.match(page, /\/api\/market\?/);
  assert.match(page, /if \(j\.market\) setM\(j\.market\);/, "a miss blanks a reading already on screen");
  assert.match(page, /clearInterval\(timer\)/, "the poll outlives the page");
});
