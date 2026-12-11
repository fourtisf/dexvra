"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/AppState";
import { CandleChart } from "@/components/CandleChart";
import { Coin } from "@/components/Coin";
import { ChainLogo } from "@/components/ChainLogo";
import { Socials } from "@/components/Socials";
import { TokenTrades } from "@/components/TokenTrades";
import { UnlistedToken } from "@/components/UnlistedToken";
import { TierTag, TrendingBadge } from "@/components/TierTag";
import { CHAINS } from "@/config/chains";
import { fmtAge } from "@/lib/format";
import { scoreTier } from "@/lib/score";
import { holdersCell, holdersTitle } from "@/lib/holderCell";
import { marketCells, withMarket, type MarketReading } from "@/lib/tokenView";
import type { BoardToken } from "@/lib/types";

export default function TokenPage() {
  const params = useParams<{ chain: string; address: string }>();
  const chain = params.chain;
  const address = decodeURIComponent(params.address ?? "");
  const router = useRouter();
  const { data, watchlist, toggleWatch, toast } = useApp();

  const row = useMemo(
    () =>
      (data?.tokens ?? []).find(
        (x) => x.chain === chain && x.address.toLowerCase() === address.toLowerCase(),
      ),
    [data, chain, address],
  );

  // ⚠️ A ROW THE BOARD COULD NOT PRICE ASKS FOR ITSELF. The board prices every
  // listing from a background budget; this page has a visitor waiting on it.
  // $FID read "PRICE $0 · MCAP $0 · LIQUIDITY $0" here while the chart one
  // panel over drew its live candles — so the page asks /api/market, which
  // answers out of the pool lookup that chart already makes (no extra upstream
  // request), and lays the reading over the row. A live row is left alone.
  const own = useOwnMarket(row);
  const t = useMemo(() => (row ? withMarket(row, own) : undefined), [row, own]);

  // ⚠️ HOLDERS ARE ASKED FOR, NEVER ASSUMED. The row's `holders` is a stored
  // default nobody measured — "HOLDERS 0" on $SFX, 1,570 on DexScreener — so a
  // real count comes from /api/holders (the chain's explorer, else GT's token
  // info), and until one arrives the cell says "—", never a number.
  const holders = useHolderCount(chain, address);

  if (!data) {
    return (
      <section className="view">
        <div className="board-loading"><span className="dot-live" /> Loading token…</div>
      </section>
    );
  }
  // NOT a dead end. Every buy-bot alert links here, the buy bot is free and
  // runs on any contract, so most arrivals on this page are for a token nobody
  // has listed — see UnlistedToken.
  if (!t) return <UnlistedToken chain={chain} address={address} />;

  const c = CHAINS[t.chain];
  const network = c?.geckoNetwork ?? null;
  // Every market cell through the board's own reading rules: a figure nobody
  // measured is a dash, never "$0" and never "+0.0%" (lib/tokenView.ts).
  const cells = marketCells(t);
  const col = cells.up == null ? "var(--muted)" : cells.up ? "#3DDC97" : "#F76A85";
  const watching = watchlist.has(t.key);
  const st = scoreTier(t.score);
  const copyCa = () => {
    navigator.clipboard?.writeText(t.address).catch(() => {});
    toast("Contract address copied 📋");
  };

  const stats: [string, string, string?, string?][] = [
    ["Price", cells.price],
    ["24h", cells.change, cells.up == null ? undefined : cells.up ? "up" : "dn"],
    ["MCAP", cells.mcap],
    ["Liquidity", cells.liq],
    ["Vol · 24h", cells.vol],
    // The REASON rides the cell as a tooltip: "—" alone cannot say whether the
    // explorer is down or the token is not indexed, and every round of this
    // report began with nobody able to tell.
    ["Holders", holdersCell(holders, t.holders), undefined, holdersTitle(holders, t.holders)],
    ["Tax", t.taxPct != null ? `${t.taxPct}%` : "—"],
    ["Txns · 24h", cells.txns],
  ];

  return (
    <section className="view token-page">
      <button className="back-link" onClick={() => router.back()}>← Back</button>

      <div className="tp-head">
        <Coin token={t} size={56} fontSize={26} />
        <div className="tp-id">
          <div className="tp-sym">
            {t.symbol}
            <TierTag tier={t.tier} />
            {t.trendingRank != null && <TrendingBadge />}
          </div>
          <div className="tp-nm">
            {t.name} · <ChainLogo chain={t.chain} size={14} style={{ verticalAlign: "-2px" }} />{" "}
            <span style={{ color: c?.color }}>{c?.label ?? t.chain}</span> · listed {fmtAge(t.listedMinutesAgo)} ago
          </div>
        </div>
        <div className="tp-price">
          <div className="tp-px">{cells.price}</div>
          <div className="tp-chg" style={{ color: col }}>{cells.change}</div>
        </div>
        <div className="tp-actions">
          <button
            className={`btn-ghost2 ${watching ? "on" : ""}`}
            style={{ color: watching ? "var(--acc)" : undefined }}
            onClick={() => toggleWatch(t.key, t.symbol)}
          >
            {watching ? "★ Watching" : "☆ Watch"}
          </button>
          <a className="btn-primary" href={c?.buyUrl(t.address)} target="_blank" rel="noopener noreferrer">
            Buy {t.symbol} →
          </a>
        </div>
      </div>

      <div className="tp-subrow">
        <div className="ca-box">
          <code>{t.address}</code>
          <button className="copy-btn" onClick={copyCa}>COPY</button>
        </div>
        <Socials t={t} />
      </div>

      {t.overview && (
        <div className="panel tp-about">
          <div className="tp-about-k">About {t.symbol}</div>
          <p className="tp-about-p">{t.overview}</p>
        </div>
      )}

      <div className="tp-grid">
        <div className="tp-chart-wrap">
          {/* Real candles, ours. What used to be here was a GeckoTerminal
              iframe when a pool address happened to be known and a curve
              generated from the ticker's hash when it was not — see
              components/CandleChart.tsx for why neither could stay. */}
          <CandleChart
            chain={t.chain}
            address={t.address}
            symbol={t.symbol}
            poolHint={t.poolAddress}
            gtUrl={network ? `https://www.geckoterminal.com/${network}/tokens/${t.address}` : null}
          />
        </div>

        <aside className="tp-side">
          <div
            className="dscore-banner"
            style={{ borderColor: st.color }}
            title="Dexvra Score (0–100) — a transparent on-chain blend: momentum 30% · liquidity depth 25% · tax/safety 15% · buy pressure 15% · holder base 15%. Deterministic, not AI, not paid votes."
          >
            <div className="dsb-num" style={{ color: st.color }}>{t.score}</div>
            <div className="dsb-meta">
              <div className="dsb-title">Dexvra Score · <span style={{ color: st.color }}>{st.label}</span></div>
              <div className="dsb-sub">Signal-based. Not votes.</div>
            </div>
          </div>
          <div className="tp-stats">
            {stats.map(([k, v, cls, title]) => (
              <div className="ds" key={k} title={title}>
                <div className="k">{k}</div>
                <div className={`v ${cls === "up" ? "tp-up" : cls === "dn" ? "tp-dn" : ""}`}>{v}</div>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <TokenTrades t={t} />
    </section>
  );
}

/**
 * This token's own market reading, asked for ONLY while the board has none.
 *
 * Re-asked on a slow clock while the row stays unpriced — the route serves a
 * reading for a minute and refreshes behind it — and dropped the moment the
 * board prices the row, because then the board is the answer.
 */
const OWN_MARKET_POLL_MS = 45_000;
function useOwnMarket(row: BoardToken | undefined): MarketReading | null {
  const [m, setM] = useState<MarketReading | null>(null);
  const need = !!row && row.source !== "live";
  const chain = row?.chain;
  const address = row?.address;
  useEffect(() => {
    if (!need || !chain || !address) {
      setM(null);
      return;
    }
    const ac = new AbortController();
    const ask = () =>
      fetch(`/api/market?${new URLSearchParams({ chain, address })}`, { signal: ac.signal })
        .then((r) => r.json())
        .then((j: { market: MarketReading | null }) => {
          // A miss never blanks a reading already on screen: "we could not ask
          // this time" is not "the market went away".
          if (j.market) setM(j.market);
        })
        .catch(() => {});
    void ask();
    const timer = setInterval(() => void ask(), OWN_MARKET_POLL_MS);
    return () => {
      ac.abort();
      clearInterval(timer);
    };
  }, [need, chain, address]);
  return need ? m : null;
}

interface HolderFeed {
  count: number | null;
  source: "blockscout" | "dexscreener" | "geckoterminal" | null;
  via?: string | null;
  why: string | null;
}

/** One request per token page, never polled: a holder count moves over hours
 *  and the route caches it for fifteen minutes anyway. A MISS is asked once
 *  more, after the route's own miss memo has lapsed — a reader who opened the
 *  page during a one-minute explorer blip must not keep "—" for the whole
 *  visit, and asking any sooner would only read the memo back. */
const HOLDERS_RETRY_MS = 100_000;
function useHolderCount(chain: string, address: string): HolderFeed | null {
  const [feed, setFeed] = useState<HolderFeed | null>(null);
  useEffect(() => {
    if (!chain || !address) return;
    const ac = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    setFeed(null);
    const ask = (again: boolean) =>
      fetch(`/api/holders?${new URLSearchParams({ chain, address })}`, { signal: ac.signal })
        .then((r) => r.json())
        .then((j: HolderFeed) => {
          setFeed(j);
          if (j.count == null && again) retry = setTimeout(() => void ask(false), HOLDERS_RETRY_MS);
        })
        .catch(() => {});
    void ask(true);
    return () => {
      ac.abort();
      if (retry) clearTimeout(retry);
    };
  }, [chain, address]);
  return feed;
}
