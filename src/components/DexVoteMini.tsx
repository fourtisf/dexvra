"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ACCOUNT_API } from "@/lib/account";
import { Coin } from "./Coin";

type Row = { tokenKey: string; chain: string; symbol: string; name: string; logoUrl?: string | null; periodVotes: number };

const SHOWN = 4;

/**
 * The home page's DexVote card: this round's leaders, from the same
 * `/leaderboard` rows DexVote's own page and the channel pin read.
 *
 * Votes are REAL counts or the card is not drawn: a round nobody has voted in
 * yet shows an invitation, never a board of zeros dressed as a ranking, and a
 * DexVote that did not answer shows nothing at all.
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
  const voted = rows.filter((r) => r.periodVotes > 0).slice(0, SHOWN);
  const top = voted[0]?.periodVotes ?? 0;

  return (
    <div className="mk-panel dvm">
      <div className="dvm-head">
        <h2>DexVote · this round</h2>
        <Link href="/dexvote">Vote →</Link>
      </div>
      {voted.length === 0 ? (
        <p className="dvm-empty">No votes yet this round. Be the first to vote your token up.</p>
      ) : (
        voted.map((r, i) => (
          <Link href="/dexvote" className="dvm-row" key={r.tokenKey}>
            <span className="dvm-rank">{i + 1}</span>
            <Coin token={{ emoji: "", gradient: ["#22D3EE", "#2563EB", "#12B9E0"], logoUrl: r.logoUrl ?? null, chain: r.chain, symbol: r.symbol }} size={30} fontSize={12} />
            <b>{r.symbol}</b>
            <span className="dvm-bar">
              <i style={{ width: `${Math.max(6, (r.periodVotes / top) * 100)}%` }} />
            </span>
            <span className="dvm-n">{r.periodVotes.toLocaleString("en-US")}</span>
          </Link>
        ))
      )}
    </div>
  );
}
