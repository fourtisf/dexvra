import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, liveUrl, tg, inTelegram, getSession, setSession } from "./api.js";
import { embedded, appPath, tellShell } from "./embed.js";

// Fallback poll; the live stream (/api/live) reloads the board the moment it changes.
const REFRESH_MS = 5000;
const fmt = (n) => (Number(n) || 0).toLocaleString("en-US");
const pad = (n) => String(Math.max(0, Math.floor(n))).padStart(2, "0");

const CHAIN_NAMES = {
  solana: "Solana", ethereum: "Ethereum", bsc: "BNB", base: "Base", robinhood: "Robinhood", tron: "Tron",
  elysium: "Elysium", ton: "TON", sui: "Sui", polygon: "Polygon", arbitrum: "Arbitrum", optimism: "Optimism",
  avalanche: "Avalanche", blast: "Blast", sonic: "Sonic", unichain: "Unichain", abstract: "Abstract",
  apechain: "ApeChain", berachain: "Berachain", hyperevm: "HyperEVM", plasma: "Plasma", sei: "Sei", aptos: "Aptos",
};

/** The Dexvra diamond, in blue, transparent (the brand mark). */
function Diamond({ size = 30 }) {
  return <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Dexvra" width={size} height={size} />;
}

/* The website draws no emoji (operator's choice: the pack's animated emoji looked
 * out of place here). Chains use dexvra.io's own chain logos, ranks are numbers. */
function ChainTag({ chain }) {
  const c = String(chain || "").toLowerCase();
  const [noLogo, setNoLogo] = useState(false);
  if (!c) return null;
  const name = CHAIN_NAMES[c] || c;
  // Logo only (operator's choice); the name is the tooltip, and the text is shown only when there is no logo file.
  if (noLogo) return <span className="dv-chain no-icon">{name}</span>;
  return (
    <span className="dv-chain" title={name}>
      <img src={`/chains/${encodeURIComponent(c)}.svg`} alt={name} width="16" height="16" onError={() => setNoLogo(true)} />
    </span>
  );
}

/** A board position: a plain number. */
const RankBadge = ({ rank }) => <span>{rank}</span>;

/** The three leaders: a trophy in gold, silver or bronze (drawn, not an emoji). */
const Medal = ({ rank }) => (
  <span className={`dv-medal m${rank}`} title={`#${rank}`} role="img" aria-label={`Rank ${rank}`}>
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.300 12H8a4 4 0 0 1-4-4V5h3V3zm0 4H6v1a2 2 0 0 0 1 1.730V7zm10 0v2.730A2 2 0 0 0 18 8V7h-1z" />
    </svg>
  </span>
);

const BoltIcon = () => (
  <svg className="dv-bolt" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" />
  </svg>
);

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

// One board only (DexTrending and Winners were removed); old ?view= links land on DexRank.
const initialView = () => "round";

/* ── Log in / sign up with a one-time code. The site asks the server for a login,
   the bot sends a 6-digit code to the person's Telegram, they type it here and
   the site gets the session (no Login Widget: that one needs a domain set in BotFather). ── */
