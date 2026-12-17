import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, liveUrl, tg, inTelegram, getSession, setSession } from "./api.js";
import { embedded, appPath, tellShell } from "./embed.js";

// Fallback poll; the live stream (/api/live) reloads the board the moment it changes.
const REFRESH_MS = 5000;
const fmt = (n) => (Number(n) || 0).toLocaleString("en-US");
const pad = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

const TABS = [
  { id: "round", label: "DexRank", icon: "trend", fb: "📊" },
  { id: "trending", label: "DexTrending", icon: "fire", fb: "🔥" },
  { id: "rounds", label: "Winners", icon: "trophy", fb: "🏆" },
];

/* ── Dexvra premium emoji on the web ──────────────────────────────────────
 * The pack's animated emoji (public/brand/emoji/<id>.webm on dexvra.io, the
 * same artwork as the Telegram pack). VP9 with alpha: Chromium and Firefox
 * draw it; Apple WebKit (Safari, every iOS browser, Telegram iOS) does not
 * draw the transparency, so there the plain fallback is shown instead. */
const EMOJI_BASE = "/brand/emoji/";
const WEBM_ALPHA = (() => {
  try {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/.test(ua)) return false;
    if (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/.test(ua)) return false;
    return Boolean(document.createElement("video").canPlayType('video/webm; codecs="vp9"'));
  } catch {
    return false;
  }
})();
const CHAIN_NAMES = {
  solana: "Solana", ethereum: "Ethereum", bsc: "BNB", base: "Base", robinhood: "Robinhood", tron: "Tron",
  elysium: "Elysium", ton: "TON", sui: "Sui", polygon: "Polygon", arbitrum: "Arbitrum", optimism: "Optimism",
  avalanche: "Avalanche", blast: "Blast", sonic: "Sonic", unichain: "Unichain", abstract: "Abstract",
  apechain: "ApeChain", berachain: "Berachain", hyperevm: "HyperEVM", plasma: "Plasma", sei: "Sei", aptos: "Aptos",
};

function PackEmoji({ id, fallback = null, size = 22, title }) {
  const [failed, setFailed] = useState(!WEBM_ALPHA);
  if (failed || !id) {
    return fallback == null ? null : (
      <span className="dv-pe-fb" style={{ fontSize: Math.round(size * 0.82), width: size, height: size }} title={title}>
        {fallback}
      </span>
    );
  }
  return (
    <video
      className="dv-pe"
      src={`${EMOJI_BASE}${id}.webm`}
      width={size}
      height={size}
      autoPlay
      loop
      muted
      playsInline
      preload="auto"
      aria-hidden="true"
      title={title}
      onError={() => setFailed(true)}
    />
  );
}

/** The Dexvra diamond, in blue, transparent (the brand mark). */
function Diamond({ size = 30 }) {
  return <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Dexvra" width={size} height={size} />;
}

function ChainTag({ chain }) {
  const c = String(chain || "").toLowerCase();
  if (!c) return null;
  const name = CHAIN_NAMES[c] || c;
  return WEBM_ALPHA ? (
    <span className="dv-chain">
      <PackEmoji id={`chain-${c}`} size={16} title={name} />
      {name}
    </span>
  ) : (
    <span className="dv-chain no-icon">{name}</span>
  );
}

/** Rank badge: the pack's 1–20 badges, else the number. */
const RankBadge = ({ rank, size = 26 }) =>
  rank >= 1 && rank <= 20 ? <PackEmoji id={`n${rank}`} size={size} fallback={rank} title={`#${rank}`} /> : <span>{rank}</span>;

const Medal = ({ rank, size = 34 }) => <PackEmoji id={`medal${rank}`} size={size} fallback={["🥇", "🥈", "🥉"][rank - 1]} title={`#${rank}`} />;

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </svg>
);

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
    s.setAttribute("data-auth-url", `${window.location.origin}${embedded ? appPath : siteRoot()}?view=${initialView()}`);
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
      {busy ? (
        "…"
      ) : cooldown > 0 ? (
        `${cooldown}s`
      ) : (
        <>
          <PackEmoji id="bolt" size={16} fallback="⚡" />
          <span className="dv-vote-label">Dexvote</span>
        </>
      )}
    </button>
  );
}

