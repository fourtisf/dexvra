// DEXBOT IN MOTION — what each animated sticker does, frame by frame.
//
// The first animated set moved every sticker the same way: a hover and one
// small gesture on a sine. It was sent back in one sentence — "cuman gitu-gitu
// doang, saya ingin premium dan kaya profesional" — and it was right: a sine
// is motion, not a performance.
//
// So each sticker here is ACTED, the way an animator would block it:
//   · a beat with a shape: the robot gathers itself, acts, and settles
//     (anticipation, the action, the follow-through);
//   · it uses the fact that this is a 3D model: a backflip, a spin, a thumb
//     pushed at the lens are real turns of the real robot, lit as they turn;
//   · the body is not rigid: it squashes into a landing and stretches into a
//     jump, and the antenna is a spring that trails every move;
//   · the face changes with the beat, and a change of eyes happens behind a
//     blink so it never pops;
//   · the air around it joins in (confetti, a shock ring, glints, hearts), and
//     every effect is pinned to the robot through the same camera the shader
//     uses (`projector`), so a glint is ON the thumb, not near it;
//   · it says something, in English: a caption whose letters hop with the beat.
//
// The rules of a loop are unchanged, and src/lib/mascotPack.test.ts holds them:
// the frame at the end is the frame at the start, the seam is as smooth as the
// rest, and FRAME 0 IS THE STICKER — the hero pose with its caption, because a
// sticker panel shows the first frame before it plays anything.
const { CAMS, ARMS, mirror, pose } = require("./dexbot");

const TAU = Math.PI * 2;
// the gem is cut with eight-fold symmetry: turned this far it is itself again
const FACET = Math.PI / 4;
const HC = [0, 1.27, 0]; // the head's centre in the robot's frame (as in the shader)

// ── time ───────────────────────────────────────────────────────────────────
// `u` is the phase of the loop (0 ≤ u < 1); `t` is the same moment in seconds.
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const turn = (u, k = 1, ph = 0) => Math.sin(TAU * (k * u + ph));
const EASE = {
  lin: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
  io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2),
  // arrives past the mark and comes back to it: the snap of a pose
  back: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2),
  bounce: (x) => {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
};
// a value through keys [[time, value, ease INTO this key], …]: held before the first and after the last
const key = (t, keys) => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1, e = "io"] = keys[i];
      return v0 + (v1 - v0) * EASE[e](seg(t, t0, t1));
    }
  }
  return keys[keys.length - 1][1];
};
// a smooth rise and fall around `at`, zero beyond ±w
const pulse = (t, at, w) => { const d = Math.abs(t - at); return d < w ? 0.5 + 0.5 * Math.cos((Math.PI * d) / w) : 0; };
// the same, measured round the loop (for something that straddles its end)
const bump = (u, at, w) => { const d = Math.abs(((((u - at) % 1) + 1.5) % 1) - 0.5); return d < w ? 0.5 + 0.5 * Math.cos((Math.PI * d) / w) : 0; };
// a spring let go at t0: `freq` swings a second, and exactly still again `life` seconds later
const spring = (t, t0, amp, freq = 3.2, life = 0.8) => { const x = t - t0; return x <= 0 || x >= life ? 0 : amp * (1 - x / life) ** 2 * Math.sin(TAU * freq * x); };
// the same number every run: an effect is a fixed piece of the sticker, not a dice roll
const rnd = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7 + 1.3) * 43758.5453; return x - Math.floor(x); };

// ── vectors and arms ───────────────────────────────────────────────────────
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => mul(a, 1 / (len(a) || 1));
const mix = (a, b, w) => a + (b - a) * w;
const mix3 = (a, b, w) => [mix(a[0], b[0], w), mix(a[1], b[1], w), mix(a[2], b[2], w)];
const rz = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];

// An arm is shoulder, elbow, wrist, finger direction. Blending two arms by
// their POINTS shortens the limb half way (the straight line between two
// places an elbow can be passes inside the arm's reach), so the blend is of
// the limb's DIRECTIONS and lengths, and the points are rebuilt from those.
const mixArm = (A, B, w) => {
  if (Math.abs(w) < 1e-9) return A;
  const S = mix3(A[0], B[0], w);
  const upper = norm(mix3(norm(sub(A[1], A[0])), norm(sub(B[1], B[0])), w));
  const fore = norm(mix3(norm(sub(A[2], A[1])), norm(sub(B[2], B[1])), w));
  const E = add(S, mul(upper, mix(len(sub(A[1], A[0])), len(sub(B[1], B[0])), w)));
  const W = add(E, mul(fore, mix(len(sub(A[2], A[1])), len(sub(B[2], B[1])), w)));
  return [S, E, W, norm(mix3(norm(A[3]), norm(B[3]), w))];
};
// the forearm swings about the elbow, in the picture plane; the hand leads it
const swing = ([S, E, W, v], a, lead = 1.4) => [S, E, add(E, rz(sub(W, E), a)), rz(v, a * lead)];
const nudge = ([S, E, W, v], dE, dW) => [S, add(E, dE), add(W, dW), v];
// a hanging arm trails the body's hover by a moment
const sway = (arm, u, k = 2, a = 1) => nudge(arm, [0, -0.008 * a * turn(u, k, -0.12), 0], [0, -0.022 * a * turn(u, k, -0.15), 0]);

const { REST_R, UP_R, CHEEK_R } = ARMS;
const OUT_R = [[0.64, 0.02, 0.02], [1.2, 0.06, 0.04], [1.74, 0.2, 0.1], [0.95, 0.3, 0.05]]; // flung out by a spin
const PULL_R = [[0.64, 0, 0.02], [0.9, -0.4, -0.25], [0.86, -0.76, 0.04], [0.2, 0.2, 0.96]]; // drawn back by the hip
// the thumb, pushed at the lens. The arm is longer here than an arm is: a
// limb that stretches into a punch is what makes it read as fast.
const PUNCH_R = [[0.64, 0, 0.02], [0.98, -0.26, 0.5], [0.98, 0.04, 1.18], [-1, 0, 0]];
const DOWN_R = [[0.64, 0, 0.02], [0.96, -0.4, -0.12], [1.1, -0.84, 0.06], [0.1, -0.98, 0.15]]; // fists down and back, before a jump
const EUREKA_R = [[0.64, 0.02, 0.02], [1.1, 0.26, 0.16], [1.26, 0.98, 0.3], [0.1, 0.99, 0.05]]; // a hand thrown up: got it

// volume is kept: what the body loses in height it gains in girth
const squashTo = (sy) => [1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy)];

