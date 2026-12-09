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
//     night cap, a magnifying glass; and for the second ten a coin, a trophy,
//     a top hat, a megaphone, a phone, a BUY button, a rug — dexbot.js KIT);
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

const { REST_R, UP_R, CHEEK_R, LIMP_R, WAVE_R } = ARMS;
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
      rnd(i, seed + 3) * TAU + (3 + 6 * rnd(i, seed + 4)) * x, (o.colors || PARTY)[i % (o.colors || PARTY).length], 1 - seg(x, life - 0.4, life), Math.cos(x * (7 + 6 * rnd(i, seed + 5)) + i)];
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

// a prop worn on the head and the same prop held in the body's frame are one
// prop: what lets a hat leave the head and come back to it without a jump
const HROT = (h) => mm(rotY(h[0]), mm(rotX(h[1]), rotZ(h[2])));
// a point of the head, in the body's frame (the shader's: HC + H·p)
const headToBody = (head, p) => add(HC, mv(HROT(head), p));
// the yaw, pitch and roll of a rotation built as rotY · rotX · rotZ
const eulerYXZ = (M) => [Math.atan2(M[0][2], M[2][2]), Math.asin(Math.max(-1, Math.min(1, -M[1][2]))), Math.atan2(M[1][0], M[1][1])];
const offHead = (head, k) => ({ ...k, frame: "body", pos: headToBody(head, k.pos), rot: eulerYXZ(mm(HROT(head), KROT(k.rot))) });
// a prop thrown from one place to another: an arc `high` above the straight
// line, its turns blended, and `flips` whole turns of pitch on the way
const thrown = (A, B, s, high, flips = 0) => ({
  ...A,
  pos: add(mix3(A.pos, B.pos, s), [0, 4 * high * s * (1 - s), 0]),
  rot: [mix(A.rot[0], B.rot[0], s), mix(A.rot[1], B.rot[1] + TAU * flips, s), mix(A.rot[2], B.rot[2], s)],
  size: mix(A.size ?? 1, B.size ?? 1, s),
});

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

// ── the second ten: their props, arms and moments ──────────────────────────
// WAGMI: a coin flipped from the thumb, caught, shown
const COIN = { id: "coin", frame: "body", size: 0.82, rot: [0, 0, 0] };
const COIN_GRIP = [0, -0.36, 0]; // held by its lower edge, face to the lens
const FLIP_R = ik(SR, [0.86, -0.3, 0.62], [1, -0.6, -0.3], [-0.25, 0.9, 0.35]);
const CATCH_R = ik(SR, [1.02, 0.22, 0.66], [1, -0.7, -0.3], [-0.2, 0.75, 0.62]);
const SHOW_R = ik(SR, [1.12, 0.58, 0.8], [1, -0.6, -0.5], [-0.15, 0.96, 0.25]);
const WAGMI_FLIP = [0.56, 1.66];
// the coin in the air at fraction s of the flip: off the thumb flat, four and a
// quarter turns, and into the catching hand face first
function wagmiCoin(s) {
  const p0 = add(handOf(FLIP_R, 0.24), [0, 0.13, 0]);
  const pc = add(handOf(CATCH_R, 0.2), [0, -COIN_GRIP[1] * COIN.size, 0]);
  return { ...COIN, pos: add(mix3(p0, pc, s), [0, 4 * 2.1 * s * (1 - s), 0]), rot: [0.25 * Math.sin(Math.PI * s), -Math.PI / 2 + TAU * 4.25 * s, 0] };
}
// HODL: the coin hugged to the chest, and the storm
const BIG_COIN = { id: "coin", frame: "body", pos: [0, -0.3, 0.98], size: 1.32, rot: [0, 0, 0] };
const hodlStorm = (t) => key(t, [[0.32, 0], [0.48, 1, "out"], [1.42, 1], [1.6, 0, "io"]]);
// GG: the trophy, gripped by its stem
const TROPHY = { id: "trophy", frame: "body", size: 1.45, rot: [-0.25, 0, 0] };
const TROPHY_GRIP = [0, -0.12, 0];
const RAISE_R = ik(SR, [1.06, 0.92, 0.36], [1, -0.3, -0.6], [0.05, 1, 0.1]);
const TCHEST_R = ik(SR, [0.42, -0.18, 0.96], [1, -0.7, -0.1], [-0.3, 0.92, 0.25]);
const TKISS_R = ik(SR, [0.3, 0.4, 1.12], [1, -0.6, -0.2], [-0.3, 0.9, 0.3]);
// SER: the top hat, on the head and in the hand
const TOPHAT = { id: "tophat", frame: "head", pos: [0.04, 0.86, 0], size: 0.92, rot: [0, 0, -0.12] };
const HAT_HELD = { id: "tophat", frame: "body", size: 0.92, rot: [0.3, 0.45, 0.25] };
const HAT_BRIM = [0, 0.02, -0.74]; // the hand holds the brim, the crown to the lens
const HIP_L = [[-0.64, 0, 0.02], [-1.12, -0.28, 0.12], [-0.86, -0.7, 0.32], [0.6, -0.3, 0.4]];
const PRESENT_R = ik(SR, [1.12, -0.3, 0.72], [1, -0.8, 0], [0.92, 0.25, 0.3]);
const HATCATCH_R = ik(SR, [0.8, 0.28, 0.82], [1, -0.7, -0.2], [-0.3, 0.6, 0.75]);
const BOWHAT_R = ik(SR, [0.72, -0.12, 0.86], [1, -0.7, 0], [-0.5, 0.5, 0.6]);
const SER_POP = [0.4, 0.9], SER_TOSS = [1.98, 2.3];
const serBow = (t) => key(t, [[0.98, 0], [1.32, 1, "io"], [1.6, 1], [1.9, 0, "io"]]);
// the head, as the act moves it: the hat leaves it and lands on it as it is THEN
const serHead = (t, h) => { const nod = key(t, [[0.26, 0], [0.38, 1, "in"], [0.52, 0, "out"]]); return [h[0], h[1] + 0.3 * nod + 0.25 * serBow(t), h[2] + 0.05 * serBow(t)]; };
// BIG NEWS!: the megaphone at the mouth, and the breaths between the shouts
const MEGA = { id: "megaphone", frame: "body", size: 1.35, rot: [1.2, -0.14, 0] };
const MOUTH = [0.02, -0.2, 0.9];
const MEGA_GRIP = [0, -0.26, -0.12];
const bigQuiet = (t) => key(t, [[0.1, 0], [0.3, 1, "io"], [0.48, 1], [0.54, 0, "out"]]) + key(t, [[1.18, 0], [1.32, 1, "io"], [1.42, 1], [1.48, 0, "out"]]);
// LOL: the phone held up to show it, the laugh, and the roll
const PHONE = { id: "phone", frame: "body", size: 1.4, rot: [0.3, -0.05, 0.12] };
const PHONE_GRIP = [0, -0.3, -0.03];
const PHONE_L = ik(SL, [-0.88, 0.22, 0.95], [-1, -0.6, -0.3], [0.1, 0.95, 0.3]);
const BELLY_R = ik(SR, [0.42, -0.62, 0.86], [1, -0.4, 0], [-0.8, -0.2, 0.55]);
const SLAP_R = ik(SR, [1.0, -1.0, 0.55], [1, 0.2, 0.2], [0.1, -0.98, 0.15]);
const WIPE_R = ik(SR, [0.5, 0.95, 1.02], [1, -0.6, -0.2], [-0.6, 0.6, 0.4]);
const LOL_ROLL = [0.98, 1.62];
const LOL_PIVOT = [0, 0.45, 0];
// WOW!: the shades pushed up onto the forehead
const SHADES_UP = { ...SHADES, pos: [0, 0.6, 0.72], rot: [0, -0.55, 0] };
// BUY THE DIP: the button, the fist on it, the chart
const BUTTON = { id: "button", frame: "body", pos: [1.05, -0.72, 0.8], size: 1.05, rot: [-0.35, 0.28, 0] };
const SLAMUP_R = ik(SR, [0.98, 0.78, 0.5], [1, -0.4, -0.5], [0.1, 1, 0.05]);
const dipTop = (press) => kitPoint(BUTTON, [0, 0.07 - 0.06 * press, 0]);
const dipArm = (press) => ik(SR, add(dipTop(press), [0.02, 0.27, 0.03]), [1, 0.3, -0.4], [0, -1, 0.12]);
const dipPress = (t) => (t < 0.4 ? 1 - key(t, [[0.12, 0], [0.4, 1, "io"]]) : t < 1.22 ? 0 : key(t, [[1.22, 0], [1.25, 1, "in"]]));
const dipDrawn = (t) => (t < 0.28 ? 1 : t < 1.0 ? 0.55 * EASE.io(seg(t, 0.3, 1.0)) : t < 1.27 ? 0.55 : 0.55 + 0.45 * EASE.out(seg(t, 1.27, 1.8)));
// RUG PULLED: a rug in the world, under the robot or on its way off
const RUG = { id: "rug", frame: "world", size: 1.0, rot: [0.18, 0.4, 0] };
// the yank keeps its speed across the seam: the same number at the end of the loop and at its start
const RUG_V = (0.9 * 3) / 0.38;
const rugX = (t) => (t < 0.3 ? -0.9 - RUG_V * t - 22 * t * t : t < 1.4 ? null : t < 1.78 ? 4.2 * (1 - EASE.out(seg(t, 1.4, 1.78))) : t < 2.42 ? 0 : -0.9 * EASE.in(seg(t, 2.42, 2.8)));
const rugSpeed = (t) => (t < 0.3 ? RUG_V + 44 * t : t > 2.42 ? RUG_V * seg(t, 2.42, 2.8) ** 2 : 0);
const rugAt = (t, oy, sq) => { const x = rugX(t); return x === null ? [] : [{ ...RUG, pos: [x, oy - 1.3 * sq[1] - 0.03, 0.12] }]; };
// NEW LISTING: the Dexvra token dropped into a portal, and a new one out of it.
// "buat lebih premium … tokennya pakai logo dexvra … pakai font aja, ga usah ada
// gambar kuningnya": the token is the brand's own (dark glass, the mark lit on
// it), the portal is modelled, and nothing in the scene is gold.
const NL_TOKEN = { id: "token", frame: "body", size: 0.95, rot: [0, 0, 0] };
const TADA_L = ik(SL, [-1.12, 0.25, 0.55], [-1, -0.6, -0.4], [-0.45, 0.85, 0.3]);
const DROP_R = ik(SR, [1.12, -0.3, 0.72], [1, -0.4, -0.4], [0.05, 0.98, 0.18]);
const ANTIC_L = ik(SL, [-0.36, -0.45, 0.86], [-1, -0.6, 0], [0.6, 0.5, 0.4]);
const ANTIC_R = ik(SR, [0.36, -0.45, 0.86], [1, -0.6, 0], [-0.6, 0.5, 0.4]);
// held out to the lens beside the face, not over it
const OFFERCOIN_R = ik(SR, [0.88, 0.02, 1.12], [1, -0.6, -0.3], [-0.2, 0.96, 0.2]);
// the portal floats under the hand that drops the token into it, tipped to the lens
const PORTAL = add(handOf(DROP_R, 0.2), [0.04, -0.72, 0]);
const PORTAL_KIT = { id: "portal", frame: "body", size: 0.88, rot: [0, 0.42, 0] };
// where the new token hangs in the light before it goes to the hand
const HOVER = add(PORTAL, [0, 0.82, 0.1]);
const NL_DROP = [0.6, 0.88], NL_RISE = [1.36, 1.72], NL_CATCH = 2.05;
const nlOpen = (t) => key(t, [[0.3, 0], [0.56, 1, "back"], [1.9, 1], [2.3, 0, "io"]]);
const nlBuild = (t) => key(t, [[0.9, 0], [1.33, 1, "in"], [1.37, 0, "out"]]);
// THANK YOU: the heart held out
const OFFER_R = ik(SR, [0.36, 0.06, 1.18], [1, -0.7, -0.1], [-0.75, 0.35, 0.55]);
const HEART_OUT = { ...HEART, pos: [0, 0.12, 1.38], size: 0.82 };

// ── the third set ──────────────────────────────────────────────────────────
// "pump it ape in and bullish buat animasi visual premium". The colours are the
// brand's (mint, cyan, white; red only for a falling chart), as NEW LISTING's
// are: no gold anywhere.
const BRAND = [C.mint, C.cyan, C.white, "#8DF7FF"];
// A point of the world in the robot's own frame, as the robot stands in S (the
// inverse of what projector does), so a hand can hold a thing that stays put
// while the robot moves under it: a pump on the floor.
const standRot = (S) => mm(rotZ(S.lean[1]), mm(rotX(S.lean[0]), rotY(S.bodyYaw)));
const dirToRobot = (S, d) => { const R = standRot(S); return [0, 1, 2].map((i) => R[0][i] * d[0] + R[1][i] * d[1] + R[2][i] * d[2]); };
const toRobot = (S, w) => { const b = dirToRobot(S, sub(w, S.offset)); return [b[0] / S.squash[0], b[1] / S.squash[1], b[2] / S.squash[2]]; };
// the projector for things in the world (a pool, a pump, a chart on the floor)
const worldAt = (P) => projector({ ...P, offset: [0, 0, 0], lean: [0, 0], bodyYaw: 0, squash: [1, 1, 1] });
// a token in the air: the coin effect, drawn as the Dexvra token
const asTokens = (ms) => ms.map((m) => (m[3] > 0 ? [...m, "token"] : m));

