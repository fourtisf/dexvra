"use client";

// Log in / Sign up in the site header, beside Connect Wallet. The account is
// DexVote's: email + password (the address is proved once with a mailed code),
// or Telegram (@dexvrabot sends a one-time code). Email needs SMTP on the server;
// /meta says whether it is there, and without it the box offers Telegram only,
// never a form that can only answer "Accounts are not set up yet". See src/lib/account.ts.
import { useCallback, useEffect, useState } from "react";
import {
  ACCOUNT_API,
  OPEN_LOGIN_EVENT,
  SESSION_KEY,
  accountName,
  looksLikeEmail,
  parseSession,
  passwordProblem,
  type AccountSession,
  type LoginMode,
} from "@/lib/account";
import { useApp } from "./AppState";
import { Logo } from "./Logo";
import { BRAND_NAME } from "@/config/brand";

interface AccountMeta {
  emailAccounts: boolean;
  telegramLogin: boolean;
  botUsername: string;
}

/** What the account API can do right now (null until it answers). */
function useAccountMeta(): AccountMeta | null {
  const [meta, setMeta] = useState<AccountMeta | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`${ACCOUNT_API}/meta?_=${Date.now()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((m) => {
        if (!live) return;
        setMeta({
          // An older server has no flag: assume email, as before.
          emailAccounts: m.emailAccounts !== false,
          telegramLogin: Boolean(m.telegramLogin ?? m.webLogin),
          botUsername: String(m.botUsername || ""),
        });
      })
      .catch(() => live && setMeta({ emailAccounts: true, telegramLogin: false, botUsername: "" }));
    return () => {
      live = false;
    };
  }, []);
  return meta;
}

async function post(path: string, body: unknown) {
  const res = await fetch(`${ACCOUNT_API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || `HTTP ${res.status}`), {
      code: data.code as string | undefined,
      secondsLeft: data.secondsLeft as number | undefined,
    });
  }
  return data;
}

export function AccountLogin() {
  const { toast } = useApp();
  const [session, setSession] = useState<AccountSession | null>(null);
  const [open, setOpen] = useState<"" | LoginMode>("");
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
    // A logout inside the framed DexVote app (another document, same origin) lands here.
    const on = (e: StorageEvent) => (e.key === null || e.key === SESSION_KEY) && read();
    // The framed DexVote app has no login box of its own: its buttons open this one.
    const ask = (e: Event) => setOpen((e as CustomEvent<LoginMode>).detail === "signup" ? "signup" : "login");
    window.addEventListener("storage", on);
    window.addEventListener(OPEN_LOGIN_EVENT, ask);
    return () => {
      window.removeEventListener("storage", on);
      window.removeEventListener(OPEN_LOGIN_EVENT, ask);
    };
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
const MailIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="m4 8 8 5.500L20 8" />
  </svg>
);
const PlaneIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M21.5 4.5 2.800 11.700c-.9.400-.9 1.600.1 1.900l4.600 1.400 1.800 5.600c.3.800 1.300 1 1.900.4l2.600-2.500 4.800 3.500c.7.500 1.700.1 1.900-.7l3-14.600c.2-1-.8-1.800-1.700-1.400z" />
    <path d="m7.500 15 10-7.500" />
  </svg>
);
const LockIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <rect x="5" y="10.500" width="14" height="9.500" rx="2.500" />
    <path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" />
  </svg>
);

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  placeholder: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <label className="acct-field">
      <span>{label}</span>
      <div className="acct-input">
        <LockIcon />
        <input type={show ? "text" : "password"} autoComplete={autoComplete} placeholder={placeholder} value={value} maxLength={128} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="acct-eye" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"}>
          {show ? "Hide" : "Show"}
        </button>
      </div>
    </label>
  );
}

type View = LoginMode | "reset";

