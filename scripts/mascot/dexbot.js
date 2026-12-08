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
};

// Each pose says only what differs from BASE.
const POSES = {
  hello: { label: "Halo", note: "Sapaan / sambutan" },
  // both arms down: the still the avatar is cut from, not a sticker
  idle: { label: "Diam", note: "Pose netral", sticker: false, arms: [mirror(REST_R), REST_R] },
  thumbsup: {
    label: "Sip", note: "Setuju / berhasil",
    arms: [mirror(REST_R), [[0.64, 0, 0.02], [1.06, -0.4, 0.22], [1.16, -0.1, 0.58], [-1, 0, 0]]],
    palm: [PALM_L, [0, 0, 1]], hand: [0, 2],
    head: [0.04, 0, -0.08], bodyYaw: 0.1, eye: 2, mouth: 1,
  },
  lfg: {
    label: "LFG", note: "Merayakan / pump",
    arms: [mirror(UP_R), UP_R], spread: 0.32,
    head: [0, -0.06, 0], bodyYaw: 0, eye: 1, mouth: 1, screen: 2, beam: [1.5, 0.6],
    marks: [["spark", 0.1, 0.2, 0.05], ["spark", 0.9, 0.16, 0.04], ["spark", 0.86, 0.62, 0.028], ["spark", 0.13, 0.66, 0.03]],
  },
  gem: {
    label: "Gem", note: "Menemukan token bagus",
    arms: [mirror(WAVE_R), [[0.64, 0, 0.02], [1.06, -0.38, 0.24], [1.24, -0.14, 0.56], [0.42, 0.1, 0.9]]],
    palm: [PALM_L, [-0.1, 1, 0]],
    head: [0.26, 0, -0.05], bodyYaw: 0.06, eye: 4, mouth: 4, gaze: [0.02, 0],
    prop: [1.34, 0.44, 0.7, 0.29],
    marks: [["spark", 0.93, 0.3, 0.036], ["spark", 0.7, 0.3, 0.024]],
  },
  moon: {
    label: "To the moon", note: "Harga naik",
    arms: [[[-0.64, 0, 0.02], [-1.02, -0.44, -0.02], [-1.2, -0.92, -0.06], [-0.18, -0.98, 0]],
           [[0.64, 0.02, 0.02], [1.18, 0.34, 0.1], [1.5, 1.02, 0.16], [0.3, 0.95, 0.05]]],
    hand: [1, 1], head: [0.06, -0.08, 0.05], bodyYaw: -0.12, lean: [0, -0.3],
    eye: 1, mouth: 1, screen: 2, beam: [2.4, 1.35],
    cam: { tgty: 0.40, fov: 2.95, tgtx: 0.16 },
  },
  alert: {
    label: "Awas", note: "Peringatan scam / risiko",
    arms: [[[-0.64, 0, 0.02], [-1.12, -0.2, 0.4], [-1.1, 0.3, 0.86], [0, 1, 0.06]], REST_R],
    palm: [[0, 0, 1], PALM_R], hand: [0, 1], spread: 0.2,
    head: [0, 0.04, 0], bodyYaw: -0.1, eye: 6, mouth: 2, screen: 1, alert: 1,
  },
  sad: {
    label: "Sedih", note: "Rugi / gagal",
    arms: [mirror(LIMP_R), LIMP_R], head: [0, 0.2, 0.1], bodyYaw: 0.1,
    eye: 5, mouth: 3, glow: 0.55, beam: [0.5, 0.3],
  },
  love: {
    label: "Suka", note: "Terima kasih / apresiasi",
    arms: [mirror(CHEEK_R), CHEEK_R], head: [0, 0, 0.07], bodyYaw: 0,
    eye: 3, mouth: 0,
    marks: [["heart", 0.12, 0.2, 0.05, -0.3], ["heart", 0.9, 0.24, 0.04, 0.3], ["heart", 0.82, 0.08, 0.026, 0.15]],
  },
  sleep: {
    label: "Tidur", note: "Offline / maintenance",
    arms: [mirror(LIMP_R), LIMP_R], head: [0, 0.12, 0.16], bodyYaw: 0.08,
    eye: 7, mouth: 4, glow: 0.5, beam: [0.4, 0.25],
    marks: [["text", 0.8, 0.2, 0.07, "Z", 0.2], ["text", 0.88, 0.1, 0.05, "Z", 0.2], ["text", 0.94, 0.03, 0.036, "z", 0.2]],
  },
  think: {
    label: "Hmm", note: "Sedang memproses",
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

// ── motion ─────────────────────────────────────────────────────────────────
// An animated sticker is the same pose, asked for at every phase `u` of one
// loop (0 ≤ u < 1). Two rules make the loop seamless, and a test holds them:
//   · everything that moves is a WHOLE number of turns (turn) or a bump that
//     is zero at both ends, so the frame at u = 1 is the frame at u = 0;
//   · a mark comes and goes by its SIZE, never by its opacity. The white
//     outline is cut from what is opaque, so a mark that faded in would have
//     its outline snap on at one frame.
const TAU = Math.PI * 2;
// the gem is cut with eight-fold symmetry: turned this far it is itself again
const FACET = Math.PI / 4;
const turn = (u, k = 1, ph = 0) => Math.sin(TAU * (k * u + ph));
// a smooth bump of half-width w around `at`, measured round the loop
const bump = (u, at, w) => {
  const d = Math.abs(((((u - at) % 1) + 1.5) % 1) - 0.5);
  return d < w ? 0.5 + 0.5 * Math.cos((Math.PI * d) / w) : 0;
};
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const rz = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
// the forearm swings about the elbow, in the picture plane; the hand leads it
const swing = ([S, E, W, v], a, lead = 1.4) => [S, E, add(E, rz([W[0] - E[0], W[1] - E[1], W[2] - E[2]], a)), rz(v, a * lead)];
const nudge = ([S, E, W, v], dE, dW) => [S, add(E, dE), add(W, dW), v];
// a hanging arm trails the body's hover by a moment
const sway = (arm, u, k = 2, a = 1) => nudge(arm, [0, -0.008 * a * turn(u, k, -0.12), 0], [0, -0.022 * a * turn(u, k, -0.15), 0]);
// a mark that drifts along a line and is born and gone by its size
const drift = (u, ph, from, to) => { const t = (((u + ph) % 1) + 1) % 1; return { t, x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t, size: Math.sin(Math.PI * t) ** 0.6 }; };

// What every animated sticker shares: it hovers, its thruster flickers, the
// gem on its antenna turns, and an open eye blinks once a loop.
const LIFE = { seconds: 2.4, bob: 0.05, bobs: 2, blink: 0.58 };

// life: what differs from LIFE.   at(P, u): what differs from the pose at this
// phase; P already carries the hover.
const ANIMS = {
  hello: {
    at: (P, u) => ({
      // a wave away from the head: swung as far in as out, the hand ends on the ear
      arms: [swing(P.arms[0], 0.17 + 0.25 * turn(u, 4)), sway(P.arms[1], u)],
      head: [P.head[0] + 0.03 * turn(u, 1, 0.25), P.head[1], P.head[2] + 0.045 * turn(u, 1)],
      mouth: u > 0.08 && u < 0.46 ? 1 : 0,
    }),
  },
  thumbsup: {
    at: (P, u) => {
      const push = 0.5 - 0.5 * Math.cos(TAU * 2 * u); // the thumb is pushed forward twice
      return {
        arms: [sway(P.arms[0], u), nudge(P.arms[1], [0, 0.02 * push, 0.03 * push], [0, 0.05 * push, 0.09 * push])],
        head: [P.head[0], P.head[1] + 0.045 * turn(u, 2, 0.1), P.head[2]],
        marks: [["spark", 0.8, 0.52, 0.046 * bump(u, 0.25, 0.17), 0.4], ["spark", 0.86, 0.66, 0.03 * bump(u, 0.75, 0.17), 0.2]],
      };
    },
  },
  lfg: {
    life: { bob: 0.06, bobs: 4 },
    at: (P, u) => {
      const up = turn(u, 4); // both arms pump with the bounce
      const arm = (a, sx) => nudge(a, [0, 0.035 * up, 0], [0.025 * sx * up, 0.09 * up, 0]);
      return {
        arms: [arm(P.arms[0], -1), arm(P.arms[1], 1)],
        head: [P.head[0], P.head[1], 0.05 * turn(u, 2)],
        beam: [P.beam[0] * (1 + 0.25 * up), P.beam[1]],
        // a spark has four points: a quarter turn brings it back to itself
        marks: P.marks.map(([k, x, y, s], i) => [k, x, y, s * (0.6 + 0.4 * turn(u, 2, i * 0.27)), (((Math.PI / 2) * u) % (Math.PI / 2)) * (i % 2 ? -1 : 1)]),
      };
    },
  },
  gem: {
    at: (P, u) => {
      const lift = 0.035 * turn(u, 2, -0.12); // the gem floats a little above the palm's own hover
      return {
        arms: [sway(P.arms[0], u, 2, 0.6), nudge(P.arms[1], [0, 0.4 * lift, 0], [0, lift, 0])],
        prop: [P.prop[0], P.prop[1] + lift, P.prop[2], P.prop[3]],
        head: [P.head[0] + 0.03 * turn(u, 1), P.head[1], P.head[2]],
        eyeScale: 1 + 0.09 * turn(u, 4),
        marks: [["spark", 0.93, 0.3, 0.04 * bump(u, 0.2, 0.2), 0.3], ["spark", 0.7, 0.3, 0.028 * bump(u, 0.55, 0.2), 0.1], ["spark", 0.9, 0.52, 0.026 * bump(u, 0.85, 0.18), 0.5]],
      };
    },
  },
  moon: {
    life: { bob: 0.03, bobs: 3 },
    at: (P, u) => ({
      // it shakes the way anything under thrust does
      offset: [0.012 * turn(u, 10), P.offset[1], 0],
      lean: [P.lean[0], P.lean[1] + 0.02 * turn(u, 2)],
      beam: [P.beam[0] * (1 + 0.1 * turn(u, 9)), P.beam[1] * (1 + 0.07 * turn(u, 5))],
      // the air going past, along the line it flies on: four streaks, each
      // falling the height of the frame
      marks: [[0.3, 0.0, 0.11], [0.97, 0.3, 0.09], [0.42, 0.55, 0.07], [0.9, 0.8, 0.1]].map(([x, ph, len]) => {
        const d = drift(u, ph, [x, 0.08], [x - 0.84 * Math.tan(-P.lean[1]), 0.92]);
        return ["streak", d.x, d.y, len * d.size, 0.009, -P.lean[1]];
      }),
    }),
  },
  alert: {
    life: { bob: 0.03 },
    at: (P, u) => ({
      // every light flashes, four times a loop; the head says no; the raised hand wags
      glow: 0.42 + 0.68 * (0.5 + 0.5 * Math.tanh(2.6 * turn(u, 4))),
      head: [0.13 * turn(u, 2), P.head[1], P.head[2]],
      arms: [swing(P.arms[0], 0.1 * turn(u, 4), 1), sway(P.arms[1], u)],
      offset: [0.01 * turn(u, 8), P.offset[1], 0],
    }),
  },
  sad: {
    life: { bob: 0.028, bobs: 1 },
    at: (P, u) => {
      // the tear wells up, runs down the glass, and is gone before the next
      const size = ramp(0, 0.2, u) * (1 - ramp(0.8, 1, u));
      return {
        arms: [sway(P.arms[0], u, 1, 1.4), sway(P.arms[1], u, 1, 1.4)],
        head: [P.head[0], P.head[1] + 0.07 * (0.5 - 0.5 * Math.cos(TAU * u)), P.head[2]],
        // a light that is giving up: two short dips
        glow: P.glow * (1 - 0.3 * bump(u, 0.32, 0.04) - 0.2 * bump(u, 0.4, 0.03)),
        tear: [size > 0 ? 0.2 * ramp(0.18, 0.92, u) ** 1.5 : 0, size],
      };
    },
  },
  love: {
    at: (P, u) => ({
      lean: [P.lean[0], P.lean[1] + 0.045 * turn(u, 1)],
      head: [P.head[0], P.head[1], P.head[2] + 0.03 * turn(u, 1, 0.1)],
      // the heart eyes beat twice a loop, lub-dub
      eyeScale: 1 + 0.13 * (bump(u, 0.1, 0.07) + 0.7 * bump(u, 0.26, 0.07) + bump(u, 0.6, 0.07) + 0.7 * bump(u, 0.76, 0.07)),
      marks: [[0.14, 0.0, 0.052, -0.3], [0.9, 0.33, 0.042, 0.3], [0.8, 0.66, 0.03, 0.15], [0.2, 0.5, 0.028, -0.1]].map(([x, ph, s, r]) => {
        const d = drift(u, ph, [x, 0.3], [x + 0.03 * Math.sign(x - 0.5), 0.07]);
        return ["heart", d.x + 0.012 * Math.sin(TAU * d.t), d.y, s * d.size, r + 0.25 * Math.sin(TAU * d.t)];
      }),
    }),
  },
  sleep: {
    life: { bob: 0.035, bobs: 1 },
    at: (P, u) => ({
      arms: [sway(P.arms[0], u, 1, 1.2), sway(P.arms[1], u, 1, 1.2)],
      lean: [P.lean[0] + 0.02 * turn(u, 1), P.lean[1]],
      head: [P.head[0], P.head[1] + 0.02 * turn(u, 1), P.head[2] + 0.025 * turn(u, 1, -0.1)],
      glow: P.glow * (1 + 0.22 * turn(u, 1)),
      // three Z's leave the head one after another and grow as they rise
      marks: [0, 1 / 3, 2 / 3].map((ph) => {
        const d = drift(u, ph, [0.74, 0.27], [0.92, 0.07]);
        return ["text", d.x, d.y, (0.03 + 0.065 * d.t) * d.size, "Z", 0.2 + 0.15 * Math.sin(TAU * d.t)];
      }),
    }),
  },
  think: {
    life: { blink: 0.72 },
    at: (P, u) => ({
      arms: [sway(P.arms[0], u), nudge(P.arms[1], [0, 0, 0], [0, 0.012 * turn(u, 4), 0])],
      head: [P.head[0] + 0.04 * turn(u, 1, 0.25), P.head[1], P.head[2] + 0.05 * turn(u, 1)],
      gaze: [P.gaze[0] + 0.05 * turn(u, 1, 0.25), P.gaze[1] + 0.015 * turn(u, 2)],
      wave: (TAU * 2 * u) % TAU, // the mouth's squiggle runs along, two waves a loop
      marks: [["text", 0.14, 0.18 + 0.014 * turn(u, 2), 0.09 * (1 + 0.08 * turn(u, 2, 0.25)), "?", -0.2 + 0.12 * turn(u, 2)]],
    }),
  },
};

/** The pose `name` at phase u (0 ≤ u < 1) of its loop. */
function frameAt(name, u) {
  const P = pose(name);
  const A = ANIMS[name];
  if (!A) throw new Error(`pose ${name} has no animation (have: ${Object.keys(ANIMS).join(", ")})`);
  const L = { ...LIFE, ...(A.life || {}) };
  const alive = {
    ...P,
    offset: [0, L.bob * turn(u, L.bobs), 0],
    beam: [P.beam[0] * (1 + 0.14 * turn(u, 7) + 0.08 * turn(u, 12, 0.3)), P.beam[1] * (1 + 0.07 * turn(u, L.bobs, 0.25))],
    lean: [P.lean[0] + 0.012 * turn(u, L.bobs, 0.2), P.lean[1] + 0.012 * turn(u, 1)],
    spin: (FACET * 2 * u) % FACET,
    // only an open oval eye has a lid to close
    blink: [0, 8].includes(P.eye) ? bump(u, L.blink, 0.045) : 0,
  };
  return { ...alive, ...A.at(alive, u) };
}

/** How long one loop of `name` lasts, in seconds. */
const loopSeconds = (name) => ({ ...LIFE, ...((ANIMS[name] || {}).life || {}) }).seconds;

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
async function render(jobs, { log = () => {}, each = null } = {}) {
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
    // `outline` (px): draw each mark as its own white silhouette, grown by that
    // much — but never by more than the mark can carry. A mark of an animation
    // is born from nothing, and under a fixed outline its first frames are a
    // white blob with a speck in it.
    const drawMarks = (ctx, W, marks, alert, outline = 0) => {
      for (const m of marks) {
        const [kind, fx, fy, fs] = m;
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
          const solid = paint("#EFFFFB", "#22D3EE", s * 0.6);
          ctx.beginPath();
          ctx.moveTo(0, -s); ctx.quadraticCurveTo(0, 0, s, 0); ctx.quadraticCurveTo(0, 0, 0, s);
          ctx.quadraticCurveTo(0, 0, -s, 0); ctx.quadraticCurveTo(0, 0, 0, -s);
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
        } else if (kind === "text") {
          ctx.rotate(m[5] || 0);
          ctx.font = `800 ${s * 1.6}px Sora`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          const g = ctx.createLinearGradient(-s, -s, s, s);
          g.addColorStop(0, "#4BFCA6"); g.addColorStop(1, "#22D3EE");
          const solid = paint(g, "#22D3EE", s * 0.4);
          ctx.fillText(m[4], 0, 0);
          if (solid) ctx.strokeText(m[4], 0, 0);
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

      const hero = kind === "hero";
      const beauty = await pass(W, H, hero ? 0 : 2, job.tile);
      // The emissive pass is only ever seen blurred (it is the bloom), so a
      // frame of an animation renders it smaller: a quarter of the rays.
      const es = job.emisScale || 1;
      const emis = await pass(Math.round(W * es), Math.round(H * es), hero ? 1 : 3, job.tile);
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
        ctx.globalCompositeOperation = "source-over";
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
      return final.toDataURL(job.format || "image/png", job.quality);
    };
  }, { FRAG: FRAG(), fontB64 });

  const results = [];
  for (const job of jobs) {
    const t0 = Date.now();
    const P = job.u === undefined ? pose(job.pose || "hello") : { ...frameAt(job.pose, job.u), name: job.pose };
    const base = CAMS[job.camera || (job.kind === "hero" ? "hero" : "body")];
    const cam = camera({ ...base, ...(job.camera ? {} : P.cam || {}), ...(job.cam || {}) });
    const dataUrl = await page.evaluate((j) => window.renderJob(j), {
      w: job.w, h: job.h || job.w, aa: job.aa || 1, kind: job.kind || "cutout", finish: job.finish ?? 1,
      P, cam, format: job.format, quality: job.quality, size: job.size, marks: job.marks, stroke: job.stroke, keepBeam: P.name === "moon",
      tile: job.tile, emisScale: job.emisScale, maskScale: job.maskScale, markOutline: job.markOutline,
    });
    const result = { name: job.name, buffer: Buffer.from(dataUrl.split(",")[1], "base64"), job };
    if (each) await each(result); else results.push(result);
    log(`${job.name}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  await browser.close();
  return results;
}

/** The poses that are stickers, in the order the pack lists them. */
const stickerPoses = () => Object.keys(POSES).filter((n) => POSES[n].sticker !== false);

module.exports = { POSES, BASE, CAMS, ANIMS, LIFE, FACET, pose, frameAt, loopSeconds, render, stickerPoses };