// PUMP IT! — three strokes of a floor pump, then the big one: the needle pegs.
// The pump stands in the world, so it stays planted while the robot leans into
// it and hops; the hand holds the handle wherever the handle is.
const PUMP = { id: "pump", frame: "world", pos: [1.3, -0.72, 0.55], size: 1.75, rot: [-0.32, 0, 0] };
const PUMP_STROKES = [0.26, 0.68, 1.1];
const PUMP_SLAM = 1.84;
const pumpGrip = (h) => kitPoint(PUMP, [0, 0.30 + 0.34 * h, 0]);
const PUMP_GRIP_UP = [0.02, 0.16, 0.02]; // the wrist above the handle it grips (world)
// the handle: up at rest, down on each stroke (a fast push, a slower draw); drawn
// high for the big one and slammed, left down while the robot cheers, then
// drawn back up to the top for the next loop
const pumpHandle = (t) => {
  if (t < 1.56) return 1 - PUMP_STROKES.reduce((s, at) => s + key(t, [[at, 0], [at + 0.12, 0.92, "in"], [at + 0.4, 0, "out"]]), 0);
  if (t < 2.3) return key(t, [[1.56, 1], [1.76, 1.12, "out"], [PUMP_SLAM, 0, "in"]]);
  return key(t, [[2.3, 0], [2.7, 1, "io"]]);
};
// the needle: a step up with every stroke, past the end of the scale on the big
// one (where it shivers), and back to nothing as the valve lets the air go
const pumpNeedle = (t) => {
  const steps = PUMP_STROKES.reduce((s, at) => s + 0.24 * key(t, [[at + 0.08, 0], [at + 0.3, 1, "back"]]), 0);
  const peg = key(t, [[PUMP_SLAM, 0], [PUMP_SLAM + 0.16, 1, "back"]]);
  const shiver = 0.012 * Math.sin(t * 70) * key(t, [[PUMP_SLAM + 0.12, 0], [PUMP_SLAM + 0.2, 1], [2.3, 1], [2.38, 0]]);
  return (steps + 0.31 * peg + shiver) * (1 - key(t, [[2.36, 0], [2.68, 1, "io"]]));
};
const pumpCheer = (t) => key(t, [[1.92, 0], [2.02, 1, "out"], [2.22, 1], [2.32, 0, "io"]]);

// APE IN — a dive, head first, into a pool of Dexvra tokens
const POOL = { id: "pool", frame: "world", pos: [0.1, -2.15, 0.35], size: 1.25, rot: [0, 0.55, 0] };
const DIVE_L = [[-0.64, 0.02, 0.02], [-0.5, 0.56, 0.12], [-0.12, 1.08, 0.2], norm([0.3, 0.95, 0.05])];
const DIVE_R = mirror(DIVE_L);
const APE_ENTRY = kitPoint(POOL, [0, 0.02, -0.28]); // where the head goes in (world), on the tilted surface
const APE_SPLASH = 0.9, APE_OUT = 1.53;
// the splash ring the pool carries: how far it has run, and how hard
const poolSplash = (t) => (t >= APE_SPLASH && t < APE_SPLASH + 0.55 ? [seg(t, APE_SPLASH, APE_SPLASH + 0.55), 0.16] : t >= APE_OUT && t < APE_OUT + 0.55 ? [seg(t, APE_OUT, APE_OUT + 0.55), 0.2] : [0, 0]);
const apeRoll = (t) => Math.PI * EASE.io(seg(t, 0.52, 0.95)) + Math.PI * EASE.out(seg(t, 1.52, 1.74));
const apeY = (t) => {
  if (t < 0.44) return -0.18 * key(t, [[0.26, 0], [0.44, 1, "io"]]);
  if (t < 0.7) return mix(-0.18, 0.55, EASE.out(seg(t, 0.44, 0.7)));
  if (t < 1.04) return mix(0.55, -1.6, EASE.in(seg(t, 0.7, 1.04)));
  if (t < 1.5) return -1.6 + 0.04 * Math.sin(Math.PI * seg(t, 1.04, 1.5)) * Math.sin(TAU * 3 * seg(t, 1.04, 1.5));
  if (t < 1.66) return mix(-1.6, 0.15, EASE.out(seg(t, 1.5, 1.66)));
  if (t < 1.86) return mix(0.15, -1.35, EASE.in(seg(t, 1.66, 1.86)));
  if (t < 2.42) return -1.35 + 0.05 * Math.sin(TAU * 2 * seg(t, 1.86, 2.42));
  return mix(-1.35, 0, EASE.io(seg(t, 2.42, 2.92)));
};
const APE_THROWS = [1.98, 2.22];

