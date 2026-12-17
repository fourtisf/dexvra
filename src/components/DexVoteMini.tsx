"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ACCOUNT_API } from "@/lib/account";
import { Coin } from "./Coin";

type Row = { tokenKey: string; chain: string; symbol: string; name: string; logoUrl?: string | null; periodVotes: number };

const SHOWN = 4;

/**
 * The home page's DexVote strip: this round's leaders, small, beside the
 * "Markets" title (operator, 2026-12-17: "taro di atas yang di samping market
 * aja kecil taronya"). Same `/leaderboard` rows DexVote's own page and the
 * channel pin read.
 *
 * Votes are REAL counts: the four chips are the board's own top four, in its
 * order, each with the number it has this round; a token nobody has voted for
 * yet reads 0, muted. A round with no votes at all shows one line inviting a
 * vote, and a DexVote that did not answer shows nothing.
 */
export function DexVoteMini() {
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`${ACCOUNT_API}/leaderboard?limit=${SHOWN}&_=${Date.now()}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (alive && Array.isArray(j?.rows)) setRows(j.rows as Row[]);
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (!rows) return null;
  const shown = rows.slice(0, SHOWN);
  const total = shown.reduce((n, r) => n + r.periodVotes, 0);

  return (
    <div className="dvc" aria-label="DexVote, this round">
      <Link href="/dexvote" className="dvc-lbl">
        <span className="dvc-dot" aria-hidden />
        DexVote
      </Link>
      {total === 0 ? (
        <span className="dvc-empty">No votes yet this round</span>
      ) : (
        <div className="dvc-list">
          {shown.map((r, i) => (
            <Link
              href="/dexvote"
              className={`dvc-chip ${i === 0 ? "dvc-lead" : ""} ${r.periodVotes === 0 ? "dvc-zero" : ""}`}
              key={r.tokenKey}
              title={`#${i + 1} ${r.symbol} — ${r.name}: ${r.periodVotes} ${r.periodVotes === 1 ? "vote" : "votes"} this round`}
            >
              <Coin token={{ emoji: "", gradient: ["#22D3EE", "#2563EB", "#12B9E0"], logoUrl: r.logoUrl ?? null, chain: r.chain, symbol: r.symbol }} size={22} fontSize={9} />
              <b>{r.symbol}</b>
              <span>{r.periodVotes.toLocaleString("en-US")}</span>
            </Link>
          ))}
        </div>
      )}
      <Link href="/dexvote" className="dvc-cta">
        Vote
        <svg viewBox="0 0 24 24" width={12} height={12} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12h13M13 6l6 6-6 6" />
        </svg>
      </Link>
    </div>
  );
}
