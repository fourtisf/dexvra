import Link from "next/link";
import {
  BOT_URL,
  BRAND_NAME,
  SUPPORT_EMAIL,
  SUPPORT_MAILTO,
  TELEGRAM_HANDLE,
  TELEGRAM_LISTING_URL,
  TELEGRAM_TRENDING_URL,
  TELEGRAM_URL,
  X_HANDLE,
  X_LISTING_HANDLE,
  X_LISTING_URL,
  X_URL,
  YOUTUBE_HANDLE,
  YOUTUBE_URL,
  INSTAGRAM_HANDLE,
  INSTAGRAM_URL,
} from "@/config/brand";
import { TELEGRAM_GROUP_URL } from "@/config/socials";
import { Logo } from "./Logo";
import { SocialIcon } from "./SocialIcon";

/**
 * The site's foot (2026-12-17, "perbaiki buat profesional"): who we are and
 * where to follow, then four short columns, then the legal line.
 *
 * Every entry is a real destination. "Docs" and "API" used to stand here as
 * greyed text with no page behind them; they come back when the pages exist.
 * The support ADDRESS is its own label, so a reader who cannot open a mail
 * client can still read it and copy it.
 */
type Item = { label: string; href: string; ext?: boolean };

const COLS: { title: string; items: Item[] }[] = [
  {
    title: "Markets",
    items: [
      { label: "Trending", href: "/" },
      { label: "New listings", href: "/new-listings" },
      { label: "Gainers & losers", href: "/trending" },
      { label: "Leaderboard", href: "/leaderboard" },
      { label: "DexVote", href: "/dexvote" },
    ],
  },
  {
    title: "For projects",
    items: [
      { label: "List your token", href: BOT_URL, ext: true },
      { label: "Advertise", href: "/advertise" },
      { label: "Get verified", href: "/verified" },
      { label: "Safety scan", href: "/scanner" },
    ],
  },
  {
    title: "Telegram",
    items: [
      { label: "Announcements", href: TELEGRAM_URL, ext: true },
      { label: "Listing alerts", href: TELEGRAM_LISTING_URL, ext: true },
      { label: "Trending channel", href: TELEGRAM_TRENDING_URL, ext: true },
      { label: `${BRAND_NAME} bot`, href: BOT_URL, ext: true },
    ],
  },
  {
    title: "Social",
    items: [
      { label: `X ${X_HANDLE}`, href: X_URL, ext: true },
      { label: `X ${X_LISTING_HANDLE}`, href: X_LISTING_URL, ext: true },
      { label: "YouTube", href: YOUTUBE_URL, ext: true },
      { label: "Instagram", href: INSTAGRAM_URL, ext: true },
    ],
  },
];

const FOLLOW = [
  { kind: "telegram", href: TELEGRAM_URL, label: `Telegram ${TELEGRAM_HANDLE}` },
  { kind: "x", href: X_URL, label: `X ${X_HANDLE}` },
  { kind: "youtube", href: YOUTUBE_URL, label: `YouTube ${YOUTUBE_HANDLE}` },
  { kind: "instagram", href: INSTAGRAM_URL, label: `Instagram ${INSTAGRAM_HANDLE}` },
] as const;

export function SiteFooter() {
  return (
    <footer className="sfoot">
      <div className="sfoot-top">
        <div className="sfoot-brand">
          <Link href="/" className="sfoot-logo" aria-label={`${BRAND_NAME} home`}>
            <Logo size={30} gid="dxvFootMark" />
            <span>{BRAND_NAME}</span>
          </Link>
          <p>Multi-chain token listings, live market data and community voting in one place.</p>
          <div className="sfoot-soc" aria-label={`Follow ${BRAND_NAME}`}>
            {FOLLOW.map((f) => (
              <a key={f.kind} href={f.href} target="_blank" rel="noopener noreferrer" title={f.label} aria-label={f.label}>
                <SocialIcon kind={f.kind} />
              </a>
            ))}
          </div>
        </div>
        {COLS.map((c) => (
          <nav className="sfoot-col" key={c.title} aria-label={c.title}>
            <h3>{c.title}</h3>
            {c.items.map((i) =>
              i.ext ? (
                <a key={i.label} href={i.href} target="_blank" rel="noopener noreferrer">
                  {i.label}
                </a>
              ) : (
                <Link key={i.label} href={i.href}>
                  {i.label}
                </Link>
              ),
            )}
          </nav>
        ))}
        {/* 2026-12-18, "Add Support column": the address used to sit only in the legal line, small and grey. */}
        <nav className="sfoot-col" aria-label="Support">
          <h3>Support</h3>
          <a href={SUPPORT_MAILTO}>{SUPPORT_EMAIL}</a>
          <a href={TELEGRAM_GROUP_URL} target="_blank" rel="noopener noreferrer">
            Community group
          </a>
        </nav>
      </div>
      <div className="sfoot-bar">
        <span>© 2026 {BRAND_NAME}. Do your own research: nothing here is financial advice.</span>
      </div>
    </footer>
  );
}
