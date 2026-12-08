// DEXBOT — poses, expressions and the renderer that turns the shader into
// images. The shader (dexbot.frag) is the model; this file is everything that
// can be asked of it.
//
// It runs the shader in headless Chromium (WebGL2; SwiftShader is enough, no
// GPU needed), in tiles so one long draw call never trips the GPU watchdog,
// then lays the bloom over the result in a 2D canvas.
//
// ⚠️ THE LOOK IS A DECISION. Three concepts were shown (a gem, a dragon, this
// robot), the robot was picked, "buat lebih premium" turned the flat drawing
// into this 3D model, and of its two finishes MIDNIGHT was chosen. Change the
// shape, the finish or the palette only with a new approval.
const fs = require("fs");
const path = require("path");

const FRAG = () => fs.readFileSync(path.join(__dirname, "dexbot.frag"), "utf8");
// The marks beside a sticker ("Z", "?") are set in the brand's display face,
// which the bot already bundles.
const FONT = path.join(__dirname, "..", "..", "bot", "assets", "fonts", "Sora-800.ttf");

// ── arms ───────────────────────────────────────────────────────────────────
// shoulder, elbow, wrist, finger direction — in the robot's own frame, where
// -x is the left of the picture and +z faces the viewer.
const mirror = (arm) => arm.map(([x, y, z]) => [-x, y, z]);
const REST_R = [[0.64, 0, 0.02], [1.0, -0.42, 0.12], [1.12, -0.9, 0.22], [0.14, -0.98, 0.1]];
const LIMP_R = [[0.64, 0, 0.02], [0.92, -0.48, 0.1], [0.98, -0.98, 0.18], [0.05, -1, 0.08]];
const WAVE_R = [[0.64, 0, 0.02], [1.13, -0.14, 0.14], [1.5, 0.5, 0.3], [0.22, 0.97, 0.05]];
const UP_R = [[0.64, 0.02, 0.02], [1.16, 0.2, 0.1], [1.47, 0.88, 0.18], [0.28, 0.96, 0.05]];
const CHEEK_R = [[0.64, 0, 0.02], [1.16, -0.2, 0.3], [1.1, 0.36, 0.6], [-0.12, 0.98, 0.15]];
const PALM_L = [0.12, 0, 1];
const PALM_R = [-0.12, 0, 1];

const BASE = {
  arms: [mirror(WAVE_R), REST_R],
  palm: [PALM_L, PALM_R],
  hand: [0, 0],
  head: [0.1, 0.02, 0.07], // yaw, pitch, roll
  bodyYaw: -0.2,
  lean: [0, 0],
  spread: 0.24,
  eye: 0, mouth: 0, gaze: [0, 0], screen: 0, alert: 0, glow: 1,
  beam: [1, 0.45],
  prop: [0, 0, 0, 0],
  marks: [], // 2D marks drawn beside the figure on a sticker
  // what an animated sticker moves; these are the values of a still
  offset: [0, 0, 0], blink: 0, eyeScale: 1, spin: 0, wave: 0, tear: [0, 1],
  squash: [1, 1, 1], ant: [0, 0], screenT: 0,
};