const isHot = (r) => r.trendingUntil && new Date(r.trendingUntil) > new Date();
const Hot = ({ r }) => (isHot(r) ? <span className="dv-hot" title="Trending">🔥 Hot</span> : null);

/** The token's name/symbol, linked to its Dexvra page. */
const TokenLink = ({ r, className, children }) => {
  const href = tokenPage(r) || r.pairUrl;
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <span className={className}>{children}</span>
  );
};

/* "● Live" while the push stream is up; otherwise how old the numbers on screen are. */
function LiveBadge({ on, updatedAt }) {
  if (!updatedAt) return null;
  const age = Math.max(0, Math.round((Date.now() - updatedAt) / 1000));
  return (
    <small className={`dv-live ${on ? "on" : "off"}`} title="DexRank updates the moment a vote lands">
      {on ? "● Live" : `updated ${age}s ago`}
    </small>
  );
}

function Podium({ rows, score, scoreLabel, ...vote }) {
  const order = rows.length === 3 ? [rows[1], rows[0], rows[2]] : rows;
  return (
    <div className={`dv-podium n${rows.length}`}>
      {order.map((r) => (
        <div key={r.tokenKey} className={`dv-pod rank-${r.rank}`}>
          <Medal rank={r.rank} size={r.rank === 1 ? 40 : 32} />
          <Logo url={r.logoUrl} symbol={r.symbol} size={r.rank === 1 ? 76 : 60} />
          <TokenLink r={r} className="dv-pod-sym">
            ${r.symbol}
          </TokenLink>
          <ChainTag chain={r.chain} />
          <Hot r={r} />
          <div className="dv-pod-votes">{fmt(score(r))}</div>
          <div className="dv-pod-label">{scoreLabel}</div>
          <VoteButton row={r} cooldown={vote.cooldownOf(r.tokenKey)} busy={vote.busy === r.tokenKey} onVote={vote.onVote} />
        </div>
      ))}
    </div>
  );
}

