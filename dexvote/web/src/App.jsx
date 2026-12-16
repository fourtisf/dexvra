import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, tg, inTelegram, getSession, setSession } from "./api.js";

const REFRESH_MS = 10000;
const fmt = (n) => (Number(n) || 0).toLocaleString("en-US");
const pad = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

const TABS = [
  { id: "round", label: "DexRank" },
  { id: "trending", label: "DexTrending" },
  { id: "rounds", label: "Winners" },
];

/** The site's own path: "/dexvote" under dexvra.io (no trailing slash: dexvra.io
 *  redirects "/dexvote/" to it), "/" at a bare origin. */
function siteRoot() {
  return import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";
}

/** The token's page on dexvra.io (any token, listed or not). */
function tokenPage(r) {
  if (!r || !r.chain || !r.address) return "";
  return `https://dexvra.io/token/${encodeURIComponent(String(r.chain).toLowerCase())}/${encodeURIComponent(r.address)}`;
}

function initialView() {
  const q = new URLSearchParams(window.location.search).get("view");
  const sp = tg?.initDataUnsafe?.start_param;
  const v = q || sp || "";
  if (v === "trending") return "trending";
  if (v === "rounds") return v;
  return "round";
}

/* ── Telegram Login Widget (browser only). Redirect flow: no eval, CSP-safe. ── */
function LoginButton({ botUsername }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!botUsername || !ref.current) return;
    ref.current.innerHTML = "";
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-widget.js?22";
    s.async = true;
    s.setAttribute("data-telegram-login", botUsername);
    s.setAttribute("data-size", "large");
    s.setAttribute("data-radius", "12");
    s.setAttribute("data-request-access", "write");
    s.setAttribute("data-auth-url", `${window.location.origin}${siteRoot()}?view=${initialView()}`);
    ref.current.appendChild(s);
  }, [botUsername]);
  return <div ref={ref} className="dv-login-widget" />;
}

