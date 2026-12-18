# DexVote videos

## Intro

An 8-second animated intro (1800×782, 30fps, H.264 Main profile MP4 with a silent audio track so every player opens it), an original design:

1. Light streaks rush into the centre over a perspective grid and the facets of a 3D
   Dexvra diamond fly in and lock together, with a shockwave, light rays and sparkles.
2. The spinning diamond becomes the icon of the **DexVote** wordmark (masked letter
   reveal, light sweep, "Vote · Rank · Trend"), then the lockup rises into a header.
3. A frosted-glass token card tilts in with a running gradient border: the logo on a
   spinning ring, a "LIVE ON DEXVOTE" chip, a big **$TICKER**, name · chain.
4. The **Dexvote** button gets pressed: ripple, "✓ Dexvoted", "+1 vote" and a burst of
   little diamonds.

The diamond is a real 3D mesh (projected, depth-sorted and lit per facet on a canvas).
Everything is drawn in `scene.html` as a pure function of time (`render(t)`), so every
frame is deterministic. `render.js` steps through the frames with Playwright/Chromium and
pipes them to ffmpeg.

```bash
node video/render.js --logo ./logo.png --ticker PTY --name "Pitaya" --chain Solana --out video/out/dexvote-PTY.mp4
```

| Option | Default | |
|---|---|---|
| `--logo` | — | token logo, a file path or http(s) URL (square works best) |
| `--ticker` | — | symbol, with or without `$` |
| `--name` | — | token name under the ticker (optional) |
| `--chain` | — | chain under the ticker (optional) |
| `--fps` | `30` | `60` is smoother but some phones refuse it |
| `--scale` | `1` | `2` renders 3600×1564 |
| `--still` | off | also writes a PNG of the last frame |

Needs Playwright with Chromium and ffmpeg (libx264). A render takes about 1.5 minutes at 30fps.
The Inter Display fonts are bundled in `fonts/` (SIL Open Font License, see `fonts/LICENSE-Inter.txt`).

## ACTIVATED loop

`--scene activated` renders a 5-second square loop (1080×1080, 30fps, no audio, so Telegram's
`sendAnimation` plays it like a GIF). A switch whose knob is a transparent 3D Dexvra diamond rolls from OFF to ON and lights up blue
with a shockwave and a burst of blue diamonds, then **ACTIVATED** rises in, with "for [logo] $TICKER"
underneath. It starts and ends on the same dark frame, so the loop has no visible seam.

```bash
node video/render.js --scene activated --logo ./logo.png --ticker PTY --out video/out/activated-PTY.mp4
node video/render.js --scene activated --out video/out/activated.mp4   # no token: "Vote · Rank · Trend"
```

## Vote clip

Every vote banner, reminder, trending alert and channel mirror shows the token's OWN intro (`scene.html`: the
diamond becomes the DexVote logo, then the token's card, "+1", Dexvoted). A token without a logo gets a monogram.

Until a token's intro is rendered (or while the renderer is down), the generic clip `server/assets/vote.mp4` is
posted. It is the same intro's opening with no token: the diamond becomes the DexVote logo and holds (6 s, 960px,
no audio), so every vote looks the same:

```bash
node video/render.js --scene brand --gif --out server/assets/vote.mp4
```

`--scene vote` (the older square diamond "+1" loop, `scene-vote.html`) still renders but is no longer used.