function LoginModal({
  mode,
  onMode,
  onClose,
  onDone,
}: {
  mode: LoginMode;
  onMode: (m: LoginMode) => void;
  onClose: () => void;
  onDone: (s: AccountSession) => void;
}) {
  const [reset, setReset] = useState(false); // "Forgot password?" inside the Log in tab
  const view: View = mode === "login" && reset ? "reset" : mode;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [login, setLogin] = useState<{ code: string; secret: string; to: string; via: "email" | "telegram"; url?: string } | null>(null);
  const meta = useAccountMeta();
  const emailOn = !meta || meta.emailAccounts;
  const tgOn = Boolean(meta && meta.telegramLogin);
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

  const go = (m: LoginMode, forgot = false) => {
    setErr("");
    setPassword("");
    setConfirm("");
    setLogin(null);
    setReset(forgot);
    onMode(m);
  };

  // What stops the form, in the person's words; "" when it can be sent.
  const blocked = !looksLikeEmail(email)
    ? " "
    : view === "login"
      ? password
        ? ""
        : " "
      : passwordProblem(password) || (view === "signup" && confirm !== password ? (confirm ? "The two passwords do not match." : " ") : "");

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || blocked) return;
    setBusy(true);
    setErr("");
    try {
      if (view === "login") {
        const r = await post("/auth/login", { email: email.trim(), password });
        return onDone({ token: r.token, user: { ...r.user, id: String(r.user.id) } });
      }
      const l = await post("/auth/email", { email: email.trim(), password, mode: view });
      setLogin({ code: l.code, secret: l.secret, to: l.to, via: "email" });
      setOtp("");
      setWait(60);
    } catch (x) {
      const er = x as Error & { secondsLeft?: number; code?: string };
      if (er.code === "WAIT" && er.secondsLeft) setWait(er.secondsLeft);
      setErr(er.message || "Network error. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // Telegram: the bot sends the 6-digit code to the person who presses Start on the link.
  const viaTelegram = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const l = await post("/auth/link", {});
      setLogin({ code: l.code, secret: l.secret, to: meta?.botUsername ? `@${meta.botUsername}` : "the bot", via: "telegram", url: l.url });
      setOtp("");
      // Opening Telegram is the next step; a blocked pop-up still leaves the button on the next screen.
      try {
        window.open(l.url, "_blank", "noopener");
      } catch {
        /* the link button below does the same */
      }
    } catch (x) {
      setErr((x as Error).message || "Network error. Try again.");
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
      else if (r.status === "pending") setErr(`Open ${login.to} and press Start first: it sends you the code.`);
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

  const title = view === "signup" ? "Create your account" : view === "reset" ? "Reset your password" : "Welcome back";
  const sub =
    view === "signup"
      ? `One account for ${BRAND_NAME} and DexVote.`
      : view === "reset"
        ? "Enter your email and a new password. We email you a code to confirm it."
        : "Log in with your email and password.";
  const cta = view === "signup" ? "Create account" : view === "reset" ? "Send confirmation code" : "Log in";

  return (
    <div className="modal-ov on" onClick={onClose}>
      <div className="modal acct-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="acct-brand">
          <Logo size={34} gid="dxvAcct" />
          <span>{BRAND_NAME}</span>
        </div>
        {!login && !emailOn ? (
          <div>
            <h3 className="acct-title">{mode === "signup" ? "Create your account" : "Welcome back"}</h3>
            <p className="acct-sub">
              {tgOn
                ? `Sign in with Telegram: ${meta?.botUsername ? `@${meta.botUsername}` : "our bot"} sends you a one-time code. Your account is made the first time you sign in.`
                : "Sign-in is not available right now. Try again later."}
            </p>
            {err && <p className="acct-err">{err}</p>}
            {tgOn && (
              <button className="acct-cta acct-tg" type="button" onClick={viaTelegram} disabled={busy}>
                <PlaneIcon />
                {busy ? "One moment…" : "Continue with Telegram"}
              </button>
            )}
            <p className="acct-note">Email sign-up opens soon.</p>
          </div>
        ) : !login ? (
          <form onSubmit={submit}>
            {view !== "reset" && (
              <div className="acct-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={view === "login"} className={view === "login" ? "on" : ""} onClick={() => go("login")}>
                  Log in
                </button>
                <button type="button" role="tab" aria-selected={view === "signup"} className={view === "signup" ? "on" : ""} onClick={() => go("signup")}>
                  Create account
                </button>
              </div>
            )}
            <h3 className="acct-title">{title}</h3>
            <p className="acct-sub">{sub}</p>
            <label className="acct-field">
              <span>Email address</span>
              <div className="acct-input">
                <MailIcon />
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
            <PasswordField
              label={view === "reset" ? "New password" : "Password"}
              value={password}
              onChange={(v) => {
                setErr("");
                setPassword(v);
              }}
              autoComplete={view === "login" ? "current-password" : "new-password"}
              placeholder={view === "login" ? "Your password" : "At least 8 characters"}
            />
            {view === "signup" && (
              <PasswordField
                label="Confirm password"
                value={confirm}
                onChange={(v) => {
                  setErr("");
                  setConfirm(v);
                }}
                autoComplete="new-password"
                placeholder="Type it again"
              />
            )}
            {view === "login" && (
              <div className="acct-forgot">
                <button type="button" onClick={() => go("login", true)}>
                  Forgot password?
                </button>
              </div>
            )}
            {(err || (blocked.trim() && password)) && <p className="acct-err">{err || blocked}</p>}
            <button className="acct-cta" type="submit" disabled={busy || Boolean(blocked)}>
              {busy ? "One moment…" : cta}
            </button>
            {view === "signup" && <p className="acct-note">We email you a 6-digit code to confirm the address. Your email is never shown publicly.</p>}
            {tgOn && view !== "reset" && (
              <>
                <div className="acct-or">
                  <span>or</span>
                </div>
                <button className="acct-alt acct-tg" type="button" onClick={viaTelegram} disabled={busy}>
                  <PlaneIcon />
                  Continue with Telegram
                </button>
              </>
            )}
            <p className="acct-switch">
              {view === "signup" ? "Already have an account?" : view === "reset" ? "Remembered it?" : `New to ${BRAND_NAME}?`}{" "}
              <button type="button" onClick={() => go(view === "login" ? "signup" : "login")}>
                {view === "login" ? "Create account" : "Log in"}
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={verify}>
            <h3 className="acct-title">{login.via === "telegram" ? "Get your code in Telegram" : "Check your email"}</h3>
            {login.via === "telegram" ? (
              <p className="acct-sub">
                Open <b>{login.to}</b> and press <b>Start</b>. It sends you a 6-digit code: enter it here.
              </p>
            ) : (
              <p className="acct-sub">
                We sent a 6-digit code to <b>{login.to}</b>. Enter it to {view === "reset" ? "set your new password" : "finish creating your account"}.
              </p>
            )}
            {login.via === "telegram" && login.url && (
              <a className="acct-alt acct-tg" href={login.url} target="_blank" rel="noopener noreferrer">
                <PlaneIcon />
                Open {login.to}
              </a>
            )}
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
              {busy ? "Checking…" : login.via === "telegram" ? "Sign in" : view === "reset" ? "Set new password" : "Create account"}
            </button>
            <div className="acct-row">
              {login.via === "email" && (
                <button type="button" onClick={() => submit()} disabled={wait > 0 || busy}>
                  {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLogin(null);
                  setErr("");
                }}
              >
                Back
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
