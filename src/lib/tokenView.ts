/**
 * What the TOKEN PAGE prints for a token's market. PURE, so the rules are
 * tested by being called (the `holderCell.ts` contract, for the other cells).
 *
 * ⚠️ THE PAGE PRINTED `PRICE $0 · MCAP $0 · LIQUIDITY $0 · +0.0%` FOR $FID —
 * four claims nobody measured, on the page a buyer opens to decide. The board
 * has refused that since the Robinhood `$0 · $0 · $0` rows (`figureReading`,
 * `changeReading`); this page formatted the raw fields and never went through
 * either. A row no provider has priced carries the store's captured-at-listing
 * zeros, and a zero that was never measured is a dash.
 *
 * And the page may hold a BETTER reading than the board does: its own pool
 * lookup (`/api/market`) answers in the interactive lane while the board waits
 * on a background budget. `withMarket` lays that reading over the row.
 *
 * Relative imports with extensions — node:test resolves this file.
 */
import { capturedFigure, changeReading, figureReading } from "./home.ts";
import { dexvraScore } from "./score.ts";
import { fmtCap, fmtNum, fmtPrice } from "./format.ts";
import type { BoardToken, PeriodKey, TxSplit } from "./types.ts";

/** The slice of a provider reading the page lays over a row (`LiveMarket`). */
export interface MarketReading {
  priceUsd: number;
  mcap: number | null;
  liq: number | null;
  chg: Record<PeriodKey, number>;
  vol: Record<PeriodKey, number>;
  txns: Record<PeriodKey, TxSplit>;
  ageMinutes: number | null;
  poolAddress: string | null;
}

/**
 * The row with the page's own reading laid over it.
 *
 * ⚠️ ONLY OVER A ROW THE BOARD COULD NOT PRICE. A live row is the board's
 * answer — GeckoTerminal or DexScreener, merged, with its own rules about which
 * pool may speak — and overwriting it with a second reading taken a different
 * way is two prices for one token on one site. This fills a hole; it never
 * offers a second opinion.
 */
export function withMarket(t: BoardToken, m: MarketReading | null | undefined): BoardToken {
  if (!m || t.source === "live" || !(m.priceUsd > 0)) return t;
  return {
    ...t,
    priceUsd: m.priceUsd,
    // A captured figure above zero is one somebody took (the listing post's
    // own reading); a captured 0 is the store's default and stays unknown.
    mcap: m.mcap ?? capturedFigure(t.mcap),
    liq: m.liq ?? capturedFigure(t.liq),
    chg: m.chg,
    vol: m.vol,
    txns: m.txns,
    // The same blend the board computes — or the page would print a score
    // built from the captured zeros beside figures that are no longer zero.
    score: dexvraScore({ chg: m.chg, liq: m.liq, taxPct: t.taxPct, txns: m.txns, holders: t.holders }),
    source: "live",
    ageMinutes: m.ageMinutes ?? t.ageMinutes,
    poolAddress: m.poolAddress ?? t.poolAddress,
  };
}

export interface MarketCells {
  price: string;
  /** "+3.5%" — or "—" when there is no reading to print. */
  change: string;
  /** Which way the change points; null when there is none to colour. */
  up: boolean | null;
  mcap: string;
  liq: string;
  vol: string;
  txns: string;
}

/** Every market cell on the page, through the board's own two reading rules —
 *  one owner per rule, so the page and the board cannot disagree about what an
 *  unmeasured figure looks like. */
export function marketCells(t: BoardToken): MarketCells {
  const chg = changeReading(t, "24h");
  const { buys, sells } = t.txns["24h"];
  const tx = figureReading(t, buys + sells);
  return {
    price: fmtPrice(figureReading(t, t.priceUsd)),
    change: chg == null ? "—" : `${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%`,
    up: chg == null ? null : chg >= 0,
    mcap: fmtCap(figureReading(t, t.mcap)),
    liq: fmtCap(figureReading(t, t.liq)),
    vol: fmtCap(figureReading(t, t.vol["24h"])),
    txns: tx == null ? "—" : fmtNum(tx),
  };
}