// ── where on the frame a point of the robot is ─────────────────────────────
// The same camera and the same rotations as the shader (dexbot.frag `main`),
// so an effect drawn in 2D lands on the 3D thing it belongs to. Returns
// [x, y] in fractions of the frame, and how large one robot unit is there.
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
const mv = (M, v) => [dot(M[0], v), dot(M[1], v), dot(M[2], v)];
const mm = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
function projector(P) {
  const R = mm(rotZ(P.lean[1]), mm(rotX(P.lean[0]), rotY(P.bodyYaw)));
  const H = mm(rotY(P.head[0]), mm(rotX(P.head[1]), rotZ(P.head[2])));
  const c = { ...CAMS.body, ...(P.cam || {}) };
  const tgt = [c.tgtx || 0, c.tgty, 0];
  const pos = add(tgt, mul(norm([c.camx, c.camy, 1]), c.dist));
  const fov = c.fov / c.dist;
  const cw = norm(sub(tgt, pos)), cu = norm(cross(cw, [0, 1, 0])), cv = cross(cu, cw);
  return (p, frame = "body") => {
    const b = frame === "head" ? add(HC, mv(H, p)) : p;
    const r = sub(add(P.offset, mv(R, [b[0] * P.squash[0], b[1] * P.squash[1], b[2] * P.squash[2]])), pos);
    const z = dot(r, cw);
    return [0.5 + dot(r, cu) / (z * fov) / 2, 0.5 - dot(r, cv) / (z * fov) / 2, 1 / (2 * z * fov)];
  };
}

// ── effects ────────────────────────────────────────────────────────────────
// Every effect returns the SAME number of marks in every frame; one that is
// not there yet, or is over, is a mark of its kind with no size. (The renderer
// skips those, and a count that never changes is how the test can follow one
// mark through the loop.)
const C = { mint: "#4BFCA6", cyan: "#22D3EE", white: "#EFFFFB", gold: "#FFD34D", pink: "#FF6FA5", violet: "#8B7CFF", red: "#FF4D4D", smoke: "#9FB6CC" };
const PARTY = [C.mint, C.cyan, C.gold, C.pink, C.white, C.violet];
const none = (kind) => [kind, 0, 0, 0];

// paper thrown up from a point: it fans out, tumbles, and falls
function confetti(t, t0, [ox, oy], n, seed, o = {}) {
  const life = o.life || 1.5;
  return Array.from({ length: n }, (_, i) => {
    const x = t - t0;
    if (x <= 0 || x >= life) return none("confetti");
    const a = ((o.from ?? 0.1) + rnd(i, seed) * (o.fan ?? 0.8)) * Math.PI;
    const sp = (o.speed || 0.62) * (0.5 + 0.8 * rnd(i, seed + 1));
    const drag = 1 - 0.3 * Math.min(x, 1.4);
    const size = (0.014 + 0.012 * rnd(i, seed + 2)) * seg(x, 0, 0.06);
    const m = ["confetti", ox + Math.cos(a) * sp * x * drag, oy - Math.sin(a) * sp * x * drag + 0.6 * x * x, size,
      rnd(i, seed + 3) * TAU + (3 + 6 * rnd(i, seed + 4)) * x, PARTY[i % PARTY.length], 1 - seg(x, life - 0.4, life), Math.cos(x * (7 + 6 * rnd(i, seed + 5)) + i)];
    return i % 3 === 0 ? [...m, "back"] : m;
  });
}
// a shock ring on the ground the robot hovers over
function ring(t, t0, [x, y], radius, dur, col, flat = 0.34, back = true) {
  const k = (t - t0) / dur;
  if (k <= 0 || k >= 1) return none("ring");
  const m = ["ring", x, y, radius * EASE.out(k), 0.014 * (1 - k) + 0.002, col, 1 - k * k, flat];
  return back ? [...m, "back"] : m;
}
// glints thrown out from a point
function glints(t, t0, [x, y], n, seed, o = {}) {
  const life = o.life || 0.7;
  return Array.from({ length: n }, (_, i) => {
    const k = (t - t0) / life;
    if (k <= 0 || k >= 1) return none("twinkle");
    const a = ((i + 0.5 * rnd(i, seed)) / n) * TAU + (o.turn || 0);
    const d = (o.dist || 0.2) * (0.6 + 0.6 * rnd(i, seed + 1)) * EASE.out(k);
    return ["twinkle", x + Math.cos(a) * d, y + Math.sin(a) * d * (o.flat || 1), (o.size || 0.02) * (0.6 + 0.7 * rnd(i, seed + 2)) * Math.sin(Math.PI * k) ** 0.7,
      k * 1.5, (o.colors || [C.white, C.mint, C.cyan])[i % (o.colors || [0, 0, 0]).length], 1];
  });
}
// a soft puff that drifts, swells and thins
function puff(t, t0, [x, y], [dx, dy], size, life, col = C.smoke) {
  const k = (t - t0) / life;
  if (k <= 0 || k >= 1) return none("dot");
  return ["dot", x + dx * EASE.out(k), y + dy * EASE.out(k), size * (0.4 + 0.9 * k), col, 0.55 * (1 - k) ** 1.4, "back"];
}
// a mark that drifts along a line and is born and gone by its size
const drift = (u, ph, from, to) => { const k = (((u + ph) % 1) + 1) % 1; return { k, x: mix(from[0], to[0], k), y: mix(from[1], to[1], k), size: Math.sin(Math.PI * k) ** 0.6 }; };

// ── the caption ────────────────────────────────────────────────────────────
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// (the 1e-6 keeps a channel that lands on .5 from rounding two ways at the two ends of a loop)
const mixHex = (a, b, w) => "#" + hex(a).map((v, i) => Math.round(mix(v, hex(b)[i], w) + 1e-6).toString(16).padStart(2, "0")).join("");
const INK = {
  brand: ["#D6FFEF", "#2FE3C8"], ice: ["#FFFFFF", "#22D3EE"], gold: ["#FFF6C2", "#FFB020"], pink: ["#FFDCEA", "#FF4D8D"],
  alarm: ["#FFE7A8", "#FF3B3B"], flash: ["#FFFFFF", "#FFD34D"], rekt: ["#FFD3D3", "#F0384A"], night: ["#E4E9FF", "#7C8CFF"],
};
// The word under the robot. `hops`: moments a hop runs along the letters;
// `punch`: moments the whole word swells with the action; `wave`: a standing
// ripple; `letter`: anything else one letter does.
function captionMark(A, t, T, u) {
  const c = A.caption;
  const punch = (c.punch || []).reduce((s, at) => s + pulse(t, at + 0.05, 0.17), 0);
  const letters = [...c.text].map((_, i) => {
    let dy = 0, dx = 0, sc = 1, rot = 0;
    for (const at of c.hops || []) dy -= 0.03 * pulse(t, at + i * 0.045, 0.15);
    if (c.wave) dy += c.wave * turn(u, c.waves || 2, -i * 0.09);
    if (c.letter) { const o = c.letter(i, t, T, u); dx += o[0] || 0; dy += o[1] || 0; sc *= o[2] ?? 1; rot += o[3] || 0; }
    return [dx, dy, sc, rot];
  });
  const alt = c.alt ? clamp01(c.alt(t, u)) : 0;
  const ink = c.alt ? [mixHex(c.ink[0], INK.flash[0], alt), mixHex(c.ink[1], INK.flash[1], alt)] : c.ink;
  const shine = c.shine === undefined ? -1 : (t - c.shine) / 0.45;
  return ["caption", 0.5 + (c.x || 0), c.y || 0.884, (c.size || 0.135) * (1 + 0.14 * Math.min(punch, 1.3)), c.text, (c.tilt ?? -0.035) - 0.02 * Math.min(punch, 1), letters, ink,
    { maxW: c.maxW || 0.9, shine: shine > 0 && shine < 1 ? shine : -1 }];
}

