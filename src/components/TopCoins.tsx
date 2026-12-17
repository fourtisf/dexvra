"use client";

import { useMemo, useState } from "react";
import type { BoardToken, PeriodKey } from "@/lib/types";
import { fmtCap, fmtPrice } from "@/lib/format";
import { HOME_BOARD_ROWS, changeReading, figureReading, topCoins, type CoinSort } from "@/lib/home";
import { scoreTier } from "@/lib/score";
import { useApp } from "./AppState";
import { SkeletonRows } from "./TokenBoard";
import { Coin } from "./Coin";
import { TierTag } from "./TierTag";

const SORTS: { key: CoinSort; label: string; by: string }[] = [
  { key: "mcap", label: "Market Cap", by: "Every listed token, ranked by market cap" },
  { key: "vol", label: "Volume", by: "Every listed token, ranked by traded volume" },
  { key: "score", label: "DXS Score", by: "Every listed token, ranked by Dexvra Score: on-chain signal, not what a project paid" },
];

/**
 * The market ranking, under the trending board.
 *
 * Where Trending answers "what is being pushed right now", this answers "what
 * is actually big here" — so it is deliberately the calm surface: no flicker,
 * no medals, one row height, the numbers in the mono voice.
 *
 * DXS Score is a third ranking and it is the one a competitor cannot copy: it
 * ranks by on-chain signal rather than by what a project paid, which is the
 * whole argument for the score existing.
 *
 * It opens on ten rows and grows in place. There is no "view all" link because
 * there is no page that answers THIS question — sending someone to /trending
 * for a market-cap ranking would be a link that quietly changes the subject.
 *
 * LAYOUT (2026-12-17, "ini untuk apa? dan buatkan ui ux premium"): one panel
 * like the trending board. Its head says what the ranking IS, in a sentence
 * that follows the chosen sort; the sorted column is lit; volume has its own
 * column (it is one of the three sorts and was not on screen); the score is a
 * meter beside its number. Still no medals and no flicker.
 */
export function TopCoinsBoard({
  tokens,
  period = "24h",
  loading = false,
}: {
  tokens: BoardToken[];
  period?: PeriodKey;
  /** "Nothing listed on this chain yet" is a claim about the market, and it
   *  must never render before the market has been read once. */
  loading?: boolean;
}) {
  const { openDetail } = useApp();
  const [sort, setSort] = useState<CoinSort>("mcap");
  const [all, setAll] = useState(false);

  const { rows, unpriced } = useMemo(
    () => topCoins(tokens, sort, period, all ? 0 : HOME_BOARD_ROWS),
    [tokens, sort, period, all],
  );
  const pool = sort === "mcap" ? tokens.length - unpriced : tokens.length;
  const hidden = Math.max(0, pool - rows.length);

  return (
    <div className="topcoins tc-panel mk-panel">
      <div className="tc-top">
        <div className="tc-ttl">
          <h2>Top Coins</h2>
          <p>{SORTS.find((x) => x.key === sort)!.by}</p>
        </div>
        <div className="ttabs tc-sorts">
          {SORTS.map((s) => (
            <button
              key={s.key}
              className={`ttab ${s.key === sort ? "active" : ""}`}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tc-board">
        <div className="tc-row tc-head">
          <div>#</div>
          <div>Coin</div>
          <div className="c-num">Price</div>
          <div className="c-num tc-h1">1h</div>
          <div className="c-num">{period}</div>
          <div className={`c-num tc-vol ${sort === "vol" ? "tc-on" : ""}`}>Volume</div>
          <div className={`c-num tc-cap ${sort === "mcap" ? "tc-on" : ""}`}>Market Cap</div>
          <div className={`c-num tc-dxs ${sort === "score" ? "tc-on" : ""}`}>DXS</div>
        </div>

        {loading ? (
          <SkeletonRows n={6} />
        ) : tokens.length === 0 ? (
          <div className="empty">Nothing listed on this chain yet.</div>
        ) : rows.length === 0 ? (
          <div className="empty">No token here has a readable market cap right now.</div>
        ) : (
          rows.map((t, i) => {
            const h1 = changeReading(t, "1h");
            const hp = changeReading(t, period);
            const st = scoreTier(t.score);
            const pct = Math.max(0, Math.min(100, t.score));
            return (
              <div className="tc-row" key={t.key} onClick={() => openDetail(t)}>
                <div className="tc-rank">{i + 1}</div>
                <div className="tc-tok">
                  <Coin token={t} size={34} fontSize={14} />
                  <div className="tc-id">
                    {/* ticker on its own line, the tag beside the name — see TokenBoard */}
                    <div className="tc-sym">
                      <span className="tc-sym-txt">{t.symbol}</span>
                    </div>
                    <div className="tc-nm">
                      <span className="tc-nm-txt">{t.name}</span>
                      <TierTag tier={t.tier} showRank={false} />
                    </div>
                  </div>
                </div>
                <div className="c-num tc-px">{fmtPrice(figureReading(t, t.priceUsd))}</div>
                <div className={`c-num tc-chg tc-h1 ${h1 == null ? "none" : h1 >= 0 ? "up" : "dn"}`}>
                  {h1 == null ? "—" : `${h1 >= 0 ? "+" : ""}${h1.toFixed(2)}%`}
                </div>
                <div className={`c-num tc-chg ${hp == null ? "none" : hp >= 0 ? "up" : "dn"}`}>
                  {hp == null ? "—" : `${hp >= 0 ? "+" : ""}${hp.toFixed(2)}%`}
                </div>
                <div className={`c-num tc-vol tc-mono ${sort === "vol" ? "tc-on" : ""}`}>
                  {fmtCap(figureReading(t, t.vol[period]))}
                </div>
                <div className={`c-num tc-cap tc-mono ${sort === "mcap" ? "tc-on" : ""}`}>
                  {fmtCap(figureReading(t, t.mcap))}
                </div>
                <div className="c-num tc-dxs">
                  <span className="tc-score" title={`Dexvra Score — ${st.label}`}>
                    <i aria-hidden>
                      <u style={{ width: `${pct}%`, background: st.color }} />
                    </i>
                    <b style={{ color: st.color }}>{t.score}</b>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* A cap is never silent, and neither is an exclusion: a token we could
          not price is REPORTED rather than quietly missing from a ranking it
          belongs in. */}
      {!loading && (hidden > 0 || unpriced > 0 || all) && (
        <div className="tc-foot">
          <span>
            Showing {rows.length} of {pool}
            {unpriced > 0 && (
              <>
                {" "}
                · <b>{unpriced}</b> hidden — no readable market cap
              </>
            )}
          </span>
          {(hidden > 0 || all) && (
            <button className="tc-more" onClick={() => setAll((v) => !v)}>
              {all ? "Show less" : `Show all ${pool}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