// BULLISH — the chart falls, the bull charges it, and tosses it up green
const CANDLES = { id: "candles", frame: "world", pos: [2.05, -1.15, 0.05], size: 1.45, rot: [-0.4, 0, 0] };
const HORNS = { id: "horns", frame: "head", pos: [0, 0, 0], size: 1, rot: [0, 0, 0] };
const FLEX_R = ik(SR, [1.12, 0.5, 0.22], [1, -1, -0.2], [-0.45, 0.88, 0.12]);
const BULL_HIT = 1.3;
const bullChart = (t) => key(t, [[0.26, 1], [0.66, 0, "io"], [BULL_HIT, 0], [BULL_HIT + 0.3, 1, "lin"]]);
const bullBear = (t) => key(t, [[0.3, 0], [0.5, 1, "out"], [BULL_HIT, 1], [BULL_HIT + 0.02, 0, "lin"]]);
const BULL_SNORTS = [0.74, 0.96];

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

  // ── the second ten ("buatkan versi lebih banyak lagi dan premium") ───────
  // Each one is a scene with a thing in it, like the first ten: a coin
  // flipped, a coin held through a storm, a trophy, a top hat, a megaphone, a
  // phone, the shades again, a BUY button, a rug, a heart.

  // ── WAGMI — a coin flipped high, caught, and held up to the light ────────
  wagmi: {
    seconds: 2.8,
    cam: { tgtx: -0.3, tgty: 0.72, fov: 2.8 },
    hero: { arms: [PROJECT_L, SHOW_R], hand: [0, 1], palm: [[0.2, 0.6, 0.8], [-0.6, 0, 0.8]], eye: 13, mouth: 1, screen: 2, head: [0.14, -0.04, 0.06], bodyYaw: -0.06 },
    caption: { text: "WAGMI", mark: "holo" },
    groove: { beats: 6, amp: 0.08, sway: 0.12, twist: 0.18, hold: [true, true], env: (t) => 1 - 0.8 * key(t, [[0.36, 0], [0.5, 1], [1.72, 1], [1.92, 0]]) },
    act: (t, P, T, u) => {
      const lower = key(t, [[0.12, 0], [0.42, 1, "io"]]);
      const open = key(t, [[0.62, 0], [1.16, 1, "io"]]);
      const raise = key(t, [[1.72, 0], [2.08, 1, "back"]]);
      const down = t < 0.6 ? lower : t < 1.72 ? 1 : 1 - raise;
      let armR = t < 0.6 ? mixArm(SHOW_R, FLIP_R, lower) : t < 1.72 ? mixArm(FLIP_R, CATCH_R, open) : mixArm(CATCH_R, SHOW_R, raise);
      // the flick: the thumb snaps up
      armR = nudge(armR, [0, 0, 0], [0, 0.07 * pulse(t, 0.56, 0.06), 0]);
      const flying = t > WAGMI_FLIP[0] && t < WAGMI_FLIP[1];
      let coin;
      if (flying) coin = wagmiCoin(seg(t, WAGMI_FLIP[0], WAGMI_FLIP[1]));
      else if (t < 0.6) coin = kitWith({ ...COIN, rot: [0, -0.5 * Math.PI * lower, 0] }, [0, -0.36 * (1 - lower) - 0.12 * lower, 0], handOf(armR, mix(0.2, 0.24, lower)));
      else coin = kitWith(COIN, COIN_GRIP, handOf(armR, 0.2));
      const look = flying ? clamp01((coin.pos[1] - 0.5) / 1.9) : 0;
      const caught = pulse(t, 1.68, 0.12);
      const hop = key(t, [[1.92, 0], [2.12, 1, "out"], [2.34, 0, "in"]]);
      const gemEyes = t < 0.18 || t > 2.06;
      return {
        arms: [nudge(P.arms[0], [0, 0, 0], [0, 0.03 * turn(u, 2), 0]), armR],
        hand: [0, t < 0.56 ? (lower > 0.5 ? 2 : 1) : flying ? 0 : 1],
        kit: [coin],
        head: [P.head[0] + 0.1 * look - 0.06 * down, P.head[1] - 0.42 * look + 0.08 * caught, P.head[2] - 0.05 * look],
        gaze: [0.02 * look, 0.07 * look],
        lean: [P.lean[0] - 0.08 * look + 0.05 * caught, P.lean[1] - 0.05 * look],
        offset: [0, P.offset[1] - 0.06 * pulse(t, 0.5, 0.1) + 0.32 * hop, 0],
        squash: squashTo(1 - 0.07 * pulse(t, 0.5, 0.09) + 0.07 * pulse(t, 0.6, 0.09) - 0.06 * caught + 0.08 * pulse(t, 2.0, 0.1) - 0.1 * pulse(t, 2.36, 0.08)),
        eye: gemEyes ? 13 : t > 1.68 ? 1 : 0,
        eyeScale: (1 - 0.6 * Math.max(pulse(t, 0.18, 0.06), pulse(t, 2.06, 0.06))) * (1 + 0.15 * look + 0.25 * pulse(t, 2.14, 0.12)),
        mouth: gemEyes || t > 1.68 ? 1 : look > 0.5 ? 4 : 0,
        ant: [spring(t, 0.58, 0.4, 3.2, 0.8) + spring(t, 1.68, 0.3, 3.2, 0.7), spring(t, 2.36, -0.3, 3.4, 0.4)],
      };
    },
    fx: (t, P, at, T, u) => {
      const palm = at(handOf(P.arms[0], 0.3));
      const typed = t < 1.7 ? 1 : key(t, [[1.74, 0], [2.04, 1, "lin"]]);
      // the hologram has its own place, top left, clear of the face; the light runs to it from the palm
      const cx = 0.24, cy = 0.17;
      const coin = P.kit[0];
      const c = at(coin.pos);
      const face = at(add(coin.pos, [0, 0, 0.05]));
      const flying = t > WAGMI_FLIP[0] && t < WAGMI_FLIP[1];
      return [
        ["holo", cx, cy, 0.38, 0.19, 1, { text: "WAGMI", typed, cursor: true, from: [palm[0], palm[1] - 0.02], textSize: 0.56 }],
        // a short gold trail behind the coin in the air
        ...[0.04, 0.08, 0.12].map((lag, i) => {
          const tt = t - lag;
          if (!flying || tt <= WAGMI_FLIP[0]) return none("dot");
          const q = at(wagmiCoin(seg(tt, WAGMI_FLIP[0], WAGMI_FLIP[1])).pos);
          return ["dot", q[0], q[1], 0.03 - 0.007 * i, C.gold, 0.5 - 0.13 * i, "back"];
        }),
        ...glints(t, 1.67, c, 7, 51, { dist: 0.18, size: 0.022, colors: [C.white, C.gold, C.mint] }),
        ring(t, 1.67, c, 0.12, 0.4, C.gold, 1, false),
        ["spark", face[0] + 0.03, face[1] - 0.03, 0.07 * pulse(t, 2.16, 0.2), 0.5 * t],
        ...glints(t, 2.08, at([0, 0.05, 0.86], "head"), 6, 23, { dist: 0.14, size: 0.02, colors: [C.mint, C.cyan, C.white] }),
      ];
    },
  },

  // ── HODL — a big coin hugged tight while the market tries to shake it loose
  hodl: {
    seconds: 2.6,
    cam: { ...CAPTION_CAM },
    hero: { kit: [BIG_COIN], arms: [mirror(HUG_R), HUG_R], palm: [[0.4, 0, 0.9], [-0.4, 0, 0.9]], hand: [0, 0], eye: 13, mouth: 1, screen: 0, head: [0, 0.05, 0.05], bodyYaw: 0 },
    caption: {
      text: "HODL", ink: INK.gold, punch: [1.9], size: 0.14, shine: 2.02,
      letter: (i, t) => { const k = hodlStorm(t); return [0.006 * k * Math.sin(t * 61 + i * 2.1), 0.007 * k * Math.cos(t * 53 + i * 1.3), 1, 0.06 * k * Math.sin(t * 47 + i)]; },
    },
    groove: { beats: 4, amp: 0.09, sway: 0.14, twist: 0.12, hold: [true, true], env: (t) => 1 - hodlStorm(t) },
    act: (t, P, T, u) => {
      const k = hodlStorm(t);
      const jx = k * (0.05 * Math.sin(t * 57) + 0.03 * Math.sin(t * 91 + 1));
      const jr = k * 0.07 * Math.sin(t * 43 + 0.5);
      const relief = pulse(t, 1.72, 0.16);
      const squeeze = Math.max(k, pulse(t, 1.92, 0.14));
      const hug = (a, sx) => nudge(a, [0, 0, -0.04 * squeeze], [-sx * 0.06 * squeeze, 0.02 * squeeze, -0.04 * squeeze]);
      const stormy = t > 0.33 && t < 1.54;
      const peek = t >= 1.54 && t < 1.88;
      return {
        kit: [{ ...BIG_COIN, pos: [0.3 * jx, -0.3 - 0.02 * squeeze, 0.98 - 0.04 * squeeze], rot: [0, 0, 0.5 * jr] }],
        arms: [hug(P.arms[0], -1), hug(P.arms[1], 1)],
        offset: [jx, P.offset[1] - 0.06 * k + 0.08 * relief, 0],
        lean: [P.lean[0] + 0.12 * k, P.lean[1] + jr],
        head: [P.head[0] + 0.05 * k * Math.sin(t * 37), P.head[1] + 0.18 * k - 0.08 * relief, P.head[2] + 0.6 * jr],
        squash: squashTo(1 - 0.08 * k - 0.05 * pulse(t, 1.92, 0.12) + 0.06 * relief),
        eye: stormy ? 11 : peek ? (t < 1.74 ? 0 : 1) : 13,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.33, 0.05), pulse(t, 1.54, 0.05), pulse(t, 1.88, 0.06))) * (1 + 0.25 * pulse(t, 1.98, 0.12)),
        mouth: stormy ? 2 : peek ? 4 : 1,
        ant: [k * 0.35 * Math.sin(t * 31) + spring(t, 1.6, 0.4, 3.2, 0.8), k * 0.2 * Math.cos(t * 27)],
      };
    },
    fx: (t, P, at, T, u) => {
      // FUD blows across the frame, right to left, while the storm lasts
      const words = [["FUD", 0.4, 0.24], ["SELL!", 0.6, 0.44], ["-80%", 0.8, 0.3], ["FUD", 0.98, 0.56], ["PANIC", 1.1, 0.18]];
      const fud = words.map(([w, t0, y], i) => {
        const x = (t - t0) / 0.55;
        if (x <= 0 || x >= 1) return none("text");
        return ["text", 1.08 - 1.2 * x, y + 0.03 * Math.sin(x * 9 + i), 0.03 + 0.008 * rnd(i, 3), w, -0.3 + 0.6 * rnd(i, 5) + 2 * x * (rnd(i, 7) - 0.5), INK.rekt];
      });
      const gust = Array.from({ length: 7 }, (_, i) => {
        const x = (t - (0.36 + i * 0.15)) / 0.42;
        if (x <= 0 || x >= 1) return none("dash");
        return ["dash", 1.02 - 1.1 * x, 0.2 + 0.6 * rnd(i, 11), 0.09 + 0.05 * rnd(i, 12), Math.PI / 2, C.smoke, 0.7 * Math.sin(Math.PI * x), 0.006];
      });
      // diamond hands: once it is over, the hands that held on shine
      const shine = t > 1.86 && t < 2.5 ? Math.sin(Math.PI * seg(t, 1.86, 2.5)) : 0;
      const hands = P.arms.map((a, i) => { const q = at(handOf(a, 0.15)); return ["twinkle", q[0], q[1] - 0.02, 0.028 * shine * (0.7 + 0.3 * Math.sin(t * 20 + i)), t * 2 + i, i ? C.cyan : C.white, 1]; });
      const coin = at(P.kit[0].pos);
      return [
        ...fud, ...gust, ...hands,
        ["spark", coin[0] + 0.05, coin[1] - 0.05, 0.06 * pulse(t, 2.0, 0.18), 0.3],
        ...glints(t, 1.9, coin, 8, 61, { dist: 0.2, size: 0.022, colors: [C.gold, C.white, C.mint] }),
      ];
    },
  },

  // ── GG — a trophy: adored, kissed, thrust up with a hop and a spin ───────
  gg: {
    seconds: 2.6,
    cam: { tgtx: 0.1, tgty: 0.8, fov: 2.85 },
    hero: { arms: [mirror(UP_R), RAISE_R], hand: [1, 1], eye: 4, mouth: 1, screen: 4, head: [0.12, -0.08, -0.04], bodyYaw: -0.08 },
    caption: { text: "GG", mark: "pow" },
    groove: { beats: 6, amp: 0.09, sway: 0.13, twist: 0.2, hold: [false, true], env: (t) => 1 - 0.85 * key(t, [[0.2, 0], [0.36, 1], [1.9, 1], [2.05, 0]]) },
    act: (t, P, T, u) => {
      const down = key(t, [[0.22, 0], [0.55, 1, "io"], [1.02, 1], [1.24, 0, "back"]]);
      const kiss = key(t, [[0.58, 0], [0.74, 1, "io"], [0.9, 1], [1.02, 0, "io"]]);
      const hop = key(t, [[1.12, 0], [1.34, 1, "out"], [1.62, 0.95], [1.9, 0, "in"]]);
      const spin = t > 1.26 && t < 1.9 ? TAU * EASE.io(seg(t, 1.26, 1.9)) : 0;
      const pumps = pulse(t, 2.12, 0.1) + pulse(t, 2.36, 0.1);
      const armR = mixArm(mixArm(RAISE_R, TCHEST_R, down), TKISS_R, kiss);
      const armL = mixArm(nudge(mirror(UP_R), [0, 0.04 * pumps, 0], [0, 0.16 * pumps, 0.04 * pumps]), sway(mirror(REST_R), u), down);
      const trophy = kitWith({ ...TROPHY, rot: [-0.25 + 0.3 * down, 0.1 * down, spring(t, 1.3, 0.25, 3, 0.6)] }, TROPHY_GRIP, handOf(armR, 0.12));
      const hearts = t > 0.37 && t < 1.1, kissing = t > 0.66 && t < 0.94;
      return {
        arms: [armL, armR],
        hand: [down > 0.5 ? 0 : 1, 1],
        kit: [trophy],
        head: [P.head[0] - 0.12 * down, P.head[1] + 0.22 * down - 0.14 * kiss - 0.1 * hop, P.head[2] + 0.06 * kiss],
        bodyYaw: P.bodyYaw + 0.12 * down + spin,
        lean: [P.lean[0] + 0.06 * down - 0.05 * hop, P.lean[1]],
        offset: [0, P.offset[1] + 0.5 * hop, 0],
        squash: squashTo(1 - 0.08 * pulse(t, 1.1, 0.08) + 0.1 * pulse(t, 1.22, 0.1) - 0.12 * pulse(t, 1.92, 0.08)),
        eye: kissing ? 7 : hearts ? 3 : 4,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.37, 0.05), pulse(t, 0.66, 0.05), pulse(t, 0.94, 0.05), pulse(t, 1.1, 0.05))) * (1 + 0.3 * pulse(t, 1.3, 0.14)),
        mouth: kissing ? 4 : hearts ? 0 : 1,
        ant: [spring(t, 1.22, 0.5, 3.2, 0.8) + spring(t, 1.92, 0.4, 3.4, 0.6), spring(t, 1.92, -0.3, 3.4, 0.6)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.04 * hop) },
      };
    },
    fx: (t, P, at, T, u) => {
      const top = at(kitPoint(P.kit[0], [0, 0.55, 0]));
      const cup = at(kitPoint(P.kit[0], [0.12, 0.36, 0.3]));
      const lips = at(kitPoint(P.kit[0], [0, 0.62, 0.2]));
      const hk = (t - 0.8) / 0.7;
      return [
        ["pow", 0.22 + 0.006 * Math.sin((TAU * t) / 0.65), 0.17, 0.13 * (1 + 0.15 * pulse(t, 1.28, 0.16)), "GG", -0.14 + 0.05 * Math.sin((TAU * t) / 1.3), INK.gold, 14],
        ...confetti(t, 1.24, top, 18, 7, { life: 1.3, from: 0.1, fan: 0.8, speed: 0.7 }),
        ...glints(t, 1.26, top, 8, 19, { dist: 0.22, size: 0.024, colors: [C.gold, C.white, C.mint] }),
        hk > 0 && hk < 1 ? ["heart", lips[0] + 0.05 * hk, lips[1] - 0.12 * hk, 0.03 * Math.sin(Math.PI * hk) ** 0.6, 0.2 * Math.sin(hk * 6), "lit"] : none("heart"),
        ["twinkle", cup[0], cup[1], 0.026 * (bump(u, 0.05, 0.08) + bump(u, 0.85, 0.08)), TAU * ((2 * u) % 1), C.white, 1],
        ring(t, 1.92, at([0, -1.25, 0]), 0.16, 0.4, C.gold),
      ];
    },
  },

  // ── SER — a nod pops the top hat off; caught, a bow, and tossed back on ──
  ser: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM, tgty: 0.42 },
    hero: { kit: [TOPHAT], arms: [HIP_L, PRESENT_R], palm: [[0.12, 0, 1], [-0.1, 1, 0.2]], hand: [1, 0], eye: 2, mouth: 0, screen: 0, head: [0.1, 0.02, 0.06], bodyYaw: -0.1 },
    caption: { text: "SER", ink: INK.brand, size: 0.138, punch: [0.92, 2.32], hops: [2.34], shine: 2.3 },
    groove: { beats: 6, amp: 0.07, sway: 0.1, twist: 0.14, hold: [false, true], env: (t) => 1 - Math.max(pulse(t, SER_POP[0], 0.16), pulse(t, SER_TOSS[1], 0.18)) },
    act: (t, P, T, u) => {
      const head = serHead(t, P.head);
      const reach = key(t, [[0.3, 0], [0.82, 1, "io"]]);
      const toChest = key(t, [[0.96, 0], [1.36, 1, "io"], [1.62, 1], [1.92, 0, "io"]]);
      const back = key(t, [[2.32, 0], [2.62, 1, "back"]]);
      const bow = serBow(t);
      let armR;
      if (t < 0.96) armR = mixArm(PRESENT_R, HATCATCH_R, reach);
      else if (t < 2.32) armR = mixArm(HATCATCH_R, BOWHAT_R, toChest);
      else armR = mixArm(HATCATCH_R, PRESENT_R, back);
      // the throw: the arm swings up as the hat leaves it
      armR = nudge(armR, [0, 0.04 * pulse(t, 1.98, 0.1), 0], [0, 0.18 * pulse(t, 1.98, 0.1), 0.05 * pulse(t, 1.98, 0.1)]);
      // the body leans into the bow and the hat must not tip over with it: it is
      // turned back by the lean, so it is still the hat and not its crown at the lens
      const held = (a) => kitWith({ ...HAT_HELD, rot: [HAT_HELD.rot[0], HAT_HELD.rot[1] - 0.9 * bow, HAT_HELD.rot[2]] }, HAT_BRIM, handOf(a, 0.16));
      let hat;
      if (t < SER_POP[0] || t >= SER_TOSS[1]) hat = { ...TOPHAT, size: TOPHAT.size * (1 - 0.06 * pulse(t, SER_TOSS[1] + 0.08, 0.08)) };
      else if (t < SER_POP[1]) hat = thrown(offHead(serHead(SER_POP[0], P.head), TOPHAT), held(HATCATCH_R), EASE.io(seg(t, SER_POP[0], SER_POP[1])), 0.55, 1);
      else if (t < SER_TOSS[0]) hat = held(armR);
      else hat = thrown(held(HATCATCH_R), offHead(serHead(SER_TOSS[1], P.head), TOPHAT), EASE.io(seg(t, SER_TOSS[0], SER_TOSS[1])), 0.5, -1);
      const flying = (t > SER_POP[0] && t < SER_POP[1]) || (t > SER_TOSS[0] && t < SER_TOSS[1]);
      const hatY = flying ? hat.pos[1] : 0;
      const look = flying ? clamp01((hatY - 1.3) / 1.1) : 0;
      const winking = t < 0.3 || t > 2.42;
      const bowing = t > 1.1 && t < 1.75;
      return {
        kit: [hat],
        arms: [mixArm(P.arms[0], mirror(OUT_R), 0.5 * bow), armR],
        hand: [1, reach > 0.9 && !winking && t > SER_POP[1] && t < SER_TOSS[0] ? 1 : 0],
        head: [head[0] + 0.12 * look, head[1] - 0.3 * look, head[2]],
        gaze: [0.03 * look, 0.06 * look],
        lean: [P.lean[0] + 0.38 * bow, P.lean[1] - 0.04 * bow],
        offset: [0, P.offset[1] - 0.08 * bow, 0.1 * bow],
        squash: squashTo(1 + 0.05 * pulse(t, SER_POP[0], 0.08) - 0.06 * pulse(t, SER_POP[1], 0.08) - 0.07 * pulse(t, SER_TOSS[1], 0.08)),
        eye: winking ? 2 : bowing ? 7 : flying ? 0 : 1,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.3, 0.05), pulse(t, 1.1, 0.05), pulse(t, 1.75, 0.05), pulse(t, 2.42, 0.05))) * (1 + 0.15 * look),
        mouth: flying ? 4 : 0,
        ant: [spring(t, SER_POP[0], 0.6, 3.4, 0.9) + spring(t, SER_TOSS[0], 0.3, 3.2, 0.5), spring(t, SER_POP[0], -0.3, 3.4, 0.9)],
      };
    },
    fx: (t, P, at, T, u) => {
      const hat = P.kit[0];
      const brim = at(hat.frame === "head" ? add(hat.pos, [0.55, 0.06, 0.4]) : hat.pos, hat.frame);
      const eye = at([0.36, 0.1, 0.88], "head");
      const trail = (t > SER_POP[0] && t < SER_POP[1]) || (t > SER_TOSS[0] && t < SER_TOSS[1]);
      const q = at(hat.pos, hat.frame);
      return [
        ["twinkle", eye[0] + 0.03, eye[1] - 0.04, 0.045 * pulse(t, 2.5, 0.16), 0.6, C.white, 1],
        ["spark", brim[0], brim[1], 0.05 * pulse(t, 2.36, 0.14), 0.4],
        ...glints(t, SER_TOSS[1], at([0, 1.0, 0.2], "head"), 7, 81, { dist: 0.16, size: 0.02, life: 0.48, colors: [C.mint, C.white, C.gold] }),
        ...glints(t, SER_POP[1], q, 5, 83, { dist: 0.1, size: 0.016, colors: [C.white, C.cyan] }),
        trail ? ["arc", q[0], q[1], 0.07, 0.6, 2.2, 0.008, C.white, 0.6] : none("arc"),
      ];
    },
  },

  // ── BIG NEWS! — a megaphone: a breath in, and the news out, twice ────────
  bignews: {
    seconds: 2.6,
    cam: { tgtx: 0.2, tgty: 0.7, fov: 2.8 },
    hero: { arms: [mirror(OUT_R), REST_R], hand: [0, 1], eye: 8, mouth: 1, screen: 1, head: [0.18, -0.06, 0.02], bodyYaw: -0.15 },
    caption: { text: "BIG NEWS!", mark: "pow" },
    groove: { beats: 6, amp: 0.07, sway: 0.1, twist: 0.12, headK: 0, hold: [false, true], env: (t) => 1 - 0.8 * bigQuiet(t) },
    act: (t, P, T, u) => {
      const q = bigQuiet(t);
      const blast = pulse(t, 0.58, 0.12) + pulse(t, 1.52, 0.12);
      const head = [P.head[0], P.head[1] - 0.12 * q + 0.1 * blast, P.head[2]];
      const mouth = headToBody(head, MOUTH);
      const mega = kitWith({ ...MEGA, rot: [MEGA.rot[0], -0.14 - 0.12 * q + 0.06 * blast, 0] }, [0, 0, -0.36], add(mouth, [0.02 + 0.03 * blast, 0, 0.04 + 0.1 * blast]));
      const grip = kitPoint(mega, MEGA_GRIP);
      const armR = ik(SR, add(grip, [0.04, -0.13, 0.02]), [1, -0.8, -0.2], [-0.15, 0.95, 0.2]);
      const armL = mixArm(mixArm(mirror(OUT_R), mirror(REST_R), q), mirror(UP_R), 0.5 * Math.min(1, blast));
      const sx = shake(t, 0.58, 0.14, 0.03), sx2 = shake(t, 1.52, 0.14, 0.04);
      return {
        kit: [mega],
        arms: [armL, armR],
        hand: [q > 0.5 ? 0 : 1, 1],
        head,
        lean: [P.lean[0] - 0.12 * q + 0.14 * blast, P.lean[1] + 0.05 * q],
        offset: [0, P.offset[1] + 0.05 * q - 0.04 * blast, 0.15 * blast],
        squash: squashTo(1 + 0.07 * q - 0.08 * blast),
        eye: q > 0.5 ? 7 : 8,
        eyeScale: (1 - 0.5 * Math.max(pulse(t, 0.2, 0.05), pulse(t, 0.49, 0.05), pulse(t, 1.25, 0.05), pulse(t, 1.44, 0.05))) * (1 + 0.3 * Math.min(1, blast)),
        mouth: q > 0.5 ? 4 : 1,
        ant: [spring(t, 0.56, 0.5, 3.4, 0.8) + spring(t, 1.5, 0.5, 3.4, 0.8), spring(t, 1.5, -0.3, 3.4, 0.8)],
        cam: { ...P.cam, fov: P.cam.fov * (1 - 0.05 * Math.min(1, blast)), tgtx: P.cam.tgtx + sx[0] + sx2[0], tgty: P.cam.tgty + sx[1] + sx2[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const mega = P.kit[0];
      const bell = at(kitPoint(mega, [0, 0, 0.3]));
      const neck = at(kitPoint(mega, [0, 0, -0.2]));
      const dir = Math.atan2(bell[1] - neck[1], bell[0] - neck[0]);
      const q = bigQuiet(t);
      const loud = clamp01((1 - q) * (0.6 + 0.6 * (pulse(t, 0.58, 0.2) + pulse(t, 1.52, 0.2))));
      return [
        ["pow", 0.24 + 0.006 * Math.sin((TAU * t) / 0.65), 0.18, 0.16 * (1 + 0.2 * (pulse(t, 0.6, 0.15) + pulse(t, 1.54, 0.15))) * (1 - 0.12 * q), "BIG NEWS!", -0.1 + 0.04 * Math.sin((TAU * t) / 1.3), INK.flash, 16],
        // the sound, ring after ring out of the bell
        ...Array.from({ length: 4 }, (_, i) => {
          const k = (((u * 8 + i / 4) % 1) + 1) % 1;
          return ["arc", bell[0] + Math.cos(dir) * 0.02, bell[1] + Math.sin(dir) * 0.02, 0.035 + 0.17 * k, dir - 0.65, dir + 0.65, 0.011, i % 2 ? C.cyan : C.white, loud * (1 - k) * Math.min(1, k * 6)];
        }),
        ...confetti(t, 1.52, bell, 14, 31, { life: 1.0, from: -0.25, fan: 0.6, speed: 0.75 }),
        ...[0, 1].map((i) => {
          const k = (t - (0.6 + 0.94 * i)) / 0.5;
          return k <= 0 || k >= 1 ? none("text") : ["text", bell[0] + 0.1 + 0.05 * i, bell[1] - 0.1 - 0.12 * EASE.out(k), 0.04 * Math.sin(Math.PI * k) ** 0.5, "!", 0.2, INK.flash];
        }),
      ];
    },
  },

  // ── LOL — the phone shows it, and it cannot stop: tears, a slap, a roll ──
  lol: {
    seconds: 2.4,
    cam: { ...CAPTION_CAM, fov: 3.0 },
    hero: { arms: [PHONE_L, BELLY_R], palm: [[0.12, 0, 1], [-0.6, 0, 0.8]], hand: [1, 0], eye: 11, mouth: 1, screen: 0, head: [-0.06, -0.12, 0.08], bodyYaw: 0.1 },
    caption: { text: "LOL", ink: INK.ice, size: 0.15, hops: [0.3, 0.66, 1.02, 1.82], punch: [0.32] },
    groove: { beats: 8, amp: 0.05, sq: 0.07, sway: 0.06, twist: 0.08, head: 0.16, hold: [true, false], env: (t) => 1 - 0.85 * key(t, [[0.92, 0], [1.0, 1], [1.62, 1], [1.72, 0]]) },
    act: (t, P, T, u) => {
      // a whole turn, which is no turn at all once it is done
      const ang = (TAU * EASE.io(seg(t, LOL_ROLL[0], LOL_ROLL[1]))) % TAU;
      const slap = Math.min(1, pulse(t, 0.55, 0.08) + pulse(t, 0.78, 0.08) + pulse(t, 2.02, 0.08));
      const back = key(t, [[0.4, 0], [0.6, 1, "io"], [0.92, 1], [1.0, 0, "io"]]);
      const wipe = key(t, [[1.7, 0], [1.82, 1, "io"], [1.92, 1], [2.0, 0, "io"]]);
      const armR = mixArm(mixArm(BELLY_R, SLAP_R, slap), WIPE_R, wipe);
      const phone = kitWith({ ...PHONE, x: [0.5 + 0.5 * Math.sin(TAU * 8 * u)] }, PHONE_GRIP, handOf(PHONE_L, 0.15));
      const calm = t > 0.12 && t < 0.3;
      return {
        kit: [phone],
        arms: [P.arms[0], armR],
        hand: [1, 0],
        // leaning back, but not so far that the visor's glare washes the laughing eyes out
        head: [P.head[0], P.head[1] - 0.06 * back, P.head[2] + 0.06 * Math.sin(TAU * 4 * u)],
        lean: [P.lean[0] - 0.08 * back, P.lean[1] + ang],
        // it rolls about its middle, not about its feet
        offset: add([0, P.offset[1] + 0.1 * pulse(t, 1.3, 0.3), 0], sub(LOL_PIVOT, rz(LOL_PIVOT, ang))),
        squash: squashTo(1 - 0.06 * slap),
        eye: calm ? 1 : wipe > 0.5 ? 7 : 11,
        eyeScale: 1 - 0.55 * Math.max(pulse(t, 0.12, 0.05), pulse(t, 0.3, 0.05), pulse(t, 1.76, 0.05), pulse(t, 1.96, 0.05)),
        mouth: calm ? 0 : 1,
        ant: [0.2 * Math.sin(TAU * 8 * u + 0.6) + spring(t, 1.62, 0.5, 3.2, 0.7), 0.1 * Math.cos(TAU * 8 * u)],
        cam: { ...P.cam, fov: P.cam.fov * (1 + 0.06 * Math.sin(Math.PI * seg(t, LOL_ROLL[0], LOL_ROLL[1]))) },
      };
    },
    fx: (t, P, at, T, u) => {
      const tears = [0.32, 0.6, 0.86, 1.9].flatMap((t0) => [-1, 1].map((sx) => {
        const k = (t - t0) / 0.45;
        if (k <= 0 || k >= 1) return none("drop");
        const e = at([0.38 * sx, 0.06, 0.88], "head");
        return ["drop", e[0] + sx * 0.1 * k, e[1] - 0.05 * k + 0.14 * k * k, 0.016 * Math.sin(Math.PI * k) ** 0.4];
      }));
      const has = [[0.14, 0], [0.86, 1 / 3], [0.2, 2 / 3]].map(([x, ph], i) => {
        const d = drift(u * 2, ph, [x, 0.5], [x + (x < 0.5 ? -0.03 : 0.03), 0.16]);
        return ["text", d.x, d.y, 0.06 * d.size, "HA", (x < 0.5 ? -0.3 : 0.3) + 0.15 * Math.sin(TAU * d.k), INK.gold];
      });
      const screen = at(kitPoint(P.kit[0], [0, 0.1, 0.06]));
      return [
        ...tears, ...has,
        ["twinkle", screen[0] - 0.04, screen[1] - 0.05, 0.02 * (0.5 + 0.5 * Math.sin(TAU * 4 * u)), 0.4, C.white, 1],
      ];
    },
  },

  // ── WOW! — cool in its shades, until it sees something: they fly up ──────
  wow: {
    seconds: 2.6,
    cam: { tgtx: -0.05, tgty: 0.72, fov: 2.7 },
    hero: { kit: [{ ...SHADES_UP, x: [-0.8] }], arms: [mirror(CHEEK_R), CHEEK_R], hand: [0, 0], eye: 4, mouth: 4, screen: 2, head: [0, -0.06, 0], bodyYaw: 0 },
    caption: { text: "WOW!", mark: "neon" },
    groove: { beats: 4, amp: 0.08, sway: 0.12, twist: 0.16, head: 0.12, env: (t) => 1 - 0.7 * pulse(t, 1.3, 0.16) },
    act: (t, P, T, u) => {
      const cool = key(t, [[0.18, 0], [0.5, 1, "io"], [1.18, 1], [1.27, 0, "out"]]);
      const jolt = pulse(t, 1.3, 0.14);
      const look = key(t, [[1.1, 0], [1.2, 1, "out"], [1.62, 1], [2.02, 0, "io"]]);
      const glint = key(t, [[0.56, -0.8], [0.88, 0.9, "io"]]);
      const awe = 1 - cool;
      const tremble = awe * 0.012 * Math.sin(TAU * 16 * u);
      const shades = {
        ...SHADES,
        pos: add(mix3(SHADES.pos, SHADES_UP.pos, awe), [0, 0.05 * spring(t, 1.27, 1, 3, 0.7), 0]),
        rot: [0, mix(0, SHADES_UP.rot[1], awe) + spring(t, 1.27, 0.35, 3, 0.7), 0],
        x: [cool > 0.5 ? glint : -0.8],
      };
      const armL = mixArm(mirror(CHEEK_R), sway(mirror(REST_R), u), cool);
      const armR = mixArm(CHEEK_R, sway(REST_R, u, 2, -1), cool);
      const shocked = t > 1.27 && t < 1.38;
      return {
        kit: [shades],
        arms: [armL, armR],
        head: [P.head[0] + 0.32 * look + tremble, P.head[1] - 0.12 * jolt + 0.06 * cool, P.head[2] + 0.06 * cool],
        bodyYaw: P.bodyYaw + 0.22 * cool + 0.1 * look,
        lean: [P.lean[0] - 0.16 * jolt, P.lean[1] - 0.05 * cool],
        offset: [tremble, P.offset[1] + 0.12 * jolt, -0.22 * jolt],
        squash: squashTo(1 + 0.12 * jolt),
        eye: cool > 0.5 ? 1 : shocked ? 8 : 4,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.34, 0.05), pulse(t, 1.38, 0.05))) * (1 + 0.15 * awe + 0.3 * jolt),
        mouth: cool > 0.5 ? 0 : 4,
        ant: [spring(t, 1.28, 0.7, 3.4, 0.9), spring(t, 1.28, -0.4, 3.4, 0.9)],
      };
    },
    fx: (t, P, at, T, u) => {
      const lit = t > 1.27 && t < 1.43 ? (Math.sin(t * 70) > 0 ? 1 : 0.15) : 1;
      const awe = 1 - key(t, [[0.18, 0], [0.5, 1, "io"], [1.18, 1], [1.27, 0, "out"]]);
      const spot = [0.86, 0.42];
      const k = seg(t, 1.16, 1.6);
      const ring4 = [0, 1, 2, 3].map((i) => {
        const a = TAU * (u + i / 4);
        const q = at([1.25 * Math.cos(a), 0.15 + 0.5 * Math.sin(a), 0.4], "head");
        return ["twinkle", q[0], q[1], 0.022 * awe * (0.6 + 0.4 * Math.sin(TAU * (2 * u + i / 4))), TAU * ((u + i / 4) % 1), i % 2 ? C.gold : C.white, 1];
      });
      return [
        ["neon", 0.24, 0.12, 0.085, "WOW!", lit, ["#FFF6C2", "#FFB020"]],
        ["burst", spot[0], spot[1], k > 0 && k < 1 ? 0.04 + 0.1 * EASE.out(k) : 0, 12, 0.5, C.gold, 1 - k, t, 0.008],
        ["twinkle", spot[0], spot[1], 0.06 * pulse(t, 1.24, 0.2), t * 2, C.white, 1],
        ...glints(t, 1.18, spot, 8, 71, { dist: 0.16, size: 0.022, colors: [C.gold, C.white] }),
        ...ring4,
      ];
    },
  },

  // ── BUY THE DIP — the chart dips, and the robot slams the big BUY button ─
  buythedip: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM, tgtx: -0.32 },
    hero: { arms: [PROJECT_L, dipArm(1)], palm: [[0.2, 0.6, 0.8], [0, 0, 1]], hand: [0, 1], eye: 10, mouth: 1, screen: 8, screenT: 1, head: [0.08, 0.04, 0.03], bodyYaw: -0.12 },
    caption: { text: "BUY THE DIP", ink: INK.brand, size: 0.112, punch: [1.3], hops: [1.32], shine: 1.5 },
    groove: { beats: 6, amp: 0.07, sway: 0.1, twist: 0.14, hold: [false, true], env: (t) => 1 - 0.85 * key(t, [[0.85, 0], [1.0, 1], [1.4, 1], [1.6, 0]]) },
    act: (t, P, T, u) => {
      const press = dipPress(t);
      const lift = key(t, [[0.12, 0], [0.4, 1, "io"]]);
      const wind = key(t, [[0.9, 0], [1.16, 1, "io"]]);
      const slam = key(t, [[1.18, 0], [1.25, 1, "in"]]);
      const down = dipArm(press);
      const hover = ik(SR, add(dipTop(press), [0.06, 0.5, 0.1]), [1, -0.2, -0.5], [0, -1, 0.2]);
      const armR = t < 0.9 ? mixArm(down, hover, lift) : t < 1.18 ? mixArm(hover, SLAMUP_R, wind) : mixArm(SLAMUP_R, down, slam);
      const watch = key(t, [[0.22, 0], [0.42, 1, "io"], [0.86, 1], [1.0, 0, "io"]]);
      const aim = key(t, [[0.9, 0], [1.1, 1, "io"], [1.3, 1], [1.5, 0, "io"]]);
      const hit = pulse(t, 1.27, 0.1);
      const sh = shake(t, 1.28, 0.14, 0.035);
      const worried = t > 0.3 && t < 0.78, angry = t >= 0.78 && t < 1.27;
      return {
        kit: [{ ...BUTTON, x: [press, 2 * pulse(t, 1.28, 0.3)] }],
        arms: [nudge(P.arms[0], [0, 0, 0], [0, 0.03 * turn(u, 2), 0]), armR],
        hand: [0, 1],
        head: [P.head[0] - 0.36 * watch + 0.22 * aim, P.head[1] - 0.06 * watch + 0.2 * aim + 0.06 * hit, P.head[2] - 0.05 * watch],
        bodyYaw: P.bodyYaw - 0.16 * watch + 0.1 * aim,
        lean: [P.lean[0] + 0.12 * hit - 0.06 * wind * (1 - slam), P.lean[1] - 0.05 * watch],
        offset: [0, P.offset[1] - 0.08 * hit + 0.06 * wind * (1 - slam), 0],
        squash: squashTo(1 - 0.1 * hit + 0.05 * wind * (1 - slam)),
        eye: worried ? 5 : angry ? 6 : 10,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.3, 0.05), pulse(t, 0.78, 0.05), pulse(t, 1.27, 0.05))) * (1 + 0.25 * pulse(t, 1.36, 0.12)),
        mouth: worried ? 3 : angry ? 2 : 1,
        screen: t > 0.3 && t < 1.27 ? 6 : 8,
        screenT: t < 1.27 ? 1 : EASE.out(seg(t, 1.3, 1.9)),
        ant: [spring(t, 1.26, 0.55, 3.4, 0.8), spring(t, 1.26, -0.3, 3.4, 0.8)],
        cam: { ...P.cam, tgtx: P.cam.tgtx + sh[0], tgty: P.cam.tgty + sh[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const palm = at(handOf(P.arms[0], 0.3));
      const cx = 0.25, cy = 0.2;
      const d = dipDrawn(t);
      const top = at(kitPoint(P.kit[0], [0, 0.1, 0]));
      const k = seg(t, 1.26, 1.6);
      return [
        ["holo", cx, cy, 0.36, 0.22, 1, { chart: "dip", drawn: d, label: d > 0.9 ? "+88%" : d > 0.2 ? "-42%" : "", labelAt: 0, from: [palm[0], palm[1] - 0.02], flicker: 0.7 * pulse(t, 0.29, 0.04) }],
        ...coins(t, 1.26, top, 10, 41, { life: 1.3, from: 0.25, fan: 0.5, speed: 0.75, ground: 0.95 }),
        ring(t, 1.26, top, 0.13, 0.4, C.mint, 0.45, false),
        ["burst", top[0], top[1], k > 0 && k < 1 ? 0.05 + 0.12 * EASE.out(k) : 0, 12, 0.5, C.mint, 1 - k, 0.2, 0.009],
        ...glints(t, 1.28, top, 7, 45, { dist: 0.16, size: 0.022, colors: [C.mint, C.white, C.gold] }),
      ];
    },
  },

  // ── RUG PULLED — riding a magic carpet, until somebody yanks it ──────────
  rugpulled: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM, tgty: 0.0, fov: 3.1 },
    hero: { arms: [mirror(UP_R), UP_R], hand: [0, 0], spread: 0.32, eye: 8, mouth: 4, screen: 6, head: [0, 0.18, 0], bodyYaw: 0.05 },
    caption: {
      text: "RUG PULLED", ink: INK.rekt, size: 0.112, hops: [0.62], punch: [0.62],
      letter: (i, t) => { const w = key(t, [[0.66, 0], [0.8, 1], [1.4, 1], [1.6, 0]]); return [0, 0.01 * w * Math.sin(t * 9 + i * 0.9), 1, 0.12 * w * Math.sin(t * 7 + i * 1.3)]; },
    },
    groove: { beats: 4, amp: 0.06, sway: 0.1, twist: 0.1, env: (t) => key(t, [[0.66, 0], [0.8, 1], [1.4, 1], [1.56, 0]]) },
    act: (t, P, T, u) => {
      const fall = key(t, [[0.28, 0], [0.6, 1, "in"]]);
      const rise = key(t, [[1.78, 0], [2.14, 1, "io"]]);
      const grounded = t < 1.78 ? fall : 1 - rise;
      const bounce = 0.12 * pulse(t, 0.7, 0.08);
      const tilt = key(t, [[0.32, 0], [0.62, 0.5, "out"], [1.45, 0.5], [1.9, 0, "io"]]);
      const ride = t > 2.0 && t < 2.42 ? Math.sin(Math.PI * seg(t, 2.0, 2.42)) : 0;
      const bob = 0.05 * ride * Math.sin(TAU * 2 * seg(t, 2.0, 2.42));
      const hang = (t < 0.28 ? 1 - seg(t, 0.2, 0.28) : 0) + (t > 2.42 ? seg(t, 2.42, 2.5) : 0);
      const flail = t < 0.62 ? 1 : t > 2.42 ? EASE.out(seg(t, 2.42, 2.66)) : 0;
      const limp = key(t, [[0.6, 0], [0.7, 1, "out"], [1.6, 1], [1.85, 0, "io"]]);
      const wave = ride * 0.5 * Math.sin(TAU * 3 * seg(t, 2.0, 2.42));
      // the flailing is a whole number of wiggles a loop, so frame 0 and the end agree
      const wig = (s) => 0.25 * flail * Math.sin(TAU * 12 * u + s);
      const armL = mixArm(mixArm(mirror(REST_R), mirror(LIMP_R), limp), swing(mirror(UP_R), wig(0)), flail);
      const armR = mixArm(mixArm(swing(mixArm(REST_R, WAVE_R, ride), wave), LIMP_R, limp), swing(UP_R, wig(1.7)), flail);
      const oy = P.offset[1] - 0.9 * grounded + bounce + bob + 0.015 * hang * Math.sin(TAU * 20 * u);
      const sq = squashTo(1 - 0.18 * pulse(t, 0.62, 0.07) + 0.06 * pulse(t, 0.5, 0.1) - 0.05 * pulse(t, 2.14, 0.08));
      const dizzy = t > 0.64 && t < 1.6;
      const daze = key(t, [[0.62, 0], [0.76, 1], [1.44, 1], [1.62, 0]]);
      const relief = t >= 1.82 && t <= 2.5;
      return {
        kit: rugAt(t, oy, sq),
        arms: [armL, armR],
        hand: [0, 0],
        head: [P.head[0] + 0.12 * daze * Math.sin(t * 6), P.head[1] - 0.18 * ride - 0.1 * limp, P.head[2] + 0.2 * tilt],
        lean: [P.lean[0] + 0.05 * hang, P.lean[1] + tilt],
        offset: [0, oy, 0],
        squash: sq,
        eye: dizzy ? 12 : relief ? 1 : 8,
        eyeT: (3 * u) % 1,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.64, 0.05), pulse(t, 1.6, 0.05), pulse(t, 1.82, 0.05), pulse(t, 2.5, 0.05))) * (1 + 0.15 * hang),
        mouth: dizzy ? 3 : relief ? (ride > 0.3 ? 1 : 0) : 4,
        ant: [spring(t, 0.62, 0.6, 3, 0.9) - 0.25 * limp + 0.2 * ride * Math.sin(t * 12), spring(t, 0.62, -0.4, 3, 0.9)],
        cam: { ...P.cam, tgty: P.cam.tgty + shake(t, 0.64, 0.12, 0.05)[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const dizzy = t > 0.66 && t < 1.58 ? Math.sin(Math.PI * seg(t, 0.66, 1.58)) ** 0.4 : 0;
      const stars = Array.from({ length: 5 }, (_, i) => {
        const a = TAU * (3 * u + i / 5);
        const q = at([0.95 * Math.cos(a), 0.92, 0.6 * Math.sin(a)], "head");
        return ["twinkle", q[0], q[1], 0.024 * dizzy * (0.75 + 0.25 * Math.sin(a)), t * 4 + i, i % 2 ? C.gold : C.white, 1];
      });
      const floor = at([0, -1.32 + P.offset[1], 0.2]);
      const dust = [[-0.12, -0.04], [0.12, -0.04], [0, -0.07]].map(([dx, dy]) => puff(t, 0.62, floor, [dx, dy], 0.05, 0.55));
      // the rug's speed, drawn as lines behind it while it is yanked away
      const v = rugSpeed(t);
      const rug = P.kit[0] ? at(P.kit[0].pos) : floor;
      const lines = [-0.03, 0, 0.03].map((dy, i) => (v > 0.5 ? ["dash", rug[0] + 0.14 + 0.04 * i, rug[1] + dy, 0.09 * clamp01(v / 6), Math.PI / 2, C.smoke, 0.8 * clamp01(v / 6), 0.006] : none("dash")));
      return [...stars, ...dust, ...lines];
    },
  },

  // ── THANK YOU — the heart held out, taken to the chest for a deep bow ────
  thankyou: {
    seconds: 2.8,
    cam: { tgtx: 0, tgty: 0.45, fov: 2.8 },
    hero: { kit: [{ ...HEART_OUT, x: [0, 0, 0, 0.7] }], arms: [mirror(OFFER_R), OFFER_R], palm: [[0.5, 0.6, 0.6], [-0.5, 0.6, 0.6]], hand: [0, 0], eye: 1, mouth: 0, screen: 3, head: [0, 0.08, 0.06], bodyYaw: 0 },
    caption: { text: "THANK YOU", mark: "neon" },
    groove: { beats: 6, amp: 0.07, sway: 0.12, twist: 0.12, hold: [true, true], env: (t) => 1 - 0.85 * key(t, [[0.5, 0], [0.62, 1], [1.4, 1], [1.55, 0]]) },
    act: (t, P, T, u) => {
      const beat = bump(u, 0.1, 0.05) + 0.7 * bump(u, 0.2, 0.05) + bump(u, 0.6, 0.05) + 0.7 * bump(u, 0.7, 0.05);
      const toChest = key(t, [[0.22, 0], [0.55, 1, "io"], [1.45, 1], [1.82, 0, "back"]]);
      const bow = key(t, [[0.55, 0], [0.95, 1, "io"], [1.2, 1], [1.5, 0, "io"]]);
      const offer = pulse(t, 1.86, 0.14);
      const heart = { ...HEART, pos: add(mix3(HEART_OUT.pos, HEART.pos, toChest), [0, 0, 0.08 * offer]), size: mix(HEART_OUT.size, HEART.size, toChest) * (1 + 0.07 * beat + 0.1 * offer), x: [beat, 0, 0, 0.7 + 0.5 * beat] };
      const closed = t > 0.4 && t < 1.55;
      const love = t > 1.9 && t < 2.5;
      return {
        kit: [heart],
        arms: [mixArm(mirror(OFFER_R), mirror(HUG_R), toChest), mixArm(OFFER_R, HUG_R, toChest)],
        hand: [0, 0],
        head: [P.head[0], P.head[1] + 0.32 * bow - 0.06 * offer, P.head[2] + 0.05 * turn(u, 2) * (1 - toChest)],
        lean: [P.lean[0] + 0.45 * bow, P.lean[1] + 0.06 * turn(u, 2) * (1 - toChest)],
        offset: [0, P.offset[1] - 0.1 * bow + 0.06 * offer, 0.12 * bow],
        squash: squashTo(1 - 0.04 * bow + 0.05 * offer),
        eye: closed ? 7 : love ? 3 : 1,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.4, 0.05), pulse(t, 1.55, 0.05), pulse(t, 1.9, 0.05), pulse(t, 2.5, 0.05))) * (1 + 0.12 * beat),
        screenT: beat,
        mouth: closed ? 4 : 0,
        ant: [spring(t, 1.5, 0.4, 3, 0.8) + 0.1 * turn(u, 2, 0.1), spring(t, 1.86, -0.3, 3.4, 0.6)],
      };
    },
    fx: (t, P, at, T, u) => {
      const h = at(P.kit[0].pos);
      return [
        ["neon", 0.5, 0.885, 0.07, "THANK YOU", 1, ["#FFDCEA", "#FF4D8D"]],
        ...glints(t, 1.86, h, 8, 91, { dist: 0.2, size: 0.022, colors: [C.white, C.pink, C.gold] }),
        // little hearts that float up from it, all the time
        ...[[0.0, -0.12, 0.034], [1 / 3, 0.13, 0.028], [2 / 3, -0.02, 0.024]].map(([ph, dx, s]) => {
          const d = drift(u * 2, ph, [h[0] + dx, h[1] - 0.04], [h[0] + dx * 1.6, h[1] - 0.36]);
          return ["heart", d.x + 0.012 * Math.sin(TAU * d.k), d.y, s * d.size, 0.25 * Math.sin(TAU * d.k), "lit"];
        }),
        ["twinkle", 0.14, 0.24, 0.024 * bump(u, 0.3, 0.2), 0, C.gold, 1],
        ["twinkle", 0.86, 0.3, 0.02 * bump(u, 0.8, 0.2), 0, C.white, 1],
      ];
    },
  },
  // ── NEW LISTING — the token into a portal; a drumroll; a new one rises in the light
  newlisting: {
    seconds: 3.0,
    // a little further back than the other caption stickers: the hop at the burst must not take the head off the top
    cam: { ...CAPTION_CAM, tgtx: 0.25, tgty: 0.34, fov: 3.05 },
    hero: { arms: [TADA_L, SHOW_R], palm: [[0.3, 0.5, 0.8], [-0.6, 0, 0.8]], hand: [0, 1], eye: 13, mouth: 1, screen: 0, head: [0.12, -0.04, 0.05], bodyYaw: -0.08 },
    caption: { text: "NEW LISTING", ink: INK.brand, size: 0.098, y: 0.9, hops: [1.4], punch: [1.38], shine: 1.52 },
    groove: { beats: 6, amp: 0.08, sway: 0.12, twist: 0.16, hold: [false, true], env: (t) => 1 - 0.85 * key(t, [[0.32, 0], [0.45, 1], [2.05, 1], [2.2, 0]]) },
    act: (t, P, T, u) => {
      // the right arm: shown → over the portal → in for the drumroll → thrown up → open for the catch → held out to the lens → shown
      const toDrop = key(t, [[0.32, 0], [0.56, 1, "io"]]);
      const antic = key(t, [[0.9, 0], [1.16, 1, "io"], [1.33, 1], [1.38, 0, "out"]]);
      const up = key(t, [[1.33, 0], [1.44, 1, "out"], [1.58, 1], [1.9, 0, "io"]]);
      const offer = key(t, [[2.1, 0], [2.36, 1, "back"], [2.56, 1], [2.86, 0, "io"]]);
      let armR;
      if (t < 0.9) armR = mixArm(SHOW_R, DROP_R, toDrop);
      else if (t < 1.33) armR = mixArm(DROP_R, ANTIC_R, antic);
      else if (t < 2.1) armR = mixArm(SHOW_R, UP_R, up);
      else armR = mixArm(SHOW_R, OFFERCOIN_R, offer);
      const armL = mixArm(mixArm(TADA_L, ANTIC_L, antic), mirror(UP_R), up);
      // the drumroll: a tremble that builds
      const roll = nlBuild(t);
      const jit = 0.03 * roll * Math.sin(TAU * 30 * u);
      armR = nudge(armR, [0, 0, 0], [0, jit, 0]);
      let token = null;
      if (t < NL_DROP[0] || t >= NL_CATCH) token = kitWith({ ...NL_TOKEN, x: [t > 2.3 && t < 2.62 ? mix(-0.7, 0.7, EASE.io(seg(t, 2.3, 2.62))) : -0.7] }, COIN_GRIP, handOf(armR, 0.2));
      else if (t < NL_DROP[1]) {
        // falls through the light, flattening and shrinking as it goes in
        const s = EASE.in(seg(t, NL_DROP[0], NL_DROP[1]));
        const from = kitWith(NL_TOKEN, COIN_GRIP, handOf(DROP_R, 0.2));
        const size = NL_TOKEN.size * (1 - 0.7 * s);
        token = { ...NL_TOKEN, pos: mix3(from.pos, add(PORTAL, [0, -0.25, 0]), s), size, rot: [0, -0.5 * Math.PI * s, 0] };
      } else if (t >= NL_RISE[0]) {
        // up out of the portal into the light, turning slowly, hanging there; then
        // to the hand, three whole turns in all, so it arrives with the mark to the lens
        const pc = add(handOf(SHOW_R, 0.2), [0, -COIN_GRIP[1] * NL_TOKEN.size, 0]);
        const rise = EASE.out(seg(t, NL_RISE[0], NL_RISE[1]));
        const go = EASE.io(seg(t, 1.86, NL_CATCH));
        const hang = 0.04 * Math.sin(Math.PI * seg(t, NL_RISE[1], 1.86));
        const at = mix3(mix3(add(PORTAL, [0, -0.2, 0]), HOVER, rise), pc, go);
        token = { ...NL_TOKEN, pos: add(at, [0, hang + 0.25 * Math.sin(Math.PI * go), 0]), size: NL_TOKEN.size * (0.3 + 0.7 * EASE.back(Math.min(1, seg(t, NL_RISE[0], NL_RISE[1]) * 1.6))), rot: [TAU * 3 * EASE.io(seg(t, NL_RISE[0], NL_CATCH)), 0.12 * Math.sin(Math.PI * rise) * (1 - go), 0], x: [-0.7 + 1.4 * seg(t, 1.6, 1.86)] };
      }
      const open = nlOpen(t);
      const portal = open > 0.04 ? { ...PORTAL_KIT, pos: PORTAL, size: PORTAL_KIT.size * open, x: [(3 * u) % 1, (0.8 + 1.2 * roll + 1.5 * pulse(t, 1.38, 0.18)) * Math.min(1, open)] } : null;
      const watch = key(t, [[0.56, 0], [0.76, 1, "io"], [1.33, 1], [1.41, 0, "out"]]);
      const look = token && t > NL_RISE[0] && t < NL_CATCH ? clamp01((token.pos[1] + 0.4) / 1.4) : 0;
      const hop = key(t, [[1.35, 0], [1.53, 1, "out"], [1.77, 0, "in"]]);
      const gem = t < 0.32 || t >= 1.36, wide = t >= 0.66 && t < 0.96, giddy = t >= 0.96 && t < 1.36;
      return {
        kit: [token, portal].filter(Boolean),
        arms: [armL, armR],
        // the right fist closes on the token exactly when it lands in it
        hand: [antic > 0.5 ? 1 : 0, t < NL_DROP[0] ? 1 : t < NL_CATCH ? (antic > 0.5 ? 1 : 0) : 1],
        head: [P.head[0] + 0.22 * watch + 0.12 * look, P.head[1] + 0.2 * watch - 0.2 * look + 0.05 * roll, P.head[2] + 0.04 * watch],
        gaze: [0.04 * watch + 0.03 * look, -0.05 * watch + 0.04 * look],
        bodyYaw: P.bodyYaw + 0.12 * watch,
        lean: [P.lean[0] + 0.08 * watch - 0.06 * hop + 0.1 * offer, P.lean[1] - 0.06 * watch],
        offset: [jit * 0.5, P.offset[1] - 0.08 * antic + 0.28 * hop, 0.2 * offer],
        squash: squashTo(1 - 0.08 * antic + 0.1 * pulse(t, 1.41, 0.1) - 0.1 * pulse(t, 1.81, 0.08) - 0.05 * pulse(t, NL_CATCH + 0.02, 0.06)),
        eye: gem ? 13 : wide ? 8 : giddy ? 11 : 1,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.32, 0.05), pulse(t, 0.66, 0.05), pulse(t, 0.96, 0.05), pulse(t, 1.36, 0.05))) * (1 + 0.3 * pulse(t, 1.43, 0.12) + 0.08 * roll),
        mouth: gem || giddy ? 1 : wide ? 4 : 0,
        glow: P.glow * (1 + 0.35 * pulse(t, 1.4, 0.25)),
        ant: [spring(t, 1.38, 0.55, 3.4, 0.8) + spring(t, NL_CATCH, 0.3, 3.2, 0.6), 0.25 * roll * Math.sin(TAU * 30 * u) + spring(t, 1.38, -0.3, 3.4, 0.8)],
        // the camera drifts round a little all the time, and leans in for the reveal
        cam: { ...P.cam, camx: 0.12 + 0.03 * Math.sin(TAU * u), fov: P.cam.fov * (1 - 0.05 * Math.sin(Math.PI * seg(t, 1.3, 2.2))) },
      };
    },
    fx: (t, P, at, T, u) => {
      const open = nlOpen(t), roll = nlBuild(t);
      const p = at(add(PORTAL, [0, 0.04, 0]));
      const flash = pulse(t, 1.38, 0.18);
      const k = seg(t, 1.36, 1.8);
      const tok = P.kit.find((x) => x.id === "token");
      const c = tok ? at(tok.pos) : p;
      const beam = (0.55 + 0.45 * roll + 0.6 * flash) * open;
      return [
        // the light climbing out of the portal, and the flash when the token comes
        ["sweep", p[0], p[1], (0.26 + 0.34 * roll + 0.3 * flash) * open, -Math.PI / 2, "#4BFCA6", Math.min(1, 0.55 * beam), 0.2 + 0.08 * flash, "back"],
        ["sweep", p[0], p[1], (0.18 + 0.26 * roll + 0.22 * flash) * open, -Math.PI / 2, "#22D3EE", Math.min(1, 0.75 * beam), 0.09 + 0.05 * flash, "back"],
        // motes rising up the light, three times round the loop, only while the portal is open
        ...Array.from({ length: 9 }, (_, i) => {
          const d = drift(u * 3, i / 9, [p[0] + 0.07 * (rnd(i, 5) - 0.5), p[1] - 0.01], [p[0] + 0.1 * (rnd(i, 6) - 0.5), p[1] - 0.3 - 0.12 * rnd(i, 7)]);
          return ["twinkle", d.x + 0.012 * Math.sin(TAU * (d.k * 2 + rnd(i, 8))), d.y, (0.012 + 0.008 * rnd(i, 9)) * d.size * open * (1 + 0.6 * roll), TAU * d.k, [C.mint, C.cyan, C.white][i % 3], 1];
        }),
        ["burst", p[0], p[1] - 0.05, k > 0 && k < 1 ? 0.06 + 0.17 * EASE.out(k) : 0, 16, 0.42, C.mint, 1 - k, 0.15, 0.008, "back"],
        ring(t, 1.37, p, 0.2, 0.5, C.cyan, 0.32, false),
        ring(t, 1.45, p, 0.28, 0.55, C.mint, 0.32, false),
        ...glints(t, 1.38, [p[0], p[1] - 0.06], 10, 13, { dist: 0.24, size: 0.022, flat: 0.8, colors: [C.mint, C.cyan, C.white] }),
        ...glints(t, NL_CATCH, c, 7, 33, { dist: 0.16, size: 0.02, colors: [C.white, C.mint, C.cyan] }),
        ["spark", c[0] + 0.04, c[1] - 0.05, 0.07 * pulse(t, 2.38, 0.18), 0.4, "#EFFFFB", "#22D3EE"],
        // a soft light behind the new token while it rises and hangs in the beam
        ["dot", c[0], c[1], 0.1 * Math.sin(Math.PI * seg(t, NL_RISE[0], 1.98)) ** 0.5, C.cyan, 0.5, "back"],
        // two glints that come and go round the token it shows
        ["twinkle", c[0] - 0.08, c[1] - 0.07, 0.022 * bump(u, 0.04, 0.09), 0.3, C.white, 1],
        ["twinkle", c[0] + 0.08, c[1] + 0.02, 0.018 * bump(u, 0.93, 0.08), 0.9, C.cyan, 1],
      ];
    },
  },
  // ── PUMP IT! — three strokes of the pump, then the big one pegs the needle ─
  pumpit: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM, tgtx: 0.12, tgty: 0.2, fov: 2.95 },
    hero: { arms: [PROJECT_L, REST_R], palm: [[0.2, 0.6, 0.8], [0, 0, 1]], hand: [0, 1], eye: 1, mouth: 1, screen: 8, screenT: 0, head: [0.12, -0.02, 0.04], bodyYaw: -0.1 },
    caption: {
      text: "PUMP IT!", ink: INK.brand, size: 0.122, punch: [...PUMP_STROKES.map((a) => a + 0.04), PUMP_SLAM], hops: [PUMP_SLAM + 0.02], shine: PUMP_SLAM + 0.2,
      // every letter swells with each stroke, one a moment after the last: the word is pumped up
      letter: (i, t) => [0, 0, 1 + 0.13 * PUMP_STROKES.reduce((s, at) => s + pulse(t, at + 0.12 + 0.025 * i, 0.1), 0) + 0.2 * pulse(t, PUMP_SLAM + 0.08 + 0.025 * i, 0.12), 0],
    },
    // the body grooves only while its hand is off the handle: the handle stands
    // in the world, and a body bounced under a held handle would let go of it
    groove: { beats: 8, amp: 0.08, sway: 0.1, twist: 0.12, hold: [false, true], env: (t) => key(t, [[1.92, 0], [2.0, 1], [2.24, 1], [2.32, 0]]) },
    act: (t, P, T, u) => {
      const h = pumpHandle(t), needle = pumpNeedle(t), cheer = pumpCheer(t);
      const push = PUMP_STROKES.reduce((s, at) => s + pulse(t, at + 0.1, 0.13), 0);
      const slam = pulse(t, PUMP_SLAM + 0.02, 0.1);
      const wind = key(t, [[1.56, 0], [1.76, 1, "out"], [PUMP_SLAM, 0, "in"]]);
      const hop = key(t, [[1.94, 0], [2.06, 1, "out"], [2.24, 0, "in"]]);
      const draw = key(t, [[2.3, 0], [2.5, 1, "io"], [2.7, 0, "io"]]);
      // the beat it keeps all the way round: the free fist and the head
      const beat = turn(u, 6, 0.1);
      const S = {
        offset: [P.offset[0] - 0.05 * wind, P.offset[1] - 0.09 * push - 0.13 * slam + 0.07 * wind + 0.25 * hop - 0.04 * draw, P.offset[2]],
        lean: [P.lean[0] + 0.1 * push + 0.18 * slam - 0.1 * wind + 0.05 * draw, P.lean[1] - 0.05 * push - 0.06 * slam + 0.04 * cheer * Math.sin(TAU * 2 * u)],
        squash: squashTo(1 - 0.08 * push - 0.14 * slam + 0.06 * wind + 0.07 * hop),
        bodyYaw: P.bodyYaw - 0.08 * push - 0.1 * slam + 0.12 * cheer,
      };
      // the right hand on the handle, wherever the handle is, as this body stands
      const grip = toRobot(S, add(pumpGrip(h), PUMP_GRIP_UP));
      const onHandle = ik(SR, grip, [1, 0.5, -0.5], dirToRobot(S, [0.02, -1, 0.06]));
      const armR = mixArm(onHandle, UP_R, cheer);
      // the left hand holds up the chart it projects: it bobs with the beat, kicks
      // up with every stroke, and is thrown up with the other one for the cheer
      const kick = PUMP_STROKES.reduce((s, at) => s + pulse(t, at + 0.14, 0.14), 0) + pulse(t, PUMP_SLAM + 0.05, 0.16);
      const armL = mixArm(nudge(PROJECT_L, [0, 0.02 * beat + 0.03 * kick, 0], [0, 0.05 * beat + 0.08 * kick, 0]), mirror(UP_R), cheer);
      const effort = t < 1.9 && (push > 0.25 || slam > 0.2 || wind > 0.3);
      const peg = t >= 1.9 && t < 2.34;
      return {
        ...S,
        kit: [{ ...PUMP, x: [h, needle, 0.9 * pulse(t, PUMP_SLAM + 0.16, 0.2) + 0.5 * key(t, [[1.95, 0], [2.0, 1], [2.28, 1], [2.36, 0]]) * (0.6 + 0.4 * Math.sin(t * 40))] }],
        arms: [armL, armR],
        hand: [0, cheer > 0 ? 0 : 1], // the fist opens the moment it lets go, and closes again on the handle
        head: [P.head[0] + 0.18 * push + 0.2 * wind - 0.1 * cheer, P.head[1] + 0.04 * beat + 0.12 * push - 0.18 * cheer, P.head[2] - 0.06 * push],
        gaze: [0.03 * (push + wind), 0.03 * (push + wind)],
        eye: effort ? 11 : peg ? 13 : 1,
        eyeScale: (1 - 0.55 * Math.max(...PUMP_STROKES.map((a) => pulse(t, a - 0.02, 0.04)), pulse(t, 1.6, 0.04), pulse(t, 1.9, 0.04), pulse(t, 2.34, 0.04))) * (1 + 0.28 * pulse(t, 1.98, 0.12)),
        mouth: effort ? 2 : 1,
        screenT: needle,
        glow: P.glow * (1 + 0.35 * pulse(t, PUMP_SLAM + 0.1, 0.25)),
        ant: [spring(t, PUMP_SLAM, 0.55, 3.4, 0.8) + PUMP_STROKES.reduce((s, at) => s + spring(t, at + 0.12, 0.25, 3.6, 0.5), 0) + 0.08 * beat, spring(t, PUMP_SLAM, -0.3, 3.4, 0.8)],
        cam: { ...P.cam, tgtx: P.cam.tgtx + shake(t, PUMP_SLAM + 0.04, 0.12, 0.03)[0], tgty: P.cam.tgty + shake(t, PUMP_SLAM + 0.04, 0.12, 0.03)[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const W = worldAt(P);
      const g = W(kitPoint(P.kit[0], [0, -0.16, 0.18]));
      const foot = W(kitPoint(P.kit[0], [0, -0.66, 0.1]));
      const n = pumpNeedle(t);
      // the hologram climbs a step with every stroke; when the valve lets go it flickers shut and opens on a new chart
      const reset = key(t, [[2.36, 0], [2.5, 1, "io"], [2.66, 0, "io"]]);
      const palm = at(handOf(P.arms[0], 0.3));
      const steps = PUMP_STROKES.reduce((s, a) => s + key(t, [[a + 0.1, 0], [a + 0.3, 1, "out"]]), 0) + key(t, [[PUMP_SLAM + 0.05, 0], [PUMP_SLAM + 0.3, 1, "out"]]);
      const drawn = t < 2.5 ? 0.12 + 0.22 * steps : 0.12;
      const k = seg(t, PUMP_SLAM + 0.1, PUMP_SLAM + 0.55);
      return [
        ["holo", 0.165, 0.2, 0.27, 0.2, 1 - 0.92 * reset, { chart: "up", drawn: Math.min(1, drawn), label: n > 0.9 ? "+1000%" : n > 0.6 ? "+420%" : n > 0.4 ? "+69%" : n > 0.15 ? "+12%" : "", labelAt: 0, from: [palm[0], palm[1] - 0.02], flicker: 0.6 * pulse(t, 2.4, 0.04) }],
        // a breath of air out of the foot with every stroke, and the valve's hiss at the end
        ...PUMP_STROKES.flatMap((a, i) => [puff(t, a + 0.1, foot, [-0.07, -0.02], 0.045, 0.45, C.white), puff(t, a + 0.1, foot, [0.07, -0.02], 0.045, 0.45, C.white)]),
        puff(t, PUMP_SLAM + 0.02, foot, [-0.1, -0.03], 0.06, 0.5, C.white), puff(t, PUMP_SLAM + 0.02, foot, [0.1, -0.03], 0.06, 0.5, C.white),
        ...steam(u, [g[0] + 0.05, g[1] - 0.06], 3, { rate: 2, rise: 0.1, size: 0.05, alpha: key(t, [[2.36, 0], [2.42, 1], [2.62, 1], [2.72, 0]]) }),
        // the needle's steps, and the peg
        ...PUMP_STROKES.flatMap((a, i) => glints(t, a + 0.18, g, 4, 11 + i, { dist: 0.09, size: 0.016, colors: BRAND })),
        ring(t, PUMP_SLAM + 0.08, g, 0.1, 0.4, C.cyan, 1, false),
        ring(t, PUMP_SLAM + 0.16, g, 0.15, 0.45, C.mint, 1, false),
        ["burst", g[0], g[1], k > 0 && k < 1 ? 0.06 + 0.1 * EASE.out(k) : 0, 14, 0.55, C.mint, 1 - k, 0.15, 0.008],
        ...glints(t, PUMP_SLAM + 0.1, g, 9, 23, { dist: 0.18, size: 0.024, colors: BRAND }),
        ...confetti(t, PUMP_SLAM + 0.12, [0.5, 0.06], 16, 31, { from: 1.05, fan: 0.9, speed: 0.4, life: 0.8, colors: BRAND }),
        ["spark", g[0] + 0.05, g[1] - 0.06, 0.06 * pulse(t, PUMP_SLAM + 0.2, 0.16), 0.3, "#EFFFFB", "#22D3EE"],
        ["twinkle", g[0] - 0.07, g[1] - 0.04, 0.018 * bump(u, 0.05, 0.07), 0.2, C.white, 1],
      ];
    },
  },

  // ── APE IN — a dive, head first, into a pool of Dexvra tokens ────────────
  apein: {
    seconds: 3.0,
    cam: { ...CAPTION_CAM, tgtx: 0.05, tgty: -0.45, fov: 3.2 },
    hero: { arms: [DIVE_L, DIVE_R], hand: [0, 0], eye: 13, mouth: 1, screen: 0, head: [0, 0.14, 0], bodyYaw: 0, beam: [1.1, 0.5] },
    caption: { text: "APE IN", ink: INK.brand, size: 0.115, punch: [APE_SPLASH, APE_OUT], hops: [APE_OUT + 0.02], shine: APE_OUT + 0.18 },
    groove: { beats: 6, amp: 0.07, sway: 0.1, twist: 0.12, env: (t) => key(t, [[0.2, 1], [0.28, 0], [1.9, 0], [2.0, 0.6], [2.36, 0.6], [2.5, 1]]) },
    act: (t, P, T, u) => {
      const crouch = key(t, [[0.26, 0], [0.44, 1, "io"], [0.5, 0, "out"]]);
      const stretch = pulse(t, 0.6, 0.12);
      const stuck = t >= 1.04 && t < 1.5 ? Math.sin(Math.PI * seg(t, 1.04, 1.5)) : 0;
      const wiggle = 0.16 * stuck * Math.sin(TAU * 4 * seg(t, 1.04, 1.5));
      const roll = (apeRoll(t) + wiggle) % TAU;
      const throwK = APE_THROWS.reduce((s, a) => s + key(t, [[a - 0.14, 0], [a, 1, "out"], [a + 0.12, 0, "io"]]), 0);
      const inPool = t >= 1.86 && t < 2.42;
      // arms: overhead for the dive (and so pointing down into the pool when upside down);
      // swung back for the crouch; flung up out of the pool; scooping and throwing in it
      const burst = key(t, [[1.5, 0], [1.6, 1, "out"], [1.86, 1], [1.96, 0, "io"]]);
      const rise = EASE.io(seg(t, 2.42, 2.9));
      let armL = mixArm(DIVE_L, mirror(DOWN_R), crouch), armR = mixArm(DIVE_R, DOWN_R, crouch);
      if (t >= 1.5 && t < 2.42) {
        const lowL = mirror(REST_R), lowR = REST_R;
        armL = mixArm(mixArm(lowL, mirror(UP_R), throwK), mirror(UP_R), burst);
        armR = mixArm(mixArm(lowR, UP_R, throwK), UP_R, burst);
      } else if (t >= 2.42) {
        armL = mixArm(mirror(UP_R), DIVE_L, rise);
        armR = mixArm(UP_R, DIVE_R, rise);
      }
      const ox = 0.08 * EASE.io(seg(t, 0.44, 0.9)) * (1 - EASE.io(seg(t, 2.42, 2.9)));
      const splash = poolSplash(t);
      return {
        kit: [{ ...POOL, x: splash }],
        arms: [armL, armR],
        hand: [0, 0],
        head: [P.head[0], P.head[1] - 0.1 * crouch - 0.2 * burst + 0.08 * throwK, P.head[2] + 0.06 * Math.sin(TAU * 2 * seg(t, 1.86, 2.42)) * (inPool ? 1 : 0)],
        lean: [P.lean[0] + 0.12 * crouch, roll],
        offset: [ox, apeY(t) + 0.08 * throwK * (inPool ? 1 : 0), P.offset[2]],
        squash: squashTo(1 - 0.15 * crouch + 0.12 * stretch - 0.1 * pulse(t, 1.87, 0.07) + 0.08 * pulse(t, 1.6, 0.1)),
        eye: t >= 0.26 && t < 0.46 ? 11 : inPool ? (throwK > 0.4 ? 13 : 1) : 13,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.26, 0.04), pulse(t, 0.46, 0.04), pulse(t, 2.42, 0.04))) * (1 + 0.25 * pulse(t, 1.62, 0.12) + 0.1 * throwK),
        mouth: t >= 0.26 && t < 0.46 ? 2 : 1,
        // stuck bottom-up, the thruster sputters at the sky
        beam: [P.beam[0] * (1 + 0.8 * stuck * (0.5 + 0.5 * Math.sin(t * 46))) * (1 + 0.6 * stretch), P.beam[1] * (1 + 0.5 * stuck)],
        ant: [spring(t, 0.5, 0.5, 3, 0.8) + spring(t, 1.87, 0.4, 3.4, 0.7) + 0.2 * stuck * Math.sin(t * 22), spring(t, 1.6, -0.3, 3, 0.7)],
      };
    },
    fx: (t, P, at, T, u) => {
      const W = worldAt(P);
      const e = W(APE_ENTRY);
      const hands = [at(handOf(P.arms[0], 0.25)), at(handOf(P.arms[1], 0.25))];
      const k = seg(t, APE_OUT, APE_OUT + 0.45);
      return [
        // the splash going in, the bubbling while it is stuck, the fountain coming out
        ...asTokens(coins(t, APE_SPLASH, [e[0], e[1] - 0.02], 12, 51, { life: 1.1, from: 0.12, fan: 0.76, speed: 0.95, ground: 1.25, size: 0.03 })),
        ring(t, APE_SPLASH, e, 0.24, 0.55, C.cyan, 0.3, true),
        ...asTokens(coins(t, 1.14, e, 2, 55, { life: 0.5, from: 0.35, fan: 0.3, speed: 0.5, ground: 1.25, size: 0.022 })),
        ...asTokens(coins(t, 1.32, e, 2, 57, { life: 0.5, from: 0.35, fan: 0.3, speed: 0.5, ground: 1.25, size: 0.022 })),
        ...asTokens(coins(t, APE_OUT, [e[0], e[1] - 0.03], 16, 61, { life: 1.15, from: 0.1, fan: 0.8, speed: 1.1, ground: 1.25, size: 0.032 })),
        ring(t, APE_OUT, e, 0.3, 0.6, C.mint, 0.3, true),
        ["burst", e[0], e[1] - 0.05, k > 0 && k < 1 ? 0.07 + 0.16 * EASE.out(k) : 0, 14, 0.45, C.mint, 1 - k, 0.2, 0.009, "back"],
        ...glints(t, APE_OUT + 0.05, [e[0], e[1] - 0.1], 9, 63, { dist: 0.24, size: 0.024, colors: BRAND }),
        // tokens thrown up from its hands in the pool
        ...APE_THROWS.flatMap((a, i) => asTokens(coins(t, a, hands[i % 2], 6, 71 + i, { life: 0.72, from: 0.25, fan: 0.5, speed: 0.75, ground: 1.25, size: 0.026 }))),
        // and dripping off it as it rises out
        ...asTokens(coins(t, 2.5, at([0.3, -0.8, 0.5]), 3, 81, { life: 0.45, from: 1.2, fan: 0.6, speed: 0.2, ground: 1.25, size: 0.02 })),
        ["twinkle", 0.16, 0.3, 0.022 * bump(u, 0.12, 0.09), 0.3, C.white, 1],
        ["twinkle", 0.86, 0.22, 0.02 * bump(u, 0.62, 0.09), 0.9, C.cyan, 1],
      ];
    },
  },

  // ── BULLISH — the chart falls, the bull charges it and tosses it up green ─
  bullish: {
    seconds: 2.8,
    cam: { ...CAPTION_CAM, tgtx: 0.62, tgty: 0.16, fov: 3.15 },
    hero: { kit: [{ ...HORNS, x: [-1] }], arms: [mirror(FLEX_R), FLEX_R], palm: [[0.4, 0.6, 0.6], [-0.4, 0.6, 0.6]], hand: [1, 1], eye: 1, mouth: 1, screen: 2, head: [0.14, -0.04, 0.03], bodyYaw: 0.1 },
    caption: { text: "BULLISH", mark: "neon" },
    groove: { beats: 6, amp: 0.07, sway: 0.1, twist: 0.12, env: (t) => key(t, [[0.22, 1], [0.32, 0.3], [1.9, 0.3], [2.05, 1]]) },
    act: (t, P, T, u) => {
      const p = bullChart(t), bear = bullBear(t);
      const watch = key(t, [[0.26, 0], [0.44, 1, "io"], [1.12, 1], [1.2, 0, "io"]]);
      const angry = t >= 0.62 && t < BULL_HIT;
      const paw = BULL_SNORTS.reduce((s, a) => s + pulse(t, a + 0.08, 0.1), 0);
      const lower = key(t, [[0.66, 0], [0.9, 1, "io"], [BULL_HIT, 1], [BULL_HIT + 0.1, 0, "out"]]);
      const charge = key(t, [[1.12, 0], [BULL_HIT, 1, "in"], [BULL_HIT + 0.22, 0.45, "out"], [1.9, 0, "io"]]) * 0.7;
      const toss = key(t, [[BULL_HIT - 0.02, 0], [BULL_HIT + 0.12, 1, "out"], [1.5, 1], [1.72, 0, "io"]]);
      const hop = key(t, [[1.5, 0], [1.64, 1, "out"], [1.8, 0, "in"]]);
      const flex = key(t, [[0.26, 1], [0.42, 0, "io"], [BULL_HIT + 0.1, 0], [1.48, 1, "back"]]);
      // the celebration: fist pumps on the beat, one arm then the other
      const party = key(t, [[1.85, 0], [2.0, 1], [2.55, 1], [2.72, 0]]);
      const pumpL = party * Math.max(0, turn(u, 6, 0.1)), pumpR = party * Math.max(0, turn(u, 6, 0.6));
      const down = mixArm(REST_R, DOWN_R, lower);
      const armR = nudge(mixArm(down, FLEX_R, flex), [0, 0.05 * pumpR, 0], [0.05 * pumpR, 0.22 * pumpR, 0]);
      const armL = nudge(mixArm(mirror(down), mirror(FLEX_R), flex), [0, 0.05 * pumpL, 0], [-0.05 * pumpL, 0.22 * pumpL, 0]);
      return {
        kit: [{ ...HORNS, x: [t > 1.42 && t < 1.86 ? -1 + 3.4 * seg(t, 1.42, 1.86) : -1] }, { ...CANDLES, x: [p, 0.9 * pulse(t, BULL_HIT + 0.12, 0.25) + 0.3 * party * Math.max(0, turn(u, 6, 0.1))] }],
        arms: [armL, armR],
        hand: [1, 1],
        head: [P.head[0] + 0.3 * watch + 0.15 * lower, P.head[1] + 0.08 * watch * (1 - lower) + 0.42 * lower - 0.45 * toss + 0.05 * turn(u, 6, 0.2) * party, P.head[2] - 0.08 * lower],
        gaze: [0.04 * watch, 0.04 * lower],
        bodyYaw: P.bodyYaw + 0.25 * watch + 0.12 * lower,
        lean: [P.lean[0] + 0.24 * charge * (1 - toss) - 0.12 * toss - 0.08 * paw, P.lean[1] - 0.06 * lower],
        offset: [P.offset[0] + 0.55 * charge - 0.1 * paw * (1 - charge), P.offset[1] - 0.22 * lower * (1 - toss) + 0.34 * hop, P.offset[2]],
        squash: squashTo(1 - 0.08 * paw - 0.1 * pulse(t, BULL_HIT, 0.07) + 0.08 * pulse(t, BULL_HIT + 0.12, 0.1) + 0.06 * hop),
        eye: angry ? 6 : t >= 0.3 && t < 0.62 ? 8 : t >= BULL_HIT && t < 2.0 ? 13 : 1,
        eyeScale: (1 - 0.55 * Math.max(pulse(t, 0.3, 0.04), pulse(t, 0.62, 0.04), pulse(t, BULL_HIT, 0.04), pulse(t, 2.0, 0.04))) * (1 + 0.25 * pulse(t, BULL_HIT + 0.14, 0.12)),
        mouth: angry ? 2 : t >= 0.3 && t < 0.62 ? 4 : 1,
        screen: t >= 0.3 && t < BULL_HIT ? 6 : 2,
        glow: P.glow * (1 - 0.25 * bear + 0.35 * pulse(t, BULL_HIT + 0.1, 0.25)),
        beam: [P.beam[0] * (1 + 1.2 * paw + 0.8 * pulse(t, 1.2, 0.12)), P.beam[1] * (1 + 0.6 * paw)],
        ant: [spring(t, BULL_HIT, 0.6, 3.4, 0.8) + 0.25 * paw + 0.08 * turn(u, 6, 0.4) * party, spring(t, BULL_HIT, -0.3, 3.4, 0.8)],
        cam: { ...P.cam, tgtx: P.cam.tgtx + shake(t, BULL_HIT + 0.02, 0.14, 0.035)[0], tgty: P.cam.tgty + shake(t, BULL_HIT + 0.02, 0.14, 0.035)[1] },
      };
    },
    fx: (t, P, at, T, u) => {
      const W = worldAt(P);
      const top = (i) => W(kitPoint(CANDLES, [-0.6 + 0.3 * i, 0.24 + 0.2 * i + 0.25, 0]));
      const base = W(kitPoint(CANDLES, [-0.45, 0.1, 0.1]));
      const ears = [at([-1.15, 0.0, 0.1], "head"), at([1.15, 0.0, 0.1], "head")];
      const tips = [at([-1.52, 1.3, 0.34], "head"), at([1.52, 1.3, 0.34], "head")];
      const bear = bullBear(t);
      const relit = t >= BULL_HIT && t < BULL_HIT + 0.16 ? (Math.floor((t - BULL_HIT) * 50) % 2 ? 1 : 0.3) : 1 - 0.7 * bear;
      const k = seg(t, BULL_HIT + 0.04, BULL_HIT + 0.5);
      return [
        ["neon", 0.5, 0.885, 0.085, "BULLISH", relit, ["#E2FFF0", "#22E58A"]],
        // a snort out of each ear, twice
        ...BULL_SNORTS.flatMap((a) => [puff(t, a, ears[0], [-0.07, -0.04], 0.04, 0.5, "#E8F4FF"), puff(t, a, ears[1], [0.07, -0.04], 0.04, 0.5, "#E8F4FF")]),
        // the toss: a burst under the chart, rings, glints off the new highs
        ["burst", base[0], base[1], k > 0 && k < 1 ? 0.08 + 0.15 * EASE.out(k) : 0, 14, 0.45, "#22E58A", 1 - k, 0.1, 0.009],
        ring(t, BULL_HIT + 0.02, base, 0.22, 0.5, "#22E58A", 0.4, true),
        ring(t, BULL_HIT + 0.1, base, 0.32, 0.55, C.mint, 0.4, true),
        ...[0, 1, 2, 3, 4].flatMap((i) => glints(t, BULL_HIT + 0.2 + 0.06 * i, top(i), 3, 91 + i, { dist: 0.07, size: 0.016, colors: [C.white, "#22E58A", C.mint] })),
        ...confetti(t, BULL_HIT + 0.2, [0.5, 0.06], 16, 41, { from: 1.05, fan: 0.9, speed: 0.4, life: 0.85, colors: [C.mint, C.cyan, C.white, "#22E58A"] }),
        ["spark", top(4)[0] + 0.03, top(4)[1] - 0.04, 0.05 * pulse(t, BULL_HIT + 0.5, 0.16), 0.3, "#EFFFFB", "#22E58A"],
        // the tips of the horns catch the light now and then
        ["twinkle", tips[0][0], tips[0][1], 0.02 * bump(u, 0.04, 0.07), 0.2, C.white, 1],
        ["twinkle", tips[1][0], tips[1][1], 0.022 * bump(u, 0.64, 0.07), 0.6, C.white, 1],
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
    // headK 0 keeps the head where the act put it: a megaphone held at the mouth
    // is placed from the act's head, and a nod after that would leave it behind
    head: ((h) => [P.head[0] - h * 0.4 * g.twist * k * Math.sin(Math.PI * (ph - 0.12) + 0.6), P.head[1] + h * g.head * k * (dh - 0.45), P.head[2] - h * 0.7 * g.sway * k * Math.sin(Math.PI * (ph - 0.12))])(g.headK ?? 1),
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

module.exports = { ANIMS, LIFE, ANIM_CAM, FACET, frameAt, loopSeconds, projector, mixArm, ik, kitPoint, handOf, offHead, headToBody, MUG_HANDLE, TROPHY_GRIP, PHONE_GRIP, PHONE_L, MEGA_MOUTHPIECE: [0, 0, -0.36], MOUTH, COIN_GRIP, PUMP_GRIP_UP };
