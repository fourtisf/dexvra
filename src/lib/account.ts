// The dexvra.io account: ONE account with DexVote. Logging in here uses DexVote's
// own email-code API (/dexvote/api, forwarded by next.config.mjs) and keeps the
// session where the framed DexVote app reads it, so a login on either side signs
// the other in too. Pure helpers, so a test can call them.

export const SESSION_KEY = "dexvote.session";
export const ACCOUNT_API = "/dexvote/api";

export interface AccountUser {
  id: string;
  username?: string;
  first_name?: string;
}
export interface AccountSession {
  token: string;
  user: AccountUser;
}

/** A stored session, or null for anything that is not one (the key is shared with another app). */
export function parseSession(raw: string | null): AccountSession | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<AccountSession> | null;
    if (!s || typeof s.token !== "string" || !s.token || !s.user || typeof s.user !== "object") return null;
    if (typeof s.user.id !== "string" && typeof s.user.id !== "number") return null;
    return { token: s.token, user: { ...s.user, id: String(s.user.id) } };
  } catch {
    return null;
  }
}

/** What the header shows for a signed-in person. */
export function accountName(u: AccountUser): string {
  return u.username ? `@${u.username}` : u.first_name || "Account";
}

export const looksLikeEmail = (s: string): boolean => /^\S+@\S+\.\S+$/.test(s.trim());

export type LoginMode = "login" | "signup";

/** The framed DexVote app asks the page to open the account box with this window event (detail: LoginMode). */
export const OPEN_LOGIN_EVENT = "dexvra:open-login";

export const PASSWORD_MIN = 8;
/** "" when the password can be used, else what is wrong with it. The server has the same rule and the last word. */
export function passwordProblem(pw: string): string {
  if (!pw) return " ";
  if (pw.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for the password.`;
  if (pw.length > 128) return "Use at most 128 characters for the password.";
  return "";
}
