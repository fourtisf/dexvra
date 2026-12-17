// dexvra.io/dexvote is a page of dexvra.io — its rail, header and ticker — and
// DexVote itself (dexvote/, port 8080) is framed inside it at /dexvote/app.
// These are the rules of that hand-over, pure so a test can call them.

/** Where DexVote is served (next.config.mjs forwards /dexvote/<anything> to it). */
export const DEXVOTE_APP_PATH = "/dexvote/app";

/** Query keys the page passes on to the app: the tab, and a Login Widget redirect. */
const PASS = ["view", "id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];

/** A Telegram Mini App launch (BotFather's URL may still be /dexvote): it opens the app alone. */
export function isTelegramLaunch(search: string, hash: string): boolean {
  return /tgWebApp/.test(hash) || /tgWebApp/.test(search);
}

/** The frame's src for this page's query. */
export function appSrc(search: string): string {
  const q = new URLSearchParams(search);
  const out = new URLSearchParams();
  for (const k of PASS) {
    const v = q.get(k);
    if (v) out.set(k, v);
  }
  out.set("embed", "1");
  return `${DEXVOTE_APP_PATH}?${out.toString()}`;
}

/** This page's own address after the hand-over: the tab only (a login's hash never stays in the bar). */
export function pageUrl(view: string | null): string {
  return view && view !== "round" ? `/dexvote?view=${encodeURIComponent(view)}` : "/dexvote";
}

export type DexVoteMessage = { type: "height"; height: number } | { type: "view"; view: string } | { type: "login"; mode: "login" | "signup" };

/** A message from the frame, trusted only from our own origin and in our own shape. */
export function readMessage(origin: string, expected: string, data: unknown): DexVoteMessage | null {
  if (origin !== expected || !data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.source !== "dexvote") return null;
  if (d.type === "height" && typeof d.height === "number" && Number.isFinite(d.height) && d.height > 0) {
    return { type: "height", height: Math.min(Math.ceil(d.height), 20000) };
  }
  if (d.type === "view" && typeof d.view === "string" && /^[a-z]{1,16}$/.test(d.view)) {
    return { type: "view", view: d.view };
  }
  // The app has no login box of its own: it asks the page for the site's.
  if (d.type === "login") return { type: "login", mode: d.mode === "signup" ? "signup" : "login" };
  return null;
}