function LoginBox({ mode, onDone, onClose, onMode }) {
  const [link, setLink] = useState(null);
  const [sent, setSent] = useState(false); // the bot has sent the code
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dead, setDead] = useState(""); // the login is over: start again
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let gone = false;
    setLink(null);
    setSent(false);
    setOtp("");
    setErr("");
    setDead("");
    api
      .linkStart()
      .then((l) => !gone && setLink(l))
      .catch((e) => !gone && setDead(e.message || "Could not start the sign-in."));
    return () => {
      gone = true;
    };
  }, [attempt]);

  // Has the bot sent the code yet? (a status check: it carries no code)
  useEffect(() => {
    if (!link || sent) return;
    let gone = false;
    const id = setInterval(async () => {
      try {
        const r = await api.linkClaim(link.code, link.secret);
        if (gone) return;
        if (r.status === "sent") setSent(true);
        else if (r.status === "expired") setDead("This sign-in expired.");
      } catch {
        /* a failed check is tried again */
      }
    }, 2000);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [link, sent]);

  const verify = async (e) => {
    e.preventDefault();
    if (!link || otp.length !== 6 || busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api.linkClaim(link.code, link.secret, otp);
      if (r.status === "ok") return onDone({ token: r.token, user: r.user });
      if (r.status === "wrong") setErr(`Wrong code. ${r.left} ${r.left === 1 ? "try" : "tries"} left.`);
      else if (r.status === "pending") setErr("Open Telegram first: the bot sends you the code.");
      else setDead("This sign-in expired.");
      setOtp("");
    } catch (x) {
      setErr(x.message || "Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const signup = mode === "signup";
  return (
    <div className="dv-modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dv-modal-box dv-login" role="dialog" aria-modal="true" aria-label={signup ? "Sign up" : "Log in"}>
        <button className="dv-x" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="dv-login-mark">
          <Diamond size={26} />
        </div>
        <h3>{signup ? "Create your account" : "Welcome back"}</h3>
        <p className="dv-login-sub">
          {signup ? "Your Telegram account is your DexVote account. No password, no email." : "Log in with a one-time code sent to your Telegram."}
        </p>
        {dead ? (
          <div className="dv-login-dead">
            <p className="dv-login-err">{dead}</p>
            <button className="dv-cta" onClick={() => setAttempt((n) => n + 1)}>
              Start again
            </button>
          </div>
        ) : (
          <>
            <div className={`dv-lstep${sent ? " done" : ""}`}>
              <div className="dv-lstep-head">
                <span>Step 1</span>
                <b>Get your code</b>
              </div>
              <a className={`dv-cta dv-tg${link ? "" : " is-waiting"}${sent ? " is-done" : ""}`} href={link ? link.url : undefined} target="_blank" rel="noopener noreferrer">
                {sent ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.500" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M21.400 4.200L2.900 11.300c-.900.350-.880 1.020-.160 1.240l4.700 1.470 1.800 5.550c.220.600.400.830.840.830.430 0 .620-.200.860-.430l2.300-2.240 4.760 3.520c.880.480 1.500.230 1.720-.810l3.100-14.640c.320-1.280-.490-1.860-1.420-1.590zM8.300 13.700l9.500-6c.450-.270.860-.120.520.180l-7.900 7.150-.310 3.300-1.810-4.630z" />
                  </svg>
                )}
                {!link ? "Preparing…" : sent ? "Code sent to your Telegram" : "Send code to my Telegram"}
              </a>
            </div>
            <form className="dv-lstep" onSubmit={verify}>
              <div className="dv-lstep-head">
                <span>Step 2</span>
                <b>Enter the 6-digit code</b>
              </div>
              <label className={`dv-otp-row${err ? " bad" : ""}`}>
                <input
                  className="dv-otp-input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-label="6-digit code"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => {
                    setErr("");
                    setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                  }}
                />
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span key={i} className={`dv-otp-cell${i === Math.min(otp.length, 5) ? " cur" : ""}`}>
                    {otp[i] || ""}
                  </span>
                ))}
              </label>
              {err && <p className="dv-login-err">{err}</p>}
              <button className="dv-cta" type="submit" disabled={otp.length !== 6 || busy}>
                {busy ? "Checking…" : signup ? "Create account" : "Log in"}
              </button>
            </form>
            <p className="dv-login-note">The code works once and expires in 10 minutes. Never share it.</p>
          </>
        )}
        <p className="dv-login-switch">
          {signup ? "Already have an account?" : "New to DexVote?"}{" "}
          <button onClick={() => onMode(signup ? "login" : "signup")}>{signup ? "Log in" : "Sign up"}</button>
        </p>
      </div>
    </div>
  );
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
    <span className="dv-clock">
      {cells.map(([v, l]) => (
        <span key={l}>
          <b>{pad(v)}</b>
          {l[0].toLowerCase()}
        </span>
      ))}
    </span>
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
          <BoltIcon />
          <span className="dv-vote-label">Dexvote</span>
        </>
      )}
    </button>
  );
}

const isHot = (r) => r.trendingUntil && new Date(r.trendingUntil) > new Date();
const Hot = ({ r }) => (isHot(r) ? <span className="dv-hot" title="Trending">Hot</span> : null);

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
      {on ? "Live" : `updated ${age}s ago`}
    </small>
  );
}

/* The round at a glance: who leads (and by how much), the top five as a race, and
   how far the round has run. One panel, the first thing on the page. */
