# DexVote intro video

A 6-second, 60fps animated intro (1800×782, H.264 MP4):

1. **DexVote** types in with a light sweep, then shrinks into a glowing glass pill.
2. A 3D **Dexvra** coin flips up, shows the diamond, tilts and whips away in a flash.
3. The token's logo pops in on a spinning gradient ring, with a particle burst,
   **$TICKER** and "is live on DexVote" underneath.

Everything is drawn in `scene.html` as a pure function of time (`render(t)`), so every
frame is deterministic. `render.js` steps through the frames with Playwright/Chromium and
pipes them to ffmpeg.

```bash
node video/render.js --logo ./logo.png --ticker PTY --out video/out/dexvote-PTY.mp4 --still
```

| Option | Default | |
|---|---|---|
| `--logo` | — | token logo, a file path or http(s) URL (square works best) |
| `--ticker` | — | symbol, with or without `$` |
| `--tagline` | `is live on DexVote` | line under the ticker; `""` hides it |
| `--fps` | `60` | |
| `--scale` | `1` | `2` renders 3600×1564 |
| `--still` | off | also writes a PNG of the last frame |

Needs Playwright with Chromium and ffmpeg (libx264). A render takes about 2 minutes at 60fps.
The Inter Display fonts are bundled in `fonts/` (SIL Open Font License, see `fonts/LICENSE-Inter.txt`).