function Countdown({ secondsLeft, onEnd }) {
  const base = useRef({ snap: secondsLeft, at: Date.now() });
  const fired = useRef(false);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    base.current = { snap: secondsLeft, at: Date.now() };
    if (secondsLeft > 0) fired.current = false;
  }, [secondsLeft]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = typeof secondsLeft === "number" ? Math.max(0, base.current.snap - Math.floor((now - base.current.at) / 1000)) : null;
  useEffect(() => {
    // Round over: refetch shortly after, once the server has rolled it.
    if (left === 0 && !fired.current) {
      fired.current = true;
      const t = setTimeout(onEnd, 1500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [left, onEnd]);
  if (left === null) return null;
  const cells = [
    [Math.floor(left / 86400), "Days"],
    [Math.floor((left % 86400) / 3600), "Hours"],
    [Math.floor((left % 3600) / 60), "Min"],
    [left % 60, "Sec"],
  ];
  return (
    <div className="dv-countdown">
      {cells.map(([v, l]) => (
        <div key={l} className="dv-cd-cell">
          <b>{pad(v)}</b>
          <span>{l}</span>
        </div>
      ))}
    </div>
  );
}

function Logo({ url, symbol, size = 44 }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const style = { width: size, height: size };
  if (!url || broken) {
    return (
      <div className="dv-logo dv-logo-fallback" style={style}>
        {(symbol || "?").slice(0, 2).toUpperCase()}
      </div>
    );
  }
  return <img className="dv-logo" style={style} src={url} alt={symbol} loading="lazy" onError={() => setBroken(true)} />;
}

function VoteButton({ row, cooldown, busy, onVote }) {
  const disabled = busy || cooldown > 0;
  return (
    <button className={`dv-vote${cooldown > 0 ? " is-cooling" : ""}`} disabled={disabled} onClick={() => onVote(row)}>
      {busy ? "…" : cooldown > 0 ? `${cooldown}s` : "⚡ Dexvote"}
    </button>
  );
}

const isHot = (r) => r.trendingUntil && new Date(r.trendingUntil) > new Date();
const Hot = ({ r }) => (isHot(r) ? <span className="dv-hot" title="Trending">🔥 Trending</span> : null);

function Podium({ rows, score, ...vote }) {
  const order = rows.length === 3 ? [rows[1], rows[0], rows[2]] : rows;
  return (
    <div className={`dv-podium n${rows.length}`}>
      {order.map((r) => (
        <div key={r.tokenKey} className={`dv-pod rank-${r.rank}`}>
          <div className="dv-pod-medal">{["🥇", "🥈", "🥉"][r.rank - 1]}</div>
          <Logo url={r.logoUrl} symbol={r.symbol} size={r.rank === 1 ? 72 : 58} />
          <div className="dv-pod-sym">${r.symbol}</div>
          <div className="dv-chain">{r.chain}</div>
          <Hot r={r} />
          <div className="dv-pod-votes">{fmt(score(r))}</div>
          <VoteButton row={r} cooldown={vote.cooldownOf(r.tokenKey)} busy={vote.busy === r.tokenKey} onVote={vote.onVote} />
        </div>
      ))}
    </div>
  );
}

function Row({ r, score, scoreLabel, ...vote }) {
  return (
    <div className="dv-row">
      <div className="dv-rank">{r.rank}</div>
      <Logo url={r.logoUrl} symbol={r.symbol} />
      <div className="dv-row-main">
        <div className="dv-row-sym">
          ${r.symbol} <span className="dv-chain">{r.chain}</span> <Hot r={r} />
        </div>
        <div className="dv-row-name">
          {tokenPage(r) || r.pairUrl ? (
            <a href={tokenPage(r) || r.pairUrl} target="_blank" rel="noopener noreferrer">
              {r.name || "Chart"} ↗
            </a>
          ) : (
            r.name
          )}
        </div>
      </div>
      <div className="dv-row-votes">
        <b>{fmt(score(r))}</b>
        <span>{scoreLabel}</span>
      </div>
      {vote.onVote && <VoteButton row={r} cooldown={vote.cooldownOf(r.tokenKey)} busy={vote.busy === r.tokenKey} onVote={vote.onVote} />}
    </div>
  );
}

function PastRounds({ rounds }) {
  if (!rounds.length) return <div className="dv-empty">No finished rounds yet.</div>;
  return rounds.map((rd) => (
    <div key={rd.number} className="dv-round">
      <div className="dv-round-head">
        Round {rd.number} <span>{new Date(rd.endedAt).toLocaleDateString()}</span>
      </div>
      {rd.top.length === 0 && <div className="dv-empty small">No votes that round.</div>}
      {rd.top.map((t, i) => (
        <div key={t.tokenKey} className="dv-round-row">
          <span>{["🥇", "🥈", "🥉"][i] || `#${i + 1}`}</span>
          <Logo url={t.logoUrl} symbol={t.symbol} size={28} />
          <b>${t.symbol}</b>
          <span className="dv-chain">{t.chain}</span>
          <span className="dv-round-votes">{fmt(t.votes)}</span>
        </div>
      ))}
    </div>
  ));
}

export default function App() {
  const [view, setView] = useState(initialView);
  const [meta, setMeta] = useState(null);
  const [period, setPeriod] = useState(null);
  const [rows, setRows] = useState([]);
  const [rounds, setRounds] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(null);
  const [cooldowns, setCooldowns] = useState({});
  const [toast, setToast] = useState(null);
  const [session, setSess] = useState(getSession);
  const [showLogin, setShowLogin] = useState(false);
  const [, tick] = useState(0);

  const say = useCallback((text, kind = "info") => {
    setToast({ text, kind });
    clearTimeout(say.t);
    say.t = setTimeout(() => setToast(null), 2600);
  }, []);

  // Telegram Mini App chrome.
  useEffect(() => {
    if (!inTelegram) return;
    try {
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.("#07090f");
      tg.setBackgroundColor?.("#07090f");
    } catch {
      /* older clients */
    }
  }, []);

  // Login Widget redirect: ?id=..&hash=.. → exchange for a session.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (!p.get("hash") || !p.get("id")) return;
    const data = {};
    for (const k of ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"]) if (p.get(k)) data[k] = p.get(k);
    const clean = `${window.location.pathname}?view=${p.get("view") || "round"}`;
    window.history.replaceState(null, "", clean);
    api
      .login(data)
      .then((r) => {
        const s = { token: r.token, user: r.user };
        setSession(s);
        setSess(s);
        say(`Signed in as ${r.user.username ? "@" + r.user.username : r.user.first_name}`, "ok");
      })
      .catch((e) => say(e.message || "Login failed", "err"));
  }, [say]);

  const load = useCallback(async () => {
    try {
      const [p, data] = await Promise.all([
        api.period(),
        view === "trending" ? api.trending() : view === "rounds" ? api.rounds() : api.leaderboard(),
      ]);
      setPeriod(p);
      if (view === "rounds") setRounds(data.rounds || []);
      else setRows(data.rows || []);
      setError("");
    } catch (e) {
      setError(e.message || "Network error");
    } finally {
      setLoading(false);
    }
  }, [view]);

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {});
  }, []);
  useEffect(() => {
    setLoading(true);
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const signedIn = inTelegram || Boolean(session?.token);

  // Restore server-side cooldowns once we know who the voter is.
  const keysSig = rows.map((r) => r.tokenKey).slice(0, 100).join(",");
  useEffect(() => {
    if (!signedIn || !keysSig) return;
    api
      .cooldowns(keysSig.split(","))
      .then((r) => {
        const now = Date.now();
        const next = {};
        for (const [k, s] of Object.entries(r.cooldowns || {})) next[k] = now + s * 1000;
        setCooldowns((c) => ({ ...c, ...next }));
      })
      .catch(() => {});
  }, [signedIn, keysSig]);

  const cooldownOf = (key) => {
    const exp = cooldowns[key];
    return exp ? Math.max(0, Math.ceil((exp - Date.now()) / 1000)) : 0;
  };

  const onVote = async (row) => {
    if (!signedIn) {
      setShowLogin(true);
      return;
    }
    setBusy(row.tokenKey);
    try {
      const r = await api.vote(row.tokenKey);
      tg?.HapticFeedback?.notificationOccurred?.("success");
      say(`✅ You Dexvoted $${row.symbol}! DexRank #${r.token.rank}`, "ok");
      setCooldowns((c) => ({ ...c, [row.tokenKey]: Date.now() + (r.cooldownSeconds || 60) * 1000 }));
      load();
    } catch (e) {
      tg?.HapticFeedback?.notificationOccurred?.("error");
      if (e.code === "COOLDOWN" && e.secondsLeft) {
        setCooldowns((c) => ({ ...c, [row.tokenKey]: Date.now() + e.secondsLeft * 1000 }));
        say(`⏱ Slow down! Try again in ${e.secondsLeft}s.`, "err");
      } else if (e.status === 401 && !inTelegram) {
        setSession(null);
        setSess(null);
        setShowLogin(true);
        say("Please sign in again", "err");
      } else {
        say(e.message || "Vote failed", "err");
      }
    } finally {
      setBusy(null);
    }
  };

  const score = view === "trending" ? (r) => r.votes24h : (r) => r.totalVotes;
  const scoreLabel = view === "trending" ? "votes 24h" : "dexvotes";
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.symbol, r.name, r.address, r.chain].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [rows, query]);
  const podium = !query && view !== "trending" ? filtered.slice(0, 3) : [];
  const rest = podium.length ? filtered.slice(3) : filtered;
  const voteProps = { busy, cooldownOf, onVote };
  const brand = period?.brand || "DexVote";

  return (
    <div className="dv-app">
      <header className="dv-header">
        <div className="dv-brand">
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="30" height="30" />
          <span>{brand}</span>
        </div>
        {!inTelegram &&
          (session?.user ? (
            <button
              className="dv-user"
              title="Sign out"
              onClick={() => {
                setSession(null);
                setSess(null);
              }}
            >
              {session.user.username ? `@${session.user.username}` : session.user.first_name} ✕
            </button>
          ) : (
            <button className="dv-signin" onClick={() => setShowLogin(true)}>
              Sign in
            </button>
          ))}
      </header>

      <section className="dv-hero">
        <h1>Vote your token to the top</h1>
        {period?.secondsLeft != null ? (
          <>
            <p>
              DexRank resets in
            </p>
            <Countdown secondsLeft={period.secondsLeft} onEnd={load} />
          </>
        ) : (
          <p>Each user gets to dexvote every {period?.cooldownSeconds || 60} seconds</p>
        )}
      </section>

      <nav className="dv-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={view === t.id ? "active" : ""} onClick={() => setView(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      {view !== "rounds" && (
        <input className="dv-search" placeholder="Search symbol, name or address" value={query} onChange={(e) => setQuery(e.target.value)} />
      )}

      <main>
        {loading && !rows.length && view !== "rounds" ? (
          <div className="dv-empty">
            <div className="dv-spinner" /> Loading…
          </div>
        ) : error && !rows.length ? (
          <div className="dv-empty">
            ⚠️ {error}
            <button className="dv-vote" onClick={load}>
              Retry
            </button>
          </div>
        ) : view === "rounds" ? (
          <PastRounds rounds={rounds} />
        ) : !filtered.length ? (
          <div className="dv-empty">
            {query ? "No match." : "No votes yet."}
            {!query && meta?.botUsername && (
              <p>
                Projects: add{" "}
                <a href={`https://t.me/${meta.botUsername}?startgroup=dexvote`} target="_blank" rel="noopener noreferrer">
                  @{meta.botUsername}
                </a>{" "}
                to your group and send <code>/dvsetup &lt;CA&gt;</code>.
              </p>
            )}
          </div>
        ) : (
          <>
            {podium.length > 0 && <Podium rows={podium} score={score} {...voteProps} />}
            <div className="dv-list">
              {rest.map((r) => (
                <Row key={r.tokenKey} r={r} score={score} scoreLabel={scoreLabel} {...voteProps} />
              ))}
            </div>
          </>
        )}
      </main>

      <footer className="dv-footer">
        {meta?.botUsername && (
          <a href={`https://t.me/${meta.botUsername}`} target="_blank" rel="noopener noreferrer">
            @{meta.botUsername}
          </a>
        )}
        {meta?.channel && meta.channel.startsWith("@") && (
          <a href={`https://t.me/${meta.channel.slice(1)}`} target="_blank" rel="noopener noreferrer">
            {meta.channel}
          </a>
        )}
      </footer>

      {showLogin && !inTelegram && (
        <div className="dv-modal" onClick={(e) => e.target === e.currentTarget && setShowLogin(false)}>
          <div className="dv-modal-box">
            <h3>Sign in to vote</h3>
            <p>Voting uses your Telegram account — one person, one vote per cooldown.</p>
            {meta?.webLogin ? (
              <LoginButton botUsername={meta.botUsername} />
            ) : (
              <p className="dv-muted">Website login is not enabled on this server.</p>
            )}
            {meta?.botUsername && (
              <a className="dv-open-tg" href={`https://t.me/${meta.botUsername}?start=vote`} target="_blank" rel="noopener noreferrer">
                Or open in Telegram
              </a>
            )}
            <button className="dv-close" onClick={() => setShowLogin(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {toast && <div className={`dv-toast ${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