// Each pose says only what differs from BASE.
const POSES = {
  hello: { label: "GM", note: "Greeting" },
  // both arms down: the still the avatar is cut from, not a sticker
  idle: { label: "Idle", note: "Neutral pose", sticker: false, arms: [mirror(REST_R), REST_R] },
  thumbsup: {
    label: "Nice", note: "Agreement / well done",
    arms: [mirror(REST_R), [[0.64, 0, 0.02], [1.06, -0.4, 0.22], [1.16, -0.1, 0.58], [-1, 0, 0]]],
    palm: [PALM_L, [0, 0, 1]], hand: [0, 2],
    head: [0.04, 0, -0.08], bodyYaw: 0.1, eye: 2, mouth: 1,
  },
  lfg: {
    label: "LFG", note: "Celebration / pump",
    arms: [mirror(UP_R), UP_R], spread: 0.32,
    head: [0, -0.06, 0], bodyYaw: 0, eye: 1, mouth: 1, screen: 2, beam: [1.5, 0.6],
    marks: [["spark", 0.1, 0.2, 0.05], ["spark", 0.9, 0.16, 0.04], ["spark", 0.86, 0.62, 0.028], ["spark", 0.13, 0.66, 0.03]],
  },
  gem: {
    label: "Gem", note: "A good token found",
    arms: [mirror(WAVE_R), [[0.64, 0, 0.02], [1.06, -0.38, 0.24], [1.24, -0.14, 0.56], [0.42, 0.1, 0.9]]],
    palm: [PALM_L, [-0.1, 1, 0]],
    head: [0.26, 0, -0.05], bodyYaw: 0.06, eye: 4, mouth: 4, gaze: [0.02, 0],
    prop: [1.34, 0.44, 0.7, 0.29],
    marks: [["spark", 0.93, 0.3, 0.036], ["spark", 0.7, 0.3, 0.024]],
  },
  moon: {
    label: "To the moon", note: "Price going up",
    arms: [[[-0.64, 0, 0.02], [-1.02, -0.44, -0.02], [-1.2, -0.92, -0.06], [-0.18, -0.98, 0]],
           [[0.64, 0.02, 0.02], [1.18, 0.34, 0.1], [1.5, 1.02, 0.16], [0.3, 0.95, 0.05]]],
    hand: [1, 1], head: [0.06, -0.08, 0.05], bodyYaw: -0.12, lean: [0, -0.3],
    eye: 1, mouth: 1, screen: 2, beam: [2.4, 1.35],
    cam: { tgty: 0.40, fov: 2.95, tgtx: 0.16 },
  },
  alert: {
    label: "Scam alert", note: "Scam or risk warning",
    arms: [[[-0.64, 0, 0.02], [-1.12, -0.2, 0.4], [-1.1, 0.3, 0.86], [0, 1, 0.06]], REST_R],
    palm: [[0, 0, 1], PALM_R], hand: [0, 1], spread: 0.2,
    head: [0, 0.04, 0], bodyYaw: -0.1, eye: 6, mouth: 2, screen: 1, alert: 1,
  },
  sad: {
    label: "Rekt", note: "Loss / failed trade",
    arms: [mirror(LIMP_R), LIMP_R], head: [0, 0.2, 0.1], bodyYaw: 0.1,
    eye: 5, mouth: 3, glow: 0.55, beam: [0.5, 0.3],
  },
  love: {
    label: "Love it", note: "Thanks / appreciation",
    arms: [mirror(CHEEK_R), CHEEK_R], head: [0, 0, 0.07], bodyYaw: 0,
    eye: 3, mouth: 0,
    marks: [["heart", 0.12, 0.2, 0.05, -0.3], ["heart", 0.9, 0.24, 0.04, 0.3], ["heart", 0.82, 0.08, 0.026, 0.15]],
  },
  sleep: {
    label: "GN", note: "Good night / offline",
    arms: [mirror(LIMP_R), LIMP_R], head: [0, 0.12, 0.16], bodyYaw: 0.08,
    eye: 7, mouth: 4, glow: 0.5, beam: [0.4, 0.25],
    marks: [["text", 0.8, 0.2, 0.07, "Z", 0.2], ["text", 0.88, 0.1, 0.05, "Z", 0.2], ["text", 0.94, 0.03, 0.036, "z", 0.2]],
  },
  think: {
    label: "Hmm", note: "Thinking / processing",
    arms: [mirror(REST_R), [[0.64, 0, 0.02], [0.98, -0.46, 0.5], [0.46, 0.16, 0.9], [-0.45, 0.88, 0.1]]],
    palm: [PALM_L, [0, 0, 1]], hand: [0, 1],
    head: [-0.1, -0.04, -0.08], bodyYaw: 0.06, eye: 0, mouth: 5, gaze: [-0.05, 0.06],
    marks: [["text", 0.14, 0.18, 0.09, "?", -0.2]],
  },
};

const pose = (name) => {
  const p = POSES[name];
  if (!p) throw new Error(`no such pose: ${name} (have: ${Object.keys(POSES).join(", ")})`);
  return { ...BASE, ...p, name };
};

// ── camera ─────────────────────────────────────────────────────────────────
const CAMS = {
  hero: { tgtx: 0, tgty: 0.42, fov: 2.85, camx: 0.17, camy: 0.17, dist: 11.5 },
  body: { tgtx: 0, tgty: 0.66, fov: 2.62, camx: 0.12, camy: 0.12, dist: 11.5 },
  head: { tgtx: 0, tgty: 1.36, fov: 1.34, camx: 0.17, camy: 0.17, dist: 11.5 },
  // wider than `head`: the antenna and both ears have to survive a ROUND crop
  avatar: { tgtx: 0, tgty: 1.36, fov: 1.72, camx: 0.17, camy: 0.14, dist: 11.5 },
};
const camera = (c) => {
  const d = [c.camx, c.camy, 1];
  const l = Math.hypot(...d);
  const tgt = [c.tgtx || 0, c.tgty, 0];
  return { tgt, pos: tgt.map((t, i) => t + (d[i] / l) * c.dist), fov: c.fov / c.dist };
};

