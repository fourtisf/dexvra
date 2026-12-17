// DexVote inside dexvra.io. The website opens at https://dexvra.io/dexvote, a page of
// dexvra.io itself (its sidebar, header and ticker) that frames this app at
// /dexvote/app. The Telegram Mini App opens this app directly.
//
//   framed, not in Telegram  → "embedded": no page background, links leave the frame,
//                              the frame is told our height and the tab on screen
//   top level at /app        → a browser landed here (an old link, the Login Widget):
//                              go to the dexvra.io page, which frames us again
//   in Telegram              → the Mini App, untouched
import { inTelegram } from "./api.js";

const BASE = import.meta.env.BASE_URL; // "/dexvote/" under dexvra.io, "/" at a bare origin

export const framed = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true; // a cross-origin parent: framed
  }
})();

export const embedded = framed && !inTelegram;

/** The app's own path (what dexvra.io frames). */
export const appPath = `${BASE}app`;

/** The dexvra.io page (the shell). No trailing slash under a path. */
export const shellPath = BASE.replace(/\/+$/, "") || "/";

const telegramLaunch = () => /tgWebApp/.test(window.location.hash) || /tgWebApp/.test(window.location.search);

/** Tell the dexvra.io page something (same origin only). */
export function tellShell(msg) {
  if (!embedded) return;
  try {
    window.parent.postMessage({ source: "dexvote", ...msg }, window.location.origin);
  } catch {
    /* the parent is gone */
  }
}

/** Runs before React renders. Returns false when the page is being replaced. */
export function setupEmbed() {
  const atApp = window.location.pathname.replace(/\/+$/, "") === appPath.replace(/\/+$/, "");
  if (!framed && !inTelegram && atApp && !telegramLaunch() && shellPath !== appPath) {
    const q = new URLSearchParams(window.location.search);
    q.delete("embed");
    const qs = q.toString();
    window.location.replace(`${shellPath}${qs ? `?${qs}` : ""}`);
    return false;
  }
  if (!embedded) return true;
  document.documentElement.classList.add("dv-embed");
  // Links open on dexvra.io, never inside the frame (a token page in a frame is a page in a page).
  const base = document.createElement("base");
  base.target = "_top";
  document.head.appendChild(base);
  const post = () => tellShell({ type: "height", height: Math.ceil(document.documentElement.scrollHeight) });
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(post).observe(document.documentElement);
  window.addEventListener("load", post);
  trackViewport();
  post();
  return true;
}

/**
 * Where the reader's screen is, in this frame's own coordinates. The frame is as
 * tall as the whole board, so `position: fixed` inside it means "the middle of the
 * board", not the middle of the screen: the login box opened off screen. The page
 * is the same origin, so the frame can ask; CSS reads --dv-vt / --dv-vh.
 */
function trackViewport() {
  const root = document.documentElement;
  let queued = false;
  const measure = () => {
    queued = false;
    try {
      const frame = window.frameElement;
      const vh = window.parent.innerHeight;
      if (!frame || !vh) return;
      const top = Math.max(0, -frame.getBoundingClientRect().top);
      root.style.setProperty("--dv-vt", `${Math.max(0, Math.min(top, root.scrollHeight - vh))}px`);
      root.style.setProperty("--dv-vh", `${vh}px`);
    } catch {
      /* not our origin: the CSS fallback (the frame's own box) stays */
    }
  };
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(measure);
  };
  try {
    // capture: dexvra.io may scroll an inner element, and scroll does not bubble
    window.parent.addEventListener("scroll", later, { passive: true, capture: true });
    window.parent.addEventListener("resize", later, { passive: true });
  } catch {
    /* see above */
  }
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(later).observe(root);
  measure();
}