// ── what every animated sticker shares ─────────────────────────────────────
// It hovers, its thruster flickers, and the gem on its antenna turns. `beam`
// turns the flame down the way a still sticker's is; a robot in flight keeps it.
const LIFE = { bob: 0.045, bobs: 2, beam: 0.55 };
// The camera of an animated sticker: the robot a little smaller and higher
// than its still, so a caption has the foot of the frame and a jump has the top.
const ANIM_CAM = { tgtx: 0, tgty: 0.02, fov: 3.12 };

// seconds: the loop.   hero: what differs from the still's pose all through.
// act(t, P, T, u): the body, at this moment; P already hovers.
// fx(t, P, at, T, u): the effects; `at` is the projector of the acted pose.
const ANIMS = {
  // ── GM! — a big wave, then a hop with a full turn ────────────────────────
  hello: {
    seconds: 2.8,
    caption: { text: "GM!", ink: INK.brand, hops: [0.2, 0.56, 0.92], punch: [2.14], shine: 2.25 },
    act: (t, P) => {
      const beat = 0.36;
      const waving = seg(t, 0.15, 0.32) * (1 - seg(t, 1.18, 1.36));
      const s = Math.sin((TAU * (t - 0.15)) / beat);
      const crouch = key(t, [[1.3, 0], [1.47, 1, "out"], [1.6, 0, "in"]]);
      const up = key(t, [[1.47, 0], [1.8, 1, "out"], [2.12, 0, "in"]]);
      const land = pulse(t, 2.17, 0.11);
      const spin = t > 1.47 && t < 2.12 ? TAU * EASE.io(seg(t, 1.47, 2.12)) : 0;
      const fling = pulse(t, 1.8, 0.34);
      const sy = 1 - 0.1 * crouch + 0.09 * pulse(t, 1.6, 0.13) - 0.09 * land + spring(t, 2.22, 0.035, 4, 0.5);
      const wink = t > 2.3 && t < 2.62;
      return {
        arms: [swing(mixArm(P.arms[0], mirror(UP_R), 0.55 * fling), waving * (0.17 + 0.36 * s)), mixArm(P.arms[1], OUT_R, 0.9 * fling)],
        offset: [0, P.offset[1] - 0.12 * crouch + 0.52 * up, 0],
        squash: squashTo(sy),
        bodyYaw: P.bodyYaw + spin,
        lean: [P.lean[0] + 0.05 * crouch, P.lean[1] + 0.06 * waving * Math.sin((TAU * (t - 0.15)) / beat - 0.7)],
        head: [P.head[0], P.head[1] + 0.07 * crouch - 0.05 * up, P.head[2] - 0.05 * waving * s],
        // the eyes change behind a blink
        eye: waving > 0.5 ? 1 : wink ? 2 : 0,
        blink: Math.max(pulse(t, 0.235, 0.07), pulse(t, 1.27, 0.07), pulse(t, 2.3, 0.06), pulse(t, 2.62, 0.06)),
        mouth: waving > 0.3 || up > 0.05 ? 1 : 0,
        beam: [P.beam[0] * (1 + 1.8 * pulse(t, 1.58, 0.2)), P.beam[1] * (1 + 1.3 * pulse(t, 1.58, 0.22))],
        ant: [spring(t, 1.47, 0.5, 3.2, 0.9) + spring(t, 2.14, -0.45, 3.4, 0.62) + 0.12 * waving * s, spring(t, 1.47, 0.3, 3.2, 0.9)],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.035 * pulse(t, 2.17, 0.15)) },
      };
    },
    fx: (t, P, at) => {
      const hand = at(add(P.arms[0][2], [-0.06, 0.34, 0.02]));
      const waving = seg(t, 0.15, 0.32) * (1 - seg(t, 1.18, 1.36));
      const c = Math.cos((TAU * (t - 0.15)) / 0.36);
      const chest = at([0, -0.3, 0.6]);
      return [
        // the lines a waving hand leaves on either side of it
        ["arc", hand[0], hand[1], 0.085, Math.PI * 0.86, Math.PI * 1.14, 0.009, C.white, waving * clamp01(1.5 * c)],
        ["arc", hand[0], hand[1], 0.085, -Math.PI * 0.14, Math.PI * 0.14, 0.009, C.white, waving * clamp01(-1.5 * c)],
        ring(t, 1.5, at([0, -1.6, 0]), 0.17, 0.5, C.cyan),
        ring(t, 2.14, at([0, -1.6, 0]), 0.2, 0.45, C.mint),
        ...glints(t, 2.14, chest, 8, 1, { dist: 0.26, size: 0.024, life: 0.6 }),
      ];
    },
  },

  // ── NICE! — wound up, then the thumb is pushed right at the lens ─────────
  thumbsup: {
    seconds: 2.4,
    hero: { screen: 4 },
    caption: { text: "NICE!", ink: INK.brand, punch: [0.74], hops: [1.2, 1.54], shine: 0.9 },
    act: (t, P, T, u) => {
      const pull = key(t, [[0.22, 0], [0.56, 1, "io"], [0.7, 0, "in"]]);
      const nods = pulse(t, 1.22, 0.13) + pulse(t, 1.56, 0.13);
      const hit = key(t, [[0.58, 0], [0.74, 1, "back"], [1.0, 0.4, "io"], [1.9, 0.3], [2.36, 0, "io"]]) + 0.22 * nods;
      const open = t > 0.3 && t < 0.68; // both eyes open while it winds up
      const snap = pulse(t, 0.77, 0.17);
      return {
        arms: [sway(P.arms[0], u), mixArm(mixArm(P.arms[1], PULL_R, pull), PUNCH_R, hit)],
        hand: [0, t > 0.36 && t < 0.64 ? 1 : 2],
        bodyYaw: P.bodyYaw + 0.5 * pull - 0.24 * snap,
        lean: [P.lean[0] - 0.1 * pull + 0.1 * snap, P.lean[1] - 0.05 * pull],
        offset: [0.04 * pull, P.offset[1] - 0.06 * pull, -0.12 * pull + 0.3 * snap],
        head: [P.head[0] - 0.12 * pull, P.head[1] + 0.09 * nods - 0.05 * snap, P.head[2]],
        squash: squashTo(1 - 0.05 * pull + 0.05 * pulse(t, 0.75, 0.1)),
        eye: open ? 0 : 2,
        blink: Math.max(pulse(t, 0.3, 0.06), pulse(t, 0.68, 0.06)),
        mouth: open ? 0 : 1,
        ant: [spring(t, 0.74, 0.45, 3.4, 0.8), spring(t, 0.74, -0.4, 3.4, 0.8)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.03 * pull - 0.1 * snap) },
      };
    },
    fx: (t, P, at) => {
      const tip = at(add(P.arms[1][2], [-0.03, 0.4, 0.03]));
      const k = seg(t, 0.74, 1.12);
      return [
        // the "ding" on the thumb as it lands
        ["burst", tip[0], tip[1], k > 0 && k < 1 ? 0.05 + 0.11 * EASE.out(k) : 0, 10, 0.55, C.white, 1 - k, 0.3, 0.008],
        ["spark", tip[0] + 0.01, tip[1] - 0.02, 0.07 * pulse(t, 0.86, 0.2), 0.4 * t],
        ["spark", tip[0] + 0.07, tip[1] + 0.02, 0.032 * pulse(t, 1.22, 0.16), 0.3],
        ["spark", tip[0] - 0.05, tip[1] - 0.05, 0.036 * pulse(t, 1.56, 0.16), 0.6],
        ...glints(t, 0.76, tip, 6, 3, { dist: 0.2, size: 0.022, colors: [C.white, C.gold, C.mint] }),
      ];
    },
  },

  // ── LFG! — a crouch, a rocket jump, a backflip, and the party ────────────
  lfg: {
    seconds: 2.8,
    life: { bob: 0.04 },
    // further back than the others: the jump, stretched, needs the top of the frame
    cam: { tgty: 0.16, fov: 3.32 },
    caption: { text: "LFG!", ink: INK.gold, punch: [0.6, 1.38], hops: [1.62, 1.94, 2.26], shine: 1.45, size: 0.14, y: 0.878 },
    act: (t, P) => {
      const crouch = key(t, [[0.12, 0], [0.42, 1, "io"], [0.53, 0, "in"]]);
      const air = key(t, [[0.47, 0], [0.9, 1, "out"], [1.32, 0, "in"]]);
      // The flip is a turn IN the picture (a roll), not a somersault: head over
      // heels towards the lens shows the top of the helmet, then the back, and
      // at sticker size that is a dark blob. Rolled, the face is in it all the
      // way round.
      const flip = t > 0.5 && t < 1.3 ? -TAU * EASE.io(seg(t, 0.5, 1.3)) : 0;
      const land = pulse(t, 1.38, 0.11);
      const cheer = seg(t, 1.5, 1.62) * (1 - seg(t, 2.46, 2.62));
      const c = Math.sin((TAU * (t - 1.5)) / 0.32);
      const arm = (a, down, sx) => nudge(mixArm(a, down, crouch), [0, 0.03 * cheer * c, 0], [0.02 * sx * cheer * c, 0.1 * cheer * c, 0]);
      const fists = t > 0.25 && t < 1.45;
      return {
        arms: [arm(P.arms[0], mirror(DOWN_R), -1), arm(P.arms[1], DOWN_R, 1)],
        hand: fists ? [1, 1] : [0, 0],
        offset: [0, P.offset[1] - 0.2 * crouch + 0.66 * air + 0.05 * cheer * Math.abs(c), 0],
        squash: squashTo(1 - 0.15 * crouch + 0.15 * pulse(t, 0.57, 0.11) - 0.11 * land + spring(t, 1.44, 0.04, 4, 0.5)),
        lean: [P.lean[0] + 0.1 * crouch, P.lean[1] + flip + 0.04 * cheer * c],
        head: [0, P.head[1] + 0.12 * crouch, 0.05 * cheer * Math.sin((TAU * (t - 1.5)) / 0.64)],
        beam: [P.beam[0] * (1 + 2.4 * pulse(t, 0.62, 0.24)), P.beam[1] * (1 + 1.8 * pulse(t, 0.62, 0.26))],
        eye: crouch > 0.35 ? 6 : 1,
        mouth: crouch > 0.35 ? 2 : 1,
        ant: [spring(t, 0.5, 0.2, 3.2, 0.7) + spring(t, 1.38, -0.5, 3.4, 0.7), spring(t, 0.5, -0.5, 3.2, 0.85) + spring(t, 1.38, 0.3, 3.4, 0.7)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.04 * air - 0.04 * land) },
      };
    },
    fx: (t, P, at) => {
      const ground = at([0, -1.62, 0]);
      return [
        ring(t, 0.5, ground, 0.24, 0.55, C.gold),
        puff(t, 0.5, ground, [-0.12, 0.01], 0.05, 0.7),
        puff(t, 0.52, ground, [0.12, 0.012], 0.045, 0.7),
        ring(t, 1.38, ground, 0.22, 0.45, C.mint),
        ...confetti(t, 0.6, [0.5, 0.44], 36, 11, { speed: 0.82 }),
        ...confetti(t, 1.4, [0.5, 0.62], 16, 23, { speed: 0.52, life: 1.2 }),
        ...glints(t, 1.4, at([0, 0.2, 0.5]), 8, 5, { dist: 0.3, size: 0.026, colors: [C.gold, C.white, C.mint] }),
      ];
    },
  },

  // ── GEM! — the gem lifts off the palm, turning, and it cannot look away ──
  gem: {
    seconds: 2.8,
    caption: { text: "GEM!", ink: INK.ice, punch: [1.0], hops: [1.5, 2.0], shine: 1.15 },
    act: (t, P) => {
      const lift = key(t, [[0.3, 0], [0.95, 1, "back"], [2.1, 1], [2.55, 0, "bounce"]]);
      const awe = seg(t, 0.3, 0.52) * (1 - seg(t, 2.2, 2.52));
      const wide = t > 0.3 && t < 0.98; // it stares first; the stars come when it has understood
      return {
        // sixteen facet steps: two whole turns of the gem, and back on a face
        spin: (FACET * 16 * EASE.io(seg(t, 0.35, 2.4))) % FACET,
        prop: [P.prop[0] + 0.42 * lift, P.prop[1] + 0.72 * lift + 0.035 * lift * Math.sin((TAU * t) / 0.9), P.prop[2] + 0.1 * lift, P.prop[3] * (1 + 0.42 * lift)],
        arms: [mixArm(P.arms[0], mirror(CHEEK_R), 0.85 * awe), nudge(P.arms[1], [0, 0.02 * lift, 0], [0, 0.07 * lift, 0])],
        head: [P.head[0] + 0.08 * awe, P.head[1] - 0.16 * lift, P.head[2] - 0.05 * awe],
        gaze: [P.gaze[0] + 0.04 * lift, P.gaze[1] + 0.05 * lift],
        lean: [P.lean[0] - 0.05 * awe, P.lean[1] + 0.07 * awe],
        offset: [-0.12 * awe, P.offset[1], 0],
        eye: wide ? 8 : 4,
        // the eyes shrink to nothing where they change, and the stars arrive with a pop
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.3, 0.06), pulse(t, 0.98, 0.06))) * (1 + 0.35 * pulse(t, 1.08, 0.13) + 0.07 * awe * Math.sin((TAU * t) / 0.45)),
        mouth: t > 0.98 && t < 2.3 ? 1 : 4,
        glow: P.glow * (1 + 0.3 * lift),
        ant: [spring(t, 0.34, -0.35, 3.2, 0.8), spring(t, 0.34, 0.2, 3.2, 0.8)],
      };
    },
    fx: (t, P, at) => {
      const g = at([P.prop[0], P.prop[1], P.prop[2]]);
      const lift = key(t, [[0.3, 0], [0.95, 1, "back"], [2.1, 1], [2.55, 0, "bounce"]]);
      const on = clamp01(lift);
      return [
        // the light coming off it
        ["burst", g[0], g[1], 0.2 * on, 14, 0.5, C.white, 0.65 * on * (0.7 + 0.3 * Math.sin(t * 9)), t * 0.7, 0.006, "back"],
        ["spark", g[0] + 0.05, g[1] - 0.055, 0.066 * on * (0.55 + 0.45 * Math.abs(Math.sin(t * 4.2))), t * 0.6],
        ["spark", g[0] - 0.065, g[1] + 0.03, 0.036 * on * (0.5 + 0.5 * Math.abs(Math.sin(t * 4.2 + 1.4))), -t * 0.5],
        // glints in orbit round the gem: behind it for half the circle
        ...Array.from({ length: 5 }, (_, i) => {
          const a = (i / 5) * TAU + t * 2.3;
          const m = ["twinkle", g[0] + 0.17 * Math.cos(a) * on, g[1] + 0.06 * Math.sin(a) * on, 0.022 * on, a, [C.white, C.cyan, C.mint][i % 3], 1];
          return Math.sin(a) < 0 ? [...m, "back"] : m;
        }),
        ...glints(t, 1.0, g, 8, 7, { dist: 0.24, size: 0.024 }),
      ];
    },
  },

  // ── TO THE MOON — in flight, with one corkscrew a loop ───────────────────
  moon: {
    seconds: 2.4,
    life: { bob: 0.03, bobs: 3, beam: 1 },
    cam: { tgtx: 0.14, tgty: -0.16, fov: 3.34 },
    caption: { text: "TO THE MOON", ink: INK.brand, wave: 0.011, size: 0.1, punch: [1.5], shine: 1.55 },
    act: (t, P, T, u) => {
      const roll = t > 0.8 && t < 1.5 ? TAU * EASE.io(seg(t, 0.8, 1.5)) : 0;
      const pump = spring(t, 1.5, 1, 2.6, 0.7);
      const burn = pulse(t, 1.15, 0.45);
      return {
        // it shakes the way anything under thrust does
        offset: [0.012 * turn(u, 10), P.offset[1], 0],
        bodyYaw: P.bodyYaw + roll,
        lean: [P.lean[0], P.lean[1] + 0.02 * turn(u, 2)],
        arms: [P.arms[0], nudge(P.arms[1], [0, 0.03 * pump, 0], [0.02 * pump, 0.11 * pump, 0])],
        beam: [P.beam[0] * (1 + 0.1 * turn(u, 9) + 0.5 * burn), P.beam[1] * (1 + 0.07 * turn(u, 5) + 0.3 * burn)],
        // the wind lays the antenna back
        ant: [0.3 + 0.05 * turn(u, 6), 0.08 * turn(u, 4)],
        // wide-eyed through the corkscrew, a wink coming out of it; the eyes
        // shrink to nothing where they change, so the change is never seen
        eye: t > 0.78 && t < 1.5 ? 8 : t >= 1.5 && t < 1.96 ? 2 : P.eye,
        eyeScale: 1 - 0.55 * Math.max(pulse(t, 0.78, 0.055), pulse(t, 1.5, 0.055), pulse(t, 1.96, 0.055)),
        mouth: t > 0.78 && t < 1.5 ? 4 : P.mouth,
      };
    },
    fx: (t, P, at, T, u) => {
      const slope = Math.tan(-P.lean[1] + 0.02 * turn(u, 2));
      const tail = at([0, -1.9, 0]);
      return [
        ["moon", 0.86, 0.14, 0.07 * (1 + 0.05 * turn(u, 2)), -0.5],
        ["twinkle", 0.75, 0.08, 0.018 * (0.6 + 0.4 * turn(u, 3)), 0.2, C.gold, 1],
        ["twinkle", 0.94, 0.27, 0.014 * (0.6 + 0.4 * turn(u, 3, 0.4)), 0.5, C.white, 1],
        // the air going past, along the line it flies on
        ...[[0.3, 0.0, 0.11], [0.97, 0.3, 0.09], [0.42, 0.55, 0.07], [0.9, 0.8, 0.1]].map(([x, ph, l]) => {
          const d = drift(u, ph, [x, 0.06], [x - 0.8 * slope, 0.86]);
          return ["streak", d.x, d.y, l * d.size, 0.009, Math.atan(slope)];
        }),
        // stars it leaves behind, faster than the air
        ...[[0.2, 0.1], [0.62, 0.45], [0.8, 0.7], [0.5, 0.85], [0.05, 0.3]].map(([x, ph], i) => {
          const d = drift(u * 2, ph, [x, 0.04], [x - 0.84 * slope, 0.88]);
          return ["twinkle", d.x, d.y, 0.014 * d.size, i, [C.white, C.gold, C.mint][i % 3], 1, "back"];
        }),
        // what the engine leaves
        ...[0, 0.25, 0.5, 0.75].map((ph) => {
          const d = drift(u * 2, ph, [tail[0], tail[1]], [tail[0] - 0.24 * slope - 0.03, tail[1] + 0.24]);
          return ["dot", d.x, d.y, 0.02 + 0.045 * d.k, C.smoke, 0.5 * (1 - d.k) * seg(d.k, 0, 0.12), "back"];
        }),
      ];
    },
  },

  // ── SCAM ALERT — the hand says stop, the head says no, everything flashes ─
  alert: {
    seconds: 2.4,
    life: { bob: 0.03 },
    caption: { text: "SCAM ALERT", ink: INK.alarm, alt: (t, u) => 0.5 + 0.5 * Math.tanh(2.6 * turn(u, 5)), size: 0.1, punch: [0.3, 0.78], letter: (i, t, T, u) => [0.004 * turn(u, 10, i * 0.31), 0] },
    act: (t, P, T, u) => {
      const flash = 0.5 + 0.5 * Math.tanh(2.6 * turn(u, 5)); // five flashes a loop
      const push = EASE.back(seg(t, 0.24, 0.38)) * (1 - seg(t, 0.5, 0.66)) + EASE.back(seg(t, 0.72, 0.86)) * (1 - seg(t, 0.98, 1.16));
      const no = seg(t, 1.2, 1.3) * (1 - seg(t, 1.75, 2.05)) * Math.sin((TAU * (t - 1.2)) / 0.28);
      return {
        glow: 0.45 + 0.8 * flash,
        arms: [mixArm(P.arms[0], nudge(P.arms[0], [0.04, 0.08, 0.2], [0.1, 0.14, 0.66]), push), sway(P.arms[1], u)],
        head: [0.24 * no, P.head[1] - 0.04 * push, P.head[2]],
        bodyYaw: P.bodyYaw + 0.06 * no - 0.1 * push,
        offset: [0.012 * turn(u, 10) * (0.4 + 0.6 * flash), P.offset[1], 0.2 * push],
        lean: [P.lean[0] + 0.09 * push, P.lean[1]],
        eye: t > 0.2 && t < 0.5 ? 8 : 6,
        eyeScale: (1 - 0.5 * Math.max(pulse(t, 0.2, 0.05), pulse(t, 0.5, 0.05))) * (1 + 0.15 * pulse(t, 0.32, 0.12)),
        ant: [-0.3 * no + spring(t, 0.3, 0.3, 4, 0.5) + spring(t, 0.78, 0.3, 4, 0.5), 0],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.09 * push) },
      };
    },
    fx: (t, P, at, T, u) => {
      const flash = 0.5 + 0.5 * Math.tanh(2.6 * turn(u, 5));
      const push = pulse(t, 0.36, 0.16) + pulse(t, 0.84, 0.16);
      const sign = [0.82, 0.2];
      const palm = at(add(P.arms[0][2], [0, 0.26, 0.1]));
      return [
        ["burst", sign[0], sign[1] + 0.01, 0.14 + 0.02 * flash, 12, 0.74, C.red, 0.35 + 0.65 * flash, 0.26, 0.009, "back"],
        ["warn", sign[0], sign[1], 0.074 * (1 + 0.1 * flash + 0.14 * push), 0.1 * Math.sin((TAU * t) / 0.3)],
        // the push of the hand, as rings off the palm
        ring(t, 0.3, palm, 0.15, 0.4, C.red, 1, false),
        ring(t, 0.78, palm, 0.15, 0.4, C.gold, 1, false),
      ];
    },
  },

  // ── REKT — the lights stutter, it sinks, and a tear gets away ────────────
  sad: {
    seconds: 2.8,
    hero: { screen: 6 },
    life: { bob: 0.028, bobs: 1 },
    // lower and a little smaller than the others: there is a cloud over this one
    cam: { tgty: 0.14, fov: 3.3 },
    caption: {
      text: "REKT", ink: INK.rekt, y: 0.872,
      // the letters give way one after another, and are stood up again
      letter: (i, t) => { const fall = key(t, [[0.62 + i * 0.13, 0], [0.9 + i * 0.13, 1, "bounce"], [2.25 + i * 0.05, 1], [2.6 + i * 0.05, 0, "back"]]); return [0, 0.02 * fall, 1, (i % 2 ? 1 : -1) * 0.2 * fall]; },
    },
    act: (t, P, T, u) => {
      const sink = key(t, [[0.62, 0], [1.5, 1, "io"], [2.05, 1], [2.72, 0, "io"]]);
      // a light that is giving up: three short dips
      const dips = 0.8 * pulse(t, 0.3, 0.05) + 0.7 * pulse(t, 0.44, 0.04) + 0.85 * pulse(t, 0.6, 0.07);
      const dead = spring(t, 0.62, 1, 1.5, 1.7); // the arms swing like dead weight
      const arm = (a, sx) => nudge(sway(a, u, 1, 1.2), [0, -0.02 * sink, 0], [0.09 * sx * dead, -0.03 * sink, 0.07 * dead]);
      const shed = t < 1.5;
      return {
        arms: [arm(P.arms[0], 1), arm(P.arms[1], 1)],
        offset: [0.014 * dips * Math.sin(t * 95), P.offset[1] - 0.22 * sink, 0],
        head: [P.head[0], P.head[1] + 0.3 * sink, P.head[2] + 0.05 * sink],
        lean: [P.lean[0] + 0.1 * sink, P.lean[1]],
        squash: squashTo(1 - 0.06 * sink),
        glow: P.glow * (1 - dips) * (1 - 0.5 * sink),
        beam: [P.beam[0] * (1 - 0.7 * sink) * (1 - 0.8 * dips), P.beam[1] * (1 - 0.4 * sink)],
        blink: 0.85 * pulse(t, 1.3, 0.32),
        // the tear on the glass: it runs down, leaves, and another wells up before the loop ends
        tear: [shed ? 0.2 * EASE.in(seg(t, 0.95, 1.5)) : 0, shed ? 1 - seg(t, 1.38, 1.5) : seg(t, 2.3, 2.74)],
        ant: [0.4 * sink + spring(t, 0.62, 0.4, 2.4, 1.2), 0.15 * sink],
      };
    },
    fx: (t, P, at) => {
      const eye = at([-0.39, -0.46, 0.86], "head");
      const fall = EASE.in(seg(t, 1.5, 1.94));
      const tip = at([0, 1.3, 0], "head");
      const mouth = at([0.1, -0.3, 0.86], "head");
      // its own weather: a cloud gathers over the head, rains, and thins out
      const sky = EASE.back(seg(t, 0.66, 0.96)) * (1 - seg(t, 2.3, 2.56));
      const top = at([0, 0.95, 0], "head");
      const cloud = [top[0] + 0.012 * Math.sin((TAU * t) / 1.4), Math.max(top[1] - 0.085, 0.07)];
      return [
        ...Array.from({ length: 7 }, (_, i) => {
          const k = (((t / 0.42 + rnd(i, 31)) % 1) + 1) % 1;
          const m = ["dash", cloud[0] + (rnd(i, 32) - 0.5) * 0.16 - 0.03 * k, cloud[1] + 0.05 + 0.2 * k, 0.03 * clamp01(sky), 0.14, "#7FDFFF", 0.85 * clamp01(sky) * Math.sin(Math.PI * k) ** 0.5, 0.007];
          return i % 2 ? [...m, "back"] : m;
        }),
        ["cloud", cloud[0], cloud[1], 0.085 * sky],
        ["drop", eye[0], mix(eye[1], 0.845, fall), 0.02 * seg(t, 1.44, 1.52) * (1 - seg(t, 1.9, 1.95))],
        ring(t, 1.93, [eye[0], 0.86], 0.06, 0.4, C.cyan, 0.4, false),
        // the short circuit, at each dip of the lights
        ["twinkle", tip[0] + 0.03, tip[1] - 0.01, 0.036 * pulse(t, 0.3, 0.07), 0.3, C.gold, 1],
        ["twinkle", tip[0] - 0.035, tip[1] + 0.015, 0.03 * pulse(t, 0.44, 0.06), 0.9, C.white, 1],
        ["twinkle", tip[0] + 0.01, tip[1] - 0.03, 0.042 * pulse(t, 0.6, 0.08), 0.5, C.gold, 1],
        // a sigh
        puff(t, 1.72, mouth, [0.09, -0.05], 0.035, 0.75),
        puff(t, 1.8, mouth, [0.13, -0.02], 0.028, 0.7),
      ];
    },
  },

  // ── LOVE IT! — a heart leaves the chest, rises, and bursts ───────────────
  love: {
    seconds: 2.6,
    hero: { screen: 3 },
    caption: { text: "LOVE IT!", ink: INK.pink, punch: [1.38], wave: 0.007, size: 0.118, shine: 1.6 },
    act: (t, P, T, u) => {
      // the heart eyes and the heart on the chest beat together, lub-dub, twice a loop
      const beat = bump(u, 0.1, 0.07) + 0.7 * bump(u, 0.24, 0.07) + bump(u, 0.6, 0.07) + 0.7 * bump(u, 0.74, 0.07);
      const hop = pulse(t, 1.4, 0.17);
      const fling = pulse(t, 1.46, 0.26);
      return {
        arms: [mixArm(P.arms[0], mirror(UP_R), 0.75 * fling), mixArm(P.arms[1], UP_R, 0.75 * fling)],
        lean: [P.lean[0], P.lean[1] + 0.06 * turn(u, 2)],
        head: [P.head[0], P.head[1] - 0.08 * hop, P.head[2] + 0.05 * turn(u, 2, 0.12)],
        offset: [0, P.offset[1] + 0.16 * hop - 0.05 * pulse(t, 1.22, 0.1), 0],
        squash: squashTo(1 - 0.06 * pulse(t, 1.22, 0.1) + 0.07 * hop - 0.05 * pulse(t, 1.62, 0.1)),
        eyeScale: 1 + 0.14 * beat + 0.3 * pulse(t, 1.4, 0.15),
        screenT: beat,
        mouth: t > 1.3 && t < 1.85 ? 1 : 0,
        ant: [spring(t, 1.4, 0.4, 3.4, 0.8) + 0.1 * turn(u, 2, 0.1), spring(t, 1.4, -0.3, 3.4, 0.8)],
      };
    },
    fx: (t, P, at, T, u) => {
      const chest = at([0, -0.32, 0.66]);
      const rise = EASE.io(seg(t, 0.5, 1.3));
      const hx = mix(chest[0], 0.5, rise) + 0.2 * Math.sin(Math.PI * rise) + 0.02 * Math.sin((TAU * t) / 0.7) * rise, hy = mix(chest[1], 0.13, rise);
      const big = 0.082 * EASE.back(seg(t, 0.42, 0.74)) * (1 - seg(t, 1.34, 1.44)) * (1 + 0.08 * Math.sin((TAU * t) / 0.33));
      const k = (t - 1.36) / 0.85;
      return [
        ["heart", hx, hy, big, 0.14 * Math.sin((TAU * t) / 0.8), "lit"],
        // it bursts into eight
        ...Array.from({ length: 8 }, (_, i) => {
          if (k <= 0 || k >= 1) return none("heart");
          const a = (i / 8) * TAU + 0.3;
          const d = (0.2 + 0.08 * rnd(i, 4)) * EASE.out(k);
          return ["heart", 0.5 + Math.cos(a) * d, 0.13 + Math.sin(a) * d * 0.8 + 0.12 * k * k, (0.02 + 0.014 * rnd(i, 5)) * Math.sin(Math.PI * k) ** 0.7, a - Math.PI / 2 + k, "lit"];
        }),
        ring(t, 1.36, [0.5, 0.13], 0.18, 0.5, C.pink, 1, true),
        ...glints(t, 1.36, [0.5, 0.13], 8, 9, { dist: 0.26, size: 0.02, colors: [C.white, C.pink, C.gold] }),
        // and two that are always in the air
        ...[[0.13, 0.0, 0.04, -0.3], [0.89, 0.5, 0.034, 0.3]].map(([x, ph, s, r]) => {
          const d = drift(u, ph, [x, 0.5], [x + 0.03 * Math.sign(x - 0.5), 0.24]);
          return ["heart", d.x + 0.012 * Math.sin(TAU * d.k), d.y, s * d.size, r + 0.25 * Math.sin(TAU * d.k), "lit"];
        }),
      ];
    },
  },

  // ── GN — asleep; the snore bubble bursts, it starts, and is gone again ───
  sleep: {
    seconds: 2.8,
    hero: { screen: 7 },
    life: { bob: 0.03, bobs: 1 },
    cam: { tgty: 0.18, fov: 3.2 },
    caption: { text: "GN", ink: INK.night, wave: 0.007, waves: 1, shine: 0.6 },
    act: (t, P, T, u) => {
      const breath = 0.5 - 0.5 * Math.cos(TAU * u);
      const nod = key(t, [[0, 0], [1.5, 1, "in"], [1.66, -0.5, "out"], [2.1, 0.25, "io"], [2.8, 0, "io"]]);
      const start = pulse(t, 1.66, 0.14);
      const peek = t > 1.62 && t < 2.05; // one moment awake
      const arm = (a, sx) => nudge(sway(a, u, 1, 1.2), [0, 0.02 * start, 0], [0.05 * sx * start, 0.06 * start, 0]);
      return {
        arms: [arm(P.arms[0], -1), arm(P.arms[1], 1)],
        head: [P.head[0], P.head[1] + 0.1 * nod, P.head[2] + 0.03 * nod],
        squash: squashTo(1 + 0.03 * breath),
        offset: [0, P.offset[1] + 0.03 * breath + 0.05 * start, 0],
        glow: P.glow * (1 + 0.2 * turn(u, 1)) + 0.25 * start,
        eye: peek ? 0 : 7,
        // half-open, and closing again
        blink: peek ? key(t, [[1.62, 1], [1.72, 0.45, "out"], [1.86, 0.5], [2.05, 1, "in"]]) : 0,
        mouth: peek ? 2 : 4,
        ant: [-0.3 + 0.06 * turn(u, 1) + spring(t, 1.64, 0.5, 3, 0.9), 0.1],
      };
    },
    fx: (t, P, at, T, u) => {
      const mouth = at([0.03, -0.24, 0.9], "head");
      const r = 0.078 * EASE.out(seg(t, 0.25, 1.5)) * (1 - seg(t, 1.6, 1.66)) * (1 + 0.05 * Math.sin((TAU * t) / 0.5));
      const from = at([0.8, 0.8, 0], "head");
      const k = (t - 1.62) / 0.45;
      const c = [mouth[0] + 0.05, mouth[1] + 0.012];
      return [
        ["bubble", mouth[0] + 0.012 + r * 0.8, mouth[1] + 0.008 + r * 0.25, r],
        // it bursts
        ...Array.from({ length: 6 }, (_, i) => (k <= 0 || k >= 1 ? none("dot") : ["dot", c[0] + Math.cos((i / 6) * TAU) * 0.09 * EASE.out(k), c[1] + Math.sin((i / 6) * TAU) * 0.09 * EASE.out(k), 0.012, C.cyan, 1 - k])),
        ring(t, 1.62, c, 0.075, 0.35, C.white, 1, false),
        ...[0, 1 / 3, 2 / 3].map((ph) => {
          const d = drift(u, ph, [from[0], from[1]], [Math.min(from[0] + 0.2, 0.9), Math.max(from[1] - 0.19, 0.075)]);
          return ["text", d.x, d.y, (0.03 + 0.062 * d.k) * d.size, "Z", 0.2 + 0.15 * Math.sin(TAU * d.k), INK.night];
        }),
        ...[[0.14, 0.17, 0.026, 0.1], [0.26, 0.08, 0.018, 0.45], [0.07, 0.33, 0.016, 0.75]].map(([x, y, s, ph]) => ["twinkle", x, y, s * (0.45 + 0.55 * bump(u, ph, 0.3)), 0, C.gold, 1]),
      ];
    },
  },

  // ── HMM... — it turns the question over, and then it has it ──────────────
  think: {
    seconds: 2.8,
    hero: { screen: 5 },
    caption: {
      text: "HMM...", ink: INK.brand, size: 0.125, punch: [2.06],
      // the dots arrive one at a time while it thinks
      letter: (i, t) => (i < 3 ? [0, 0, 1, 0] : [0, 0, EASE.back(seg(t, 0.4 + 0.4 * (i - 3), 0.56 + 0.4 * (i - 3))) * (1 - seg(t, 1.9, 2.0)), 0]),
    },
    act: (t, P, T, u) => {
      const idea = seg(t, 1.98, 2.06) * (1 - seg(t, 2.5, 2.72)); // the "aha"
      const gx = key(t, [[0, -0.05], [0.55, -0.08, "io"], [1.05, 0.07, "io"], [1.55, 0.0, "io"], [1.95, -0.03, "io"], [2.06, 0, "out"], [2.5, 0], [2.8, -0.05, "io"]]);
      const gy = key(t, [[0, 0.06], [1.05, 0.085, "io"], [1.55, 0.1, "io"], [2.06, 0.0, "out"], [2.5, 0.0], [2.8, 0.06, "io"]]);
      const taps = seg(t, 0.95, 1.0) * (1 - seg(t, 1.6, 1.65)) * Math.abs(Math.sin((TAU * (t - 0.95)) / 0.44));
      const got = clamp01(EASE.back(seg(t, 1.98, 2.14)) * (1 - seg(t, 2.46, 2.74)));
      return {
        arms: [sway(P.arms[0], u), mixArm(nudge(P.arms[1], [0, 0, 0], [0, 0.035 * taps, -0.02 * taps]), EUREKA_R, got)],
        hand: [0, got > 0.5 ? 0 : 1],
        head: [P.head[0] + 1.1 * (gx + 0.05), P.head[1] - 0.5 * (gy - 0.06) - 0.08 * idea, P.head[2] + 0.05 * turn(u, 1) * (1 - idea) + 0.08 * idea],
        gaze: [gx, gy],
        eye: idea > 0.5 ? 8 : 0,
        eyeScale: 1 + 0.3 * pulse(t, 2.1, 0.12),
        blink: Math.max(pulse(t, 0.76, 0.07), pulse(t, 2.02, 0.05), pulse(t, 2.61, 0.06)),
        mouth: idea > 0.5 ? 1 : 5,
        wave: (TAU * 3 * u) % TAU, // the mouth's squiggle runs along
        screenT: (3 * u) % 1, // and the loader on its chest goes round
        glow: P.glow * (1 + 0.7 * pulse(t, 2.08, 0.2)),
        offset: [0, P.offset[1] + 0.12 * pulse(t, 2.1, 0.16) - 0.04 * pulse(t, 1.96, 0.08), 0],
        squash: squashTo(1 - 0.05 * pulse(t, 1.96, 0.08) + 0.06 * pulse(t, 2.08, 0.1)),
        ant: [spring(t, 2.05, 0.5, 3.4, 0.7) + 0.08 * turn(u, 1), spring(t, 2.05, -0.3, 3.4, 0.7)],
      };
    },
    fx: (t, P, at, T, u) => {
      // the first "?" is there when the loop starts: frame 0 is the sticker
      const q1 = t < 1.98 ? 1 - seg(t, 1.86, 1.98) : EASE.back(seg(t, 2.6, 2.78));
      const q2 = EASE.back(seg(t, 0.45, 0.65)) * (1 - seg(t, 1.88, 2.0));
      const q3 = EASE.back(seg(t, 0.85, 1.05)) * (1 - seg(t, 1.9, 2.02));
      const bang = EASE.back(seg(t, 2.0, 2.14)) * (1 - seg(t, 2.52, 2.66));
      const spot = [0.79, 0.15];
      return [
        ["text", 0.15, 0.2 + 0.012 * turn(u, 2), 0.088 * q1, "?", -0.2 + 0.1 * turn(u, 2)],
        ["text", 0.29, 0.09 + 0.01 * turn(u, 2, 0.3), 0.058 * q2, "?", 0.12 + 0.1 * turn(u, 2, 0.3)],
        ["text", 0.07, 0.39 + 0.01 * turn(u, 2, 0.6), 0.044 * q3, "?", -0.3 + 0.1 * turn(u, 2, 0.6)],
        ["burst", spot[0], spot[1] - 0.012, 0.15 * clamp01(bang), 12, 0.72, C.gold, 0.9 * clamp01(bang), t * 0.8, 0.009, "back"],
        ["bulb", spot[0], spot[1], 0.07 * bang, 0.12],
        ...glints(t, 2.04, spot, 8, 13, { dist: 0.22, size: 0.022, colors: [C.gold, C.white] }),
      ];
    },
  },
};

