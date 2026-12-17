// Thin client for the DexVote API. Same origin in production; Vite proxies /api in dev.
const SESSION_KEY = "dexvote.session";

export const tg = typeof window !== "undefined" ? window.Telegram?.WebApp : null;
// The SDK is loaded everywhere; only a real Mini App launch carries initData.
export const inTelegram = Boolean(tg && tg.initData);

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
  } catch {
    return null;
  }
}
export function setSession(s) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

function authHeaders() {
  if (inTelegram) return { "X-Telegram-Init-Data": tg.initData };
  const s = getSession();
  return s?.token ? { Authorization: `Bearer ${s.token}` } : {};
}

async function call(path, { method = "GET", body } = {}) {
  // A GET carries the time: no cache in between (dexvra.io's service worker once
  // answered /leaderboard from its cache for ever) can hold an old board.
  const url = `${import.meta.env.BASE_URL}api${path}`;
  const fresh = method === "GET" ? `${url}${url.includes("?") ? "&" : "?"}_=${Date.now()}` : url;
  const res = await fetch(fresh, {
    method,
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    Object.assign(err, { status: res.status, code: data.code, secondsLeft: data.secondsLeft });
    throw err;
  }
  return data;
}

/** The board's push stream (Server-Sent Events). */
export const liveUrl = () => `${import.meta.env.BASE_URL}api/live`;

export const api = {
  meta: () => call("/meta"),
  period: () => call("/period"),
  leaderboard: () => call(`/leaderboard?limit=100`),
  cooldowns: (keys) => call(`/me/cooldowns?keys=${encodeURIComponent(keys.join(","))}`),
  vote: (tokenKey) => call("/vote", { method: "POST", body: { tokenKey } }),
  login: (widgetData) => call("/auth/telegram", { method: "POST", body: widgetData }),
  // Auto vote: the signed-in voter's OWN vote for one token, cast once every round.
  autoVote: () => call("/me/autovote"),
  setAutoVote: (tokenKey) => call("/me/autovote", { method: "PUT", body: { tokenKey } }),
  clearAutoVote: () => call("/me/autovote", { method: "DELETE" }),
};
