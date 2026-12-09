// DEXBOT IN MOTION — what each animated sticker does, frame by frame.
//
// The first animated set moved every sticker the same way: a hover and one
// small gesture on a sine — "cuman gitu-gitu doang". The second ACTED each one
// (anticipation, the action, the follow-through; squash and stretch; a face
// that changes; effects pinned to the robot), and was sent back too, with two
// screen recordings of the packs it was being compared with: "stikernya
// terlalu basic animasinya, liat video referensi". Watching them frame by frame
// said what "basic" meant. A robot alone, gesturing in the air, is the basic
// sticker. In every sticker of those packs the character is DOING SOMETHING
// WITH A THING, in a little scene: riding a rocket, making it rain, holding up
// a sign, a hologram saying HI, a thumb pushed so close to the lens it is
// bigger than the body.
//
// So each sticker here is a scene:
//   · a PROP in its hands or on its head, modelled in the same shader and lit
//     by the same studio (a mug, a rocket, shades, a police light, a heart, a
//     night cap, a magnifying glass — dexbot.js KIT);
//   · the face on its screen speaks the scene: money eyes, gem eyes, a dizzy
//     spiral, "> <" with effort (dexbot.frag eyeShapeAt);
//   · the words are PART of the scene — a hologram it projects, a comic burst,
//     a banner trailing the rocket, a neon sign, a thought — and only where
//     there is nothing to write on is it the caption under the robot;
//   · the camera takes part: a lens-sized thumb, a shake on the landing, a push
//     in on the stop sign;
//   · and the acting stays: a beat with a shape, squash, a springy antenna.
//
// The rules of a loop are unchanged, and src/lib/mascotPack.test.ts holds them:
// the frame at the end is the frame at the start, the seam is as smooth as the
// rest, and FRAME 0 IS THE STICKER — the hero pose with its words, because a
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

const { REST_R, UP_R, CHEEK_R, LIMP_R } = ARMS;
const OUT_R = [[0.64, 0.02, 0.02], [1.2, 0.06, 0.04], [1.74, 0.2, 0.1], [0.95, 0.3, 0.05]]; // flung out by a spin
const PULL_R = [[0.64, 0, 0.02], [0.9, -0.4, -0.25], [0.86, -0.76, 0.04], [0.2, 0.2, 0.96]]; // drawn back by the hip
// the thumb, pushed at the lens. The arm is longer here than an arm is: a
// limb that stretches into a punch is what makes it read as fast.
const PUNCH_R = [[0.64, 0, 0.02], [0.98, -0.26, 0.5], [0.98, 0.04, 1.18], [-1, 0, 0]];
// further at the lens than the punch: the thumb that fills the frame
const LENS_THUMB_R = [[0.64, 0, 0.02], [0.92, -0.3, 0.62], [0.86, -0.08, 1.62], [-1, 0, 0.05]];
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

// ── posing an arm by where its wrist must go ───────────────────────────────
// Two bones and an elbow: given the shoulder, the wrist's target and which way
// the elbow points (the pole), the elbow is where both bones reach. A prop in a
// hand is then placed from the wrist the arm actually reached, so a mug never
// floats an inch off the fist that holds it.
const ARM_L1 = 0.58, ARM_L2 = 0.62;
function ik(S, Wt, pole, v, L1 = ARM_L1, L2 = ARM_L2) {
  const d = sub(Wt, S);
  const r = Math.min(Math.max(len(d), Math.abs(L1 - L2) + 0.05), (L1 + L2) * 0.999);
  const dir = norm(d);
  const W = add(S, mul(dir, r));
  const a = (L1 * L1 - L2 * L2 + r * r) / (2 * r);
  const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  const pp = sub(pole, mul(dir, dot(pole, dir)));
  const E = add(add(S, mul(dir, a)), mul(norm(len(pp) > 1e-6 ? pp : [0, -1, 0]), h));
  return [S, E, W, norm(v)];
}
const SR = [0.64, 0, 0.02], SL = [-0.64, 0, 0.02];
const mir = (v) => [-v[0], v[1], v[2]];
// where the middle of a hand is: the wrist, and a little along the fingers
const handOf = (arm, k = 0.2) => add(arm[2], mul(norm(arm[3]), k));

// ── props ──────────────────────────────────────────────────────────────────
// A prop is { id, frame, pos, size, rot: [yaw, pitch, roll], x } (dexbot.js KIT).
// Its rotation is the shader's: rotY · rotX · rotZ.
const KROT = (r = [0, 0, 0]) => mm(rotY(r[0]), mm(rotX(r[1]), rotZ(r[2])));
// a point of a prop, in the frame the prop lives in
const kitPoint = (k, lp) => add(k.pos, mul(mv(KROT(k.rot), lp), k.size ?? 1));
// where a prop must be for its own point `lp` to land on `target`
const kitWith = (k, lp, target) => ({ ...k, pos: sub(target, mul(mv(KROT(k.rot), lp), k.size ?? 1)) });
// the mug held by its handle: the handle's middle in the middle of the fist
const MUG_HANDLE = [0.31, 0, 0];

// ── more of the air ────────────────────────────────────────────────────────
// banknotes thrown from a point: they fly out, turn over as they fall, and are gone
function cash(t, t0, [ox, oy], n, seed, o = {}) {
  const life = o.life || 1.5;
  return Array.from({ length: n }, (_, i) => {
    const x = t - t0;
    if (x <= 0 || x >= life) return none("bill");
    const a = ((o.from ?? 0.15) + rnd(i, seed) * (o.fan ?? 0.7)) * Math.PI;
    const sp = (o.speed || 0.55) * (0.55 + 0.7 * rnd(i, seed + 1));
    const drag = 1 - 0.35 * Math.min(x, 1.4);
    const m = ["bill", ox + Math.cos(a) * sp * x * drag + 0.03 * Math.sin(x * 5 + i), oy - Math.sin(a) * sp * x * drag + 0.42 * x * x,
      (o.size || 0.032) * (0.8 + 0.4 * rnd(i, seed + 2)) * seg(x, 0, 0.08), rnd(i, seed + 3) * 1.2 - 0.6 + 1.5 * Math.sin(x * 2.2 + i),
      Math.cos(x * (5 + 5 * rnd(i, seed + 4)) + i), 1 - seg(x, life - 0.3, life)];
    return i % 3 === 1 ? [...m, "back"] : m;
  });
}
// banknotes falling all through the loop: each runs top to bottom a whole number
// of times, so the end of the loop is its start, and each enters and leaves off the frame
function rain(u, n, seed, o = {}) {
  return Array.from({ length: n }, (_, i) => {
    const sp = 1 + (i % (o.speeds || 2));
    const k = (((u * sp + rnd(i, seed)) % 1) + 1) % 1;
    const x = (o.x0 ?? 0.04) + (o.w ?? 0.92) * rnd(i, seed + 1) + 0.035 * Math.sin(TAU * (2 * u + rnd(i, seed + 2)));
    const m = ["bill", x, -0.08 + 1.16 * k, (o.size || 0.03) * (0.8 + 0.45 * rnd(i, seed + 3)), 0.7 * Math.sin(TAU * (u + rnd(i, seed + 4))) + rnd(i, seed + 5) - 0.5,
      Math.cos(TAU * ((1 + (i % 2)) * u + rnd(i, seed + 6))), 1];
    return i % 2 ? [...m, "back"] : m;
  });
}
// coins thrown up that turn as they fly, and bounce once where they land
function coins(t, t0, [ox, oy], n, seed, o = {}) {
  const life = o.life || 1.3, ground = o.ground ?? 0.9;
  return Array.from({ length: n }, (_, i) => {
    const x = t - t0;
    if (x <= 0 || x >= life) return none("coin");
    const a = ((o.from ?? 0.2) + rnd(i, seed) * (o.fan ?? 0.6)) * Math.PI;
    const sp = (o.speed || 0.7) * (0.6 + 0.6 * rnd(i, seed + 1));
    let y = oy - Math.sin(a) * sp * x + 0.9 * x * x;
    if (y > ground) y = ground - (y - ground) * 0.35;
    return ["coin", ox + Math.cos(a) * sp * x * 0.9, y, (o.size || 0.026) * (0.8 + 0.4 * rnd(i, seed + 2)) * seg(x, 0, 0.06), x * (9 + 6 * rnd(i, seed + 3)), 1 - seg(x, life - 0.25, life)];
  });
}
// wisps off something hot, rising and thinning, a whole number of times a loop
const steam = (u, [x, y], n, o = {}) => Array.from({ length: n }, (_, i) => {
  const d = drift(u * (o.rate || 2), i / n, [x + (i - (n - 1) / 2) * 0.022, y], [x + (i - (n - 1) / 2) * 0.03 + 0.01, y - (o.rise || 0.12)]);
  return ["steam", d.x, d.y, (o.size || 0.07) * d.size, d.k + i * 0.3, 0.85 * d.size * (o.alpha ?? 1)];
});
// a shake of the camera, around a moment
const shake = (t, at, w, amp, f = 37) => { const p = pulse(t, at, w); return [amp * p * Math.sin(t * f), amp * p * Math.cos(t * f * 1.3)]; };

