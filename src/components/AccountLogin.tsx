"use client";

// Log in / Sign up in the site header, beside Connect Wallet. The account is
// DexVote's (email + a one-time code); see src/lib/account.ts.
import { useCallback, useEffect, useState } from "react";
import { ACCOUNT_API, SESSION_KEY, accountName, looksLikeEmail, parseSession, type AccountSession } from "@/lib/account";
import { useApp } from "./AppState";
import { Logo } from "./Logo";
import { BRAND_NAME } from "@/config/brand";

async function post(path: string, body: unknown) {
  const res = await fetch(`${ACCOUNT_API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { secondsLeft: data.secondsLeft as number | undefined });
  return data;
}

export function AccountLogin() {
  const { toast } = useApp();
  const [session, setSession] = useState<AccountSession | null>(null);
  const [open, setOpen] = useState<"" | "login" | "signup">("");
  const [menu, setMenu] = useState(false);

  const read = useCallback(() => {
    try {
      setSession(parseSession(localStorage.getItem(SESSION_KEY)));
    } catch {
      setSession(null);
    }
  }, []);
  useEffect(() => {
    read();
    // A login or logout inside the framed DexVote app (another document, same origin) lands here.
    const on = (e: StorageEvent) => (e.key === null || e.key === SESSION_KEY) && read();
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [read]);

  const save = (s: AccountSession | null) => {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch {
      /* private mode: the session lasts for this page */
    }
    setSession(s);
  };

  return (
    <div className="acct-wrap">
      {session ? (
        <button className="btn-wallet btn-acct on" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu}>
          <UserIcon />
          <span className="lbl">{accountName(session.user)}</span>
        </button>
      ) : (
        <>
          <button className="btn-wallet btn-acct" onClick={() => setOpen("login")}>
            <UserIcon />
            <span className="lbl">Log in</span>
          </button>
          <button className="btn-signup" onClick={() => setOpen("signup")}>
            Sign up
          </button>
        </>
      )}
      {session && menu && (
        <div className="wallet-menu" role="menu" onMouseLeave={() => setMenu(false)}>
          <div className="wmn-head">Signed in · {accountName(session.user)}</div>
          <button
            className="wmn-item danger"
            role="menuitem"
            onClick={() => {
              save(null);
              setMenu(false);
              toast("Logged out");
            }}
          >
            Log out
          </button>
        </div>
      )}
      {open && (
        <LoginModal
          mode={open}
          onMode={setOpen}
          onClose={() => setOpen("")}
          onDone={(s) => {
            save(s);
            setOpen("");
            toast(`Signed in as ${accountName(s.user)}`);
          }}
        />
      )}
    </div>
  );
}

const UserIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="8" r="4" />
    <path d="M4.5 20c1.4-3.4 4.2-5 7.500-5s6.100 1.600 7.500 5" />
  </svg>
);

function LoginModal({
  mode,
  onMode,
  onClose,
  onDone,
}: {
  mode: "login" | "signup";
  onMode: (m: "login" | "signup") => void;
  onClose: () => void;
  onDone: (s: AccountSession) => void;
}) {
  const signup = mode === "signup";
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState<{ code: string; secret: string; to: string } | null>(null);
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !looksLikeEmail(email)) return;
    setBusy(true);
    setErr("");
    try {
      const l = await post("/auth/email", { email: email.trim() });
      setLogin({ code: l.code, secret: l.secret, to: l.to });
      setOtp("");
      setWait(60);
    } catch (x) {
      const er = x as Error & { secondsLeft?: number };
      if (er.secondsLeft) setWait(er.secondsLeft);
      setErr(er.message || "Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login || otp.length !== 6 || busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await post("/auth/link/claim", { code: login.code, secret: login.secret, otp });
      if (r.status === "ok") return onDone({ token: r.token, user: { ...r.user, id: String(r.user.id) } });
      if (r.status === "wrong") setErr(`Wrong code. ${r.left} ${r.left === 1 ? "try" : "tries"} left.`);
      else {
        setLogin(null);
        setErr("That code expired. Send a new one.");
      }
      setOtp("");
    } catch (x) {
      setErr((x as Error).message || "Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-ov on" onClick={onClose}>
      <div className="modal acct-modal" role="dialog" aria-modal="true" aria-label={signup ? "Create account" : "Log in"} onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="acct-brand">
          <Logo size={34} gid="dxvAcct" />
          <span>{BRAND_NAME}</span>
        </div>
        {!login ? (
          <form onSubmit={send}>
            <div className="acct-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={!signup} className={signup ? "" : "on"} onClick={() => onMode("login")}>
                Log in
              </button>
              <button type="button" role="tab" aria-selected={signup} className={signup ? "on" : ""} onClick={() => onMode("signup")}>
                Create account
              </button>
            </div>
            <h3 className="acct-title">{signup ? "Create your account" : "Welcome back"}</h3>
            <p className="acct-sub">
              {signup ? `One account for ${BRAND_NAME} and DexVote. Enter your email to get started.` : "Enter the email of your account and we send you a login code."}
            </p>
            <label className="acct-field">
              <span>Email address</span>
              <div className="acct-input">
                <svg viewBox="0 0 24 24" aria-hidden>
                  <rect x="3" y="5" width="18" height="14" rx="3" />
                  <path d="m4 8 8 5.500L20 8" />
                </svg>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoFocus
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => {
                    setErr("");
                    setEmail(e.target.value);
                  }}
                />
              </div>
            </label>
            {err && <p className="acct-err">{err}</p>}
            <button className="acct-cta" type="submit" disabled={busy || !looksLikeEmail(email)}>
              {busy ? "Sending code…" : signup ? "Create account" : "Continue"}
            </button>
            <ul className="acct-points">
              <li>No password to remember: a 6-digit code is sent to your email.</li>
              <li>Your email is never shown publicly.</li>
            </ul>
            <p className="acct-switch">
              {signup ? "Already have an account?" : `New to ${BRAND_NAME}?`}{" "}
              <button type="button" onClick={() => onMode(signup ? "login" : "signup")}>
                {signup ? "Log in" : "Create account"}
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={verify}>
            <h3 className="acct-title">Check your email</h3>
            <p className="acct-sub">
              We sent a 6-digit code to <b>{login.to}</b>.
            </p>
            <label className={`acct-otp${err ? " bad" : ""}`}>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="6-digit code"
                autoFocus
                maxLength={6}
                value={otp}
                onChange={(e) => {
                  setErr("");
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                }}
              />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className={i === Math.min(otp.length, 5) ? "cur" : ""}>
                  {otp[i] || ""}
                </span>
              ))}
            </label>
            {err && <p className="acct-err">{err}</p>}
            <button className="acct-cta" type="submit" disabled={otp.length !== 6 || busy}>
              {busy ? "Checking…" : signup ? "Create account" : "Log in"}
            </button>
            <div className="acct-row">
              <button type="button" onClick={() => send()} disabled={wait > 0 || busy}>
                {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogin(null);
                  setErr("");
                }}
              >
                Use another email
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
