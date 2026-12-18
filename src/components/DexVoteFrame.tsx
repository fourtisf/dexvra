"use client";

import { useEffect, useRef, useState } from "react";
import { appSrc, DEXVOTE_APP_PATH, isTelegramLaunch, pageUrl, readMessage } from "@/lib/dexvoteEmbed";
import { OPEN_LOGIN_EVENT } from "@/lib/account";

/**
 * DexVote inside dexvra.io: the site's own rail and header around it, the app
 * (dexvote/, live DexRank, voting, Telegram sign-in) in a frame that grows to
 * its content, so the page scrolls as one.
 */
export function DexVoteFrame() {
  const [src, setSrc] = useState<string | null>(null);
  const [height, setHeight] = useState(1400);
  const ref = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const { search, hash } = window.location;
    // Telegram opens the Mini App alone, with its launch data in the hash.
    if (isTelegramLaunch(search, hash)) {
      window.location.replace(`${DEXVOTE_APP_PATH}${search}${hash}`);
      return;
    }
    setSrc(appSrc(search));
    window.history.replaceState(null, "", pageUrl(new URLSearchParams(search).get("view")));

    const onMessage = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow) return;
      const m = readMessage(e.origin, window.location.origin, e.data);
      if (!m) return;
      if (m.type === "height") setHeight(m.height);
      else if (m.type === "login") window.dispatchEvent(new CustomEvent(OPEN_LOGIN_EVENT, { detail: m.mode }));
      else window.history.replaceState(null, "", pageUrl(m.view));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <section className="view dexvote-view">
      {src && (
        <iframe
          ref={ref}
          src={src}
          title="DexVote — vote your token to the top"
          className="dexvote-frame"
          style={{ height }}
          allow="clipboard-write"
        />
      )}
    </section>
  );
}
