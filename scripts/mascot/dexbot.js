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
  // the props a scene puts in its hands (see KIT); a still carries none
  kit: [], handS: [1, 1], flame: [0, 0, 0], eyeT: 0,
};

// The props the shader can draw (dexbot.frag sdKit), by name. A prop is
// { id, frame: "body" | "head" | "world", pos, size, rot: [yaw, pitch, roll], x: [4 numbers] }.
// A siren, a cap or a top hat ON the head takes the antenna's place. A prop in
// the world (a rug) stays where it is when the robot moves.
const KIT = { mug: 1, rocket: 2, shades: 3, siren: 4, heart: 5, cap: 6, magnifier: 7, coin: 8, trophy: 9, tophat: 10, megaphone: 11, phone: 12, button: 13, rug: 14 };
const KIT_ON_HEAD_TOP = new Set(["siren", "cap", "tophat"]);
const FRAMES = { body: 0, head: 1, world: 2 };
// the four slots the shader holds, as uniforms: ids, frames, places, turns, what each is doing
function kitUniforms(kit = []) {
  if (kit.length > 4) throw new Error(`a scene holds at most four props, and this one has ${kit.length}`);
  const slot = (i) => kit[i];
  const id = [0, 1, 2, 3].map((i) => { const k = slot(i); if (!k) return 0; if (!KIT[k.id]) throw new Error(`no such prop: ${k.id}`); return KIT[k.id]; });
  const frame = [0, 1, 2, 3].map((i) => { const f = slot(i) && slot(i).frame; if (f && FRAMES[f] === undefined) throw new Error(`no such frame: ${f}`); return f ? FRAMES[f] : 0; });
  const pos = [0, 1, 2, 3].flatMap((i) => (slot(i) ? [...slot(i).pos, slot(i).size ?? 1] : [0, 0, 0, 1]));
  const rot = [0, 1, 2, 3].flatMap((i) => (slot(i) ? slot(i).rot || [0, 0, 0] : [0, 0, 0]));
  const x = [0, 1, 2, 3].flatMap((i) => { const v = (slot(i) && slot(i).x) || []; return [0, 1, 2, 3].map((j) => v[j] || 0); });
  // only a hat that is ON the head takes the antenna's place: a top hat in a hand leaves it standing
  const antOn = kit.some((k) => KIT_ON_HEAD_TOP.has(k.id) && k.frame === "head") ? 0 : 1;
  return { id, frame, pos, rot, x, antOn };
}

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
  // the second ten. A still carries no prop (the props belong to the
  // animation), so each says its thing with its face and its arms.
  wagmi: {
    label: "WAGMI", note: "We're all gonna make it",
    arms: [mirror(REST_R), UP_R], hand: [0, 1],
    head: [0.1, -0.04, 0.05], bodyYaw: -0.06, eye: 13, mouth: 1, screen: 2,
    marks: [["spark", 0.86, 0.14, 0.04], ["spark", 0.14, 0.3, 0.03]],
  },
  hodl: {
    label: "HODL", note: "Holding on through the dip",
    arms: [[[-0.64, 0, 0.02], [-1.06, -0.36, 0.42], [-0.62, -0.32, 1.02], [0.85, 0.25, 0.35]], [[0.64, 0, 0.02], [1.06, -0.36, 0.42], [0.62, -0.32, 1.02], [-0.85, 0.25, 0.35]]],
    hand: [1, 1], head: [0, 0.06, 0.04], bodyYaw: 0, eye: 11, mouth: 2, screen: 0,
  },
  gg: {
    label: "GG", note: "Good game / well played",
    arms: [mirror(UP_R), UP_R], hand: [1, 1], spread: 0.3,
    head: [0.08, -0.08, -0.04], bodyYaw: -0.06, eye: 4, mouth: 1, screen: 4,
    marks: [["spark", 0.12, 0.18, 0.045], ["spark", 0.88, 0.2, 0.04]],
  },
  ser: {
    label: "Ser", note: "Polite nod / greeting a fellow trader",
    arms: [[[-0.64, 0, 0.02], [-1.12, -0.28, 0.12], [-0.86, -0.7, 0.32], [0.6, -0.3, 0.4]], [[0.64, 0, 0.02], [1.1, -0.28, 0.4], [1.12, -0.3, 0.72], [0.92, 0.25, 0.3]]],
    palm: [PALM_L, [-0.1, 1, 0.2]], hand: [1, 0],
    head: [0.1, 0.06, 0.08], bodyYaw: -0.1, eye: 2, mouth: 0,
  },
  bignews: {
    label: "Big news", note: "An announcement",
    arms: [[[-0.64, 0.02, 0.02], [-1.2, 0.06, 0.04], [-1.74, 0.2, 0.1], [-0.95, 0.3, 0.05]], [[0.64, 0, 0.02], [0.9, -0.3, 0.5], [0.4, 0.42, 0.92], [-0.45, 0.88, 0.1]]],
    hand: [0, 0], head: [0.12, -0.06, 0.02], bodyYaw: -0.12, eye: 8, mouth: 1, screen: 1,
    marks: [["text", 0.86, 0.22, 0.06, "!", 0.2]],
  },
  lol: {
    label: "LOL", note: "That's funny",
    arms: [mirror(CHEEK_R), [[0.64, 0, 0.02], [1.0, -0.4, 0.4], [0.42, -0.62, 0.86], [-0.8, -0.2, 0.55]]],
    hand: [0, 0], head: [-0.06, -0.12, 0.1], bodyYaw: 0.1, eye: 11, mouth: 1,
    marks: [["text", 0.14, 0.2, 0.05, "HA", -0.3], ["text", 0.86, 0.26, 0.04, "HA", 0.3]],
  },
  wow: {
    label: "Wow", note: "Amazed / impressive",
    arms: [mirror(CHEEK_R), CHEEK_R], head: [0, -0.06, 0], bodyYaw: 0,
    eye: 4, mouth: 4, screen: 2,
    marks: [["spark", 0.12, 0.2, 0.04], ["spark", 0.88, 0.18, 0.045]],
  },
  buythedip: {
    label: "Buy the dip", note: "A buying opportunity",
    arms: [mirror(REST_R), [[0.64, 0.02, 0.02], [1.1, 0.26, 0.16], [1.26, 0.98, 0.3], [0.1, 0.99, 0.05]]],
    // the up arrow, not the candles: a still has no motion to draw a chart with (screenT is 0)
    hand: [0, 1], head: [0.08, -0.02, 0.03], bodyYaw: -0.1, eye: 10, mouth: 1, screen: 2,
  },
  rugpulled: {
    label: "Rug pulled", note: "A project that took the money",
    arms: [mirror(UP_R), UP_R], spread: 0.32, head: [0, 0.14, 0.06], bodyYaw: 0.05,
    eye: 12, mouth: 3, screen: 6,
  },
  thankyou: {
    label: "Thank you", note: "Gratitude",
    arms: [mirror(CHEEK_R), CHEEK_R], head: [0, 0.14, 0.06], bodyYaw: 0,
    eye: 1, mouth: 0, screen: 3,
    marks: [["heart", 0.14, 0.22, 0.045, -0.3], ["heart", 0.86, 0.2, 0.04, 0.3]],
  },  newlisting: {
    label: "New listing", note: "A token just listed on Dexvra",
    arms: [mirror(WAVE_R), UP_R], hand: [0, 0], spread: 0.3,
    head: [0.06, -0.06, 0.04], bodyYaw: -0.06, eye: 4, mouth: 1, screen: 0,
    marks: [["spark", 0.12, 0.2, 0.045], ["spark", 0.88, 0.16, 0.05], ["spark", 0.84, 0.62, 0.03]],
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
    const BARE = new Set(["confetti", "ring", "dot", "twinkle", "burst", "arc", "dash", "holo", "bill", "coin", "steam", "sweep"]);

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
        } else if (kind === "pow") {
          // a comic-book burst with a word in it: m[4] the word, m[5] its turn, m[6] [light, dark] ink, m[7] spikes
          const [, , , , word, rot, ink = ["#FFF6C2", "#FFB020"], spikes = 14] = m;
          ctx.rotate(rot || 0);
          const star = (r) => {
            ctx.beginPath();
            for (let k = 0; k < spikes * 2; k++) {
              const a = (k / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
              const rr = (k % 2 ? 0.68 + 0.08 * Math.sin(k * 2.3) : 1) * r;
              ctx.lineTo(Math.cos(a) * rr * 1.18, Math.sin(a) * rr * 0.86);
            }
            ctx.closePath();
          };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = s * 0.08 + grow * 2; star(s); ctx.stroke(); ctx.fill(); }
          else {
            const g = ctx.createRadialGradient(0, -s * 0.2, s * 0.1, 0, 0, s * 1.1);
            g.addColorStop(0, ink[0]); g.addColorStop(1, ink[1]);
            ctx.fillStyle = g; ctx.strokeStyle = "#07101D"; ctx.lineWidth = s * 0.08;
            star(s); ctx.stroke(); ctx.fill();
            ctx.font = `800 ${s * 0.62}px Sora`;
            const tw = ctx.measureText(word).width;
            const k = Math.min(1, (s * 1.7) / tw);
            ctx.save(); ctx.scale(k, k); ctx.transform(1, 0, -0.13, 1, 0, 0);
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.lineWidth = s * 0.12; ctx.strokeStyle = "#07101D"; ctx.strokeText(word, 0, s * 0.03);
            ctx.fillStyle = "#FFFFFF"; ctx.fillText(word, 0, s * 0.03);
            ctx.restore();
          }
        } else if (kind === "holo") {
          // A hologram the robot projects: a dark glass panel with a lit edge,
          // scan lines and a word or a chart on it. m[4] its height (a share of
          // the frame), m[5] how far it has opened (0 → 1), m[6] what is on it:
          // { text, typed (0..1), chart: "up" | "crash", drawn (0..1), theme: "cyan" | "red", from: [x, y], flicker }
          const [, , , , hh, open, o = {}] = m;
          const red = o.theme === "red";
          const edge = red ? "#FF4D4D" : "#2FE3C8", glow = red ? "#FF2B2B" : "#22D3EE";
          const w = s, h = hh * W * Math.max(open, 0.02);
          const fl = 1 - (o.flicker || 0);
          ctx.globalAlpha = fl;
          if (o.from) {
            // the projector's light, from the hand to the panel's foot
            const fx2 = o.from[0] * W - x, fy2 = o.from[1] * W - y;
            const g = ctx.createLinearGradient(fx2, fy2, 0, h / 2);
            g.addColorStop(0, red ? "rgba(255,60,60,.55)" : "rgba(47,227,200,.55)"); g.addColorStop(1, red ? "rgba(255,60,60,.04)" : "rgba(47,227,200,.04)");
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.moveTo(fx2 - w * 0.02, fy2); ctx.lineTo(-w / 2, h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(fx2 + w * 0.02, fy2); ctx.closePath(); ctx.fill();
          }
          const rr = Math.min(w, h) * 0.12;
          const panel = () => { ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, rr); };
          const bg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
          bg.addColorStop(0, red ? "rgba(60,6,10,.86)" : "rgba(4,30,44,.86)"); bg.addColorStop(1, red ? "rgba(26,2,6,.9)" : "rgba(2,14,26,.9)");
          ctx.fillStyle = bg; ctx.shadowColor = glow; ctx.shadowBlur = w * 0.08; panel(); ctx.fill();
          ctx.shadowBlur = w * 0.03; ctx.strokeStyle = edge; ctx.lineWidth = Math.max(1.5, w * 0.014); panel(); ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.save(); panel(); ctx.clip();
          // scan lines, and the line of light that opens it
          ctx.fillStyle = red ? "rgba(255,90,90,.07)" : "rgba(80,255,220,.07)";
          for (let yy = -h / 2; yy < h / 2; yy += Math.max(3, W * 0.008)) ctx.fillRect(-w / 2, yy, w, Math.max(1, W * 0.003));
          if (open < 1) { ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(-w / 2, h / 2 - Math.max(2, W * 0.006), w, Math.max(2, W * 0.006)); }
          // header: three lights and a rule
          const hy = -h / 2 + hh * W * 0.14;
          if (open > 0.6) {
            [0, 1, 2].forEach((k) => { ctx.fillStyle = [edge, "#FFD34D", red ? "#FFB0B0" : "#8B7CFF"][k]; ctx.beginPath(); ctx.arc(-w / 2 + w * (0.08 + 0.06 * k), hy, w * 0.018, 0, Math.PI * 2); ctx.fill(); });
            ctx.fillStyle = edge + "55"; ctx.fillRect(-w / 2 + w * 0.3, hy - 1, w * 0.62, Math.max(1, W * 0.003));
          }
          if (o.text && open > 0.5) {
            const n = Math.ceil([...o.text].length * (o.typed ?? 1));
            const shown = [...o.text].slice(0, n).join("");
            let fs2 = hh * W * (o.textSize || 0.5);
            ctx.font = `800 ${fs2}px Sora`;
            const tw = ctx.measureText(o.text).width;
            if (tw > w * 0.84) { fs2 *= (w * 0.84) / tw; ctx.font = `800 ${fs2}px Sora`; }
            ctx.textAlign = "left"; ctx.textBaseline = "middle";
            const fullW = ctx.measureText(o.text).width;
            const tx = -fullW / 2, ty = hh * W * 0.08;
            const g = ctx.createLinearGradient(0, ty - fs2 / 2, 0, ty + fs2 / 2);
            g.addColorStop(0, red ? "#FFE7A8" : "#E9FFF8"); g.addColorStop(1, red ? "#FF3B3B" : "#2FE3C8");
            ctx.fillStyle = g; ctx.shadowColor = glow; ctx.shadowBlur = fs2 * 0.35;
            ctx.fillText(shown, tx, ty);
            ctx.shadowBlur = 0;
            if ((o.typed ?? 1) < 1 && o.cursor) { const cw = ctx.measureText(shown).width; ctx.fillStyle = edge; ctx.fillRect(tx + cw + fs2 * 0.06, ty - fs2 * 0.38, fs2 * 0.1, fs2 * 0.76); }
          }
          if (o.chart && open > 0.5) {
            // a price line over a faint grid: up and away, or up and then off a cliff
            const crash = o.chart === "crash", dip = o.chart === "dip";
            // a dip: down hard, a bottom, and back up past where it started
            const pts = crash ? [0.15, 0.3, 0.24, 0.45, 0.4, 0.58, 0.52, 0.74, 0.1, 0.02] : dip ? [0.62, 0.7, 0.5, 0.34, 0.12, 0.06, 0.24, 0.5, 0.7, 0.92] : [0.08, 0.16, 0.12, 0.3, 0.26, 0.44, 0.4, 0.62, 0.58, 0.9];
            const L = -w / 2 + w * 0.08, R2 = w / 2 - w * 0.08, T = -h / 2 + hh * W * 0.26, B = h / 2 - hh * W * 0.1;
            ctx.strokeStyle = (red ? "#FF6B6B" : "#2FE3C8") + "22"; ctx.lineWidth = 1;
            for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(L, T + ((B - T) * k) / 4); ctx.lineTo(R2, T + ((B - T) * k) / 4); ctx.stroke(); }
            const drawn = o.drawn ?? 1;
            const N = pts.length - 1;
            const upto = drawn * N;
            const P2 = (i) => [L + ((R2 - L) * i) / N, B - (B - T) * pts[i]];
            const path2 = [];
            for (let i = 0; i <= Math.floor(upto); i++) path2.push(P2(i));
            if (upto < N) { const i = Math.floor(upto), f = upto - i; const a = P2(i), b = P2(i + 1); path2.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); }
            const lineCol = (i) => ((crash && i >= N - 1) || (dip && pts[i] < pts[i - 1]) ? "#FF3B4E" : red ? "#FF6B6B" : "#4BFCA6");
            // the area under the line
            if (path2.length > 1) {
              const ga = ctx.createLinearGradient(0, T, 0, B);
              const sinking = (crash && drawn > 0.85) || (dip && drawn < 0.6);
              ga.addColorStop(0, sinking ? "rgba(255,59,78,.35)" : "rgba(75,252,166,.35)"); ga.addColorStop(1, "rgba(75,252,166,0)");
              ctx.fillStyle = ga; ctx.beginPath(); ctx.moveTo(path2[0][0], B);
              path2.forEach((q) => ctx.lineTo(q[0], q[1])); ctx.lineTo(path2[path2.length - 1][0], B); ctx.closePath(); ctx.fill();
            }
            ctx.lineWidth = Math.max(2, w * 0.02); ctx.lineJoin = "round"; ctx.lineCap = "round";
            for (let i = 1; i < path2.length; i++) {
              ctx.strokeStyle = lineCol(i); ctx.shadowColor = lineCol(i); ctx.shadowBlur = w * 0.03;
              ctx.beginPath(); ctx.moveTo(path2[i - 1][0], path2[i - 1][1]); ctx.lineTo(path2[i][0], path2[i][1]); ctx.stroke();
            }
            ctx.shadowBlur = 0;
            if (path2.length) { const e = path2[path2.length - 1]; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(e[0], e[1], w * 0.022, 0, Math.PI * 2); ctx.fill(); }
            if (o.label) {
              ctx.font = `800 ${hh * W * 0.17}px Sora`; ctx.textAlign = "right"; ctx.textBaseline = "top";
              const at = o.labelAt ?? 0.85;
              ctx.fillStyle = (crash && drawn > 0.85) || (dip && drawn < 0.6) || o.labelRed ? "#FF5A6A" : "#4BFCA6";
              ctx.fillText(drawn > at ? o.label : "", R2, -h / 2 + hh * W * 0.2);
            }
          }
          if (o.stripes && open > 0.5) {
            // hazard stripes along the foot of an alarm
            const sh = hh * W * 0.13, sy = h / 2 - sh;
            ctx.save(); ctx.beginPath(); ctx.rect(-w / 2, sy, w, sh); ctx.clip();
            ctx.fillStyle = "#FFC93C"; ctx.fillRect(-w / 2, sy, w, sh);
            ctx.fillStyle = "#1A0B0B";
            for (let xx = -w / 2 - sh + ((o.stripes * sh * 2) % (sh * 2)); xx < w / 2 + sh; xx += sh * 2) { ctx.beginPath(); ctx.moveTo(xx, sy + sh); ctx.lineTo(xx + sh, sy); ctx.lineTo(xx + sh * 2, sy); ctx.lineTo(xx + sh, sy + sh); ctx.closePath(); ctx.fill(); }
            ctx.restore();
          }
          ctx.restore();
          // corner brackets
          ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = Math.max(1.5, w * 0.012);
          const cb = w * 0.07;
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx2, sy2]) => {
            ctx.beginPath(); ctx.moveTo(sx2 * w / 2 - sx2 * 0, sy2 * h / 2 - sy2 * cb); ctx.lineTo(sx2 * w / 2, sy2 * h / 2); ctx.lineTo(sx2 * w / 2 - sx2 * cb, sy2 * h / 2); ctx.stroke();
          });
        } else if (kind === "bill") {
          // a banknote in the air: m[4] its turn, m[5] its flip (the note seen edge-on at 0), m[6] how solid
          const [, , , , rot, flip = 1, alpha = 1] = m;
          ctx.globalAlpha = alpha; ctx.rotate(rot || 0); ctx.scale(1, flip);
          const w2 = s * 2, h2 = s * 1.05;
          const g = ctx.createLinearGradient(-w2 / 2, -h2 / 2, w2 / 2, h2 / 2);
          g.addColorStop(0, flip > 0 ? "#7BF2A9" : "#3FBF79"); g.addColorStop(1, flip > 0 ? "#26A464" : "#17734A");
          ctx.fillStyle = g; ctx.shadowColor = "rgba(0,0,0,.35)"; ctx.shadowBlur = s * 0.3; ctx.shadowOffsetY = s * 0.15;
          ctx.beginPath(); ctx.roundRect(-w2 / 2, -h2 / 2, w2, h2, s * 0.12); ctx.fill();
          ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
          ctx.strokeStyle = "rgba(10,70,40,.7)"; ctx.lineWidth = s * 0.07;
          ctx.beginPath(); ctx.roundRect(-w2 / 2 + s * 0.13, -h2 / 2 + s * 0.13, w2 - s * 0.26, h2 - s * 0.26, s * 0.08); ctx.stroke();
          ctx.fillStyle = "rgba(220,255,235,.9)"; ctx.beginPath(); ctx.arc(0, 0, h2 * 0.3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#16824F"; ctx.font = `800 ${h2 * 0.46}px Sora`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("$", 0, h2 * 0.03);
        } else if (kind === "coin") {
          // a coin turning in the air, the Dexvra gem struck on its face: m[4] its turn, m[5] how solid
          const [, , , , spin = 0, alpha = 1] = m;
          ctx.globalAlpha = alpha;
          const c = Math.cos(spin), wv = Math.max(Math.abs(c), 0.08);
          // the rim, seen as it turns
          ctx.fillStyle = "#B8761B";
          ctx.beginPath(); ctx.ellipse(s * 0.12 * Math.sign(c || 1) * (1 - wv), 0, s * wv, s, 0, 0, Math.PI * 2); ctx.fill();
          const g = ctx.createLinearGradient(-s, -s, s, s);
          g.addColorStop(0, "#FFF2B0"); g.addColorStop(0.5, "#FFC93C"); g.addColorStop(1, "#E28B12");
          ctx.fillStyle = g; ctx.shadowColor = "#FFD34D"; ctx.shadowBlur = s * 0.5;
          ctx.beginPath(); ctx.ellipse(0, 0, s * wv, s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.shadowBlur = 0;
          ctx.save(); ctx.scale(wv, 1);
          ctx.strokeStyle = "rgba(150,90,10,.6)"; ctx.lineWidth = s * 0.1; ctx.beginPath(); ctx.arc(0, 0, s * 0.74, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "rgba(150,90,10,.75)";
          ctx.beginPath(); ctx.moveTo(-s * 0.36, -s * 0.18); ctx.lineTo(-s * 0.2, -s * 0.36); ctx.lineTo(s * 0.2, -s * 0.36); ctx.lineTo(s * 0.36, -s * 0.18); ctx.lineTo(0, s * 0.42); ctx.closePath(); ctx.fill();
          ctx.restore();
        } else if (kind === "steam") {
          // a wisp off something hot: m[4] where along its rise it is, m[5] how solid
          const [, , , , ph = 0, alpha = 1] = m;
          ctx.globalAlpha = alpha;
          const g = ctx.createLinearGradient(0, 0, 0, -s);
          g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.3, "rgba(240,252,255,.8)"); g.addColorStop(1, "rgba(240,252,255,0)");
          ctx.strokeStyle = g; ctx.lineWidth = s * 0.13; ctx.lineCap = "round";
          ctx.beginPath();
          for (let k = 0; k <= 16; k++) { const v = k / 16; const xx = Math.sin(v * 5.5 + ph * 6.283) * s * 0.12 * (0.4 + v); k ? ctx.lineTo(xx, -v * s) : ctx.moveTo(xx, 0); }
          ctx.stroke();
        } else if (kind === "sweep") {
          // a siren's beam swinging round: m[4] which way it points, m[5] its colour, m[6] how bright, m[7] how wide (radians)
          const [, , , , ang = 0, col = "#FF3B3B", alpha = 1, spread = 0.35] = m;
          ctx.globalAlpha = alpha; ctx.rotate(ang);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s);
          g.addColorStop(0, col + "cc"); g.addColorStop(0.5, col + "44"); g.addColorStop(1, col + "00");
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, s, -spread, spread); ctx.closePath(); ctx.fill();
        } else if (kind === "banner") {
          // a cloth banner trailing behind, with the words on it: m[4] the words,
          // m[5] the wave's phase, m[6] [light, dark] ink, m[7] which way it trails (radians)
          const [, , , , words, ph = 0, ink = ["#D6FFEF", "#2FE3C8"], dir = Math.PI] = m;
          ctx.rotate(dir);
          const chars = [...words];
          const L2 = s, H2 = s * 0.2, rope = s * 0.12;
          const wv = (u) => Math.sin(u * 7.5 - ph * 6.283) * H2 * 0.32 * (0.25 + u);
          const top = [], bot = [];
          for (let k = 0; k <= 32; k++) { const u = k / 32, xx = rope + u * L2; top.push([xx, -H2 / 2 + wv(u)]); bot.push([xx, H2 / 2 + wv(u) * 1.05]); }
          const shape = () => { ctx.beginPath(); top.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); [...bot].reverse().forEach((q) => ctx.lineTo(q[0], q[1])); ctx.closePath(); };
          if (outline) {
            ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2;
            shape(); ctx.fill(); ctx.stroke();
            ctx.lineWidth = s * 0.012 + grow * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(rope, -H2 / 2 + wv(0)); ctx.moveTo(0, 0); ctx.lineTo(rope, H2 / 2 + wv(0)); ctx.stroke();
          } else {
            ctx.strokeStyle = "#8FA3B8"; ctx.lineWidth = s * 0.012;
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(rope, -H2 / 2 + wv(0)); ctx.moveTo(0, 0); ctx.lineTo(rope, H2 / 2 + wv(0)); ctx.stroke();
            const g = ctx.createLinearGradient(0, -H2 / 2, 0, H2 / 2);
            g.addColorStop(0, "#0E2236"); g.addColorStop(1, "#06111F");
            ctx.fillStyle = g; shape(); ctx.fill();
            ctx.strokeStyle = ink[1]; ctx.lineWidth = s * 0.01; shape(); ctx.stroke();
            // the folds: light and shade across the cloth
            for (let k = 0; k < 32; k++) {
              const u = (k + 0.5) / 32, sl = Math.cos(u * 7.5 - ph * 6.283);
              ctx.fillStyle = sl > 0 ? `rgba(255,255,255,${0.07 * sl})` : `rgba(0,0,0,${-0.25 * sl})`;
              ctx.beginPath(); ctx.moveTo(top[k][0], top[k][1]); ctx.lineTo(top[k + 1][0], top[k + 1][1]); ctx.lineTo(bot[k + 1][0], bot[k + 1][1]); ctx.lineTo(bot[k][0], bot[k][1]); ctx.closePath(); ctx.fill();
            }
            const fs2 = H2 * 0.62;
            ctx.font = `800 ${fs2}px Sora`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            // trailing to the left, the banner is read from its far end: the letters
            // are laid from there, and turned the right way up
            const flip = Math.cos(dir) < 0;
            if (flip) chars.reverse();
            const ws2 = chars.map((ch) => ctx.measureText(ch).width + fs2 * 0.04);
            const tot = ws2.reduce((a, b) => a + b, 0);
            let u0 = 0.5 - tot / L2 / 2;
            const g2 = ctx.createLinearGradient(0, -fs2 / 2, 0, fs2 / 2);
            g2.addColorStop(0, ink[0]); g2.addColorStop(1, ink[1]);
            const g3 = ctx.createLinearGradient(0, fs2 / 2, 0, -fs2 / 2);
            g3.addColorStop(0, ink[0]); g3.addColorStop(1, ink[1]);
            chars.forEach((ch, i) => {
              const u = u0 + ws2[i] / L2 / 2; u0 += ws2[i] / L2;
              const xx = rope + u * L2, yy = wv(u) * 1.02;
              const sl = Math.atan2(wv(u + 0.01) - wv(u - 0.01), 0.02 * L2);
              ctx.save(); ctx.translate(xx, yy); ctx.rotate(sl + (flip ? Math.PI : 0)); ctx.fillStyle = flip ? g3 : g2; ctx.fillText(ch, 0, 0); ctx.restore();
            });
          }
        } else if (kind === "ribbon") {
          // a gold ribbon with the words on it, its two tails folded back behind it:
          // m[4] the words, m[5] its tilt, m[6] the band's width (a share of the frame),
          // m[7] where a shine is across it (0..1; anything else, none)
          const [, , , , words, rot = 0, bw0 = 0.6, shine = -1] = m;
          ctx.rotate(rot);
          const h = s, bw = bw0 * W, tail = h * 0.62, drop = h * 0.32, arch = h * 0.12, cut = h * 0.3;
          const band = () => {
            ctx.beginPath();
            ctx.moveTo(-bw / 2, -h / 2); ctx.quadraticCurveTo(0, -h / 2 - arch, bw / 2, -h / 2);
            ctx.lineTo(bw / 2, h / 2); ctx.quadraticCurveTo(0, h / 2 - arch, -bw / 2, h / 2); ctx.closePath();
          };
          // a tail at each end: lower than the band, behind it, and notched at its end
          const tailAt = (sx) => {
            ctx.beginPath();
            ctx.moveTo(sx * (bw / 2 - cut), -h / 2 + drop); ctx.lineTo(sx * (bw / 2 + tail), -h / 2 + drop);
            ctx.lineTo(sx * (bw / 2 + tail - cut), drop); ctx.lineTo(sx * (bw / 2 + tail), h / 2 + drop);
            ctx.lineTo(sx * (bw / 2 - cut), h / 2 + drop); ctx.closePath();
          };
          // the fold where the band turns under into the tail
          const foldAt = (sx) => { ctx.beginPath(); ctx.moveTo(sx * bw / 2, h / 2); ctx.lineTo(sx * (bw / 2 - cut), h / 2 + drop); ctx.lineTo(sx * (bw / 2 - cut), h / 2); ctx.closePath(); };
          if (outline) {
            ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2;
            for (const sx of [-1, 1]) { tailAt(sx); ctx.fill(); ctx.stroke(); }
            band(); ctx.fill(); ctx.stroke();
          } else {
            const gt = ctx.createLinearGradient(0, -h / 2 + drop, 0, h / 2 + drop);
            gt.addColorStop(0, "#C98A12"); gt.addColorStop(1, "#7A4A06");
            ctx.fillStyle = gt;
            for (const sx of [-1, 1]) { tailAt(sx); ctx.fill(); }
            ctx.fillStyle = "#4A2C02";
            for (const sx of [-1, 1]) { foldAt(sx); ctx.fill(); }
            const gb = ctx.createLinearGradient(0, -h / 2 - arch, 0, h / 2);
            gb.addColorStop(0, "#FFF1B0"); gb.addColorStop(0.45, "#FFC93C"); gb.addColorStop(1, "#D98E0B");
            ctx.fillStyle = gb; band(); ctx.fill();
            ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = Math.max(1, h * 0.04);
            ctx.save(); ctx.scale(0.94, 0.78); band(); ctx.stroke(); ctx.restore();
            if (shine >= 0 && shine <= 1) {
              ctx.save(); band(); ctx.clip();
              const sxp = -bw / 2 + (bw + h * 2) * shine - h;
              const gs = ctx.createLinearGradient(sxp - h * 0.6, 0, sxp + h * 0.6, 0);
              gs.addColorStop(0, "rgba(255,255,255,0)"); gs.addColorStop(0.5, "rgba(255,255,255,.75)"); gs.addColorStop(1, "rgba(255,255,255,0)");
              ctx.fillStyle = gs; ctx.transform(1, 0, -0.5, 1, 0, 0); ctx.fillRect(sxp - h * 0.6, -h, h * 1.2, h * 2); ctx.restore();
            }
            let fs2 = h * 0.6; ctx.font = `800 ${fs2}px Sora`;
            const tw = ctx.measureText(words).width;
            if (tw > bw * 0.86) { fs2 *= (bw * 0.86) / tw; ctx.font = `800 ${fs2}px Sora`; }
            ctx.save(); ctx.transform(1, 0, -0.12, 1, 0, 0);
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.lineJoin = "round"; ctx.lineWidth = fs2 * 0.2; ctx.strokeStyle = "#5A3402"; ctx.strokeText(words, 0, h * 0.02 - arch * 0.3);
            ctx.fillStyle = "#FFFFFF"; ctx.fillText(words, 0, h * 0.02 - arch * 0.3);
            ctx.restore();
          }
        } else if (kind === "neon") {
          // a neon sign on a small dark board: m[4] the words, m[5] how lit (it flickers on), m[6] [tube, glow] colours
          const [, , , , words, lit = 1, cols = ["#E4E9FF", "#7C8CFF"], icon] = m;
          ctx.font = `800 ${s}px Sora`;
          const tw = ctx.measureText(words).width;
          const bw = tw + s * (icon ? 1.5 : 0.8), bh = s * 1.35;
          const board = () => { ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, s * 0.22); };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = grow * 2; board(); ctx.fill(); ctx.stroke(); }
          else {
            const g = ctx.createLinearGradient(0, -bh / 2, 0, bh / 2);
            g.addColorStop(0, "#151B33"); g.addColorStop(1, "#090C1A");
            ctx.fillStyle = g; board(); ctx.fill();
            ctx.strokeStyle = "#2A3358"; ctx.lineWidth = s * 0.05; board(); ctx.stroke();
            const ox = icon ? s * 0.3 : 0;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.lineJoin = "round";
            ctx.strokeStyle = lit > 0.5 ? cols[1] : "#2E3560"; ctx.lineWidth = s * 0.1;
            ctx.shadowColor = cols[1]; ctx.shadowBlur = s * 0.6 * lit;
            ctx.strokeText(words, ox, s * 0.04);
            ctx.strokeStyle = lit > 0.5 ? cols[0] : "#4A5288"; ctx.lineWidth = s * 0.035; ctx.shadowBlur = s * 0.2 * lit;
            ctx.strokeText(words, ox, s * 0.04);
            if (icon === "moon") {
              ctx.beginPath(); const mx = -bw / 2 + s * 0.6, mr = s * 0.32;
              ctx.arc(mx, 0, mr, Math.PI * 0.35, Math.PI * 1.65); ctx.bezierCurveTo(mx - mr * 0.1, -mr * 0.5, mx - mr * 0.1, mr * 0.5, mx + mr * 0.58, mr * 0.81);
              ctx.strokeStyle = lit > 0.5 ? "#FFE9A3" : "#5A5530"; ctx.shadowColor = "#FFD34D"; ctx.shadowBlur = s * 0.5 * lit; ctx.lineWidth = s * 0.07; ctx.stroke();
            }
            ctx.shadowBlur = 0;
          }
        } else if (kind === "thought") {
          // a thought bubble: a cloud with words in it, and the small clouds that lead back to the head at m[5], m[6]
          const [, , , , words, tx, ty, ink = ["#D6FFEF", "#2FE3C8"], typed = 1] = m;
          const ex = tx * W - x, ey = ty * W - y;
          const cloud = () => {
            ctx.beginPath();
            const lobes = 9;
            for (let k = 0; k < lobes; k++) { const a = (k / lobes) * Math.PI * 2; ctx.moveTo(Math.cos(a) * s * 1.05 + s * 0.42, Math.sin(a) * s * 0.62); ctx.arc(Math.cos(a) * s * 1.05, Math.sin(a) * s * 0.62, s * 0.42, 0, Math.PI * 2); }
            ctx.ellipse(0, 0, s * 1.1, s * 0.68, 0, 0, Math.PI * 2);
            [0.35, 0.62].forEach((f, k) => { const bx = ex * f, by = ey * f + s * 0.4 * (1 - f); ctx.moveTo(bx + s * (0.2 - 0.07 * k), by); ctx.arc(bx, by, s * (0.2 - 0.07 * k), 0, Math.PI * 2); });
          };
          if (outline) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#fff"; ctx.lineWidth = s * 0.06 + grow * 2; cloud(); ctx.fill(); ctx.stroke(); }
          else {
            const g = ctx.createLinearGradient(0, -s, 0, s);
            g.addColorStop(0, "#14304A"); g.addColorStop(1, "#08182A");
            ctx.fillStyle = g; cloud(); ctx.fill();
            ctx.strokeStyle = "#2FE3C8"; ctx.lineWidth = s * 0.05; cloud(); ctx.stroke();
            ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, s * 1.08, s * 0.66, 0, 0, Math.PI * 2); ctx.fill();
            const shown = [...words].slice(0, Math.ceil([...words].length * typed)).join("");
            let fs2 = s * 0.62; ctx.font = `800 ${fs2}px Sora`;
            const tw = ctx.measureText(words).width; if (tw > s * 1.9) { fs2 *= (s * 1.9) / tw; ctx.font = `800 ${fs2}px Sora`; }
            ctx.textAlign = "left"; ctx.textBaseline = "middle";
            const full = ctx.measureText(words).width;
            const g2 = ctx.createLinearGradient(0, -fs2 / 2, 0, fs2 / 2); g2.addColorStop(0, ink[0]); g2.addColorStop(1, ink[1]);
            ctx.fillStyle = g2; ctx.fillText(shown, -full / 2, s * 0.04);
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
      const K = job.kitU;
      gl.uniform4iv(U("uKit"), K.id);
      gl.uniform4iv(U("uKitF"), K.frame);
      gl.uniform4fv(U("uKitP"), K.pos);
      gl.uniform3fv(U("uKitR"), K.rot);
      gl.uniform4fv(U("uKitX"), K.x);
      gl.uniform1f(U("uAntOn"), K.antOn);
      gl.uniform2fv(U("uHandS"), P.handS);
      gl.uniform3fv(U("uFlame"), P.flame);
      gl.uniform1f(U("uEyeT"), P.eyeT);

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
    // job.P: a pose given outright (what a design check renders); job.u: one frame of an animation
    const P = job.P ? { ...pose(job.pose || "hello"), ...job.P } : job.u === undefined ? pose(job.pose || "hello") : { ...require("./motion").frameAt(job.pose, job.u), name: job.pose };
    const base = CAMS[job.camera || (job.kind === "hero" ? "hero" : "body")];
    const cam = camera({ ...base, ...(job.camera ? {} : P.cam || {}), ...(job.cam || {}) });
    const spec = {
      w: job.w, h: job.h || job.w, aa: job.aa || 1, kind: job.kind || "cutout", finish: job.finish ?? 1,
      P, cam, format: job.format, quality: job.quality, size: job.size, marks: job.marks, stroke: job.stroke,
      // an animation sets its own flame; a still sticker's is turned down, except the one in flight
      keepBeam: P.name === "moon" || job.u !== undefined,
      tile: job.tile, emisScale: job.emisScale, maskScale: job.maskScale, markOutline: job.markOutline,
      kitU: kitUniforms(P.kit),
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
      // a temporary name of its own: two workers can march the same pose at once,
      // and a shared one would have one rename the other's half-written file
      const tmp = `.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
      for (const k of ["b", "e"]) { fs.writeFileSync(files[k] + tmp, Buffer.from(out.kept[k].split(",")[1], "base64")); fs.renameSync(files[k] + tmp, files[k]); }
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

module.exports = { POSES, BASE, CAMS, KIT, kitUniforms, ARMS: { REST_R, LIMP_R, WAVE_R, UP_R, CHEEK_R }, mirror, pose, render, stickerPoses };