/** How long one loop of `name` lasts, in seconds. */
const loopSeconds = (name) => (ANIMS[name] || {}).seconds;

/** The pose `name` at phase u (0 ≤ u < 1) of its loop. */
function frameAt(name, u) {
  const A = ANIMS[name];
  if (!A) throw new Error(`pose ${name} has no animation (have: ${Object.keys(ANIMS).join(", ")})`);
  const T = A.seconds, t = u * T;
  const L = { ...LIFE, ...(A.life || {}) };
  const H = { ...pose(name), ...(A.hero || {}) };
  const alive = {
    ...H,
    cam: { ...ANIM_CAM, ...(A.cam || {}) },
    offset: [0, L.bob * turn(u, L.bobs), 0],
    beam: [H.beam[0] * L.beam * (1 + 0.14 * turn(u, 7) + 0.08 * turn(u, 12, 0.3)), H.beam[1] * (1 + 0.07 * turn(u, L.bobs, 0.25))],
    lean: [H.lean[0] + 0.012 * turn(u, L.bobs, 0.2), H.lean[1] + 0.012 * turn(u, 1)],
    spin: (FACET * 2 * u) % FACET,
  };
  const P = { ...alive, ...A.act(t, alive, T, u) };
  // a mark with no size is not there, wherever its other numbers say it is
  P.marks = [...(A.fx ? A.fx(t, P, projector(P), T, u) : []), captionMark(A, t, T, u)].map((m) => (m[3] > 1e-6 ? m : none(m[0])));
  return P;
}

module.exports = { ANIMS, LIFE, ANIM_CAM, FACET, frameAt, loopSeconds, projector, mixArm };
