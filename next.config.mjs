/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  // src/instrumentation.ts — the boot line. Next 14.2 still gates register()
  // behind this flag; without it the file is silently ignored, which is the
  // same failure mode as the banner it replaces.
  experimental: { instrumentationHook: true },
  // Baseline response headers, on every route. Deliberately NOT a full
  // Content-Security-Policy: the pages load Google Fonts, inline JSON-LD and a
  // DexScreener embed, and a CSP that blocks one of them breaks the site in a
  // way only a browser shows. What is here cannot break a page:
  //   · frame-ancestors / X-Frame-Options — nobody may frame dexvra.io or the
  //     admin panel (clickjacking a logged-in admin is the case that matters);
  //   · nosniff — a response is what its content-type says it is;
  //   · HSTS — the site is served over TLS, so a browser that has seen it once
  //     never tries plain http again. No includeSubDomains: a subdomain this
  //     repo does not know about must not be forced onto https by it.
  async headers() {
    return [
      {
        // The CSP is for PAGES only: /api/logo and /api/media send a stricter
        // sandbox CSP of their own, and a config header must not replace it.
        source: "/((?!api/|dexvote(?:/|$)).*)",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" }],
      },
      {
        // DexVote (/dexvote, proxied below) is a Telegram Mini App: Telegram's
        // web client frames it, and DexVote sends its own frame-ancestors.
        source: "/((?!dexvote(?:/|$)).*)",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=15552000" },
        ],
      },
    ];
  },
  // DexVote (dexvote/, PM2 `dexvote`, port 8080) is served at dexvra.io/dexvote.
  // The path is forwarded intact: DexVote mounts its site under the path of its
  // PUBLIC_URL (https://dexvra.io/dexvote). beforeFiles, so no page can take it.
  async rewrites() {
    const origin = (process.env.DEXVOTE_ORIGIN || "http://127.0.0.1:8080").replace(/\/+$/, "");
    return {
      beforeFiles: [
        // /dexvote ITSELF is a page of this site (src/app/(site)/dexvote): the rail and
        // header around DexVote, which it frames at /dexvote/app. Everything BELOW it
        // (the app, its API, its assets) is DexVote's. `:path+`, not `:path*`: the
        // star also matches "/dexvote" and would hand the page to DexVote.
        { source: "/dexvote/:path+", destination: `${origin}/dexvote/:path+` },
      ],
    };
  },
};

export default nextConfig;