/**
 * Render a list of jobs in ONE browser (the shader compiles once).
 * job: { name, pose, w, h, aa, kind: "hero" | "cutout" | "sticker", finish, cam, format, quality, size }
 * A job with `u` is one frame of the pose's animation, at that phase of its loop.
 * Returns [{ name, buffer }] — or, given `each`, hands every result to it as it
 * is made and keeps none (an animation is hundreds of frames).
 */
async function render(jobs, { log = () => {}, each = null, cache = null } = {}) {
  const crypto = require("crypto");
  const fragSrc = FRAG();
  if (cache) fs.mkdirSync(cache, { recursive: true });
  // required HERE, not at the top: the pose table is read by a test, and a
  // box without a browser must still be able to load it
  const { chromium } = require("playwright");
  // CHROMIUM_PATH: the convention every browser-driven script here follows,
  // for a box whose installed Chromium is not the one this playwright expects
  const browser = await chromium.launch({
    args: ["--ignore-gpu-blocklist"],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  page.on("pageerror", (e) => log(`[page] ${e.message}`));
  const fontB64 = fs.readFileSync(FONT).toString("base64");

  await page.evaluate(async ({ FRAG, fontB64 }) => {
    const ff = new FontFace("Sora", `url(data:font/ttf;base64,${fontB64})`, { weight: "800" });
    await ff.load();
    document.fonts.add(ff);

    const glc = document.createElement("canvas");
    const gl = glc.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const U = (n) => gl.getUniformLocation(prog, n);

    const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

    const pass = async (W, H, mode, T = 96) => {
      if (glc.width !== W || glc.height !== H) { glc.width = W; glc.height = H; }
      gl.viewport(0, 0, W, H);
      gl.uniform2f(U("uRes"), W, H);
      gl.uniform1i(U("uMode"), mode);
      for (let y = 0; y < H; y += T) for (let x = 0; x < W; x += T) {
        gl.scissor(x, y, Math.min(T, W - x), Math.min(T, H - y));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.finish();
        await new Promise((r) => setTimeout(r, 0));
      }
      const c = canvas(W, H);
      c.getContext("2d").drawImage(glc, 0, 0);
      return c;
    };

    // the little marks a sticker carries beside the figure
    // Effects that are drawn BARE: no white outline, and they may fade. They
    // are light and paper thrown around the figure (confetti, a shock ring, a
    // glint), not part of the sticker's silhouette. A mark of one of these
    // kinds whose last element is "back" is drawn behind the figure.
    const BARE = new Set(["confetti", "ring", "dot", "twinkle", "burst", "arc", "dash"]);

    // `outline` (px): draw each mark as its own white silhouette, grown by that
    // much — but never by more than the mark can carry. A mark of an animation
    // is born from nothing, and under a fixed outline its first frames are a
    // white blob with a speck in it.
    // `layer`: undefined draws the marks that carry an outline; "back" and
    // "front" draw the bare effects of that layer.
    const drawMarks = (ctx, W, marks, alert, outline = 0, layer) => {
      for (const m of marks) {
        const [kind, fx, fy, fs] = m;
        const bare = BARE.has(kind);
        if (layer ? !bare || (m[m.length - 1] === "back") !== (layer === "back") : bare) continue;
        const x = fx * W, y = fy * W, s = fs * W;
        if (!(s > W * 0.004)) continue; // an animated mark is born and gone by its size
        const grow = outline ? Math.min(outline * (kind === "streak" ? 0.6 : 1), s * 0.55) : 0;
        ctx.save();
        ctx.translate(x, y);
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        const paint = (fill, glow, blur) => {
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2; return true; }
          ctx.fillStyle = fill; ctx.shadowColor = glow; ctx.shadowBlur = blur;
          return false;
        };
        const star4 = () => {
          ctx.beginPath();
          ctx.moveTo(0, -s); ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s);
          ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s);
        };
        if (kind === "streak") {
          // the air going past a robot in flight: s is its length, m[4] its width
          ctx.rotate(m[5] || 0);
          const w = (m[4] || 0.01) * W;
          const g = ctx.createLinearGradient(0, -s / 2, 0, s / 2);
          g.addColorStop(0, "#4BFCA6"); g.addColorStop(1, "#22D3EE");
          ctx.strokeStyle = outline ? "#fff" : g;
          ctx.lineWidth = w + grow * 2;
          ctx.beginPath(); ctx.moveTo(0, -s / 2); ctx.lineTo(0, s / 2); ctx.stroke();
        } else if (kind === "spark") {
          ctx.rotate(m[4] || 0);
          const solid = paint(m[5] || "#EFFFFB", m[6] || "#22D3EE", s * 0.6);
          star4();
          ctx.fill();
          if (solid) ctx.stroke();
        } else if (kind === "heart") {
          ctx.rotate(m[4] || 0);
          const solid = paint("#FF4D8D", "#FF4D8D", s * 0.5);
          ctx.beginPath();
          ctx.moveTo(0, s * 0.9);
          ctx.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.2, 0, -s * 0.4);
          ctx.bezierCurveTo(s * 0.7, -s * 1.2, s * 1.5, -s * 0.2, 0, s * 0.9);
          ctx.fill();
          if (solid) ctx.stroke();
          else if (m[5] === "lit") {
            // the light on a heart: what makes it a thing and not a flat shape.
            // Asked for by the animation; a still's hearts stay as they were rendered.
            ctx.shadowBlur = 0; ctx.fillStyle = "rgba(255,255,255,.55)";
            ctx.beginPath(); ctx.ellipse(-s * 0.42, -s * 0.38, s * 0.2, s * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
          }
        } else if (kind === "text") {
          ctx.rotate(m[5] || 0);
          ctx.font = `800 ${s * 1.6}px Sora`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const cols = m[6] || ["#4BFCA6", "#22D3EE"];
          const g = ctx.createLinearGradient(-s, -s, s, s);
          g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
          const solid = paint(g, cols[1], s * 0.4);
          ctx.fillText(m[4], 0, 0);
          if (solid) ctx.strokeText(m[4], 0, 0);
        } else if (kind === "drop") {
          // a tear that has left the face
          const solid = paint("#8FE9FF", "#22D3EE", s * 0.5);
          ctx.beginPath();
          ctx.moveTo(0, -s * 1.5);
          ctx.bezierCurveTo(s * 0.9, -s * 0.2, s, s * 0.9, 0, s);
          ctx.bezierCurveTo(-s, s * 0.9, -s * 0.9, -s * 0.2, 0, -s * 1.5);
          ctx.fill();
          if (solid) ctx.stroke();
          else { ctx.shadowBlur = 0; ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.beginPath(); ctx.arc(-s * 0.3, s * 0.2, s * 0.22, 0, Math.PI * 2); ctx.fill(); }
        } else if (kind === "bubble") {
          // a snore: a film of light with one highlight
          if (outline) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, 0, s + grow * 0.6, 0, Math.PI * 2); ctx.fill(); }
          else {
            const g = ctx.createRadialGradient(-s * 0.3, -s * 0.3, s * 0.1, 0, 0, s);
            g.addColorStop(0, "rgba(210,250,255,.55)"); g.addColorStop(0.75, "rgba(70,200,235,.42)"); g.addColorStop(1, "rgba(34,211,238,.85)");
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = s * 0.13;
            ctx.beginPath(); ctx.arc(0, 0, s * 0.68, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
          }
        } else if (kind === "warn") {
          // a warning sign: a rounded triangle and its mark
          ctx.rotate(m[4] || 0);
          const tri = () => { ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 1.02, s * 0.78); ctx.lineTo(-s * 1.02, s * 0.78); ctx.closePath(); };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = s * 0.3 + grow * 2; tri(); ctx.stroke(); ctx.fill(); }
          else {
            const g = ctx.createLinearGradient(0, -s, 0, s);
            g.addColorStop(0, "#FFE066"); g.addColorStop(1, "#FF8A1F");
            ctx.fillStyle = g; ctx.strokeStyle = "#1A0B0B"; ctx.lineWidth = s * 0.3;
            ctx.shadowColor = "#FF3B3B"; ctx.shadowBlur = s * 0.5;
            tri(); ctx.stroke(); ctx.shadowBlur = 0; ctx.fill();
            ctx.fillStyle = "#1A0B0B";
            ctx.beginPath(); ctx.roundRect(-s * 0.1, -s * 0.42, s * 0.2, s * 0.62, s * 0.1); ctx.fill();
            ctx.beginPath(); ctx.arc(0, s * 0.48, s * 0.12, 0, Math.PI * 2); ctx.fill();
          }
        } else if (kind === "moon") {
          // the moon it is flying to
          ctx.rotate(m[4] || 0);
          const crescent = () => { ctx.beginPath(); ctx.arc(0, 0, s, Math.PI * 0.32, Math.PI * 1.68); ctx.bezierCurveTo(-s * 0.1, -s * 0.52, -s * 0.1, s * 0.52, s * 0.54, s * 0.84); ctx.closePath(); };
          const solid = paint("#FFE9A3", "#FFD34D", s * 0.8);
          crescent(); ctx.fill();
          if (solid) ctx.stroke();
        } else if (kind === "cloud") {
          // a small rain cloud: three lobes on a flat foot
          const lobes = () => {
            ctx.beginPath();
            ctx.arc(-s * 0.55, s * 0.12, s * 0.42, 0, Math.PI * 2);
            ctx.arc(s * 0.02, -s * 0.16, s * 0.56, 0, Math.PI * 2);
            ctx.arc(s * 0.6, s * 0.14, s * 0.4, 0, Math.PI * 2);
            ctx.rect(-s * 0.6, s * 0.05, s * 1.2, s * 0.48);
          };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2; lobes(); ctx.fill(); ctx.stroke(); }
          else {
            const g = ctx.createLinearGradient(0, -s * 0.7, 0, s * 0.55);
            g.addColorStop(0, "#C9D6E6"); g.addColorStop(1, "#5E728C");
            ctx.fillStyle = g; lobes(); ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,.45)";
            ctx.beginPath(); ctx.ellipse(-s * 0.05, -s * 0.38, s * 0.3, s * 0.13, -0.2, 0, Math.PI * 2); ctx.fill();
          }
        } else if (kind === "bulb") {
          // an idea: a lit bulb on its cap
          ctx.rotate(m[4] || 0);
          const glass = () => { ctx.beginPath(); ctx.arc(0, -s * 0.22, s * 0.78, Math.PI * 0.72, Math.PI * 0.28); ctx.lineTo(s * 0.34, s * 0.62); ctx.lineTo(-s * 0.34, s * 0.62); ctx.closePath(); };
          const cap = () => { ctx.beginPath(); ctx.roundRect(-s * 0.32, s * 0.62, s * 0.64, s * 0.38, s * 0.1); };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2; glass(); ctx.fill(); ctx.stroke(); cap(); ctx.fill(); ctx.stroke(); }
          else {
            const g = ctx.createRadialGradient(-s * 0.2, -s * 0.45, s * 0.05, 0, -s * 0.2, s * 0.9);
            g.addColorStop(0, "#FFFFFF"); g.addColorStop(0.35, "#FFF2A8"); g.addColorStop(1, "#FFB020");
            ctx.fillStyle = g; ctx.shadowColor = "#FFD34D"; ctx.shadowBlur = s * 0.9;
            glass(); ctx.fill();
            ctx.shadowBlur = 0; ctx.fillStyle = "#8FA3B8"; cap(); ctx.fill();
            ctx.strokeStyle = "#5E728C"; ctx.lineWidth = s * 0.07;
            ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.76); ctx.lineTo(s * 0.3, s * 0.76); ctx.moveTo(-s * 0.3, s * 0.9); ctx.lineTo(s * 0.3, s * 0.9); ctx.stroke();
          }
        } else if (kind === "caption") {
          // The word the sticker says. Each letter is set on its own, so a hop
          // can run along the word; m[6] is what each letter is doing.
          const [, , , , text, rot, letters, cols, o = {}] = m;
          const chars = [...text];
          let font = s;
          const measure = (px) => { ctx.font = `800 ${px}px Sora`; return chars.map((ch) => ctx.measureText(ch).width + px * 0.035); };
          let ws = measure(font);
          let total = ws.reduce((a, b) => a + b, 0);
          const maxW = (o.maxW || 0.86) * W;
          if (total > maxW) { font *= maxW / total; ws = measure(font); total = ws.reduce((a, b) => a + b, 0); }
          ctx.rotate(rot || 0);
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const ink = font * 0.2;
          const each = (fn) => {
            let x0 = -total / 2;
            chars.forEach((ch, i) => {
              const [dx = 0, dy = 0, sc = 1, r = 0] = letters[i] || [];
              const cx = x0 + ws[i] / 2;
              x0 += ws[i];
              if (ch === " " || !(sc > 0.03)) return;
              ctx.save();
              ctx.translate(cx + dx * W, dy * W); ctx.rotate(r); ctx.scale(sc, sc);
              ctx.transform(1, 0, -0.13, 1, 0, 0); // the type leans into the motion
              fn(ch, sc);
              ctx.restore();
            });
          };
          if (outline) {
            ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff";
            each((ch, sc) => { ctx.lineWidth = ink + (grow * 2) / sc; ctx.strokeText(ch, 0, 0); ctx.fillText(ch, 0, 0); });
          } else {
            ctx.strokeStyle = "#07101D"; ctx.lineWidth = ink;
            each((ch) => ctx.strokeText(ch, 0, 0));
            const g = ctx.createLinearGradient(0, -font * 0.4, 0, font * 0.42);
            g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]);
            ctx.fillStyle = g;
            each((ch) => ctx.fillText(ch, 0, 0));
            if (o.shine >= 0) {
              // a band of light crossing the word, cut to the letters
              const bx = -total / 2 - font * 0.6 + (total + font * 1.2) * o.shine;
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(bx, -font); ctx.lineTo(bx + font * 0.34, -font); ctx.lineTo(bx - font * 0.16, font); ctx.lineTo(bx - font * 0.5, font);
              ctx.closePath(); ctx.clip();
              ctx.fillStyle = "rgba(255,255,255,.85)";
              each((ch) => ctx.fillText(ch, 0, 0));
              ctx.restore();
            }
          }
        } else if (kind === "confetti") {
          const [, , , , rot, col, alpha, flip] = m;
          ctx.globalAlpha = alpha; ctx.rotate(rot); ctx.scale(1, flip);
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.roundRect(-s, -s * 0.55, s * 2, s * 1.1, s * 0.22); ctx.fill();
        } else if (kind === "ring") {
          // a shock ring on the ground the robot hovers over: m[4] its thickness, m[7] how flat it lies
          const [, , , , thick, col, alpha, flat] = m;
          ctx.globalAlpha = alpha; ctx.scale(1, flat || 1);
          ctx.strokeStyle = col; ctx.lineWidth = thick * W;
          ctx.shadowColor = col; ctx.shadowBlur = thick * W * 2;
          ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.stroke();
        } else if (kind === "dot") {
          const [, , , , col, alpha] = m;
          ctx.globalAlpha = alpha;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s);
          g.addColorStop(0, col); g.addColorStop(0.55, col + "aa"); g.addColorStop(1, col + "00");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill();
        } else if (kind === "twinkle") {
          const [, , , , rot, col, alpha] = m;
          ctx.globalAlpha = alpha; ctx.rotate(rot || 0);
          ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = s * 0.9;
          star4(); ctx.fill();
        } else if (kind === "burst") {
          // rays round a point: m[4] how many, m[5] where they start (a share of the radius)
          const [, , , , n, inner, col, alpha, rot, wide] = m;
          ctx.globalAlpha = alpha; ctx.rotate(rot || 0);
          ctx.strokeStyle = col; ctx.lineWidth = (wide || 0.008) * W;
          ctx.shadowColor = col; ctx.shadowBlur = s * 0.12;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2, r1 = s * (k % 2 ? 0.82 : 1);
            ctx.beginPath(); ctx.moveTo(Math.cos(a) * s * inner, Math.sin(a) * s * inner); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.stroke();
          }
        } else if (kind === "dash") {
          // a short stroke: a drop of rain. s is its length
          const [, , , , rot, col, alpha, wide] = m;
          ctx.globalAlpha = alpha; ctx.rotate(rot || 0);
          ctx.strokeStyle = col; ctx.lineWidth = (wide || 0.007) * W;
          ctx.beginPath(); ctx.moveTo(0, -s / 2); ctx.lineTo(0, s / 2); ctx.stroke();
        } else if (kind === "arc") {
          // a line of motion: part of a circle
          const [, , , , a0, a1, wide, col, alpha] = m;
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = col; ctx.lineWidth = (wide || 0.008) * W;
          ctx.beginPath(); ctx.arc(0, 0, s, a0, a1); ctx.stroke();
        }
        ctx.restore();
      }
    };

    window.renderJob = async (job) => {
      const { w: W, h: H, aa, kind, finish, P, cam } = job;
      gl.uniform1i(U("uAA"), aa);
      gl.uniform3fv(U("uCamPos"), cam.pos);
      gl.uniform3fv(U("uCamTgt"), cam.tgt);
      gl.uniform1f(U("uFov"), cam.fov);
      gl.uniform1i(U("uFinish"), finish);
      gl.uniform3fv(U("uPose"), P.arms.flat(2));
      gl.uniform3fv(U("uPalm"), P.palm.flat());
      gl.uniform1iv(U("uHand"), P.hand);
      gl.uniform3fv(U("uHeadRot"), P.head);
      gl.uniform1f(U("uBodyYaw"), P.bodyYaw);
      gl.uniform2fv(U("uLean"), P.lean);
      gl.uniform1f(U("uSpread"), P.spread);
      gl.uniform1i(U("uEye"), P.eye);
      gl.uniform1i(U("uMouth"), P.mouth);
      gl.uniform2fv(U("uGaze"), P.gaze);
      gl.uniform1i(U("uScreen"), P.screen);
      gl.uniform1i(U("uAlert"), P.alert);
      gl.uniform1f(U("uGlow"), P.glow);
      gl.uniform2fv(U("uBeam"), kind === "sticker" && !job.keepBeam ? [P.beam[0] * 0.55, P.beam[1]] : P.beam);
      gl.uniform4fv(U("uProp"), P.prop);
      gl.uniform3fv(U("uOffset"), P.offset);
      gl.uniform1f(U("uBlink"), P.blink);
      gl.uniform1f(U("uEyeScale"), P.eyeScale);
      gl.uniform1f(U("uSpin"), P.spin);
      gl.uniform1f(U("uWave"), P.wave);
      gl.uniform2fv(U("uTear"), P.tear);
      gl.uniform3fv(U("uSquash"), P.squash);
      gl.uniform2fv(U("uAnt"), P.ant);
      gl.uniform1f(U("uScreenT"), P.screenT);

      const hero = kind === "hero";
      // The emissive pass is only ever seen blurred (it is the bloom), so a
      // frame of an animation renders it smaller: a quarter of the rays.
      const es = job.emisScale || 1;
      const fromPng = async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = canvas(img.width, img.height);
        c.getContext("2d").drawImage(img, 0, 0);
        return c;
      };
      // The two passes are the slow part (the march) and depend only on the
      // POSE; everything after them is 2D. With a cache, a frame whose pose
      // was already marched is composited from the kept passes, so changing a
      // caption or an effect costs no march at all. A frame that IS marched
      // takes the same road (through the PNG), or the two would differ by a
      // rounding in the half-transparent pixels.
      let beauty, emis, kept = null;
      if (job.passes) { beauty = await fromPng(job.passes.b); emis = await fromPng(job.passes.e); }
      else {
        beauty = await pass(W, H, hero ? 0 : 2, job.tile);
        emis = await pass(Math.round(W * es), Math.round(H * es), hero ? 1 : 3, job.tile);
        if (job.keepPasses) { kept = { b: beauty.toDataURL("image/png"), e: emis.toDataURL("image/png") }; beauty = await fromPng(kept.b); emis = await fromPng(kept.e); }
      }
      const out = canvas(W, H);
      const ctx = out.getContext("2d");
      ctx.drawImage(beauty, 0, 0);
      ctx.globalCompositeOperation = "lighter";
      const k = kind === "sticker" ? 0.7 : 1;
      for (const [blur, alpha] of [[W * 0.003, 0.34], [W * 0.01, 0.24], [W * 0.03, 0.17 * k], [W * 0.075, 0.1 * k]]) {
        ctx.filter = `blur(${blur}px)`;
        ctx.globalAlpha = alpha;
        ctx.drawImage(emis, 0, 0, W, H);
      }
      ctx.filter = "none"; ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      if (hero) {
        ctx.globalCompositeOperation = "multiply";
        const g = ctx.createRadialGradient(W / 2, H * 0.48, W * 0.3, W / 2, H * 0.5, W * 0.8);
        g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#5a6474");
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = "source-over";
      }
      let final = out;

      if (kind === "cutout" && job.marks) drawMarks(ctx, W, P.marks, P.alert);

      if (kind === "sticker") {
        // A sticker sits on whatever colour the chat happens to be, and this
        // robot is dark: without a light outline it vanishes on a dark theme.
        // The outline is a hard cut of what is opaque, grown outwards. A still
        // is rendered at twice its final size, so scaling it down smooths that
        // cut. A frame of an animation is rendered AT its final size, so the
        // outline alone is built at twice the size (maskScale) and scaled down.
        const M = job.maskScale || 1;
        const MW = W * M, MH = H * M;
        const solid = canvas(MW, MH);
        const sx = solid.getContext("2d");
        sx.imageSmoothingQuality = "high";
        sx.drawImage(beauty, 0, 0, MW, MH);
        // a still's marks are grown with the figure; a frame's marks each carry
        // their own outline (see drawMarks), drawn onto the grown shape below
        if (!job.markOutline) drawMarks(sx, MW, P.marks, P.alert);
        drawMarks(ctx, W, P.marks, P.alert);
        const id = sx.getImageData(0, 0, MW, MH);
        const d = id.data;
        for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] > 120 ? 255 : 0; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a; }
        sx.putImageData(id, 0, 0);
        const grown = canvas(MW, MH);
        const gx = grown.getContext("2d");
        const r = MW * (job.stroke || 0.017);
        for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; gx.drawImage(solid, Math.cos(a) * r, Math.sin(a) * r); }
        gx.drawImage(solid, 0, 0);
        if (job.markOutline) drawMarks(gx, MW, P.marks, P.alert, r);
        ctx.imageSmoothingQuality = "high";
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(grown, 0, 0, W, H);
        ctx.globalCompositeOperation = "destination-over";
        ctx.drawImage(grown, 0, 0, W, H);
        // the bare effects: behind the outlined figure, then in front of it
        drawMarks(ctx, W, P.marks, P.alert, 0, "back");
        ctx.globalCompositeOperation = "source-over";
        drawMarks(ctx, W, P.marks, P.alert, 0, "front");
      }

      if (kind === "avatar") {
        // the head on the brand's dark ground, safe for a round crop
        const av = canvas(W, H);
        const ax = av.getContext("2d");
        const g = ax.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H / 2, W * 0.75);
        g.addColorStop(0, "#163457"); g.addColorStop(0.55, "#0B1626"); g.addColorStop(1, "#070B12");
        ax.fillStyle = g; ax.fillRect(0, 0, W, H);
        const halo = ax.createRadialGradient(W / 2, H * 0.47, 0, W / 2, H * 0.47, W * 0.46);
        halo.addColorStop(0, "rgba(34,211,238,.20)"); halo.addColorStop(1, "rgba(34,211,238,0)");
        ax.fillStyle = halo; ax.fillRect(0, 0, W, H);
        // full bleed: the body runs off the bottom edge instead of ending in mid-air
        ax.drawImage(out, 0, 0);
        final = av;
      }

      if (job.size && job.size !== W) {
        const sc = canvas(job.size, Math.round((job.size * H) / W));
        const cx = sc.getContext("2d");
        cx.imageSmoothingQuality = "high";
        cx.drawImage(final, 0, 0, sc.width, sc.height);
        final = sc;
      }
      return { frame: final.toDataURL(job.format || "image/png", job.quality), kept };
    };
  }, { FRAG: fragSrc, fontB64 });

  const results = [];
  let marched = 0;
  for (const job of jobs) {
    const t0 = Date.now();
    // required here: motion.js is built on this file's pose table
    const P = job.u === undefined ? pose(job.pose || "hello") : { ...require("./motion").frameAt(job.pose, job.u), name: job.pose };
    const base = CAMS[job.camera || (job.kind === "hero" ? "hero" : "body")];
    const cam = camera({ ...base, ...(job.camera ? {} : P.cam || {}), ...(job.cam || {}) });
    const spec = {
      w: job.w, h: job.h || job.w, aa: job.aa || 1, kind: job.kind || "cutout", finish: job.finish ?? 1,
      P, cam, format: job.format, quality: job.quality, size: job.size, marks: job.marks, stroke: job.stroke,
      // an animation sets its own flame; a still sticker's is turned down, except the one in flight
      keepBeam: P.name === "moon" || job.u !== undefined,
      tile: job.tile, emisScale: job.emisScale, maskScale: job.maskScale, markOutline: job.markOutline,
    };
    // the passes are named by everything that reaches the shader, and by the shader itself
    let files = null;
    if (cache) {
      const { marks, label, note, sticker, name, ...pose3d } = P;
      const key = crypto.createHash("sha1").update(fragSrc).update(JSON.stringify([spec.w, spec.h, spec.aa, spec.kind, spec.finish, cam, spec.keepBeam, spec.emisScale, pose3d])).digest("hex");
      files = { b: path.join(cache, `${key}.b.png`), e: path.join(cache, `${key}.e.png`) };
      if (fs.existsSync(files.b) && fs.existsSync(files.e)) spec.passes = { b: `data:image/png;base64,${fs.readFileSync(files.b).toString("base64")}`, e: `data:image/png;base64,${fs.readFileSync(files.e).toString("base64")}` };
      else spec.keepPasses = true;
    }
    const out = await page.evaluate((j) => window.renderJob(j), spec);
    if (out.kept) {
      marched++;
      for (const k of ["b", "e"]) { fs.writeFileSync(files[k] + ".tmp", Buffer.from(out.kept[k].split(",")[1], "base64")); fs.renameSync(files[k] + ".tmp", files[k]); }
    }
    const result = { name: job.name, buffer: Buffer.from(out.frame.split(",")[1], "base64"), job };
    if (each) await each(result); else results.push(result);
    log(`${job.name}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  if (cache) log(`marched ${marched} of ${jobs.length} frame(s); the rest came from ${cache}`);
  await browser.close();
  return results;
}

/** The poses that are stickers, in the order the pack lists them. */
const stickerPoses = () => Object.keys(POSES).filter((n) => POSES[n].sticker !== false);

module.exports = { POSES, BASE, CAMS, ARMS: { REST_R, LIMP_R, WAVE_R, UP_R, CHEEK_R }, mirror, pose, render, stickerPoses };
