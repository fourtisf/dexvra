"use client";

import { changeReading, figureReading, SPOTLIGHT_SIZE, spotlightTier } from "@/lib/home";
import { fmtCap, fmtPrice } from "@/lib/format";
import { chainOf } from "@/config/chains";
import type { BoardToken } from "@/lib/types";
import { Coin } from "./Coin";
import { TierTag } from "./TierTag";
import { useApp } from "./AppState";

/**
 * The Trending Spotlight — ten cards over the terminal table
 * ("harus ada trending listing yang spotlight, masa cuma 3 — minimal 9 atau 10").
 *
 * WHAT fills it is decided in lib/home.ts `spotlight()`: the day's top
 * gainers, by `movers`' own ranking (the booked Trending slots are the board
 * under it). This component only draws it.
 *
 * Each card names its PACKAGE (Diamond, Gold, Platinum… Xpress) where it used
 * to say "Featured" — `spotlightTier` decides when, and the chip is the board's
 * own TierTag, so a package looks the same here as on its row.
 *
 * LAYOUT (2026-12-17, the dashboard the operator approved): ONE panel beside the
 * board. The first entry is drawn large (figures, the buy-pressure bar, Trade /
 * View); every other entry is a compact row under it, so all of them are on
 * screen at once and no booked slot waits behind a carousel.
 *
 * Deliberately NO sparkline. A token's `trend` points are synthesised from its
 * ticker and its 24h change (lib/visual `syntheticTrend`); at 34px on a mover
 * row that is decoration, at card size it is a price history nobody measured —
 * the reason the token page's fabricated area chart was deleted. The bar at the
 * foot is a real reading: the share of the day's trades that were buys.
 */
export function Spotlight({ tokens, loading = false }: { tokens: BoardToken[]; loading?: boolean }) {
  const { openDetail } = useApp();
  if (!loading && tokens.length === 0) return null;
  const [lead, ...rest] = tokens;

  return (
    <div className="spot mk-panel" aria-busy={loading || undefined}>
      <div className="spot-head">
        <h2 className="mk-lbl">Top Gainers · 24h</h2>
        {lead && spotlightTier(lead) && <TierTag tier={spotlightTier(lead)!} showRank={false} />}
      </div>

      {loading || !lead ? (
        <div className="spot-sk" aria-hidden>
          <span className="sk sk-coin" />
          <span className="sk sk-line" style={{ width: "46%" }} />
          <span className="sk sk-line thin" style={{ width: "70%" }} />
          {Array.from({ length: Math.min(5, SPOTLIGHT_SIZE - 1) }, (_, i) => (
            <span className="sk sk-line thin" key={i} style={{ width: "100%" }} />
          ))}
        </div>
      ) : (
        <>
          <SpotLead t={lead} onOpen={() => openDetail(lead)} />
          {rest.length > 0 && (
            <div className="spot-list">
              {rest.map((t, i) => (
                <SpotRow key={t.key} t={t} i={i + 1} onOpen={() => openDetail(t)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** What a spotlight entry may print: readings only, a dash for what nobody measured. */
function readings(t: BoardToken) {
  const { buys, sells } = t.txns["24h"];
  const tx = figureReading(t, buys + sells);
  return {
    price: figureReading(t, t.priceUsd),
    mcap: figureReading(t, t.mcap),
    vol: figureReading(t, t.vol["24h"]),
    liq: figureReading(t, t.liq),
    chg: changeReading(t, "24h"),
    // The pressure bar is only drawn over trades somebody measured; with none,
    // an even 50/50 bar would be a reading of a market that did not trade.
    buyShare: tx != null && tx > 0 ? (buys / tx) * 100 : null,
  };
}

function Chg({ v }: { v: number | null }) {
  if (v == null) return <span className="spot-chg none" title="No 24h reading yet">—</span>;
  return (
    <span className={`spot-chg ${v >= 0 ? "up" : "dn"}`}>
      {v >= 0 ? "▲" : "▼"} {Math.abs(v).toFixed(1)}%
    </span>
  );
}

/** The first spotlight entry, drawn large. */
function SpotLead({ t, onOpen }: { t: BoardToken; onOpen: () => void }) {
  const r = readings(t);
  const c = chainOf(t.chain);
  return (
    <div className="spot-lead">
      <button type="button" className="spot-id" onClick={onOpen}>
        <Coin token={t} size={48} fontSize={18} />
        <span className="spot-idt">
          <span className="spot-sym">{t.name}</span>
          <span className="spot-nm">
            {t.symbol} · {c?.label ?? t.chain}
          </span>
        </span>
        <span className="spot-px">
          <b>{fmtPrice(r.price)}</b>
          <Chg v={r.chg} />
        </span>
      </button>
      <div
        className="spot-bs"
        title={r.buyShare == null ? "No trades measured in 24h" : `${Math.round(r.buyShare)}% of 24h trades were buys`}
      >
        {r.buyShare != null && <i style={{ width: `${r.buyShare}%` }} />}
      </div>
      <div className="spot-stats">
        <span>
          <small>Market cap</small>
          <b>{fmtCap(r.mcap)}</b>
        </span>
        <span>
          <small>Volume 24h</small>
          <b>{fmtCap(r.vol)}</b>
        </span>
        <span>
          <small>Liquidity</small>
          <b>{fmtCap(r.liq)}</b>
        </span>
      </div>
      <div className="spot-acts">
        {c && (
          <a className="btn-primary" href={c.buyUrl(t.address)} target="_blank" rel="noopener noreferrer">
            Trade {t.symbol}
          </a>
        )}
        <button type="button" className="btn-ghost2" onClick={onOpen}>
          View token
        </button>
      </div>
    </div>
  );
}

/** Every other spotlight entry: one compact row each, all of them on screen. */
function SpotRow({ t, i, onOpen }: { t: BoardToken; i: number; onOpen: () => void }) {
  const r = readings(t);
  const pkg = spotlightTier(t);
  return (
    <button type="button" className={`spot-row ${i < 3 ? `spot-top${i + 1}` : ""}`} onClick={onOpen}>
      <span className="spot-rank">{i + 1}</span>
      <Coin token={t} size={30} fontSize={12} />
      <span className="spot-idt">
        <span className="spot-sym">{t.symbol}</span>
        {pkg && <TierTag tier={pkg} showRank={false} />}
      </span>
      <span className="spot-px">
        <b>{fmtPrice(r.price)}</b>
        <Chg v={r.chg} />
      </span>
    </button>
  );
}