function Hero({ leader, next, race, score, share, period, stats, live, onEnd, ...vote }) {
  const lead = leader && next ? (Number(score(leader)) || 0) - (Number(score(next)) || 0) : 0;
  const total = (period?.periodDays || 2) * 86400;
  const done = period?.secondsLeft != null ? Math.min(100, Math.max(0, Math.round(((total - period.secondsLeft) / total) * 100))) : 0;
  return (
    <section className="dv-hero">
      <div className="dv-hero-main">
        <div className="dv-hero-eyebrow">
          {live}
          <span>{period?.round ? `Round ${period.round}` : "Voting"}</span>
        </div>
        {leader ? (
          <>
            <div className="dv-hero-lead">
              <Logo url={leader.logoUrl} symbol={leader.symbol} size={68} />
              <div className="dv-hero-name">
                <span className="dv-hero-kicker">
                  <Medal rank={1} /> Leading now
                </span>
                <h2>
                  <TokenLink r={leader}>${leader.symbol}</TokenLink>
                  <ChainTag chain={leader.chain} />
                  <Hot r={leader} />
                </h2>
                <span className="dv-hero-full">{leader.name}</span>
              </div>
            </div>
            <div className="dv-hero-cta">
              <div className="dv-hero-num">
                <b>{fmt(score(leader))}</b>
                <span>
                  dexvotes
                  {next && lead > 0 && <em>+{fmt(lead)} ahead of ${next.symbol}</em>}
                  {next && lead === 0 && <em>level with ${next.symbol}</em>}
                </span>
              </div>
              <VoteButton row={leader} cooldown={vote.cooldownOf(leader.tokenKey)} busy={vote.busy === leader.tokenKey} onVote={vote.onVote} />
            </div>
          </>
        ) : (
          <div className="dv-hero-open">
            <h2>The round is wide open</h2>
            <p>No token has a vote yet. The first Dexvote takes the lead.</p>
          </div>
        )}
      </div>

      {race.length > 1 && (
        <div className="dv-race">
          <div className="dv-race-title">The race</div>
          {race.map((r) => (
            <div key={r.tokenKey} className={`dv-race-row r${r.rank}`}>
              <span className="dv-race-rank">{r.rank}</span>
              <Logo url={r.logoUrl} symbol={r.symbol} size={24} />
              <span className="dv-race-sym">${r.symbol}</span>
              <span className="dv-race-bar" aria-hidden="true">
                <i style={{ width: `${share(r)}%` }} />
              </span>
              <b>{fmt(score(r))}</b>
            </div>
          ))}
        </div>
      )}

      <div className="dv-hero-foot">
        {period?.secondsLeft != null && (
          <div className="dv-hero-time">
            <div className="dv-hero-time-top">
              <span>Round resets in</span>
              <Countdown secondsLeft={period.secondsLeft} onEnd={onEnd} />
            </div>
            <div className="dv-hero-progress" aria-hidden="true">
              <i style={{ width: `${done}%` }} />
            </div>
          </div>
        )}
        {stats.map(([label, value]) => (
          <div key={label} className="dv-hero-stat">
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* One line of the leaderboard: rank, token, its share of all votes this round, votes, vote. */
function Row({ r, score, share, pct, ...vote }) {
  return (
    <div className={`dv-row${r.rank <= 3 ? ` top t${r.rank}` : ""}`}>
      <div className="dv-rank">{r.rank <= 3 ? <Medal rank={r.rank} /> : <RankBadge rank={r.rank} />}</div>
      <Logo url={r.logoUrl} symbol={r.symbol} size={38} />
      <div className="dv-row-main">
        <div className="dv-row-sym">
          <TokenLink r={r}>${r.symbol}</TokenLink>
          <ChainTag chain={r.chain} />
          <Hot r={r} />
        </div>
        <div className="dv-row-name">{r.name}</div>
      </div>
      <div className="dv-row-share">
        <div className="dv-bar" aria-hidden="true">
          <i style={{ width: `${share(r)}%` }} />
        </div>
        <span>{pct(r)}</span>
      </div>
      <div className="dv-row-votes">{fmt(score(r))}</div>
      {vote.onVote && <VoteButton row={r} cooldown={vote.cooldownOf(r.tokenKey)} busy={vote.busy === r.tokenKey} onVote={vote.onVote} />}
    </div>
  );
}

/* A token nobody has voted for yet: a compact tile, not an empty line of the table. */
function Tile({ r, ...vote }) {
  return (
    <div className="dv-tile">
      <Logo url={r.logoUrl} symbol={r.symbol} size={36} />
      <div className="dv-tile-main">
        <div className="dv-row-sym">
          <TokenLink r={r}>${r.symbol}</TokenLink>
          <ChainTag chain={r.chain} />
        </div>
        <div className="dv-row-name">{r.name}</div>
      </div>
      <VoteButton row={r} cooldown={vote.cooldownOf(r.tokenKey)} busy={vote.busy === r.tokenKey} onVote={vote.onVote} />
    </div>
  );
}

export default function App() {
  const view = initialView();
  const [meta, setMeta] = useState(null);
  const [period, setPeriod] = useState(null);
  // Rows are tagged with the view they were loaded FOR: a late answer for another tab
  // (another tab's list arriving after a switch to DexRank) must never be shown as DexRank.
  const [board, setBoard] = useState({ view: null, rows: [] });
  const rows = board.view === view ? board.rows : [];
  const [updatedAt, setUpdatedAt] = useState(0);
  const [liveOn, setLiveOn] = useState(false);
  const loadSeq = useRef(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(null);
  const [cooldowns, setCooldowns] = useState({});
  const [toast, setToast] = useState(null);
  const [session, setSess] = useState(getSession);
  const [showLogin, setShowLogin] = useState(""); // "", "login" or "signup"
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

  const onSignedIn = useCallback(
    (s) => {
      setSession(s);
      setSess(s);
      setShowLogin("");
      say(`Signed in as ${s.user.username ? "@" + s.user.username : s.user.first_name}`, "ok");
    },
    [say]
  );

  useEffect(() => {
    tellShell({ type: "view", view });
  }, [view]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const [p, data] = await Promise.all([
        api.period(),
        api.leaderboard(),
      ]);
      // An older request that finished late is dropped: only the newest answer is drawn.
      if (seq !== loadSeq.current) return;
      setPeriod(p);
      setBoard({ view, rows: data.rows || [] });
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
      setShowLogin("login");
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
        setShowLogin("login");
        say("Please sign in again", "err");
      } else {
        say(e.message || "Vote failed", "err");
      }
    } finally {
      setBusy(null);
    }
  };

  const score = (r) => r.totalVotes;
  const scoreLabel = "dexvotes";
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.symbol, r.name, r.address, r.chain].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [rows, query]);
  // The leaderboard is the tokens people voted for; the others wait below as tiles.
  const votesOf = (r) => Number(score(r)) || 0;
  const voted = filtered.filter((r) => votesOf(r) > 0);
  const waiting = filtered.filter((r) => votesOf(r) === 0);
  const ranked = rows.filter((r) => votesOf(r) > 0);
  const leader = ranked[0] || null;
  const voteProps = { busy, cooldownOf, onVote };
  const brand = period?.brand || "DexVote";

  const botUser = meta?.botUsername || "";
  const channel = meta?.channel && meta.channel.startsWith("@") ? meta.channel : "@dexvravote";
  const totalVotes = rows.reduce((n, r) => n + (Number(score(r)) || 0), 0);
  const cooldown = period?.cooldownSeconds || 60;
  const roundHours = period?.periodDays ? Math.round(period.periodDays * 24) : 48;

  // Each bar is the token's votes against the leader's: the race at a glance.
  const top = rows.reduce((m, r) => Math.max(m, Number(score(r)) || 0), 0);
  const share = (r) => {
    const v = Number(score(r)) || 0;
    return top > 0 && v > 0 ? Math.max(3, Math.round((v / top) * 100)) : 0;
  };
  // …and the figure beside it is the token's share of every vote cast this round.
  const pct = (r) => {
    const v = votesOf(r);
    if (!totalVotes || !v) return "0%";
    const p = (v / totalVotes) * 100;
    return `${p >= 10 || Number.isInteger(p) ? Math.round(p) : p.toFixed(1)}%`;
  };
  const addUrl = botUser ? `https://t.me/${botUser}?startgroup=dexvote` : "";

  return (
    <div className="dv-app">
      <header className="dv-top">
        <a className="dv-brand" href={siteRoot()}>
          {!embedded && <Diamond size={32} />}
          <span>
            <span className="dv-brand-name">{brand}</span>
            <span className="dv-brand-sub">Community rankings, live. One vote per token every {cooldown}s.</span>
          </span>
        </a>
        <div className="dv-top-right">
          {!inTelegram && !embedded && (
            <a className="dv-ghost" href="https://dexvra.io" target="_top">
              dexvra.io
            </a>
          )}
          {!inTelegram &&
            (session?.user ? (
              <button
                className="dv-user"
                title="Log out"
                onClick={() => {
                  setSession(null);
                  setSess(null);
                }}
              >
                <b>{session.user.username ? `@${session.user.username}` : session.user.first_name}</b>
                <span>Log out</span>
              </button>
            ) : (
              <>
                <button className="dv-ghost dv-login-btn" onClick={() => setShowLogin("login")}>
                  Log in
                </button>
                <button className="dv-signin" onClick={() => setShowLogin("signup")}>
                  Sign up
                </button>
              </>
            ))}
        </div>
      </header>

      <Hero
        leader={leader}
        next={ranked[1]}
        race={ranked.slice(0, 5)}
        score={score}
        share={share}
        period={period}
        live={<LiveBadge on={liveOn && !error} updatedAt={updatedAt} />}
        onEnd={load}
        stats={[
          ["Tokens", fmt(rows.length)],
          ["Votes this round", fmt(totalVotes)],
          ["Vote cooldown", `${cooldown}s`],
        ]}
        {...voteProps}
      />

      <main className="dv-main">
        {loading && !rows.length ? (
          <div className="dv-card dv-board">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="dv-skel" />
            ))}
          </div>
        ) : error && !rows.length ? (
          <div className="dv-empty">
            {error}
            <button className="dv-vote" onClick={load}>
              Retry
            </button>
          </div>
        ) : (
          <>
            <div className="dv-section-head">
              <div>
                <h2>Leaderboard</h2>
                <p>
                  {voted.length} {voted.length === 1 ? "token" : "tokens"} with votes this round
                </p>
              </div>
              <div className="dv-search-wrap">
                <SearchIcon />
                <input className="dv-search" placeholder="Search token or address" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
            </div>

            {!filtered.length ? (
              <div className="dv-empty">
                {query ? "No token matches your search." : "No tokens on the board yet."}
                {!query && botUser && (
                  <p>
                    Projects: add{" "}
                    <a href={addUrl} target="_blank" rel="noopener noreferrer">
                      @{botUser}
                    </a>{" "}
                    to your group and send <code>/dvsetup &lt;CA&gt;</code>.
                  </p>
                )}
              </div>
            ) : (
              <>
                {voted.length > 0 && (
                  <div className="dv-card dv-board">
                    <div className="dv-board-head">
                      <span>Rank</span>
                      <span>Token</span>
                      <span>Share of votes</span>
                      <span>Votes</span>
                      <span />
                    </div>
                    {voted.map((r) => (
                      <Row key={r.tokenKey} r={r} score={score} share={share} pct={pct} {...voteProps} />
                    ))}
                  </div>
                )}
                {waiting.length > 0 && (
                  <>
                    <div className="dv-section-head sub">
                      <div>
                        <h2>Waiting for a first vote</h2>
                        <p>
                          {waiting.length} {waiting.length === 1 ? "token" : "tokens"}. One Dexvote puts a token on the leaderboard.
                        </p>
                      </div>
                    </div>
                    <div className="dv-tiles">
                      {waiting.map((r) => (
                        <Tile key={r.tokenKey} r={r} {...voteProps} />
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* For projects, under the board: the way in, then how it works in one row. */}
      <section className="dv-card dv-join">
        <div className="dv-join-text">
          <h2>Got a token?</h2>
          <p>Put it on DexRank and let your community vote it up.</p>
        </div>
        <div className="dv-join-actions">
          {addUrl && (
            <a className="dv-btn dv-btn-primary" href={addUrl} target="_blank" rel="noopener noreferrer">
              Add DexVote to your group
            </a>
          )}
          <a className="dv-btn dv-btn-soft" href={`https://t.me/${channel.slice(1)}`} target="_blank" rel="noopener noreferrer">
            Join {channel}
          </a>
        </div>
      </section>

      <section className="dv-steps">
        <div>
          <b>Activate in your group</b>
          Add {botUser ? `@${botUser}` : "the bot"} to your Telegram group and send <code>/dvsetup</code> with your contract address.
        </div>
        <div>
          <b>Vote every {cooldown} seconds</b>
          Tap Dexvote here or in the group. Every vote posts a banner in the group and on {channel}.
        </div>
        <div>
          <b>Earn the Hot badge</b>
          {period?.trendingThreshold ? `Every ${fmt(period.trendingThreshold)} votes` : "Enough votes"} marks the token Hot
          {period?.trendingDurationHours ? ` for ${period.trendingDurationHours}h` : ""}.
        </div>
        <div>
          <b>{roundHours}h rounds</b>
          All votes reset every {roundHours} hours, and every token stays on the board.
        </div>
      </section>

      {!embedded && (
        <footer className="dv-footer">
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
      )}

      {showLogin && !inTelegram && (
        <LoginBox mode={showLogin} onMode={setShowLogin} onClose={() => setShowLogin("")} onDone={onSignedIn} />
      )}

      {toast && <div className={`dv-toast ${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