// ── what every animated sticker shares ─────────────────────────────────────
// It hovers, its thruster flickers, and the gem on its antenna turns. `beam`
// turns the flame down the way a still sticker's is; a robot in flight keeps it.
const LIFE = { bob: 0.045, bobs: 2, beam: 0.55 };
// The camera of an animated sticker: close, the robot filling the frame the way
// the characters of the reference packs fill theirs. A sticker with the word
// under the robot steps back and up (CAPTION_CAM) to give the word the foot.
const CAPTION_CAM = { tgty: 0.24, fov: 2.92 };
const ANIM_CAM = { tgtx: 0, tgty: 0.58, fov: 2.62 };

// seconds: the loop.   hero: what differs from the still's pose all through.
// act(t, P, T, u): the body, at this moment; P already hovers.
// fx(t, P, at, T, u): the effects; `at` is the projector of the acted pose.
// caption: what the sticker SAYS. With no `mark` it is the word under the
// robot; with one, the scene says it itself — on a hologram, a comic burst, a
// banner, a neon sign, a thought — and `fx` draws it.

// the arms a scene is built from
const MUG_R = ik(SR, [0.8, -0.4, 0.64], [0.4, -1, -0.4], [-0.35, 0.3, 0.9]);
const SIP_R = ik(SR, [0.42, 0.84, 1.0], [1, -0.4, -0.5], [-0.75, 0.3, 0.45]);
const HI_L = mirror(UP_R);
const SHADES_L = ik(SL, [-0.36, 1.02, 1.12], [-1, -0.6, 0], [0.3, 0.92, 0.2]);
const GEMUP_R = ik(SR, [1.0, 1.0, 0.5], [1, -0.4, -0.6], [-0.15, 0.1, 1]);
const GEMLOOK_R = ik(SR, [0.62, 0.68, 0.98], [1, -0.7, -0.2], [-0.25, 0.1, 1]);
const POLISH_L = ik(SL, [-0.18, 0.98, 1.1], [-1, -0.6, -0.2], [0.85, 0.35, 0.35]);
const PILOT_R = ik(SR, [1.3, 0.78, 0.4], [0.3, -1, -0.3], [0.8, 0.55, 0.1]);
const GRIP_L = ik(SL, [-0.62, -0.98, 0.5], [-1, 0, -0.3], [0.35, -0.85, 0.35]);
const STOP_R = ik(SR, [0.92, 0.28, 0.9], [1, -0.7, -0.2], [0.02, 1, 0.12]);
const STOP_PUSH_R = ik(SR, [0.7, 0.32, 1.35], [1, -0.7, -0.2], [0.02, 1, 0.2]);
const PROJECT_L = ik(SL, [-1.02, 0.12, 0.55], [-1, -0.7, -0.3], [-0.1, 0.75, 0.65]);
const HUG_R = ik(SR, [0.66, -0.3, 1.05], [1, -0.6, -0.1], [-0.85, 0.25, 0.35]);
const CHIN_R = [[0.64, 0, 0.02], [0.98, -0.46, 0.5], [0.46, 0.16, 0.9], [-0.45, 0.88, 0.1]];
const SCREEN_R = ik(SR, [1.0, -0.15, 0.7], [1, -0.8, -0.2], [0.35, 0.55, 0.75]);
// NO: the forearms crossed over the head, palms out
const X_R = ik(SR, [-0.3, 1.0, 1.05], [1, 0.2, -0.4], [-0.6, 0.8, 0.1]);
const X_L = ik(SL, [0.3, 1.12, 1.15], [-1, 0.2, -0.4], [0.6, 0.8, 0.1]);

const SHADES = { id: "shades", frame: "head", pos: [0, 0.035, 0.925], size: 1, rot: [0, 0, 0] };
const SIREN = { id: "siren", frame: "head", pos: [0, 0.78, 0], size: 1.45, rot: [0, 0, 0] };
const CAP = { id: "cap", frame: "head", pos: [0, 0.18, 0], size: 1, rot: [0, 0, 0.06] };
const ROCKET = { id: "rocket", frame: "body", pos: [0.08, -1.72, 0.12], size: 1.12, rot: [0, 0, -1.16] };
const HEART = { id: "heart", frame: "body", pos: [0, -0.3, 0.98], size: 1.15, rot: [0, 0, 0] };
const LENS = { id: "magnifier", frame: "body", size: 0.92, rot: [0, 0, 0.18], x: [0.95] };
// the magnifier is held by its grip, a hand's length down the handle
const LENS_GRIP = [0, -0.72, 0];

