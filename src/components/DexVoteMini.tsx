"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ACCOUNT_API } from "@/lib/account";
import { Coin } from "./Coin";

type Row = { tokenKey: string; chain: string; symbol: string; name: string; logoUrl?: string | null; periodVotes: number };

const SHOWN = 6;

/**
 * The home page's DexVote card: this round's leaders, from the same
 * `/leaderboard` rows DexVote's own page and the channel pin read.
 *
 * Votes are REAL counts: the six rows are the board's own top six, in its
 * order, each with the number it has this round. A token nobody has voted for
 * yet reads 0 with an empty bar (operator, 2026-12-17: "tampilkan 6"; it used
 * to hide those, which left three rows on a quiet round). A round with no
 * votes at all still shows the invitation, and a DexVote that did not answer
 * shows nothing.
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
  const top = Math.max(0, ...shown.map((r) => r.periodVotes));
  const total = shown.reduce((n, r) => n + r.periodVotes, 0);

  return (
    <div className="mk-panel dvm">
      <div className="dvm-head">
        <div>
          <h2>DexVote</h2>
          <p>This round&apos;s community votes</p>
        </div>
        <Link href="/dexvote" className="dvm-cta">
          Vote now
        </Link>
      </div>
      {total === 0 ? (
        <p className="dvm-empty">No votes yet this round. Be the first to vote your token up.</p>
      ) : (
        <div className="dvm-list">
          {shown.map((r, i) => (
            <Link
              href="/dexvote"
              className={`dvm-row ${i === 0 ? "dvm-lead" : ""} ${r.periodVotes === 0 ? "dvm-zero" : ""}`}
              key={r.tokenKey}
              title={`${r.symbol} — ${r.name}`}
            >
              <span className="dvm-rank">{i + 1}</span>
              <Coin token={{ emoji: "", gradient: ["#22D3EE", "#2563EB", "#12B9E0"], logoUrl: r.logoUrl ?? null, chain: r.chain, symbol: r.symbol }} size={36} fontSize={13} />
              <span className="dvm-id">
                <b>{r.symbol}</b>
                <small>{r.name}</small>
              </span>
              <span className="dvm-n">
                <b>{r.periodVotes.toLocaleString("en-US")}</b>
                <small>{r.periodVotes === 1 ? "vote" : "votes"}</small>
              </span>
              <span className="dvm-bar">
                {r.periodVotes > 0 && <i style={{ width: `${Math.max(4, (r.periodVotes / top) * 100)}%` }} />}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