function Row({ r, score, scoreLabel, ...vote }) {
  return (
    <div className="dv-row">
      <div className="dv-rank">
        <RankBadge rank={r.rank} />
      </div>
      <Logo url={r.logoUrl} symbol={r.symbol} />
      <div className="dv-row-main">
        <div className="dv-row-sym">
          <TokenLink r={r}>${r.symbol}</TokenLink>
          <ChainTag chain={r.chain} />
          <Hot r={r} />
        </div>
        <div className="dv-row-name">{r.name}</div>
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
        Round {rd.number} <span>{new Date(rd.endedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
      </div>
      {rd.top.length === 0 && <div className="dv-empty small">No votes that round.</div>}
      {rd.top.map((t, i) => (
        <div key={t.tokenKey} className="dv-round-row">
          {i < 3 ? <Medal rank={i + 1} size={26} /> : <RankBadge rank={i + 1} size={22} />}
          <Logo url={t.logoUrl} symbol={t.symbol} size={30} />
          <b>${t.symbol}</b>
          <ChainTag chain={t.chain} />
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
  // Rows are tagged with the view they were loaded FOR: a late answer for another tab
  // (Trending's 24h list arriving after a switch to DexRank) must never be shown as DexRank.
  const [board, setBoard] = useState({ view: null, rows: [] });
  const rows = board.view === view ? board.rows : [];
  const [updatedAt, setUpdatedAt] = useState(0);
  const [liveOn, setLiveOn] = useState(false);
  const loadSeq = useRef(0);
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
      tg.setHeaderColor?.("#03040a");
      tg.setBackgroundColor?.("#03040a");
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

  useEffect(() => {
    tellShell({ type: "view", view });
  }, [view]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const [p, data] = await Promise.all([
        api.period(),
        view === "trending" ? api.trending() : view === "rounds" ? api.rounds() : api.leaderboard(),
      ]);
      // An older request that finished late is dropped: only the newest answer is drawn.
      if (seq !== loadSeq.current) return;
      setPeriod(p);
      if (view === "rounds") setRounds(data.rounds || []);
      else setBoard({ view, rows: data.rows || [] });
      setUpdatedAt(Date.now());
      setError("");
    } catch (e) {
      if (seq === loadSeq.current) setError(e.message || "Network error");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [view]);

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {});
  }, []);
  useEffect(() => {
    setLoading(true);
    load();
    const t = setInterval(load, REFRESH_MS);
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load]);
  // Live: the server pushes "board" the moment a vote or a reset changes DexRank,
  // the same change that re-edits the pinned board in the channel.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (typeof EventSource === "undefined") return undefined;
    const es = new EventSource(liveUrl());
    es.addEventListener("board", () => loadRef.current());
    es.addEventListener("hello", () => setLiveOn(true));
    es.onerror = () => setLiveOn(false);
    return () => es.close();
  }, []);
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

  const botUser = meta?.botUsername || "";
  const channel = meta?.channel && meta.channel.startsWith("@") ? meta.channel : "@dexvravote";
  const totalVotes = rows.reduce((n, r) => n + (Number(score(r)) || 0), 0);
  const cooldown = period?.cooldownSeconds || 60;
  const roundHours = period?.periodDays ? Math.round(period.periodDays * 24) : 48;

  return (
    <div className="dv-app">
      <header className="dv-header">
        <a className="dv-brand" href={siteRoot()}>
          <Diamond size={34} />
          <span>
            <span className="dv-brand-name">{brand}</span>
            <span className="dv-brand-sub">by Dexvra</span>
          </span>
        </a>
        <div className="dv-header-right">
          {!inTelegram && !embedded && (
            <a className="dv-ghost" href="https://dexvra.io" target="_top">
              dexvra.io
            </a>
          )}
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
        </div>
      </header>

      <section className="dv-hero">
        <span className="dv-eyebrow">
          <span className="dv-live-dot" />
          {period?.round ? `Round ${period.round} · live` : "Live voting"}
        </span>
        <h1>Vote your token to the top</h1>
        <p>
          Community-powered rankings for every chain. One vote every {cooldown}s per person — DexRank resets every {roundHours}h.
        </p>
        {period?.secondsLeft != null && (
          <>
            <div className="dv-cd-label">DexRank resets in</div>
            <Countdown secondsLeft={period.secondsLeft} onEnd={load} />
          </>
        )}
        <div className="dv-cta">
          {botUser && (
            <a className="dv-btn dv-btn-primary" href={`https://t.me/${botUser}?startgroup=dexvote`} target="_blank" rel="noopener noreferrer">
              <PackEmoji id="rocket" size={18} fallback="🚀" /> Add DexVote to your group
            </a>
          )}
          <a className="dv-btn dv-btn-soft" href={`https://t.me/${channel.slice(1)}`} target="_blank" rel="noopener noreferrer">
            <PackEmoji id="megaphone" size={18} fallback="📣" /> Join {channel}
          </a>
        </div>
      </section>

      {view !== "rounds" && (
        <div className="dv-stats">
          <div className="dv-stat">
            <span className="dv-stat-icon">
              <PackEmoji id="coin" size={26} fallback="🪙" />
            </span>
            <div>
              <b>{fmt(rows.length)}</b>
              <span>{view === "trending" ? "Tokens trending" : "Tokens ranked"}</span>
              <LiveBadge on={liveOn && !error} updatedAt={updatedAt} />
            </div>
          </div>
          <div className="dv-stat">
            <span className="dv-stat-icon">
              <PackEmoji id="bolt" size={26} fallback="⚡" />
            </span>
            <div>
              <b>{fmt(totalVotes)}</b>
              <span>{view === "trending" ? "Votes in 24h" : "Votes this round"}</span>
            </div>
          </div>
          <div className="dv-stat">
            <span className="dv-stat-icon">
              <PackEmoji id="stopwatch" size={26} fallback="⏱" />
            </span>
            <div>
              <b>{cooldown}s</b>
              <span>Vote cooldown</span>
            </div>
          </div>
        </div>
      )}

      <nav className="dv-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={view === t.id ? "active" : ""} onClick={() => setView(t.id)}>
            <PackEmoji id={t.icon} size={18} />
            {t.label}
          </button>
        ))}
      </nav>

      {view !== "rounds" && (
        <div className="dv-search-wrap">
          <SearchIcon />
          <input className="dv-search" placeholder="Search symbol, name or address" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}

      <main>
        {loading && !rows.length && view !== "rounds" ? (
          <div className="dv-list">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="dv-skel" />
            ))}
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
            <PackEmoji id="search" size={36} fallback="🔎" />
            {query ? "No token matches your search." : "No votes yet this round — be the first."}
            {!query && botUser && (
              <p>
                Projects: add{" "}
                <a href={`https://t.me/${botUser}?startgroup=dexvote`} target="_blank" rel="noopener noreferrer">
                  @{botUser}
                </a>{" "}
                to your group and send <code>/dvsetup &lt;CA&gt;</code>.
              </p>
            )}
          </div>
        ) : (
          <>
            {podium.length > 0 && <Podium rows={podium} score={score} scoreLabel={scoreLabel} {...voteProps} />}
            <div className="dv-list">
              {rest.map((r) => (
                <Row key={r.tokenKey} r={r} score={score} scoreLabel={scoreLabel} {...voteProps} />
              ))}
            </div>
          </>
        )}
      </main>

      <section className="dv-section">
        <div className="dv-section-head">
          <h2>How DexVote works</h2>
          <p>Bring your community, climb DexRank, get seen across Dexvra.</p>
        </div>
        <div className="dv-features">
          <div className="dv-feature">
            <div className="dv-feature-icon">
              <PackEmoji id="rocket" size={28} fallback="🚀" />
            </div>
            <div>
              <h3>Activate in your group</h3>
              <p>
                Add {botUser ? `@${botUser}` : "the bot"} to your Telegram group and send <code>/dvsetup</code> with your contract address. The vote card is pinned for you.
              </p>
            </div>
          </div>
          <div className="dv-feature">
            <div className="dv-feature-icon">
              <PackEmoji id="bolt" size={28} fallback="⚡" />
            </div>
            <div>
              <h3>Vote every {cooldown} seconds</h3>
              <p>Holders tap ⚡ Dexvote It! in the group or vote right here. Every vote posts a banner in your group and on {channel}.</p>
            </div>
          </div>
          <div className="dv-feature">
            <div className="dv-feature-icon">
              <PackEmoji id="trophy" size={28} fallback="🏆" />
            </div>
            <div>
              <h3>{roundHours}h rounds, real winners</h3>
              <p>DexRank resets every {roundHours} hours. The final Top 3 of each round is kept on the Winners board for good.</p>
            </div>
          </div>
          <div className="dv-feature">
            <div className="dv-feature-icon">
              <PackEmoji id="fire" size={28} fallback="🔥" />
            </div>
            <div>
              <h3>Hit DexTrending</h3>
              <p>
                {period?.trendingThreshold ? `Every ${fmt(period.trendingThreshold)} votes` : "Enough votes"} puts your token on DexTrending
                {period?.trendingDurationHours ? ` for ${period.trendingDurationHours}h` : ""}. Need a push? Buy Votes in the bot.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="dv-footer">
        <Diamond size={26} />
        <div className="dv-footer-links">
          <a href="https://dexvra.io" target="_top">
            dexvra.io
          </a>
          {botUser && (
            <a href={`https://t.me/${botUser}`} target="_blank" rel="noopener noreferrer">
              @{botUser}
            </a>
          )}
          <a href={`https://t.me/${channel.slice(1)}`} target="_blank" rel="noopener noreferrer">
            {channel}
          </a>
        </div>
        <span>DexVote by Dexvra — community voting, no fake votes.</span>
      </footer>

      {showLogin && !inTelegram && (
        <div className="dv-modal" onClick={(e) => e.target === e.currentTarget && setShowLogin(false)}>
          <div className="dv-modal-box">
            <Diamond size={40} />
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