const ANIMS = {
  // ── GM! — coffee first: a sip, the "ahh", and a hologram that says it ────
  hello: {
    seconds: 2.8,
    cam: { tgtx: -0.3, tgty: 0.62, fov: 2.75 },
    hero: { arms: [HI_L, MUG_R], hand: [0, 1], palm: [[0.12, 0, 1], [-0.6, 0, 0.8]], eye: 1, mouth: 0, head: [0.06, 0.02, 0.05], bodyYaw: -0.12 },
    caption: { text: "GM!", mark: "holo" },
    groove: { beats: 6, amp: 0.085, sway: 0.11, twist: 0.2, hold: [false, true], env: (t) => 1 - 0.7 * key(t, [[0.42, 0], [0.66, 1], [1.12, 1], [1.36, 0]]) },
    act: (t, P, T, u) => {
      const lower = key(t, [[0.3, 0], [0.56, 1, "io"], [1.42, 1], [1.74, 0, "back"]]);
      const sip = key(t, [[0.42, 0], [0.84, 1, "io"], [1.1, 1], [1.38, 0, "io"]]);
      const tilt = key(t, [[0.66, 0], [0.86, 1, "io"], [1.06, 1], [1.24, 0, "io"]]);
      const ahh = pulse(t, 1.36, 0.16);
      const waving = seg(t, 2.1, 2.2) * (1 - seg(t, 2.6, 2.74));
      const wave = waving * 0.5 * Math.sin((TAU * (t - 2.1)) / 0.26);
      // after the "ahh": a hop with a whole turn, mug and all
      const spin = t > 1.5 && t < 2.08 ? TAU * EASE.io(seg(t, 1.5, 2.08)) : 0;
      const hop = key(t, [[1.46, 0], [1.74, 1, "out"], [2.06, 0, "in"]]);
      const toast = pulse(t, 2.3, 0.3);
      const armR = nudge(mixArm(MUG_R, SIP_R, sip), [0, 0.04 * toast, 0], [0, 0.12 * toast, 0.04 * toast]);
      const armL = swing(mixArm(HI_L, mirror(REST_R), lower), wave);
      const blissful = t > 0.62 && t < 1.22;
      const mug = kitWith({ id: "mug", frame: "body", size: 1.55, rot: [0.15, -0.8 * tilt, 0.1 * tilt] }, MUG_HANDLE, handOf(armR, 0.17));
      return {
        arms: [armL, armR],
        kit: [mug],
        head: [P.head[0] - 0.06 * sip, P.head[1] - 0.16 * tilt + 0.06 * ahh, P.head[2] - 0.04 * sip - 0.05 * wave],
        lean: [P.lean[0] - 0.05 * tilt + 0.04 * ahh, P.lean[1] + 0.04 * wave],
        bodyYaw: P.bodyYaw + 0.1 * sip + spin,
        offset: [0, P.offset[1] + 0.1 * ahh + 0.42 * hop, 0],
        squash: squashTo(1 + 0.1 * ahh - 0.04 * pulse(t, 1.2, 0.1) + 0.08 * pulse(t, 1.56, 0.1) - 0.12 * pulse(t, 2.1, 0.09)),
        eye: blissful ? 7 : 1,
        // the eyes shrink to nothing where they change, so the change is never seen
        eyeScale: (1 - 0.6 * Math.max(pulse(t, 0.62, 0.06), pulse(t, 1.22, 0.06))) * (1 + 0.25 * pulse(t, 1.32, 0.12)),
        mouth: blissful ? 4 : t > 1.22 && t < 1.6 ? 1 : 0,
        ant: [spring(t, 1.3, 0.45, 3.2, 0.8) + 0.08 * wave, spring(t, 1.3, -0.25, 3.2, 0.8)],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.02 * ahh) },
      };
    },
    fx: (t, P, at, T, u) => {
      const armL = P.arms[0];
      const palm = at(handOf(armL, 0.3));
      const open = key(t, [[0.28, 1], [0.42, 0, "in"], [1.62, 0], [1.84, 1, "out"]]);
      const typed = t < 1.0 ? 1 : key(t, [[1.84, 0], [2.14, 1, "lin"]]);
      const top = at(kitPoint(P.kit[0], [0, 0.26, 0]));
      const cx = Math.min(Math.max(palm[0] + 0.05, 0.21), 0.79), cy = Math.max(palm[1] - 0.21, 0.13);
      return [
        ["holo", cx, cy, open > 0.001 ? 0.36 : 0, 0.18, open, { text: "GM!", typed, cursor: true, from: [palm[0], palm[1] - 0.02], textSize: 0.6 }],
        ...steam(u, [top[0], top[1]], 3, { rise: 0.13, size: 0.075 }),
        ...glints(t, 1.32, at([0, 1.6, 0.4]), 7, 41, { dist: 0.24, size: 0.024, colors: [C.white, C.gold, C.mint] }),
        ring(t, 1.86, [cx, cy], 0.2, 0.4, C.cyan, 0.5, false),
      ];
    },
  },

  // ── NICE! — shades down for a wink, up again, and the thumb at the lens ──
  thumbsup: {
    seconds: 2.4,
    hero: { kit: [{ ...SHADES, x: [-0.8] }], handS: [1, 2.7], arms: [mirror(REST_R), LENS_THUMB_R], palm: [[0.12, 0, 1], [0, 0, 1]], hand: [0, 2], eye: 1, mouth: 1, screen: 4, head: [0.04, 0, -0.08], bodyYaw: 0.1 },
    caption: { text: "NICE!", mark: "pow" },
    groove: { beats: 6, amp: 0.065, sway: 0.13, twist: 0.24, head: 0.14, hold: [true, false], env: (t) => 1 - 0.6 * key(t, [[1.36, 0], [1.5, 1], [1.8, 1], [1.95, 0]]) },
    act: (t, P, T, u) => {
      const hit = key(t, [[0.22, 1], [0.5, 0, "io"], [1.36, 0], [1.54, -0.35, "io"], [1.7, 1.12, "back"], [1.93, 1, "io"]]);
      const pull = Math.max(0, -hit) / 0.35;
      const out = Math.max(0, hit);
      const reach = key(t, [[0.34, 0], [0.6, 1, "io"], [1.3, 1], [1.5, 0, "io"]]);
      const down = key(t, [[0.62, 0], [0.84, 1, "io"], [1.16, 1], [1.3, 0, "back"]]);
      const glint = key(t, [[1.26, -0.8], [1.48, 0.9, "io"], [1.64, 0.9], [1.98, -0.8, "io"]]);
      const nods = pulse(t, 2.12, 0.12);
      const snap = pulse(t, 1.72, 0.16);
      const armR = mixArm(mixArm(REST_R, PULL_R, pull), LENS_THUMB_R, Math.min(out, 1.12));
      return {
        arms: [mixArm(sway(mirror(REST_R), u), SHADES_L, reach), armR],
        handS: [1, 1 + 1.7 * Math.min(out, 1.1) + 0.4 * snap],
        hand: [reach > 0.5 ? 1 : 0, 2],
        kit: [{ ...SHADES, pos: [0, 0.035 - 0.18 * down, 0.925 + 0.07 * down], rot: [0, 0.32 * down, 0.04 * down], x: [glint] }],
        head: [P.head[0] - 0.1 * pull, P.head[1] + 0.12 * down + 0.06 * nods - 0.05 * snap, P.head[2] + 0.05 * down],
        bodyYaw: P.bodyYaw + 0.45 * pull - 0.22 * snap,
        lean: [P.lean[0] - 0.08 * pull + 0.1 * snap, P.lean[1] - 0.04 * pull],
        offset: [0.04 * pull, P.offset[1] - 0.05 * pull, -0.1 * pull + 0.28 * snap],
        squash: squashTo(1 - 0.05 * pull + 0.06 * pulse(t, 1.7, 0.1)),
        // over the shades, one eye winks
        eye: down > 0.35 ? 2 : 1,
        eyeScale: 1 + 0.2 * pulse(t, 0.9, 0.1),
        mouth: down > 0.35 ? 0 : 1,
        ant: [spring(t, 1.7, 0.45, 3.4, 0.62) + spring(t, 1.3, 0.25, 3.2, 0.6), spring(t, 1.7, -0.4, 3.4, 0.62)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.03 * pull - 0.1 * snap) },
      };
    },
    fx: (t, P, at, T, u) => {
      const tip = at(add(P.arms[1][2], [-0.03, 0.42 * P.handS[1], 0.04]));
      const vis = key(t, [[0.22, 1], [0.42, 0, "in"], [1.62, 0], [1.8, 1, "back"]]);
      const k = seg(t, 1.7, 2.08);
      const lens = at([0.42, 0.06, 0.95], "head");
      const gl = pulse(t, 1.38, 0.12) + pulse(t, 1.84, 0.12);
      return [
        ["pow", 0.8 + 0.006 * Math.sin((TAU * t) / 0.6), 0.17, 0.15 * vis, "NICE!", -0.12 + 0.04 * Math.sin((TAU * t) / 1.2), INK.gold, 12],
        // the "ding" on the thumb as it lands
        ["burst", tip[0], tip[1], k > 0 && k < 1 ? 0.06 + 0.13 * EASE.out(k) : 0, 12, 0.55, C.white, 1 - k, 0.3, 0.009],
        ["spark", tip[0] + 0.02, tip[1] - 0.02, 0.075 * pulse(t, 1.84, 0.2), 0.4 * t],
        ["spark", lens[0], lens[1], 0.05 * gl, 0.3],
        ...glints(t, 1.72, tip, 7, 3, { dist: 0.22, size: 0.024, life: 0.6, colors: [C.white, C.gold, C.mint] }),
        ...glints(t, 0.86, at([-0.35, 0.3, 0.9], "head"), 5, 17, { dist: 0.12, size: 0.018, colors: [C.white, C.gold] }),
      ];
    },
  },

  // ── LFG! — money eyes, a crouch, a launch, and it makes it rain ──────────
  lfg: {
    seconds: 2.8,
    life: { bob: 0.04 },
    cam: { tgty: 0.3, fov: 3.05 },
    hero: { eye: 10, screen: 9 },
    caption: { text: "LFG!", ink: INK.gold, punch: [0.6, 1.38], hops: [1.62, 1.94, 2.26], shine: 1.45, size: 0.14, y: 0.878 },
    groove: { beats: 8, amp: 0.1, sway: 0.12, twist: 0.22, head: 0.14, arm: 0.1, env: (t) => key(t, [[0, 1], [0.14, 0], [1.42, 0], [1.6, 1]]) },
    act: (t, P) => {
      const crouch = key(t, [[0.12, 0], [0.42, 1, "io"], [0.53, 0, "in"]]);
      const air = key(t, [[0.47, 0], [0.9, 1, "out"], [1.32, 0, "in"]]);
      // a roll IN the picture, not a somersault: the face stays in the frame all the way round
      const flip = t > 0.5 && t < 1.3 ? -TAU * EASE.io(seg(t, 0.5, 1.3)) : 0;
      const land = pulse(t, 1.38, 0.11);
      const cheer = seg(t, 1.5, 1.62) * (1 - seg(t, 2.46, 2.62));
      const c = Math.sin((TAU * (t - 1.5)) / 0.32);
      const arm = (a, down, sx) => nudge(mixArm(a, down, crouch), [0, 0.03 * cheer * c, 0], [0.02 * sx * cheer * c, 0.1 * cheer * c, 0]);
      const fists = t > 0.25 && t < 0.56;
      return {
        arms: [arm(P.arms[0], mirror(DOWN_R), -1), arm(P.arms[1], DOWN_R, 1)],
        hand: fists ? [1, 1] : [0, 0],
        offset: [0, P.offset[1] - 0.2 * crouch + 0.66 * air + 0.05 * cheer * Math.abs(c), 0],
        squash: squashTo(1 - 0.15 * crouch + 0.15 * pulse(t, 0.57, 0.11) - 0.11 * land + spring(t, 1.44, 0.04, 4, 0.5)),
        lean: [P.lean[0] + 0.1 * crouch, P.lean[1] + flip + 0.04 * cheer * c],
        head: [0, P.head[1] + 0.12 * crouch, 0.05 * cheer * Math.sin((TAU * (t - 1.5)) / 0.64)],
        beam: [P.beam[0] * (1 + 2.4 * pulse(t, 0.62, 0.24)), P.beam[1] * (1 + 1.8 * pulse(t, 0.62, 0.26))],
        eye: crouch > 0.35 ? 11 : 10,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.27, 0.05), pulse(t, 0.5, 0.05))) * (1 + 0.18 * cheer * Math.max(0, c) + 0.3 * pulse(t, 0.62, 0.12)),
        mouth: crouch > 0.35 ? 2 : 1,
        ant: [spring(t, 0.5, 0.2, 3.2, 0.7) + spring(t, 1.38, -0.5, 3.4, 0.7), spring(t, 0.5, -0.5, 3.2, 0.85) + spring(t, 1.38, 0.3, 3.4, 0.7)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.04 * air - 0.04 * land), tgtx: shake(t, 1.38, 0.12, 0.05)[0], tgty: P.cam.tgty + shake(t, 1.38, 0.12, 0.05)[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const ground = at([0, -1.62, 0]);
      const hands = at([0, 1.2, 0.3]);
      return [
        ...rain(u, 9, 3, { size: 0.04 }),
        ...cash(t, 0.6, hands, 14, 7, { speed: 0.62, size: 0.045, from: 0.05, fan: 0.9 }),
        ...coins(t, 0.62, [hands[0], hands[1] + 0.05], 7, 13, { speed: 0.75, ground: 0.84, size: 0.034 }),
        ring(t, 0.5, ground, 0.24, 0.55, C.gold),
        puff(t, 0.5, ground, [-0.12, 0.01], 0.05, 0.7),
        puff(t, 0.52, ground, [0.12, 0.012], 0.045, 0.7),
        ring(t, 1.38, ground, 0.22, 0.45, C.mint),
        ...confetti(t, 1.4, [0.5, 0.62], 12, 23, { speed: 0.52, life: 1.1 }),
        ...glints(t, 1.4, at([0, 0.2, 0.5]), 6, 5, { dist: 0.3, size: 0.026, colors: [C.gold, C.white, C.mint] }),
      ];
    },
  },

  // ── GEM! — it looks close, polishes it, and holds it up to the light ─────
  gem: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM },
    hero: { arms: [mirror(REST_R), GEMUP_R], palm: [[0.12, 0, 1], [0, 1, 0.1]], hand: [0, 0], eye: 13, mouth: 1, head: [0.3, -0.22, -0.05], gaze: [0.05, 0.06], bodyYaw: 0.08 },
    caption: { text: "GEM!", ink: INK.ice, punch: [1.55], hops: [1.9, 2.25], shine: 1.62 },
    groove: { beats: 6, amp: 0.075, sway: 0.11, twist: 0.16, hold: [false, true], env: (t) => 1 - 0.7 * key(t, [[0.58, 0], [0.75, 1], [1.24, 1], [1.4, 0]]) },
    act: (t, P, T, u) => {
      const look = key(t, [[0.22, 0], [0.62, 1, "io"], [1.32, 1], [1.62, 0, "back"]]);
      const polish = key(t, [[0.62, 0], [0.8, 1, "io"], [1.24, 1], [1.4, 0, "io"]]);
      const circ = polish * 0.05;
      const ca = (TAU * (t - 0.62)) / 0.2;
      const armR = mixArm(GEMUP_R, GEMLOOK_R, look);
      const armL = mixArm(sway(mirror(REST_R), u), nudge(POLISH_L, [0, 0, 0], [circ * Math.cos(ca), circ * Math.sin(ca), 0]), polish);
      const high = 1 - look;
      const hand = handOf(armR, 0.16);
      const lift = 0.6 + 0.04 * turn(u, 4) * high;
      const pop = pulse(t, 1.6, 0.13);
      const wide = t > 0.42 && t < 1.55;
      const twirl = t > 1.66 && t < 2.3 ? TAU * EASE.io(seg(t, 1.66, 2.3)) : 0;
      const hop = key(t, [[1.62, 0], [1.94, 1, "out"], [2.28, 0, "in"]]);
      return {
        arms: [armL, armR],
        hand: [0, 0],
        palm: [P.palm[0], [0, 1, 0.1]],
        prop: [hand[0], hand[1] + lift * (1 - 0.3 * look), hand[2], 0.52 * (1 - 0.25 * look) * (1 + 0.1 * pop)],
        // sixteen facet steps: two whole turns of the gem, back on a face
        spin: (FACET * 16 * EASE.io(seg(t, 1.4, 2.7))) % FACET,
        head: [mix(P.head[0], 0.12, look), mix(P.head[1], 0.12, look) - 0.05 * pop, P.head[2] + 0.04 * polish * Math.sin(ca)],
        gaze: [mix(P.gaze[0], 0.03, look), mix(P.gaze[1], -0.02, look)],
        lean: [P.lean[0] + 0.05 * look - 0.04 * pop, P.lean[1] + 0.05 * high],
        bodyYaw: P.bodyYaw + twirl,
        offset: [0, P.offset[1] + 0.08 * pop + 0.36 * hop, 0.12 * look],
        squash: squashTo(1 + 0.07 * pop - 0.04 * pulse(t, 1.4, 0.1)),
        eye: wide ? 8 : 13,
        eyeScale: (1 - 0.6 * Math.max(pulse(t, 0.42, 0.06), pulse(t, 1.55, 0.06))) * (1 + 0.35 * pulse(t, 1.65, 0.13) + 0.06 * high * turn(u, 6)),
        mouth: wide ? 4 : 1,
        glow: P.glow * (1 + 0.35 * high),
        ant: [spring(t, 1.55, 0.4, 3.2, 0.8), spring(t, 1.55, -0.25, 3.2, 0.8)],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.06 * look) },
      };
    },
    fx: (t, P, at, T, u) => {
      const g = at([P.prop[0], P.prop[1], P.prop[2]]);
      const high = clamp01(1 - key(t, [[0.22, 0], [0.62, 1, "io"], [1.32, 1], [1.62, 0, "back"]]));
      const polish = key(t, [[0.62, 0], [0.8, 1, "io"], [1.24, 1], [1.4, 0, "io"]]);
      const ang = Math.atan2(g[1] + 0.06, g[0] - 0.66);
      return [
        // the light from above, falling on it. (A burst of fourteen rays, long and
        // short, is itself again a seventh of a turn on: it turns that far a
        // loop, and a spark, a four-pointed star, a quarter.)
        ["sweep", 0.66, -0.06, 0.62 * high, ang, "#FFE7A0", 0.55 * high, 0.15, "back"],
        ["burst", g[0], g[1], 0.21 * high, 14, 0.5, C.white, 0.6 * high * (0.75 + 0.25 * turn(u, 4)), (TAU / 7) * (u % 1), 0.006, "back"],
        ["spark", g[0] + 0.05, g[1] - 0.055, 0.066 * high * (0.55 + 0.45 * Math.abs(turn(u, 2))), (TAU / 4) * (u % 1)],
        ["spark", g[0] - 0.065, g[1] + 0.03, 0.036 * (high + polish) * (0.5 + 0.5 * Math.abs(turn(u, 2, 0.22))), (-TAU / 4) * (u % 1)],
        // the squeak of the cloth: glints off where it rubs
        ...Array.from({ length: 4 }, (_, i) => ["twinkle", g[0] + 0.07 * Math.cos(i * 1.9 + t * 7), g[1] + 0.05 * Math.sin(i * 2.3 + t * 6), 0.02 * polish * bump(u, (0.27 + i * 0.045) % 1, 0.03), i, [C.white, C.cyan][i % 2], 1]),
        ...glints(t, 1.58, g, 8, 7, { dist: 0.26, size: 0.026 }),
      ];
    },
  },

  // ── TO THE MOON — it rides a rocket, and trails the banner that says so ──
  moon: {
    seconds: 2.4,
    life: { bob: 0.03, bobs: 3, beam: 0.15 },
    cam: { tgtx: -1.32, tgty: -0.1, fov: 3.5 },
    hero: { kit: [ROCKET], flame: [1, 1.9, 0], arms: [GRIP_L, PILOT_R], hand: [0, 1], palm: [[0.3, -0.2, 0.9], [-0.12, 0, 1]], lean: [0.04, -0.2], bodyYaw: -0.1, head: [0.12, -0.04, 0.08], eye: 1, mouth: 1, screen: 2, beam: [0.3, 0.3] },
    caption: { text: "TO THE MOON", mark: "banner" },
    groove: { beats: 6, amp: 0.06, sway: 0.07, twist: 0.1, head: 0.12, hold: [true, false], env: (t) => 1 - key(t, [[1.42, 0], [1.56, 1], [1.98, 1], [2.12, 0]]) },
    act: (t, P, T, u) => {
      const boost = key(t, [[0.62, 0], [0.78, 1, "back"], [1.1, 0.25, "io"], [1.5, 0, "io"]]);
      const pump = pulse(t, 1.6, 0.2) + 0.8 * pulse(t, 1.92, 0.16);
      // out of the boost the rig swerves hard one way and back. (A full roll was
      // tried: a rig five units tall rolled about any point of itself sweeps a
      // circle bigger than the frame.)
      const swerve = seg(t, 0.98, 1.06) * (1 - seg(t, 1.38, 1.5)) * Math.sin((TAU * (t - 0.98)) / 0.52);
      // "wheee": both arms up, off the rocket, for a moment
      const wheee = key(t, [[1.42, 0], [1.58, 1, "back"], [1.96, 1], [2.14, 0, "io"]]);
      const winking = t > 1.5 && t < 2.08;
      const sh = shake(t, 0.82, 0.3, 0.06, 41);
      return {
        // the whole rig weaves as it climbs, and shakes the way anything under thrust does
        offset: [0.22 * turn(u, 1) + 0.01 * turn(u, 12) + 0.12 * boost + 0.12 * swerve, P.offset[1] + 0.2 * turn(u, 2, 0.25) + 0.1 * boost + 0.08 * Math.abs(swerve), 0.9 * boost],
        lean: [P.lean[0] + 0.1 * boost, P.lean[1] + 0.14 * turn(u, 1, 0.25) - 0.08 * boost - 0.38 * swerve],
        arms: [mixArm(P.arms[0], HI_L, wheee), mixArm(nudge(P.arms[1], [0, 0.03 * pump, 0], [0.03 * pump, 0.12 * pump, 0]), UP_R, wheee)],
        hand: [0, wheee > 0.5 ? 0 : 1],
        flame: [1 + 0.15 * turn(u, 9) + 0.8 * boost, 1.9 + 0.12 * turn(u, 6) + 1.1 * boost, turn(u, 8)],
        head: [P.head[0], P.head[1] + 0.06 * boost, P.head[2] + 0.04 * turn(u, 2)],
        // the wind lays the antenna back
        ant: [0.32 + 0.06 * turn(u, 6) + 0.2 * boost, 0.08 * turn(u, 4)],
        eye: boost > 0.4 ? 11 : wheee > 0.5 ? 1 : winking ? 2 : 1,
        eyeScale: 1 - 0.55 * Math.max(pulse(t, 0.66, 0.05), pulse(t, 1.0, 0.05), pulse(t, 1.5, 0.05), pulse(t, 2.08, 0.05)),
        mouth: boost > 0.4 ? 2 : 1,
        cam: { ...P.cam, tgtx: P.cam.tgtx + sh[0], tgty: P.cam.tgty + sh[1], fov: P.cam.fov * (1 - 0.04 * boost) },
      };
    },
    fx: (t, P, at, T, u) => {
      const r = P.kit[0];
      // the banner is towed from the top of the rocket's tail, above the flame, and the
      // wind lays it out behind
      const tail = at(kitPoint(r, [-0.36, -0.9, 0]));
      const back = at(kitPoint(r, [0, -2.2, 0]));
      const nozzle = at(kitPoint(r, [0, -1.5, 0]));
      const dir = Math.atan2(back[1] - tail[1], back[0] - tail[0]);
      // the banner swings with the swerve, a moment behind it
      const swerve = seg(t, 1.02, 1.1) * (1 - seg(t, 1.42, 1.54)) * Math.sin((TAU * (t - 1.02)) / 0.52);
      const tow = Math.PI + 0.1 + 0.04 * turn(u, 1) + 0.3 * swerve;
      const slope = Math.tan(dir);
      return [
        ["moon", 0.9, 0.09, 0.064 * (1 + 0.05 * turn(u, 2)), -0.5],
        ["twinkle", 0.74, 0.07, 0.018 * (0.6 + 0.4 * turn(u, 3)), 0.2, C.gold, 1],
        ["twinkle", 0.95, 0.28, 0.014 * (0.6 + 0.4 * turn(u, 3, 0.4)), 0.5, C.white, 1],
        // the air going past, along the line it climbs on
        ...[[0.32, 0.0, 0.11], [0.95, 0.3, 0.09], [0.6, 0.55, 0.07], [0.82, 0.8, 0.1]].map(([x, ph, l]) => {
          const d = drift(u, ph, [x + 0.45, 0.02 - 0.45 * slope], [x - 0.45, 0.02 + 0.45 * slope]);
          return ["streak", d.x, d.y, l * d.size, 0.009, Math.PI / 2 + dir];
        }),
        ...[[0.2, 0.1], [0.62, 0.45], [0.8, 0.7], [0.5, 0.85], [0.05, 0.3]].map(([x, ph], i) => {
          const d = drift(u * 2, ph, [x + 0.5, 0.05 - 0.5 * slope], [x - 0.5, 0.05 + 0.5 * slope]);
          return ["twinkle", d.x, d.y, 0.014 * d.size, i, [C.white, C.gold, C.mint][i % 3], 1, "back"];
        }),
        // what the engine leaves
        ...[0, 0.25, 0.5, 0.75].map((ph) => {
          const d = drift(u * 2, ph, nozzle, [nozzle[0] + 0.3 * Math.cos(dir), nozzle[1] + 0.3 * Math.sin(dir) + 0.03]);
          return ["dot", d.x, d.y, 0.025 + 0.05 * d.k, C.smoke, 0.5 * (1 - d.k) * seg(d.k, 0, 0.12), "back"];
        }),
        ["banner", tail[0], tail[1], 0.4, "TO THE MOON", (2 * u) % 1, INK.brand, tow],
      ];
    },
  },

  // ── SCAM ALERT — the light on its head turns, the hand says stop ─────────
  alert: {
    seconds: 2.4,
    life: { bob: 0.03 },
    hero: { kit: [{ ...SIREN, x: [0, 0, 0, 1.6] }], handS: [1, 1.3], arms: [PROJECT_L, STOP_R], palm: [[0.1, 1, 0.3], [0, 0, 1]], hand: [0, 0], spread: 0.22, eye: 6, mouth: 2, screen: 1, alert: 1, head: [0, 0.04, 0], bodyYaw: -0.06 },
    cam: { tgtx: -0.42, tgty: 0.8, fov: 2.8 },
    caption: { text: "SCAM ALERT", mark: "holo" },
    groove: { beats: 10, amp: 0.04, sway: 0.06, twist: 0.08, head: 0.08, arm: 0.05, hold: [true, false] },
    act: (t, P, T, u) => {
      const flash = 0.5 + 0.5 * Math.tanh(2.6 * turn(u, 5)); // five flashes a loop
      const push = EASE.back(seg(t, 0.24, 0.38)) * (1 - seg(t, 0.5, 0.66)) + EASE.back(seg(t, 0.72, 0.86)) * (1 - seg(t, 0.98, 1.16));
      const no = seg(t, 1.24, 1.32) * (1 - seg(t, 1.78, 2.06)) * Math.sin((TAU * (t - 1.24)) / 0.28);
      // NO: both arms crossed over its head, hopping
      const cross = key(t, [[1.18, 0], [1.32, 1, "back"], [1.86, 1], [2.04, 0, "io"]]);
      const hops = cross * Math.abs(Math.sin((TAU * (t - 1.32)) / 0.54));
      return {
        kit: [{ ...SIREN, x: [TAU * ((4 * u) % 1), 0, 0, 1.0 + 1.4 * flash] }],
        glow: 0.5 + 0.75 * flash,
        arms: [mixArm(nudge(PROJECT_L, [0, 0.02 * turn(u, 2), 0], [0, 0.03 * turn(u, 2), 0]), X_L, cross), mixArm(mixArm(STOP_R, STOP_PUSH_R, push), X_R, cross)],
        handS: [1, mix(1.3 + 0.5 * push, 1, cross)],
        head: [0.26 * no, P.head[1] - 0.04 * push, P.head[2] - 0.03 * no],
        bodyYaw: P.bodyYaw + 0.06 * no - 0.08 * push,
        offset: [0.012 * turn(u, 10) * (0.4 + 0.6 * flash), P.offset[1] + 0.22 * hops + 0.1 * pulse(t, 0.12, 0.1), 0.16 * push],
        squash: squashTo(1 + 0.08 * pulse(t, 0.12, 0.08) - 0.05 * cross * (1 - Math.abs(Math.sin((TAU * (t - 1.32)) / 0.54)))),
        lean: [P.lean[0] + 0.08 * push, P.lean[1]],
        eye: t > 0.2 && t < 0.5 ? 8 : 6,
        eyeScale: (1 - 0.5 * Math.max(pulse(t, 0.2, 0.05), pulse(t, 0.5, 0.05))) * (1 + 0.15 * pulse(t, 0.32, 0.12)),
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.08 * push), tgtx: shake(t, 0.36, 0.1, 0.03)[0] + shake(t, 0.84, 0.1, 0.03)[0] },
      };
    },
    fx: (t, P, at, T, u) => {
      const a = TAU * ((4 * u) % 1);
      const s = at([0, 1.05, 0], "head");
      const palm = at(handOf(P.arms[0], 0.3));
      const crossed = key(t, [[1.18, 0], [1.32, 1, "back"], [1.86, 1], [2.04, 0, "io"]]) > 0.25;
      const glitch = seg(t, 1.24, 1.3) * (1 - seg(t, 1.6, 1.66));
      const jit = glitch * 0.012 * Math.sign(Math.sin(t * 90));
      const push = pulse(t, 0.36, 0.16) + pulse(t, 0.84, 0.16);
      const hand = at(handOf(P.arms[1], 0.3 * P.handS[1]));
      return [
        // the light's two beams, swinging round behind it
        ["sweep", s[0], s[1], 0.7, a, "#FF2B2B", 0.55, 0.32, "back"],
        ["sweep", s[0], s[1], 0.7, a + Math.PI, "#FF2B2B", 0.55, 0.32, "back"],
        ["holo", 0.235 + jit, 0.64, 0.41, 0.17, 1, { text: "SCAM ALERT", theme: "red", from: crossed ? undefined : [palm[0], palm[1] - 0.03], flicker: 0.45 * glitch * (Math.sin(t * 70) > 0 ? 1 : 0), stripes: (3 * u) % 1, textSize: 0.42 }],
        ring(t, 0.3, hand, 0.16, 0.4, C.red, 1, false),
        ring(t, 0.78, hand, 0.16, 0.4, C.gold, 1, false),
        ["spark", hand[0] + 0.03, hand[1] - 0.06, 0.05 * push, t],
      ];
    },
  },

  // ── REKT — the chart climbs, it hopes, the chart falls off a cliff ───────
  sad: {
    seconds: 2.8,
    life: { bob: 0.028, bobs: 1 },
    cam: { tgtx: 0.2, tgty: 0.3, fov: 2.95 },
    hero: { arms: [mirror(LIMP_R), SCREEN_R], hand: [0, 0], palm: [[0.12, 0, 1], [0.1, 1, 0.3]], head: [0.32, 0.2, 0.1], bodyYaw: -0.1, eye: 5, mouth: 3, screen: 6, glow: 0.6 },
    caption: {
      text: "REKT", ink: INK.rekt, y: 0.872,
      letter: (i, t) => { const fall = key(t, [[1.02 + i * 0.12, 0], [1.3 + i * 0.12, 1, "bounce"], [2.3 + i * 0.05, 1], [2.65 + i * 0.05, 0, "back"]]); return [0, 0.02 * fall, 1, (i % 2 ? 1 : -1) * 0.2 * fall]; },
    },
    groove: { beats: 6, amp: 0.09, sway: 0.12, twist: 0.18, head: 0.14, hold: [false, true], env: (t) => key(t, [[0.3, 0], [0.44, 1], [0.88, 1], [0.98, 0]]) },
    act: (t, P, T, u) => {
      const hope = key(t, [[0.3, 0], [0.86, 1, "io"], [0.96, 1], [1.06, 0, "in"]]);
      const shock = pulse(t, 1.0, 0.1);
      const sink = key(t, [[1.02, 0], [1.5, 1, "out"], [2.3, 1], [2.75, 0, "io"]]);
      const dizzy = t > 1.06 && t < 1.66;
      const sadTear = t >= 1.66 || t < 0.3;
      const dead = spring(t, 1.04, 1, 1.6, 1.4);
      const faint = key(t, [[1.0, 0], [1.2, 1, "out"], [1.62, 1], [1.95, 0, "io"]]);
      // and then it sobs: three hiccups that jerk it up, and a slow rock
      const sob = pulse(t, 2.02, 0.07) + 0.8 * pulse(t, 2.26, 0.07) + 0.6 * pulse(t, 2.46, 0.07);
      const rock = seg(t, 1.9, 2.05) * (1 - seg(t, 2.6, 2.78)) * Math.sin((TAU * (t - 1.9)) / 0.88);
      const wob = faint * Math.sin((TAU * (t - 1.1)) / 0.36);
      const arm = (a, sx) => nudge(a, [0, -0.03 * sink + 0.08 * hope, 0], [0.08 * sx * dead, -0.04 * sink + 0.2 * hope, 0.06 * dead]);
      return {
        arms: [arm(sway(mirror(LIMP_R), u, 1, 1.2), 1), arm(SCREEN_R, 1)],
        // a sad body is not a still one: it heaves, slowly, all the way round
        offset: [0.025 * shock * Math.sin(t * 95) + 0.05 * rock + 0.03 * turn(u, 1), P.offset[1] - 0.3 * sink + 0.1 * hope + 0.16 * shock + 0.07 * sob + 0.035 * turn(u, 2, 0.1), 0],
        head: [P.head[0] - 0.1 * hope, P.head[1] + 0.12 * sink - 0.28 * hope, P.head[2] + 0.04 * sink + 0.12 * wob],
        // it faints backwards, and sways there while the stars go round
        lean: [P.lean[0] - 0.3 * faint + 0.1 * sink - 0.05 * hope - 0.05 * sob + 0.03 * turn(u, 2, 0.35), P.lean[1] - 0.04 * hope + 0.16 * wob + 0.1 * rock + 0.06 * turn(u, 1, 0.1)],
        squash: squashTo(1 - 0.06 * sink + 0.05 * hope + 0.04 * shock + 0.06 * sob),
        glow: P.glow * (1 + 0.6 * hope) * (1 - 0.4 * sink) * (1 - 0.6 * pulse(t, 1.1, 0.05) - 0.5 * pulse(t, 1.22, 0.04)),
        beam: [P.beam[0] * (1 - 0.6 * sink), P.beam[1] * (1 - 0.3 * sink)],
        eye: dizzy ? 12 : t > 0.3 && t < 0.97 ? 1 : t >= 0.97 && t <= 1.06 ? 8 : 5,
        eyeT: dizzy ? 2 * EASE.out(seg(t, 1.06, 1.66)) : 0,
        eyeScale: (1 - 0.6 * Math.max(pulse(t, 0.3, 0.05), pulse(t, 0.97, 0.04), pulse(t, 1.06, 0.04), pulse(t, 1.66, 0.06))) * (1 + 0.3 * shock),
        mouth: t > 0.3 && t < 0.97 ? 1 : t >= 0.97 && t <= 1.06 ? 4 : 3,
        // the tear on the glass: it runs, leaves, and another wells up before the loop ends
        tear: [t > 1.66 && t < 2.45 ? 0.2 * EASE.in(seg(t, 1.9, 2.4)) : 0, sadTear ? (t < 0.3 ? 1 - seg(t, 0.2, 0.3) : seg(t, 1.66, 1.8) * (1 - seg(t, 2.32, 2.42)) + seg(t, 2.5, 2.74)) : 0],
        ant: [0.35 * sink + spring(t, 1.02, 0.5, 2.4, 1.2), 0.15 * sink],
      };
    },
    fx: (t, P, at, T, u) => {
      const open = key(t, [[0.1, 1], [0.18, 0, "in"], [0.24, 0], [0.34, 1, "out"]]);
      const drawn = t < 0.2 ? 1 : key(t, [[0.24, 0], [0.88, 0.8, "io"], [1.0, 1, "in"]]);
      const crashed = drawn > 0.85;
      const shake2 = pulse(t, 1.0, 0.12);
      const palm = at(handOf(P.arms[1], 0.3));
      const top = at([0, 0.95, 0], "head");
      const sky = EASE.back(seg(t, 1.5, 1.8)) * (1 - seg(t, 2.4, 2.66));
      const cloud = [top[0] + 0.012 * Math.sin((TAU * t) / 1.4), Math.max(top[1] - 0.085, 0.07)];
      const tip = at([0, 1.3, 0], "head");
      return [
        ["holo", 0.75 + 0.01 * shake2 * Math.sin(t * 80), 0.3, open > 0.001 ? 0.38 : 0, 0.26, open, { chart: "crash", drawn, theme: crashed ? "red" : "cyan", label: "-99%", from: [palm[0], palm[1] - 0.02], flicker: 0.4 * pulse(t, 1.02, 0.08) }],
        ...Array.from({ length: 6 }, (_, i) => {
          const k = (((t / 0.42 + rnd(i, 31)) % 1) + 1) % 1;
          const m = ["dash", cloud[0] + (rnd(i, 32) - 0.5) * 0.16 - 0.03 * k, cloud[1] + 0.05 + 0.2 * k, 0.03 * clamp01(sky), 0.14, "#7FDFFF", 0.85 * clamp01(sky) * Math.sin(Math.PI * k) ** 0.5, 0.007];
          return i % 2 ? [...m, "back"] : m;
        }),
        ["cloud", cloud[0], cloud[1], 0.085 * sky],
        // the short circuit, as it falls
        ["twinkle", tip[0] + 0.03, tip[1] - 0.01, 0.04 * pulse(t, 1.1, 0.07), 0.3, C.gold, 1],
        ["twinkle", tip[0] - 0.035, tip[1] + 0.015, 0.034 * pulse(t, 1.22, 0.06), 0.9, C.white, 1],
        ["twinkle", tip[0] + 0.01, tip[1] - 0.03, 0.046 * pulse(t, 1.34, 0.08), 0.5, C.gold, 1],
        puff(t, 1.12, tip, [0.05, -0.12], 0.04, 0.8),
        puff(t, 1.2, tip, [-0.04, -0.14], 0.035, 0.8),
        ...glints(t, 0.98, [0.62, 0.32], 6, 19, { dist: 0.15, size: 0.02, colors: [C.red, C.white] }),
      ];
    },
  },

  // ── LOVE IT! — it hugs a heart, throws it up, it bursts, a new one grows ─
  love: {
    seconds: 2.6,
    cam: { ...CAPTION_CAM },
    hero: { kit: [{ ...HEART, x: [0, 0, 0, 0.7] }], arms: [mirror(HUG_R), HUG_R], palm: [[0.4, 0, 0.9], [-0.4, 0, 0.9]], hand: [0, 0], eye: 3, mouth: 0, screen: 3, head: [0, 0.04, 0.07], bodyYaw: 0 },
    caption: { text: "LOVE IT!", ink: INK.pink, punch: [1.3], wave: 0.007, size: 0.118, shine: 1.42 },
    groove: { beats: 6, amp: 0.1, sway: 0.18, twist: 0.2, head: 0.14, hold: [true, true], env: (t) => 1 - 0.8 * key(t, [[0.9, 0], [1.0, 1], [1.5, 1], [1.7, 0]]) },
    act: (t, P, T, u) => {
      // lub-dub, twice a loop
      const beat = bump(u, 0.08, 0.06) + 0.7 * bump(u, 0.19, 0.06) + bump(u, 0.62, 0.06) + 0.7 * bump(u, 0.73, 0.06);
      const squeeze = key(t, [[0.4, 0], [0.62, 1, "io"], [0.86, 1], [1.0, 0, "io"]]);
      const toss = key(t, [[0.98, 0], [1.28, 1, "out"]]);
      const up = key(t, [[0.96, 0], [1.14, 1, "back"], [1.48, 1], [1.8, 0, "io"]]);
      const regrow = EASE.back(seg(t, 1.74, 2.06));
      const gone = t > 1.3 && t < 1.74;
      const rock = 0.06 * turn(u, 2) * (1 - up);
      let heart = null;
      if (t <= 1.3) heart = { ...HEART, pos: [0, -0.3 + 2.4 * toss, 0.98 + 0.25 * toss], size: 1.15 * (1 + 0.08 * beat - 0.1 * squeeze), rot: [TAU * 0.5 * EASE.in(toss), 0, 0.3 * toss], x: [beat, 0, 0, 0.7 + 0.6 * beat] };
      else if (!gone && regrow > 0.02) heart = { ...HEART, size: 1.15 * regrow * (1 + 0.08 * beat), x: [beat, 0, 0, 0.7 * regrow] };
      return {
        kit: heart ? [heart] : [],
        arms: [mixArm(mirror(HUG_R), mirror(UP_R), up), mixArm(HUG_R, UP_R, up)],
        hand: [0, 0],
        lean: [P.lean[0] + 0.05 * squeeze, P.lean[1] + rock],
        head: [P.head[0], P.head[1] - 0.18 * up + 0.06 * squeeze, P.head[2] + 0.05 * turn(u, 2, 0.12) * (1 - up)],
        offset: [0, P.offset[1] + 0.14 * pulse(t, 1.16, 0.16) - 0.05 * pulse(t, 0.98, 0.1), 0],
        squash: squashTo(1 - 0.05 * squeeze - 0.06 * pulse(t, 0.98, 0.1) + 0.07 * pulse(t, 1.16, 0.14)),
        eye: squeeze > 0.4 ? 1 : 3,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.5, 0.05), pulse(t, 0.93, 0.05))) * (1 + 0.14 * beat + 0.35 * pulse(t, 1.34, 0.14)),
        screenT: beat,
        mouth: squeeze > 0.4 || (t > 1.2 && t < 1.7) ? 1 : 0,
        ant: [spring(t, 1.14, 0.45, 3.4, 0.8) + 0.1 * turn(u, 2, 0.1), spring(t, 1.14, -0.3, 3.4, 0.8)],
      };
    },
    fx: (t, P, at, T, u) => {
      const burstAt = at([0, 2.14, 1.1]);
      const k = (t - 1.3) / 0.8;
      const chest = at([0, -0.26, 1.0]);
      return [
        // it bursts into eight
        ...Array.from({ length: 8 }, (_, i) => {
          if (k <= 0 || k >= 1) return none("heart");
          const a = (i / 8) * TAU + 0.3;
          const d = (0.22 + 0.08 * rnd(i, 4)) * EASE.out(k);
          return ["heart", burstAt[0] + Math.cos(a) * d, burstAt[1] + Math.sin(a) * d * 0.8 + 0.12 * k * k, (0.024 + 0.014 * rnd(i, 5)) * Math.sin(Math.PI * k) ** 0.7, a - Math.PI / 2 + k, "lit"];
        }),
        ring(t, 1.3, burstAt, 0.2, 0.5, C.pink, 1, true),
        ...glints(t, 1.3, burstAt, 8, 9, { dist: 0.28, size: 0.022, colors: [C.white, C.pink, C.gold] }),
        // the magic of a new one
        ...glints(t, 1.76, chest, 7, 29, { dist: 0.2, size: 0.02, colors: [C.white, C.pink] }),
        // and two that are always in the air
        ...[[0.12, 0.0, 0.04, -0.3], [0.9, 0.5, 0.034, 0.3]].map(([x, ph, s, r]) => {
          const d = drift(u, ph, [x, 0.55], [x + 0.03 * Math.sign(x - 0.5), 0.22]);
          return ["heart", d.x + 0.012 * Math.sin(TAU * d.k), d.y, s * d.size, r + 0.25 * Math.sin(TAU * d.k), "lit"];
        }),
      ];
    },
  },

  // ── GN — a night cap, a neon sign, and a snore that wakes it, once ───────
  sleep: {
    seconds: 2.8,
    life: { bob: 0.03, bobs: 1 },
    cam: { tgty: 0.7, fov: 2.7 },
    hero: { kit: [{ ...CAP, x: [0] }], screen: 7 },
    caption: { text: "GN", mark: "neon" },
    groove: { beats: 2, amp: 0.1, sq: 0.06, sway: 0.12, twist: 0.08, head: 0.12, arm: 0.09, ant: 0.18 },
    act: (t, P, T, u) => {
      const breath = 0.5 - 0.5 * Math.cos(TAU * u);
      const nod = key(t, [[0, 0], [1.5, 1, "in"], [1.66, -0.5, "out"], [2.1, 0.25, "io"], [2.8, 0, "io"]]);
      const start = pulse(t, 1.66, 0.14);
      const peek = t > 1.62 && t < 2.05; // one moment awake
      // it tips over sideways as it sinks deeper, and the snore jerks it upright
      const doze = key(t, [[0.1, 0], [1.6, 1, "in"], [1.72, -0.25, "out"], [2.2, 0.1, "io"], [2.8, 0, "io"]]);
      const arm = (a, sx) => nudge(sway(a, u, 1, 1.2), [0, 0.02 * start, 0], [0.05 * sx * start, 0.06 * start, 0]);
      return {
        kit: [{ ...CAP, x: [0.25 * turn(u, 1) + spring(t, 1.66, 0.9, 2.6, 1.0)] }],
        arms: [arm(P.arms[0], -1), arm(P.arms[1], 1)],
        head: [P.head[0], P.head[1] + 0.22 * nod, P.head[2] + 0.08 * nod + 0.2 * doze],
        lean: [P.lean[0] + 0.08 * nod, P.lean[1] + 0.28 * doze],
        squash: squashTo(1 + 0.03 * breath),
        offset: [0, P.offset[1] + 0.03 * breath + 0.05 * start, 0],
        glow: P.glow * (1 + 0.2 * turn(u, 1)) + 0.25 * start,
        eye: peek ? 0 : 7,
        blink: peek ? key(t, [[1.62, 1], [1.72, 0.45, "out"], [1.86, 0.5], [2.05, 1, "in"]]) : 0,
        mouth: peek ? 2 : 4,
        ant: [-0.3 + 0.06 * turn(u, 1) + spring(t, 1.64, 0.5, 3, 0.9), 0.1],
      };
    },
    fx: (t, P, at, T, u) => {
      const mouth = at([0.03, -0.24, 0.9], "head");
      const r = 0.078 * EASE.out(seg(t, 0.25, 1.5)) * (1 - seg(t, 1.6, 1.66)) * (1 + 0.05 * Math.sin((TAU * t) / 0.5));
      // the Zs rise off the side of the head away from the cap's tip
      const from = at([-0.95, 0.35, 0], "head");
      const k = (t - 1.62) / 0.45;
      const c = [mouth[0] + 0.05, mouth[1] + 0.012];
      // the sign stutters when the snore wakes it
      const lit = t > 1.64 && t < 1.92 ? (Math.sin(t * 60) > 0.2 ? 1 : 0.2) : 1;
      return [
        ["neon", 0.74, 0.14, 0.085, "GN", lit, INK.night, "moon"],
        ["bubble", mouth[0] + 0.012 + r * 0.8, mouth[1] + 0.008 + r * 0.25, r],
        ...Array.from({ length: 6 }, (_, i) => (k <= 0 || k >= 1 ? none("dot") : ["dot", c[0] + Math.cos((i / 6) * TAU) * 0.09 * EASE.out(k), c[1] + Math.sin((i / 6) * TAU) * 0.09 * EASE.out(k), 0.012, C.cyan, 1 - k])),
        ring(t, 1.62, c, 0.075, 0.35, C.white, 1, false),
        ...[0, 1 / 3, 2 / 3].map((ph) => {
          const d = drift(u, ph, [from[0] - 0.02, from[1]], [Math.max(from[0] - 0.14, 0.08), Math.max(from[1] - 0.2, 0.08)]);
          return ["text", d.x, d.y, (0.03 + 0.055 * d.k) * d.size, "Z", 0.2 + 0.15 * Math.sin(TAU * d.k), INK.night];
        }),
        ...[[0.12, 0.17, 0.026, 0.1], [0.26, 0.08, 0.018, 0.45], [0.07, 0.33, 0.016, 0.75], [0.9, 0.32, 0.016, 0.3]].map(([x, y, s, ph]) => ["twinkle", x, y, s * (0.45 + 0.55 * bump(u, ph, 0.3)), 0, C.gold, 1]),
      ];
    },
  },

  // ── HMM... — a magnifying glass over one eye, a thought, an idea ─────────
  think: {
    seconds: 2.8,
    hero: { arms: [mirror(REST_R), CHIN_R], palm: [[0.12, 0, 1], [0, 0, 1]], hand: [1, 1], head: [-0.06, -0.02, -0.06], bodyYaw: 0.05, eye: 0, mouth: 5, gaze: [-0.02, 0.02], screen: 5 },
    caption: { text: "HMM...", mark: "thought" },
    groove: { beats: 4, amp: 0.085, sway: 0.13, twist: 0.17, head: 0.12, hold: [true, true], env: (t) => 1 - 0.7 * key(t, [[1.4, 0], [1.55, 1], [1.9, 1], [2.0, 0]]) },
    act: (t, P, T, u) => {
      // where the glass is over the face: x across it, and how near the lens it comes
      const sx = key(t, [[0.28, 0], [0.75, 1, "io"], [1.05, 1], [1.45, 0, "io"]]);
      const near = key(t, [[1.42, 0], [1.66, 1, "back"], [1.86, 1], [2.04, 0, "io"]]);
      const idea = seg(t, 2.0, 2.08) * (1 - seg(t, 2.5, 2.72));
      const got = clamp01(EASE.back(seg(t, 2.0, 2.16)) * (1 - seg(t, 2.46, 2.74)));
      const eyeAt = mix(-0.345, 0.345, sx);
      const lensC = [eyeAt - 0.01, 1.31 + 0.02 * turn(u, 3), 1.2 + 0.08 * near];
      const lens = kitWith({ ...LENS, size: 0.92 * (1 + 0.08 * near), x: [0.95 - 0.15 * near] }, [0, 0, 0], lensC);
      const grip = kitPoint(lens, LENS_GRIP);
      const armL = ik(SL, sub(grip, [0.06, 0.16, 0.02]), [-1, -0.6, -0.3], [0.2, 0.96, 0.1]);
      const taps = seg(t, 0.4, 0.45) * (1 - seg(t, 1.3, 1.35)) * Math.abs(Math.sin((TAU * (t - 0.4)) / 0.44));
      return {
        kit: [lens],
        arms: [armL, mixArm(nudge(CHIN_R, [0, 0, 0], [0, 0.035 * taps, -0.02 * taps]), EUREKA_R, got)],
        hand: [1, got > 0.5 ? 0 : 1],
        head: [P.head[0] + 0.1 * (sx - 0.5) + 0.04 * idea, P.head[1] - 0.06 * near - 0.08 * idea, P.head[2] + 0.04 * turn(u, 1) * (1 - idea)],
        gaze: [mix(-0.06, 0.06, sx) * (1 - near), 0.03 * (1 - near)],
        offset: [0, P.offset[1] + 0.3 * pulse(t, 2.12, 0.18), 0.65 * near],
        lean: [P.lean[0] + 0.16 * near, P.lean[1] + 0.06 * near],
        squash: squashTo(1 - 0.05 * pulse(t, 1.98, 0.08) + 0.06 * pulse(t, 2.08, 0.1)),
        eye: idea > 0.5 ? 8 : near > 0.5 ? 6 : 0,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 1.6, 0.05), pulse(t, 1.95, 0.05))) * (1 + 0.3 * pulse(t, 2.1, 0.12)),
        blink: Math.max(pulse(t, 0.2, 0.06), pulse(t, 2.03, 0.05), pulse(t, 2.62, 0.06)),
        mouth: idea > 0.5 ? 1 : 5,
        wave: (TAU * 3 * u) % TAU,
        screenT: (3 * u) % 1,
        glow: P.glow * (1 + 0.6 * pulse(t, 2.08, 0.2)),
        ant: [spring(t, 2.05, 0.5, 3.4, 0.7) + 0.08 * turn(u, 1), spring(t, 2.05, -0.3, 3.4, 0.7)],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.08 * near) },
      };
    },
    fx: (t, P, at, T, u) => {
      // the thought gives way to the bulb, and comes back, typed again
      const think = t < 1.98 ? 1 - EASE.in(seg(t, 1.86, 1.98)) : EASE.back(seg(t, 2.5, 2.7));
      const typed = t < 2.0 ? 1 : key(t, [[2.55, 0], [2.78, 1, "lin"]]);
      const bang = EASE.back(seg(t, 2.0, 2.14)) * (1 - seg(t, 2.52, 2.66));
      const head = at([0.6, 0.62, 0.3], "head");
      const spot = [0.77, 0.16];
      return [
        ["thought", 0.73, 0.17, 0.12 * think, "HMM...", head[0], head[1], INK.brand, typed],
        ["burst", spot[0], spot[1] - 0.012, 0.15 * clamp01(bang), 12, 0.72, C.gold, 0.9 * clamp01(bang), t * 0.8, 0.009, "back"],
        ["bulb", spot[0], spot[1], 0.07 * bang, 0.12],
        ...glints(t, 2.04, spot, 8, 13, { dist: 0.22, size: 0.022, colors: [C.gold, C.white] }),
        ["text", 0.13, 0.36 + 0.012 * turn(u, 2), 0.05 * (1 - bang), "?", -0.25 + 0.1 * turn(u, 2)],
      ];
    },
  },
};

/** How long one loop of `name` lasts, in seconds. */
const loopSeconds = (name) => (ANIMS[name] || {}).seconds;

// ── the groove ─────────────────────────────────────────────────────────────
// The scenes were sent back too: "animasi robotnya kurang dan membosankan".
// Measured, it was right: between its one big action the robot STOOD — in half
// the loops it moved at under a tenth of the speed of the busiest ones, and the
// sleeping one was still for 55 frames of 84. A sticker plays for ever in a
// chat, and a body that waits for its moment reads as a picture.
//
// So every sticker moves to a rhythm all the way through: down and squashed on
// each beat, up and stretched between; the hips sway one way and back over two
// beats and the body twists with them; the head nods a moment behind the body,
// the free arms bounce behind that, and the antenna swings last. A whole (and
// even) number of beats a loop, so the end is the start, and frame 0 at the top
// of a bounce. `env` turns it down where the action needs the body (a sip, a
// crouch); `hold` keeps it out of an arm that holds something, or a mug would
// leave the fist.
const GROOVE = { amp: 0.07, sq: 0.06, sway: 0.08, twist: 0.14, head: 0.1, arm: 0.07, ant: 0.22, hold: [false, false] };
function groove(P, t, u, spec) {
  const g = { ...GROOVE, ...spec };
  const k = g.env ? clamp01(g.env(t, u)) : 1;
  if (!(k > 0)) return {};
  const ph = u * g.beats + 0.5;
  const down = (x) => (0.5 + 0.5 * Math.cos(TAU * x)) ** 2; // 1 on the beat, 0 between
  const d = down(ph), dh = down(ph - 0.12), da = down(ph - 0.22);
  const sway = Math.sin(Math.PI * ph); // a full sway is two beats
  const sq = 1 - g.sq * k * d + g.sq * 0.6 * k * (1 - d);
  const sqv = squashTo(sq);
  return {
    offset: [P.offset[0] + 0.02 * k * sway, P.offset[1] + g.amp * k * (0.55 - d), P.offset[2]],
    squash: P.squash.map((v, i) => v * sqv[i]),
    lean: [P.lean[0] + 0.035 * k * d, P.lean[1] + g.sway * k * sway],
    bodyYaw: P.bodyYaw + g.twist * k * Math.sin(Math.PI * ph + 0.6),
    head: [P.head[0] - 0.4 * g.twist * k * Math.sin(Math.PI * (ph - 0.12) + 0.6), P.head[1] + g.head * k * (dh - 0.45), P.head[2] - 0.7 * g.sway * k * Math.sin(Math.PI * (ph - 0.12))],
    arms: P.arms.map((a, i) => (g.hold[i] ? a : nudge(a, [0, 0.35 * g.arm * k * (da - 0.5), 0], [(i ? 1 : -1) * 0.25 * g.arm * k * sway, g.arm * k * (da - 0.5), 0]))),
    ant: [P.ant[0] + g.ant * k * Math.sin(TAU * (ph - 0.3)), P.ant[1] + 0.5 * g.ant * k * Math.cos(Math.PI * (ph - 0.3))],
  };
}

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
  const acted = { ...alive, ...A.act(t, alive, T, u) };
  const P = A.groove ? { ...acted, ...groove(acted, t, u, A.groove) } : acted;
  // a mark with no size is not there, wherever its other numbers say it is
  // the words are the caption under the robot, unless the scene says them itself
  const words = A.caption.mark ? [] : [captionMark(A, t, T, u)];
  P.marks = [...(A.fx ? A.fx(t, P, projector(P), T, u) : []), ...words].map((m) => (m[3] > 1e-6 ? m : none(m[0])));
  return P;
}

module.exports = { ANIMS, LIFE, ANIM_CAM, FACET, frameAt, loopSeconds, projector, mixArm, ik, kitPoint, handOf, MUG_HANDLE };
