#version 300 es
// DEXBOT — the Dexvra mascot, as a signed-distance field marched per pixel.
//
// Why an SDF and not polygons: the character is all soft, blended forms (a
// squircle head, an egg body, mitten hands), and a distance field gives those
// for free together with true soft shadows, ambient occlusion and clean
// reflections — the things that separate a product render from a drawing.
precision highp float;
precision highp int;

uniform vec2  uRes;
uniform int   uAA;
uniform int   uMode;      // 0 hero · 1 hero emissive · 2 cutout (premultiplied alpha) · 3 cutout emissive
uniform vec3  uCamPos;
uniform vec3  uCamTgt;
uniform float uFov;       // tan(half vertical fov)
uniform int   uFinish;    // 0 pearl · 1 midnight
uniform vec3  uPose[8];   // SL EL WL VL  SR ER WR VR   (robot frame)
uniform vec3  uHeadRot;   // yaw, pitch, roll
uniform float uBodyYaw;
uniform float uSpread;
uniform vec3  uPalm[2];   // palm normal of each hand (robot frame)
uniform int   uHand[2];   // 0 open · 1 fist · 2 thumb up
uniform vec2  uLean;      // whole-robot pitch, roll
uniform int   uEye;       // 0 oval · 1 happy · 2 wink · 3 heart · 4 star · 5 sad · 6 angry · 7 asleep · 8 wide · 9 crossed
uniform int   uMouth;     // 0 smile · 1 open · 2 flat · 3 frown · 4 "o" · 5 wavy
uniform vec2  uGaze;      // where the eyes look
uniform int   uScreen;    // chest screen: 0 the Dexvra mark · 1 warning · 2 up arrow
uniform int   uAlert;     // 1 → every light turns red
uniform float uGlow;      // strength of the lights (a sad or sleeping robot dims)
uniform vec2  uBeam;      // thruster beam: strength, length
uniform vec4  uProp;      // a gem it holds: xyz (robot frame), w = size (0 = none)
// ── motion ─────────────────────────────────────────────────────────────────
// What an animated sticker moves from frame to frame. Each of these is 0 (or 1
// for the two scales) in a still, and at that value the arithmetic below is
// exact, so a still renders byte for byte what it rendered before they existed.
uniform vec3  uOffset;    // where the whole robot hovers
uniform float uBlink;     // 0 open → 1 shut (the oval eyes only)
uniform float uEyeScale;  // 1 = the drawn size; hearts and stars beat with it
uniform float uSpin;      // the gems turn about their own axis
uniform float uWave;      // phase of the wavy mouth
uniform vec2  uTear;      // the sad eye's tear: how far it has run, its size (1 = drawn size)
uniform vec3  uSquash;    // squash and stretch of the whole robot (1,1,1 = its drawn shape)
uniform vec2  uAnt;       // the antenna is a spring and trails every move: its bend, roll and pitch
uniform float uScreenT;   // what the chest screen's picture is doing: how far the loader has turned, how hard the heart beats
// ── the props ──────────────────────────────────────────────────────────────
// "stikernya terlalu basic animasinya": a robot alone, gesturing, is the basic
// sticker. Every scene of the reference packs is a robot DOING something with a
// thing — a rocket, a mug, a sign, money. So the model carries up to four
// objects, each a distance field of its own, lit by the same studio and casting
// the same shadows as the robot, so a mug is in its hand and not pasted beside
// it. A still carries none (uKit = 0) and renders exactly as it did.
uniform ivec4 uKit;       // the object in each slot: 0 none · 1 mug · 2 rocket · 3 shades · 4 siren · 5 heart · 6 nightcap · 7 magnifier
                          // · 8 coin · 9 trophy · 10 top hat · 11 megaphone · 12 phone · 13 button · 14 rug
                          // · 15 the Dexvra token · 16 a portal · 17 a floor pump · 18 a pool of tokens · 19 bull horns · 20 a candle chart
uniform ivec4 uKitF;      // the frame each one lives in: 0 the body · 1 the head (it turns with the head) · 2 the world (a rug stays put)
uniform vec4  uKitP[4];   // where it is in that frame (xyz), and its size (w)
uniform vec3  uKitR[4];   // its turn: yaw, pitch, roll
uniform vec4  uKitX[4];   // what it is doing: a siren's turn, a cap's droop, a lens's power, a glint across the shades
uniform vec2  uHandS;     // each hand's size (1 = drawn): a hand pushed at the lens grows, the way a lens makes it
uniform float uAntOn;     // 1 = the antenna; a hat or a siren on the head takes its place
uniform vec3  uFlame;     // a rocket's flame: strength, length, flicker
uniform float uEyeT;      // what the eyes are doing: how far the dizzy spiral has turned
out vec4 fragColor;

const float M_SHELL = 1.0, M_GLASS = 2.0, M_GUN = 3.0, M_BRAND = 4.0, M_CHROME = 5.0;
const float M_CORE = 6.0, M_GEM = 7.0, M_SCREEN = 8.0, M_FLOOR = 9.0, M_BODY = 10.0, M_EAR = 11.0;
// a prop's surface is M_KIT + 8 × its slot + the part of it that was hit:
// 0 dark shell · 1 brand glaze · 2 chrome · 3 gunmetal · 4 a light · 5 glass · 6 its own material · 7 white
const float M_KIT = 20.0;
const int K_MUG = 1, K_ROCKET = 2, K_SHADES = 3, K_SIREN = 4, K_HEART = 5, K_CAP = 6, K_LENS = 7;
const int K_COIN = 8, K_TROPHY = 9, K_HAT = 10, K_MEGA = 11, K_PHONE = 12, K_BUTTON = 13, K_RUG = 14;
const int K_TOKEN = 15, K_PORTAL = 16, K_PUMP = 17, K_POOL = 18, K_HORNS = 19, K_CANDLES = 20;

const vec3  HC = vec3(0.0, 1.27, 0.0);       // head centre, robot frame
const float FLOOR_Y = -1.70;
// the brand gradient, linear light (#4BFCA6 → #22D3EE → #12B9E0)
const vec3 MINT = vec3(0.068, 0.974, 0.389);
const vec3 CYAN = vec3(0.016, 0.658, 0.859);
const vec3 DEEP = vec3(0.006, 0.490, 0.745);

mat3 gRi, gHi, gR, gH, gAi;
vec3 gRc, gThr, gGem, gPropW;
vec3 gC1, gC2;   // the two ends of the light gradient: brand cyan → mint, or alert red → orange
mat3 gKr[4], gKi[4];          // each prop's turn, and its inverse
bool gNoLens = false;         // marching THROUGH a magnifying glass: the glass itself is not there
vec3 gFlO, gFlD;              // a rocket's nozzle and the way its flame points (world)
vec3 gKLp, gKLc;              // the light a prop gives off (a siren, a heart): where, and its colour
vec3 gLensC, gLensN;          // the magnifying glass: its centre and its axis (world)
bool gHasRocket = false, gHasLens = false;

// ── distance functions ─────────────────────────────────────────────────────
float sdSphere(vec3 p, float r) { return length(p) - r; }
float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r), k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / k1;
}
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float l2 = dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1.0 / l2;
  vec3 pa = p - a;
  float y = dot(pa, ba), z = y - l2;
  vec3 xv = pa * l2 - ba * y;
  float x2 = dot(xv, xv), y2 = y * y * l2, z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
float sdCylY(vec3 p, float r, float h) {
  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdCylX(vec3 p, float r, float h) {
  vec2 d = abs(vec2(length(p.yz), p.x)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
float sdTorusY(vec3 p, float R, float r) { return length(vec2(length(p.xz) - R, p.y)) - r; }
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

// A brilliant cut with eight-fold symmetry: table, crown, pavilion. Seen from
// the front its outline is the Dexvra mark's own.
float sdGem(vec3 p) {
  float seg = 0.7853981634;
  float a = atan(p.z, p.x);
  a = mod(a + seg * 0.5, seg) - seg * 0.5;
  vec2 q = vec2(length(p.xz) * cos(a), p.y);
  float d = q.y - 0.42;
  d = max(d, dot(q - vec2(1.0, 0.10), normalize(vec2(0.32, 0.45))));
  d = max(d, dot(q - vec2(1.0, 0.10), normalize(vec2(1.10, -1.0))));
  return d;
}

// The mark's gem as a 2D polygon, in the logo's own 48-unit box.
float sdLogoGem(vec2 p) {
  vec2 v[5] = vec2[5](vec2(15.0, 12.0), vec2(33.0, 12.0), vec2(39.0, 19.0), vec2(24.0, 37.0), vec2(9.0, 19.0));
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  int j = 4;
  for (int i = 0; i < 5; i++) {
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
    j = i;
  }
  return s * sqrt(d);
}

float dot2(vec2 v) { return dot(v, v); }
float sdHeart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return sqrt(dot2(p - vec2(0.25, 0.75))) - 0.35355339;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float sdTri(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}
// An arc of a circle about the origin: `up` = +1 for the top of the circle
// (a happy eye, a frown), -1 for the bottom (a smile, a sleeping eye).
float sdArc(vec2 p, float R, float half_, float up) {
  p.y *= up;
  float ang = atan(p.x, p.y);
  if (abs(ang) < half_) return abs(length(p) - R);
  return length(vec2(abs(p.x), p.y) - R * vec2(sin(half_), cos(half_)));
}

// One eye's lit shape, as a distance (negative inside). `side` is -1 for the
// eye on the left of the frame.
float eyeShapeAt(vec2 e, float side) {
  int m = uEye;
  if (m == 2) m = side > 0.0 ? 1 : 0;
  // a blink is the lid coming down: the oval loses its height, not its width
  float lid = 1.0 - 0.9 * uBlink;
  float oval = (length(e / vec2(0.138, 0.204 * lid)) - 1.0) * 0.138;
  if (m == 0) return oval;
  if (m == 1) return sdArc(e - vec2(0.0, -0.075), 0.135, 1.05, 1.0) - 0.036;
  if (m == 3) return sdHeart(e / 0.42 + vec2(0.0, 0.54)) * 0.42;
  if (m == 4) return sdStar5(e, 0.215, 0.47);
  if (m == 5) return max(oval, e.y - 0.050 + 0.55 * e.x * side);
  if (m == 6) return max(oval, e.y - 0.040 - 0.62 * e.x * side);
  if (m == 7) return sdArc(e - vec2(0.0, 0.075), 0.135, 0.95, -1.0) - 0.030;
  if (m == 8) return (length(e / vec2(0.170, 0.200 * lid)) - 1.0) * 0.170;
  if (m == 9) return min(segD(e, vec2(-0.105, -0.125), vec2(0.105, 0.125)), segD(e, vec2(-0.105, 0.125), vec2(0.105, -0.125))) - 0.036;
  if (m == 10) {
    // "$": an S drawn as two half-turns of a circle, and the bar through it
    float d = segD(e, vec2(0.0, -0.200), vec2(0.0, 0.200)) - 0.020;
    vec2 pv = vec2(0.0);
    for (int k = 0; k <= 16; k++) {
      float u = float(k) / 16.0;
      vec2 pt = u < 0.5 ? vec2(0.0, 0.066) + 0.068 * vec2(cos(0.35 + u * 2.0 * 4.36), sin(0.35 + u * 2.0 * 4.36))
                        : vec2(0.0, -0.066) + 0.068 * vec2(cos(1.5708 - (u - 0.5) * 2.0 * 4.36), sin(1.5708 - (u - 0.5) * 2.0 * 4.36));
      if (k > 0) d = min(d, segD(e, pv, pt) - 0.028);
      pv = pt;
    }
    return d;
  }
  if (m == 11) {
    // "> <": screwed shut with effort; each eye points at the other
    vec2 c = vec2(e.x * side, e.y);
    return min(segD(c, vec2(0.085, 0.115), vec2(-0.075, 0.0)), segD(c, vec2(-0.075, 0.0), vec2(0.085, -0.115))) - 0.036;
  }
  if (m == 12) {
    // a dizzy spiral, turning with uEyeT
    float r = length(e), a = atan(e.y, e.x) + uEyeT * 6.2831853 * side;
    float pitch = 0.062;
    float k = r / pitch - a / 6.2831853;
    float d = abs(fract(k) - 0.5) * pitch - 0.016;
    return max(d, r - 0.185);
  }
  // the Dexvra gem itself: the eyes of a robot that has found one
  vec2 L = vec2(24.0 + e.x * 112.0, 25.0 - e.y * 112.0);
  return sdLogoGem(L) / 112.0 - 0.004;
}
float eyeShape(vec2 e, float side) { return eyeShapeAt(e / uEyeScale, side) * uEyeScale; }

float mouthShape(vec2 f) {
  if (uMouth == 0) return sdArc(f - vec2(0.0, -0.105), 0.15, 0.95, -1.0) - 0.028;
  if (uMouth == 1) { vec2 s = f - vec2(0.0, -0.125); return max(length(s) - 0.118, s.y) - 0.014; }
  if (uMouth == 2) return segD(f, vec2(-0.085, -0.205), vec2(0.085, -0.205)) - 0.026;
  if (uMouth == 3) return sdArc(f - vec2(0.0, -0.345), 0.15, 0.80, 1.0) - 0.028;
  if (uMouth == 4) return abs(length(f - vec2(0.0, -0.215)) - 0.050) - 0.024;
  return max(abs(f.y + 0.205 - 0.024 * sin(f.x * 36.0 + uWave)) - 0.025, abs(f.x) - 0.125);
}

float sdHand(vec3 p, vec3 W, vec3 v, vec3 n, float spread, int mode) {
  vec3 u = normalize(cross(v, n));
  vec3 nn = cross(u, v);
  vec3 d3 = p - W;
  vec3 l = vec3(dot(d3, u), dot(d3, v), dot(d3, nn));
  if (mode == 0) {
    float d = sdEllipsoid(l - vec3(0.0, 0.13, 0.0), vec3(0.172, 0.172, 0.100));
    for (int i = -1; i <= 1; i++) {
      float fi = float(i);
      vec3 a = vec3(0.108 * fi, 0.22, 0.0);
      vec3 b = a + vec3(sin(spread * fi), cos(spread * fi), 0.02) * (0.200 - 0.025 * abs(fi));
      d = smin(d, sdCapsule(l, a, b, 0.059), 0.05);
    }
    return smin(d, sdCapsule(l, vec3(0.12, 0.08, 0.01), vec3(0.262, 0.172, 0.03), 0.058), 0.05);
  }
  // a fist: the three fingers curled over the palm
  float d = sdEllipsoid(l - vec3(0.0, 0.13, 0.02), vec3(0.176, 0.162, 0.125));
  for (int i = -1; i <= 1; i++) {
    float fi = float(i);
    d = smin(d, sdCapsule(l, vec3(0.110 * fi, 0.240, 0.030), vec3(0.110 * fi, 0.150, 0.125), 0.060), 0.045);
  }
  if (mode == 1) return smin(d, sdCapsule(l, vec3(0.135, 0.085, 0.070), vec3(0.020, 0.125, 0.150), 0.056), 0.045);
  return smin(d, sdCapsule(l, vec3(0.120, 0.105, 0.030), vec3(0.350, 0.120, 0.030), 0.063), 0.05);
}

vec2 mapArm(vec3 p, vec3 S, vec3 E, vec3 W, vec3 v, vec3 n, int mode, float hs, vec2 res) {
  res = opU(res, vec2(sdSphere(p - S, 0.150), M_GUN));
  res = opU(res, vec2(sdCapsule(p, mix(S, E, 0.15), E, 0.106), M_SHELL));
  res = opU(res, vec2(sdSphere(p - E, 0.124), M_GUN));
  res = opU(res, vec2(sdRoundCone(p, E, W, 0.100, 0.128), M_SHELL));
  res = opU(res, vec2(sdSphere(p - W, 0.136), M_GUN));
  // a hand of size hs is the drawn hand, scaled about its wrist (at 1 it is exactly the drawn hand)
  vec3 ph = hs == 1.0 ? p : W + (p - W) / hs;
  res = opU(res, vec2(sdHand(ph, W + v * 0.03 * hs, v, n, uSpread, mode) * hs, M_BRAND));
  return res;
}


// ── the props, each in its own frame and at size 1 ─────────────────────────
float sdCylZ(vec3 p, float r, float h) {
  vec2 d = abs(vec2(length(p.xy), p.z)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}
// how far from its own origin any part of each prop reaches: a point further
// than that from a prop cannot be nearer to it than to what was already found
float kitReach(int id) {
  if (id == K_MUG) return 0.48;
  if (id == K_ROCKET) return 1.62;
  if (id == K_SHADES) return 1.30;
  if (id == K_SIREN) return 0.52;
  if (id == K_HEART) return 0.95;
  if (id == K_CAP) return 1.95;
  if (id == K_COIN) return 0.50;
  if (id == K_TROPHY) return 0.80;
  if (id == K_HAT) return 1.00;
  if (id == K_MEGA) return 0.62;
  if (id == K_PHONE) return 0.52;
  if (id == K_BUTTON) return 0.85;
  if (id == K_RUG) return 1.40;
  if (id == K_TOKEN) return 0.50;
  if (id == K_PORTAL) return 0.62;
  if (id == K_PUMP) return 0.80;
  if (id == K_POOL) return 2.80;
  if (id == K_HORNS) return 1.95;
  if (id == K_CANDLES) return 1.45;
  return 1.05;
}
// the cap's drooping tip: where each bend of it is, for a droop of `sway`
void capSpine(float sway, out vec3 a, out vec3 b, out vec3 c, out vec3 d) {
  a = vec3(0.0, 0.50, 0.0);
  b = vec3(0.04, 1.22, 0.0);
  c = b + rotZ(-0.55 - 0.5 * sway) * vec3(0.0, 0.36, 0.0);
  d = c + rotZ(-1.65 - 0.9 * sway) * vec3(0.0, 0.40, 0.0);
}
// a hash of a grid cell: three numbers in [0, 1)
vec3 hash3(vec2 c) {
  vec3 q = vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9)));
  return fract(sin(q) * 43758.5453);
}
// The pool's top layer of tokens: one to each cell of a grid across the
// surface, each at its own height and tilt, all lifted by the splash ring (x.x
// how far it has run, x.y how hard). A token stays inside its cell, so the
// nearest one is in this cell or the eight round it: those nine are asked,
// and in cl comes back the point in the nearest token's own frame, its face
// to +y. (Clamping the distance at the cell's edge instead drew the edges.)
float poolCoin(vec3 l, vec4 x, out vec3 cl) {
  const float C = 0.25;
  cl = vec3(1.0);
  float slab = max(abs(l.y - 0.02) - 0.34, length(l.xz) - 1.16);
  if (slab > 0.05) return slab;
  vec2 id0 = floor(l.xz / C + 0.5);
  float best = 1e5;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 id = id0 + vec2(float(i), float(j));
    vec3 h = hash3(id);
    vec2 cc = id * C + (h.xy - 0.5) * 0.045;
    float r = length(cc);
    if (r > 1.08) continue;
    float wave = x.y * sin(16.0 * r - 24.0 * x.x) * exp(-1.4 * r) * smoothstep(0.0, 0.06, x.x) * (1.0 - x.x);
    vec3 o = vec3(cc.x, -0.03 + 0.045 * h.z + wave, cc.y);
    vec3 q = rotZ(0.06 + 0.16 * h.y + 1.6 * wave) * rotY(6.2831853 * h.x) * (l - o);
    float d = sdCylY(q, 0.094, 0.013) - 0.006;
    if (d < best) { best = d; cl = q; }
  }
  return min(best, max(slab, 0.0) + 0.3);
}
// the candle chart: candle i's body, for a flip of p (0 a falling red
// staircase, 1 a climbing green one), each candle a beat behind the last and
// springing past its place before it settles
float candleE(float i, float p) {
  float s = clamp((p - 0.1 * i) / 0.6, 0.0, 1.0) - 1.0;
  return 1.0 + 2.70158 * s * s * s + 1.70158 * s * s;
}
void candleAt(float i, float p, out float yc, out float hh) {
  float e = candleE(i, p);
  yc = mix(0.68 - 0.12 * i, 0.24 + 0.2 * i, e);
  hh = mix(0.12, 0.13 + 0.03 * i, e);
}
vec2 sdKit(int id, vec3 l, vec4 x) {
  if (id == K_MUG) {
    // a mug: the cup, its handle, and coffee in it
    float outer = sdCylY(l, 0.180, 0.205) - 0.025;
    float inner = sdCylY(l - vec3(0.0, 0.07, 0.0), 0.168, 0.21);
    vec2 r = vec2(max(outer, -inner), 7.0);
    vec3 h = l - vec3(0.205, -0.005, 0.0);
    float handle = max(length(vec2(length(h.xy * vec2(1.0, 0.82)) - 0.105, h.z)) - 0.036, 0.19 - l.x);
    r = opU(r, vec2(handle, 7.0));
    r = opU(r, vec2(max(length(l.xz) - 0.168, abs(l.y - 0.135) - 0.006), 6.0));
    return r;
  }
  if (id == K_ROCKET) {
    // a rocket along +y: a body, a nose, fins, a porthole, a nozzle
    float body = sdCapsule(l, vec3(0.0, -1.02, 0.0), vec3(0.0, 0.52, 0.0), 0.355);
    float nose = sdRoundCone(l, vec3(0.0, 0.52, 0.0), vec3(0.0, 1.38, 0.0), 0.355, 0.045);
    vec2 r = vec2(smin(body, nose, 0.05), l.y > 0.58 ? 1.0 : 0.0);
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, 0.55, 0.0), 0.362, 0.034), 2.0));
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.62, 0.0), 0.362, 0.040), 1.0));
    // three fins, by polar repetition about the axis
    float seg = 2.0943951;
    float a = atan(l.z, l.x) - 0.5236;
    a = mod(a + seg * 0.5, seg) - seg * 0.5;
    vec3 f = vec3(length(l.xz) * cos(a), l.y, length(l.xz) * sin(a));
    float fin = sdRoundBox(f - vec3(0.48, -0.86, 0.0), vec3(0.20, 0.30, 0.022), 0.02);
    fin = max(fin, dot(f - vec3(0.36, -0.40, 0.0), normalize(vec3(0.9, 1.0, 0.0))));
    r = opU(r, vec2(fin, 1.0));
    // the porthole, facing the lens
    vec3 w = l - vec3(0.0, 0.12, 0.315);
    r = opU(r, vec2(length(vec2(length(w.xy) - 0.140, w.z)) - 0.034, 2.0));
    r = opU(r, vec2(max(length(l - vec3(0.0, 0.12, 0.17)) - 0.20, length(w.xy) - 0.125), 5.0));
    // the nozzle, and the light in it
    r = opU(r, vec2(sdRoundCone(l, vec3(0.0, -1.06, 0.0), vec3(0.0, -1.30, 0.0), 0.20, 0.27), 3.0));
    r = opU(r, vec2(sdEllipsoid(l - vec3(0.0, -1.30, 0.0), vec3(0.235, 0.035, 0.235)), 4.0));
    return r;
  }
  if (id == K_SHADES) {
    // sunglasses across the visor: two big black lenses under a heavy brow bar,
    // a bridge, and the arms back to the ears
    vec3 a = vec3(abs(l.x) - 0.335, l.y, l.z);
    float lens = sdRoundBox(a, vec3(0.285, 0.180, 0.030), 0.090);
    // the outer corner at the foot is cut away: the shape of a pair of shades, not a box
    lens = smax(lens, dot(a.xy - vec2(0.20, -0.18), normalize(vec2(0.62, -1.0))), 0.05);
    vec2 r = vec2(lens, 5.0);
    float brow = sdRoundBox(l - vec3(0.0, 0.165, 0.008), vec3(0.64, 0.040, 0.040), 0.035);
    r = opU(r, vec2(brow, 0.0));
    r = opU(r, vec2(sdCapsule(l, vec3(-0.09, 0.09, 0.012), vec3(0.09, 0.09, 0.012), 0.034), 0.0));
    r = opU(r, vec2(sdCapsule(a, vec3(0.27, 0.15, -0.01), vec3(0.74, 0.11, -0.60), 0.032), 0.0));
    return r;
  }
  if (id == K_SIREN) {
    // a police light where the antenna was: a base, the red dome, a cap
    vec2 r = vec2(sdCylY(l - vec3(0.0, 0.05, 0.0), 0.22, 0.055) - 0.02, 3.0);
    float dome = max(sdEllipsoid(l - vec3(0.0, 0.12, 0.0), vec3(0.20, 0.27, 0.20)), 0.10 - l.y);
    r = opU(r, vec2(dome, 4.0));
    r = opU(r, vec2(length(l - vec3(0.0, 0.40, 0.0)) - 0.045, 2.0));
    return r;
  }
  if (id == K_HEART) {
    // a heart to hold: two lobes and a point, flatter front to back
    vec3 h = vec3(abs(l.x), l.y, l.z * 1.5);
    float lobes = length(h - vec3(0.25, 0.16, 0.0)) - 0.35;
    float point = sdRoundCone(h, vec3(0.20, 0.10, 0.0), vec3(0.0, -0.58, 0.0), 0.33, 0.05);
    return vec2(smin(lobes, point, 0.12) / 1.5, 6.0);
  }
  if (id == K_CAP) {
    // a night cap: a fur band round the head, a drooping cone, a pompom
    vec3 sa, sb, sc, sd;
    capSpine(x.x, sa, sb, sc, sd);
    vec3 e = vec3(l.x, l.y, l.z * 1.2);
    float band = (length(vec2(length(e.xz) - 1.0, e.y - 0.46)) - 0.12) / 1.2;
    vec2 r = vec2(band, 7.0);
    float cone = sdRoundCone(e, sa, sb, 0.94, 0.40);
    cone = smin(cone, sdRoundCone(e, sb, sc, 0.40, 0.20), 0.06);
    cone = smin(cone, sdRoundCone(e, sc, sd, 0.20, 0.07), 0.05);
    r = opU(r, vec2(cone / 1.2, 6.0));
    r = opU(r, vec2(length(e - sd - normalize(sd - sc) * 0.05) / 1.2 - 0.15, 7.0));
    return r;
  }
  if (id == K_COIN) {
    // the Dexvra coin, its face to +z: a disc with a raised rim (the gem is struck in the shading)
    vec2 r = vec2(sdCylZ(l, 0.40, 0.035) - 0.012, 6.0);
    r = opU(r, vec2(length(vec2(length(l.xy) - 0.37, abs(l.z) - 0.04)) - 0.022, 6.0));
    return r;
  }
  if (id == K_TROPHY) {
    // a trophy: a cup with two handles on a stem, on a two-step base
    vec3 c = l - vec3(0.0, 0.30, 0.0);
    float bowl = max(sdEllipsoid(c, vec3(0.32, 0.30, 0.32)), c.y - 0.13);
    bowl = max(bowl, -max(sdEllipsoid(c, vec3(0.28, 0.27, 0.28)), -(c.y - 0.05)));
    vec2 r = vec2(bowl, 6.0);
    vec3 hd = vec3(abs(l.x) - 0.33, l.y - 0.33, l.z);
    r = opU(r, vec2(max(length(vec2(length(hd.xy) - 0.11, hd.z)) - 0.028, -hd.x + 0.0), 6.0));
    r = opU(r, vec2(sdRoundCone(l, vec3(0.0, 0.04, 0.0), vec3(0.0, -0.24, 0.0), 0.05, 0.08), 6.0));
    r = opU(r, vec2(sdRoundBox(l - vec3(0.0, -0.31, 0.0), vec3(0.20, 0.06, 0.20), 0.03), 0.0));
    r = opU(r, vec2(sdRoundBox(l - vec3(0.0, -0.42, 0.0), vec3(0.27, 0.06, 0.27), 0.03), 0.0));
    r = opU(r, vec2(sdRoundBox(l - vec3(0.0, -0.365, 0.0), vec3(0.235, 0.012, 0.235), 0.01), 1.0));
    return r;
  }
  if (id == K_HAT) {
    // a top hat: the brim, the crown, a band in the brand's colours
    vec2 r = vec2(sdCylY(l * vec3(1.0, 1.0, 1.15), 0.80, 0.026) / 1.15 - 0.018, 0.0);
    r = opU(r, vec2(sdCylY(l - vec3(0.0, 0.43, 0.0), 0.50, 0.40) - 0.03, 0.0));
    r = opU(r, vec2(sdCylY(l - vec3(0.0, 0.12, 0.0), 0.512, 0.075) - 0.03, 1.0));
    return r;
  }
  if (id == K_MEGA) {
    // a megaphone along +z, the bell to the front: a hollow cone, a rim, a grip
    float outer = sdRoundCone(l, vec3(0.0, 0.0, -0.34), vec3(0.0, 0.0, 0.26), 0.085, 0.30);
    float inner = sdRoundCone(l, vec3(0.0, 0.0, -0.30), vec3(0.0, 0.0, 0.32), 0.05, 0.27);
    vec2 r = vec2(max(outer, -inner), dot(l, vec3(0.0, 0.0, 1.0)) > 0.2 ? 1.0 : 7.0);
    r = opU(r, vec2(length(vec2(length(l.xy) - 0.29, l.z - 0.27)) - 0.026, 2.0));
    r = opU(r, vec2(sdCapsule(l, vec3(0.0, -0.08, -0.14), vec3(0.0, -0.36, -0.10), 0.045), 0.0));
    return r;
  }
  if (id == K_PHONE) {
    // a phone, its screen to +z
    vec2 r = vec2(sdRoundBox(l, vec3(0.20, 0.38, 0.025), 0.05), 0.0);
    r = opU(r, vec2(max(sdRoundRect(l.xy, vec2(0.172, 0.35), 0.04), abs(l.z - 0.03) - 0.006), 4.0));
    return r;
  }
  if (id == K_BUTTON) {
    // a big BUY button on a pedestal: the button sinks by x.x when it is hit
    vec2 r = vec2(sdRoundBox(l - vec3(0.0, -0.34, 0.0), vec3(0.40, 0.26, 0.40), 0.06), 0.0);
    r = opU(r, vec2(sdRoundBox(l - vec3(0.0, -0.40, 0.0), vec3(0.405, 0.02, 0.405), 0.02), 1.0));
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.075, 0.0), 0.32, 0.032), 2.0));
    r = opU(r, vec2(sdCylY(l - vec3(0.0, -0.02 - 0.06 * x.x, 0.0), 0.27, 0.06) - 0.04, 4.0));
    return r;
  }
  if (id == K_RUG) {
    // a rug, flat on the floor
    return vec2(sdRoundBox(l, vec3(1.15, 0.022, 0.62), 0.02), 6.0);
  }
  if (id == K_TOKEN) {
    // the Dexvra token, its face to +z: a thick dark disc and a lit rim in the
    // brand's colours (the mark itself is drawn on the faces in the shading)
    vec2 r = vec2(sdCylZ(l, 0.39, 0.05) - 0.014, 6.0);
    r = opU(r, vec2(length(vec2(length(l.xy) - 0.385, l.z)) - 0.028, 1.0));
    return r;
  }
  if (id == K_PUMP) {
    // a floor pump with a big gauge on its barrel: the handle at x.x (0 pushed
    // all the way down, 1 drawn up); the dial, the needle (x.y) and the flare
    // when it pegs (x.z) are drawn in the shading
    float hy = 0.30 + 0.34 * x.x;
    vec2 r = vec2(sdRoundBox(l - vec3(0.0, -0.645, 0.03), vec3(0.30, 0.035, 0.14), 0.03), 0.0);
    r = opU(r, vec2(sdCylY(l - vec3(0.0, -0.20, 0.0), 0.10, 0.42) - 0.01, 1.0));
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, 0.225, 0.0), 0.105, 0.024), 2.0));
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.585, 0.0), 0.108, 0.024), 2.0));
    r = opU(r, vec2(sdCapsule(l, vec3(0.0, 0.2, 0.0), vec3(0.0, hy, 0.0), 0.028), 2.0));
    r = opU(r, vec2(sdCapsule(l, vec3(-0.21, hy, 0.0), vec3(0.21, hy, 0.0), 0.052), 3.0));
    r = opU(r, vec2(length(vec3(abs(l.x) - 0.25, l.y - hy, l.z)) - 0.058, 1.0));
    vec3 g = l - vec3(0.0, -0.16, 0.13);
    r = opU(r, vec2(sdCylZ(g, 0.215, 0.03) - 0.01, 4.0));
    r = opU(r, vec2(length(vec2(length(g.xy) - 0.228, g.z - 0.02)) - 0.03, 2.0));
    return r;
  }
  if (id == K_POOL) {
    // a pool of Dexvra tokens, its surface at y = 0: a chrome rim, a dark wall
    // that runs down out of the frame with a lit band round it, a deep pile,
    // and on top the layer of tokens the splash throws about
    const float R = 1.25;
    vec2 r = vec2(sdTorusY(l - vec3(0.0, 0.03, 0.0), R, 0.075), 2.0);
    r = opU(r, vec2(max(abs(length(l.xz) - R) - 0.05, max(l.y, -l.y - 2.4)), 0.0));
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.17, 0.0), R + 0.05, 0.018), 4.0));
    r = opU(r, vec2(sdCylY(l - vec3(0.0, -1.22, 0.0), R - 0.04, 1.18), 6.0));
    vec3 cl;
    r = opU(r, vec2(poolCoin(l, x, cl), 6.0));
    return r;
  }
  if (id == K_HORNS) {
    // bull horns on the helmet's upper corners, mirrored: a chrome collar at
    // the root, then the brand's glaze (the hands' and the ears' colour)
    // sweeping out, up and forward, lit at the tip
    vec3 h = vec3(abs(l.x), l.y, l.z);
    const vec3 A = vec3(0.64, 0.56, -0.06), B = vec3(1.30, 0.78, 0.06), Cc = vec3(1.52, 1.30, 0.34);
    float horn = smin(sdRoundCone(h, A, B, 0.21, 0.135), sdRoundCone(h, B, Cc, 0.135, 0.045), 0.06);
    vec2 r = vec2(horn, dot(h - B, normalize(Cc - B)) > 0.42 ? 4.0 : 1.0);
    vec3 ax = normalize(B - A);
    r = opU(r, vec2(sdCapsule(h, A + ax * 0.08, A + ax * 0.17, 0.215), 2.0));
    return r;
  }
  if (id == K_CANDLES) {
    // a candlestick chart: five candles along x on a plate; x.x flips it from
    // a falling staircase to a climbing one (their colours are in the shading)
    vec2 r = vec2(sdRoundBox(l - vec3(0.0, -0.045, 0.0), vec3(0.78, 0.03, 0.17), 0.02), 0.0);
    r = opU(r, vec2(sdRoundBox(l - vec3(0.0, -0.045, 0.172), vec3(0.78, 0.01, 0.008), 0.006), 1.0));
    for (int k = 0; k < 5; k++) {
      float j = float(k), yc, hh;
      candleAt(j, x.x, yc, hh);
      vec3 c = l - vec3(-0.6 + 0.3 * j, yc, 0.0);
      r = opU(r, vec2(sdRoundBox(c, vec3(0.085, hh, 0.085), 0.03), 4.0));
      r = opU(r, vec2(sdCapsule(c, vec3(0.0, -hh - 0.09, 0.0), vec3(0.0, hh + 0.09, 0.0), 0.016), 4.0));
    }
    return r;
  }
  if (id == K_PORTAL) {
    // a portal lying flat: a chrome ring, a lit lip inside it, the light itself,
    // and eight small marks round it
    vec2 r = vec2(sdTorusY(l, 0.5, 0.042), 2.0);
    r = opU(r, vec2(sdTorusY(l - vec3(0.0, 0.012, 0.0), 0.455, 0.016), 4.0));
    r = opU(r, vec2(sdCylY(l, 0.45, 0.006), 4.0));
    float a = atan(l.z, l.x);
    float sec = floor(a / 0.7853981634 + 0.5) * 0.7853981634;
    vec3 tk = vec3(cos(sec) * l.x + sin(sec) * l.z - 0.565, l.y, -sin(sec) * l.x + cos(sec) * l.z);
    r = opU(r, vec2(sdRoundBox(tk, vec3(0.028, 0.012, 0.04), 0.008), 1.0));
    return r;
  }
  // a magnifying glass, the lens facing +z: the ring, the glass, the handle
  vec2 r = vec2(length(vec2(length(l.xy) - 0.36, l.z)) - 0.044, 6.0);
  if (!gNoLens) r = opU(r, vec2(max(length(l.xy) - 0.335, abs(l.z) - 0.010 - 0.012 * (1.0 - dot(l.xy, l.xy) / 0.112)), 5.0));
  r = opU(r, vec2(sdCapsule(l, vec3(0.0, -0.40, 0.0), vec3(0.0, -0.98, 0.0), 0.058), 0.0));
  r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.43, 0.0), 0.058, 0.026), 2.0));
  r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.62, 0.0), 0.062, 0.022), 1.0));
  r = opU(r, vec2(sdTorusY(l - vec3(0.0, -0.80, 0.0), 0.062, 0.022), 1.0));
  return r;
}
// a point of a prop, from its own frame to the robot's
vec3 kitToRobot(int i, vec3 lp) {
  vec3 f = uKitP[i].xyz + gKr[i] * lp * uKitP[i].w;
  return uKitF[i] == 1 ? HC + gH * f : f;
}
vec3 kitDirToRobot(int i, vec3 ld) {
  vec3 f = gKr[i] * ld;
  return uKitF[i] == 1 ? gH * f : f;
}
vec3 robotToWorld(vec3 pr) { return gRc + gR * (pr * uSquash); }

vec2 mapRobot(vec3 pw) {
  vec3 p = gRi * (pw - gRc) / uSquash;
  vec2 res = vec2(1e5, 0.0);

  // head: a squircle helmet with the visor recessed into it
  vec3 q = gHi * (p - HC);
  float head = sdRoundBox(q, vec3(1.05, 0.80, 0.86), 0.60);
  float v2 = sdRoundRect(q.xy - vec2(0.0, -0.02), vec2(0.80, 0.48), 0.40);
  float prism = max(v2, -q.z);
  float shell = smax(head, min(-prism, head + 0.05), 0.03);
  res = opU(res, vec2(shell, prism < 0.0 ? M_GLASS : M_SHELL));
  float bez = max(max(abs(v2 - 0.018) - 0.024, head - 0.014), -q.z);
  res = opU(res, vec2(bez - 0.006, M_CHROME));

  vec3 e = vec3(abs(q.x) - 1.075, q.y + 0.04, q.z);
  res = opU(res, vec2(sdCylX(e, 0.29, 0.085) - 0.055, M_EAR));

  res = opU(res, vec2(sdEllipsoid(q - vec3(0.0, 0.795, 0.0), vec3(0.18, 0.07, 0.18)), M_GUN));
  // the antenna bends about its foot. Straight, it is `q` itself and not a
  // rotation by zero: (q - foot) + foot is not q in floating point, and a
  // still must not move by a rounding.
  vec3 qa = q;
  if (uAnt != vec2(0.0)) qa = vec3(0.0, 0.80, 0.0) + gAi * (q - vec3(0.0, 0.80, 0.0));
  if (uAntOn > 0.5) {
    res = opU(res, vec2(sdCapsule(qa, vec3(0.0, 0.80, 0.0), vec3(0.0, 1.05, 0.0), 0.032), M_CHROME));
    res = opU(res, vec2(sdGem(rotY(uSpin) * (qa - vec3(0.0, 1.27, 0.0)) / 0.235) * 0.235, M_GEM));
  }

  // neck and collar
  res = opU(res, vec2(sdCylY(p - vec3(0.0, 0.40, 0.0), 0.235, 0.15), M_GUN));
  res = opU(res, vec2(sdTorusY(p - vec3(0.0, 0.275, 0.0), 0.325, 0.046), M_CHROME));

  // body: an egg, with the chest screen recessed
  vec3 b = p; b.z *= 1.06;
  float body = sdRoundCone(b, vec3(0.0, -0.30, 0.0), vec3(0.0, -0.98, 0.0), 0.66, 0.27);
  float c2 = sdRoundRect(p.xy - vec2(0.0, -0.32), vec2(0.275), 0.095);
  float cpr = max(c2, -p.z);
  float bsh = smax(body, min(-cpr, body + 0.035), 0.02);
  res = opU(res, vec2(bsh, cpr < 0.0 ? M_SCREEN : M_BODY));

  // thruster
  res = opU(res, vec2(sdTorusY(p - vec3(0.0, -1.165, 0.0), 0.215, 0.052), M_GUN));
  res = opU(res, vec2(sdEllipsoid(p - vec3(0.0, -1.21, 0.0), vec3(0.185, 0.06, 0.185)), M_CORE));

  res = mapArm(p, uPose[0], uPose[1], uPose[2], normalize(uPose[3]), normalize(uPalm[0]), uHand[0], uHandS.x, res);
  res = mapArm(p, uPose[4], uPose[5], uPose[6], normalize(uPose[7]), normalize(uPalm[1]), uHand[1], uHandS.y, res);
  for (int i = 0; i < 4; i++) {
    int id = uKit[i];
    if (id == 0) continue;
    vec3 base = uKitF[i] == 1 ? q : uKitF[i] == 2 ? pw : p;
    vec3 l = gKi[i] * (base - uKitP[i].xyz) / uKitP[i].w;
    // a prop in the world is measured in world units, and the robot's squash
    // scale applied below must not shrink it: it is divided out here
    float wk = uKitF[i] == 2 ? 1.0 / min(uSquash.x, min(uSquash.y, uSquash.z)) : 1.0;
    if ((length(l) - kitReach(id)) * uKitP[i].w * wk > res.x) continue;
    vec2 k = sdKit(id, l, uKitX[i]);
    k.x *= uKitP[i].w * wk;
    if (k.x < res.x) res = vec2(k.x, M_KIT + 8.0 * float(i) + k.y);
  }
  if (uProp.w > 0.0) res = opU(res, vec2(sdGem(rotY(-uSpin) * (p - uProp.xyz) / uProp.w) * uProp.w, M_GEM));
  // a squashed space shortens distances by at most its smallest scale
  res.x *= min(uSquash.x, min(uSquash.y, uSquash.z));
  return res;
}

bool hasFloor() { return uMode < 2; }

vec2 map(vec3 p) {
  vec2 r = mapRobot(p);
  if (hasFloor()) r = opU(r, vec2(p.y - FLOOR_Y, M_FLOOR));
  return r;
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0012;
  return normalize(e.xyy * mapRobot(p + e.xyy).x + e.yyx * mapRobot(p + e.yyx).x +
                   e.yxy * mapRobot(p + e.yxy).x + e.xxx * mapRobot(p + e.xxx).x);
}

float softShadow(vec3 ro, vec3 rd, float tmin, float tmax, float k) {
  float res = 1.0, t = tmin;
  for (int i = 0; i < 44; i++) {
    float h = mapRobot(ro + rd * t).x;
    res = min(res, k * h / t);
    t += clamp(h, 0.02, 0.30);
    if (res < 0.004 || t > tmax) break;
  }
  return clamp(res, 0.0, 1.0);
}

float calcAO(vec3 pos, vec3 n) {
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.02 + 0.11 * float(i);
    occ += (h - map(pos + n * h).x) * sca;
    sca *= 0.75;
  }
  return clamp(1.0 - 1.5 * occ, 0.0, 1.0);
}

// ── the studio ─────────────────────────────────────────────────────────────
float softbox(vec3 d, vec3 c, vec2 hs, float blur) {
  vec3 n = normalize(-c);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), n));
  vec3 v = cross(n, u);
  float den = dot(d, n);
  if (den > -1e-4) return 0.0;
  float t = dot(c, n) / den;
  vec3 h = d * t - c;
  float e = 0.12 + blur;
  return smoothstep(hs.x + e, hs.x - e, abs(dot(h, u))) * smoothstep(hs.y + e, hs.y - e, abs(dot(h, v)));
}

vec3 envMap(vec3 d, float rough) {
  float b = rough * 3.0;
  vec3 c = mix(vec3(0.006, 0.010, 0.020), vec3(0.030, 0.050, 0.090), smoothstep(-0.3, 1.0, d.y));
  c += vec3(1.00, 0.98, 0.95) * 5.0 * softbox(d, vec3(-2.6, 6.0, 3.6), vec2(2.4, 1.5), b);   // key softbox
  c += vec3(0.95, 0.98, 1.00) * 3.2 * softbox(d, vec3(-6.5, 1.2, 1.5), vec2(0.55, 3.2), b);  // left strip
  c += CYAN * 6.0 * softbox(d, vec3(6.0, 1.6, -2.2), vec2(0.8, 3.4), b);                     // cyan rim strip
  c += MINT * 2.6 * softbox(d, vec3(-5.0, 2.0, -4.0), vec2(0.8, 3.0), b);                    // mint rim strip
  c += vec3(0.55, 0.70, 1.00) * 0.55 * softbox(d, vec3(2.4, 0.4, 8.0), vec2(2.6, 1.8), b);   // front fill
  return c;
}

const vec3 LK = vec3(-0.5145, 0.7017, 0.4926);   // key
const vec3 LF = vec3(0.7372, 0.2633, 0.6221);    // fill
const vec3 LR1 = vec3(0.6922, 0.3230, -0.6454);  // cyan rim
const vec3 LR2 = vec3(-0.7845, 0.1961, -0.5883); // mint rim

vec3 shadeRobot(vec3 pos, vec3 rd, float m, out vec3 emis) {
  emis = vec3(0.0);
  vec3 n = calcNormal(pos);
  vec3 p = gRi * (pos - gRc) / uSquash;
  vec3 q = gHi * (p - HC);
  vec3 V = -rd;
  float ndv = max(dot(n, V), 0.0);
  vec3 R = reflect(rd, n);
  float ao = calcAO(pos, n);
  float sh = softShadow(pos + n * 0.006, LK, 0.02, 7.0, 12.0);

  bool dark = uFinish == 1;
  vec3 shellCol = dark ? vec3(0.020, 0.026, 0.040) : vec3(0.87, 0.88, 0.91);
  vec3 albedo = shellCol;
  vec3 F0 = vec3(0.05);
  float rough = 0.10;
  bool metal = false;
  float specAmt = 1.0;

  if (m >= M_KIT) {
    int slot = int((m - M_KIT) / 8.0 + 0.001);
    int part = int(m - M_KIT - 8.0 * float(slot) + 0.5);
    int id = uKit[slot];
    vec3 l = gKi[slot] * ((uKitF[slot] == 1 ? q : uKitF[slot] == 2 ? pos : p) - uKitP[slot].xyz) / uKitP[slot].w;
    vec4 kx = uKitX[slot];
    if (part == 1) {
      vec3 bc = mix(CYAN, MINT, smoothstep(-0.55, 0.75, n.y + n.x * -0.25));
      albedo = bc * 0.62; F0 = bc * 0.30 + 0.06; rough = 0.08;
    } else if (part == 2) {
      albedo = vec3(0.0); F0 = vec3(0.92, 0.94, 0.97); rough = 0.04; metal = true;
    }
    if (id == K_HORNS && part == 1) {
      // a band of light running up the horns, where x.x says
      float g = abs(l.x) * 0.55 + l.y - kx.x;
      emis += vec3(0.9, 1.0, 1.0) * 0.8 * exp(-g * g * 60.0);
    } else if (part == 3) {
      albedo = vec3(0.05, 0.055, 0.07); F0 = vec3(0.36, 0.39, 0.44); rough = 0.30; metal = true;
    } else if (part == 4) {
      albedo = vec3(0.02);
      if (id == K_SIREN) {
        // the red dome, and the lamp turning inside it
        float a = atan(l.z, l.x) - kx.x;
        float hot = pow(0.5 + 0.5 * cos(a), 6.0);
        vec3 red = vec3(1.0, 0.05, 0.06);
        albedo = vec3(0.30, 0.01, 0.02); F0 = vec3(0.08); rough = 0.03;
        emis += red * (0.55 + 4.2 * hot) + vec3(1.0, 0.55, 0.45) * 1.6 * pow(hot, 10.0);
      } else if (id == K_PORTAL) {
        // the light: a swirl turning with x.x, as bright as x.y, hottest at the middle
        float rr = length(l.xz) / 0.45, aa = atan(l.z, l.x);
        float sw = 0.5 + 0.5 * sin(5.0 * aa + 14.0 * rr - kx.x * 6.2831853);
        float core = pow(clamp(1.0 - rr, 0.0, 1.0), 1.4);
        albedo = vec3(0.002); F0 = vec3(0.06); rough = 0.3;
        emis += mix(CYAN, MINT, sw) * kx.y * (0.35 + 1.4 * core + 0.6 * sw * (1.0 - rr)) + vec3(0.8, 1.0, 1.0) * kx.y * 0.9 * pow(core, 3.0);
      } else if (id == K_BUTTON) {
        // the button: green, lit from inside, brighter the harder it is hit
        albedo = vec3(0.02, 0.25, 0.10); F0 = vec3(0.10); rough = 0.04;
        emis += vec3(0.15, 1.0, 0.45) * (0.7 + 2.2 * kx.x + 0.5 * kx.y) * (0.6 + 0.4 * max(dot(n, LK), 0.0));
      } else if (id == K_PUMP) {
        // the gauge: a dark dial, ticks, a track lit up to the needle (hot pink
        // in its last fifth, the MAX zone), the needle, and a flare when it pegs
        vec3 g = l - vec3(0.0, -0.16, 0.13);
        albedo = vec3(0.004, 0.006, 0.012); F0 = vec3(0.10); rough = 0.03;
        if (g.z > 0.02) {
          vec2 d = g.xy;
          float rr = length(d);
          const float TH0 = 3.9269908, SPAN = 4.712389;   // the scale runs clockwise from lower left, three quarters of a turn
          float v = mod(TH0 - atan(d.y, d.x), 6.2831853) / SPAN;
          float on = step(v, 1.0), nv = kx.y;
          vec3 HOT = vec3(1.0, 0.16, 0.42);
          float tk = abs(fract(v * 10.0 + 0.5) - 0.5) * 0.1 * SPAN * rr;
          float big = step(abs(fract(v * 2.0 + 0.5) - 0.5), 0.02);
          float tick = on * smoothstep(0.007, 0.003, tk) * step(0.148 - 0.022 * big, rr) * step(rr, 0.188);
          float band = on * step(0.158, rr) * step(rr, 0.2);
          float lit = band * step(v, nv);
          vec3 col = (vec3(0.22, 0.30, 0.40) + vec3(0.7, 0.8, 0.8) * step(v, nv)) * tick;
          col += mix(mix(MINT, CYAN, v / 0.8), HOT, step(0.8, v)) * 1.7 * lit;
          col += HOT * 0.22 * band * step(0.8, v) * (1.0 - lit);
          float na = TH0 - SPAN * nv;
          vec2 nd = vec2(cos(na), sin(na));
          col += vec3(1.0) * 2.2 * smoothstep(0.012, 0.004, segD(d, -nd * 0.035, nd * 0.17));
          col += vec3(0.85) * smoothstep(0.03, 0.022, rr);
          col += mix(MINT, CYAN, 0.5) * kx.z * 0.7 * (1.0 - smoothstep(0.0, 0.21, rr));
          emis += col;
        }
      } else if (id == K_CANDLES) {
        // the candles: lit glass, red while they fall, green once they climb
        float j = clamp(floor((l.x + 0.75) / 0.3), 0.0, 4.0);
        float e = candleE(j, kx.x);
        vec3 col = mix(vec3(1.0, 0.10, 0.18), vec3(0.16, 1.0, 0.48), smoothstep(0.35, 0.65, e));
        albedo = col * 0.08; F0 = vec3(0.10); rough = 0.03;
        emis += col * (0.32 + 0.45 * kx.y) * (0.45 + 0.55 * ndv) + col * 0.5 * pow(1.0 - ndv, 3.0);
      } else if (id == K_PHONE) {
        // the phone's screen: a laughing face on the brand's blue
        vec2 sv = l.xy / vec2(0.172, 0.35);
        vec3 bgc = mix(vec3(0.02, 0.10, 0.22), vec3(0.02, 0.30, 0.45), sv.y * 0.5 + 0.5);
        vec2 fc = (l.xy - vec2(0.0, 0.03 + 0.012 * kx.x)) / 0.14;
        float face = length(fc) - 1.0;
        vec3 col = bgc;
        if (face < 0.0) {
          col = mix(vec3(1.0, 0.78, 0.15), vec3(1.0, 0.92, 0.45), -fc.y * 0.4 + 0.5);
          float ex = min(sdArc(fc - vec2(-0.38, 0.28), 0.22, 1.05, 1.0), sdArc(fc - vec2(0.38, 0.28), 0.22, 1.05, 1.0)) - 0.07;
          float mo = max(length(fc - vec2(0.0, -0.18)) - 0.5, fc.y + 0.18);
          col = mix(col, vec3(0.25, 0.08, 0.02), smoothstep(0.03, -0.03, min(ex, mo)));
          vec2 tr = vec2(abs(fc.x) - 0.78, fc.y - 0.05 + 0.3 * kx.x);
          col = mix(col, vec3(0.35, 0.8, 1.0), smoothstep(0.04, -0.04, length(tr / vec2(0.14, 0.22)) - 1.0));
        }
        albedo = vec3(0.003); F0 = vec3(0.10); rough = 0.02;
        emis += col * 1.6;
      } else {
        emis += mix(gC1, vec3(1.0), 0.5) * 3.4 * (0.85 + 0.15 * uFlame.z);
      }
    } else if (part == 5) {
      // glass: the shades are black and mirror-bright; a glint runs across them
      albedo = vec3(0.004, 0.006, 0.012); F0 = vec3(0.12); rough = 0.015;
      if (id == K_SHADES) {
        float g = l.x * 0.9 + l.y * 1.6 - kx.x;
        emis += vec3(1.0) * 0.9 * exp(-g * g * 140.0) * step(-0.18, l.y);
        emis += mix(CYAN, MINT, smoothstep(-0.15, 0.15, l.y)) * 0.06;
      }
    } else if (part == 6) {
      if (id == K_MUG) {
        albedo = vec3(0.10, 0.045, 0.018); F0 = vec3(0.04); rough = 0.06;   // coffee
      } else if (id == K_HEART) {
        // candy: deep red under a bright pink skin, lit from inside a little
        float ndl = max(dot(n, LK), 0.0);
        albedo = mix(vec3(0.85, 0.03, 0.16), vec3(1.0, 0.25, 0.48), ndl); F0 = vec3(0.06); rough = 0.05;
        emis += vec3(1.0, 0.10, 0.30) * (0.22 + 0.25 * kx.x) * (0.5 + 0.5 * pow(1.0 - ndv, 2.0));
      } else if (id == K_COIN || id == K_TROPHY) {
        // gold, polished; the coin's face carries the Dexvra gem, struck
        albedo = vec3(0.0); F0 = vec3(1.0, 0.80, 0.36); rough = 0.14; metal = true;
        emis += vec3(1.0, 0.72, 0.25) * 0.12 * (0.4 + max(dot(n, LK), 0.0));
        vec2 L = vec2(24.0 + 52.0 * l.x, 25.0 - 52.0 * (l.y + (id == K_TROPHY ? -0.33 : 0.0)));
        bool face = id == K_COIN ? abs(l.z) > 0.03 && length(l.xy) < 0.34 : l.z > 0.18 && abs(l.y - 0.33) < 0.2;
        if (face) {
          float dg = sdLogoGem(L);
          float inside = smoothstep(0.7, -0.7, dg);
          float edge = smoothstep(1.2, 0.2, abs(dg));
          F0 = mix(F0, vec3(1.0, 0.88, 0.55), inside); rough = mix(rough, 0.05, inside);
          emis += mix(MINT, CYAN, 0.5) * 0.45 * inside * (id == K_TROPHY ? 1.0 : 0.6) + vec3(1.0, 0.85, 0.5) * 0.25 * edge;
        }
      } else if (id == K_TOKEN) {
        // the token: deep dark glass, and the Dexvra mark lit on both faces (read
        // the right way round from either side), the way the chest screen draws it
        albedo = vec3(0.006, 0.008, 0.016); F0 = vec3(0.09); rough = 0.04;
        if (abs(l.z) > 0.03 && length(l.xy) < 0.36) {
          vec2 L = vec2(24.0 + 58.0 * l.x * sign(l.z), 24.5 - 58.0 * l.y);
          float dg = sdLogoGem(L);
          float inside = smoothstep(0.5, -0.5, dg);
          float tt = clamp(dot(L - vec2(9.0, 12.0), vec2(30.0, 25.0)) / 1525.0, 0.0, 1.0);
          vec3 gcol = tt < 0.55 ? mix(MINT, CYAN, tt / 0.55) : mix(CYAN, DEEP, (tt - 0.55) / 0.45);
          float ln = min(min(segD(L, vec2(9.0, 19.0), vec2(39.0, 19.0)), segD(L, vec2(15.0, 12.0), vec2(20.0, 19.0))),
                     min(segD(L, vec2(33.0, 12.0), vec2(28.0, 19.0)),
                     min(segD(L, vec2(20.0, 19.0), vec2(24.0, 37.0)), segD(L, vec2(28.0, 19.0), vec2(24.0, 37.0)))));
          gcol *= mix(0.32, 1.0, smoothstep(0.35, 0.95, ln));
          float hl = step(12.5, L.y) * step(L.y, 18.5) * step(L.x, 22.0 - (L.y - 12.5) * 0.5) * step(15.6 - (L.y - 12.5) * 0.85, L.x);
          gcol += vec3(0.35) * hl;
          emis += gcol * 1.7 * inside + CYAN * 0.14 * exp(-max(dg, 0.0) * 0.3) * (1.0 - inside);
          // a shine crossing the face, where x.x says
          float sh = l.x * sign(l.z) + 0.6 * l.y - kx.x;
          emis += vec3(0.9, 1.0, 1.0) * 0.55 * exp(-sh * sh * 70.0);
          // a thin lit ring just inside the rim
          emis += mix(MINT, CYAN, 0.5) * 0.9 * smoothstep(0.012, 0.0, abs(length(l.xy) - 0.33));
        }
      } else if (id == K_POOL) {
        // the pool's tokens, the way the token in NEW LISTING is drawn: dark
        // glass, a lit ring at the rim, and the mark lit on the face
        vec3 cl;
        float dc = poolCoin(l, kx, cl);
        albedo = vec3(0.006, 0.008, 0.016); F0 = vec3(0.09); rough = 0.05;
        if (dc < 0.012) {
          float rr = length(cl.xz);
          emis += mix(MINT, CYAN, 0.5) * 1.2 * smoothstep(0.011, 0.0, abs(rr - 0.084));
          if (abs(cl.y) > 0.006 && rr < 0.076) {
            vec2 L = vec2(24.0 + 250.0 * cl.x, 24.5 - 250.0 * cl.z * sign(cl.y));
            float dg = sdLogoGem(L);
            float inside = smoothstep(0.7, -0.7, dg);
            emis += mix(MINT, CYAN, clamp((L.y - 12.0) / 25.0, 0.0, 1.0)) * 1.5 * inside + CYAN * 0.12 * exp(-max(dg, 0.0) * 0.3) * (1.0 - inside);
          }
        } else {
          // the pile under the top layer: more tokens, half sunk, drawn on its
          // surface (a second layer of geometry would double the march for a
          // thing seen only between the tokens on top)
          vec2 g2 = l.xz / 0.17 + 0.5;
          vec3 h2 = hash3(floor(g2) + 37.0);
          vec2 qq = (fract(g2) - 0.5 - (h2.xy - 0.5) * 0.2) * 0.17;
          float rr = length(qq);
          float dg = sdLogoGem(vec2(24.0 + 300.0 * qq.x, 24.5 - 300.0 * qq.y));
          emis += mix(MINT, CYAN, h2.z) * (0.4 * smoothstep(0.009, 0.0, abs(rr - 0.062)) + 0.45 * smoothstep(0.7, -0.7, dg) * step(rr, 0.055)) * smoothstep(-0.12, -0.02, l.y);
        }
      } else if (id == K_RUG) {
        // the rug: bands of the brand's colours and gold, with a dark border
        float b = abs(l.x) / 1.15, w = abs(l.z) / 0.62;
        float border = step(0.88, max(b, w));
        float band = fract(l.x * 2.2);
        vec3 c = band < 0.33 ? vec3(0.04, 0.45, 0.40) : band < 0.66 ? vec3(0.55, 0.36, 0.06) : vec3(0.04, 0.16, 0.35);
        albedo = mix(c, vec3(0.03, 0.03, 0.06), border); F0 = vec3(0.02); rough = 0.8; specAmt = 0.2;
      } else if (id == K_CAP) {
        // the cap's cloth: deep blue, banded with the brand's mint
        float band = smoothstep(0.42, 0.5, fract(length(l - vec3(0.0, 0.45, 0.0)) * 3.2));
        albedo = mix(vec3(0.020, 0.040, 0.13), vec3(0.04, 0.55, 0.42), band); F0 = vec3(0.03); rough = 0.65; specAmt = 0.25;
      } else {
        albedo = vec3(0.0); F0 = vec3(1.0, 0.78, 0.36); rough = 0.22; metal = true;   // the magnifier's gold ring
        emis += vec3(1.0, 0.70, 0.25) * 0.10 * (0.4 + max(dot(n, LK), 0.0));
      }
    } else if (part == 7) {
      // white: the mug's glaze (with the Dexvra mark on its face), the cap's fur
      albedo = vec3(0.86, 0.88, 0.92); F0 = vec3(0.05); rough = 0.08;
      if (id == K_CAP) { albedo = vec3(0.90, 0.92, 0.96); rough = 0.85; specAmt = 0.15; }
      if (id == K_MUG && l.z > 0.0 && abs(l.y) < 0.19 && length(l.xz) > 0.17) {
        vec2 L = vec2(24.0 + 105.0 * atan(l.x, l.z) * 0.20, 25.0 - 105.0 * (l.y + 0.01));
        float dg = sdLogoGem(L);
        float inside = smoothstep(0.6, -0.6, dg);
        vec3 gc = mix(MINT, CYAN, clamp((L.y - 12.0) / 25.0, 0.0, 1.0));
        albedo = mix(albedo, gc * 0.55, inside); emis += gc * 0.55 * inside;
      }
    }
  } else if (m == M_BODY) {
    // the two light strips running down the chest
    float Rb = p.y > -0.30 ? sqrt(max(0.4356 - (p.y + 0.30) * (p.y + 0.30), 0.0))
                           : mix(0.66, 0.30, clamp((-0.30 - p.y) / 0.68, 0.0, 1.0));
    float dS = abs(abs(p.x) - (Rb - 0.155));
    float mask = smoothstep(0.026, 0.014, dS) * smoothstep(-1.04, -0.92, p.y) * smoothstep(-0.02, -0.18, p.y) * step(0.0, p.z);
    emis += mix(gC1, gC2, smoothstep(-0.95, -0.1, p.y) * 0.5) * 1.9 * mask;
    albedo = mix(albedo, vec3(0.01), mask);
    // a panel seam above the thruster
    float seam = smoothstep(0.011, 0.004, abs(p.y + 0.985));
    albedo *= 1.0 - 0.75 * seam; specAmt *= 1.0 - 0.8 * seam;
  } else if (m == M_SHELL) {
    // a seam ring round the antenna base (head only)
    float ring = smoothstep(0.010, 0.004, abs(length(q.xz) - 0.34)) * step(0.55, q.y) * step(q.y, 0.9);
    albedo *= 1.0 - 0.7 * ring; specAmt *= 1.0 - 0.8 * ring;
  } else if (m == M_GLASS) {
    albedo = vec3(0.003, 0.005, 0.010); F0 = vec3(0.10); rough = 0.02;
    vec2 f = q.xy - vec2(0.0, -0.02);
    emis += vec3(0.003, 0.010, 0.026) * (0.5 + smoothstep(-0.5, 0.5, f.y));
    for (int i = -1; i <= 1; i += 2) {
      float side = float(i);
      vec2 ec = vec2(0.345 * side, 0.035) + uGaze;
      vec2 e2 = f - ec;
      float de = eyeShape(e2, side);
      float eye = smoothstep(0.006, -0.006, de);
      vec3 ecol = mix(gC1, gC2, smoothstep(-0.19, 0.19, e2.y - e2.x * 0.35));
      if (uEye == 3) ecol = vec3(1.0, 0.07, 0.30);
      if (uEye == 4) ecol = vec3(1.0, 0.62, 0.06);
      if (uEye == 10) ecol = mix(vec3(1.0, 0.86, 0.25), vec3(0.20, 1.0, 0.45), smoothstep(-0.2, 0.2, -e2.y));
      if (uEye == 13) ecol = mix(MINT, mix(CYAN, vec3(0.8, 1.0, 1.0), 0.25), smoothstep(-0.14, 0.12, -e2.y + 0.4 * e2.x));
      emis += ecol * 1.9 * eye * (0.72 + 0.28 * smoothstep(0.20, 0.0, length(e2)));
      emis += ecol * 0.22 * exp(-max(de, 0.0) * 22.0) * (1.0 - eye);
      int em = uEye == 2 ? (i > 0 ? 1 : 0) : uEye;
      if (em == 0 || em == 5 || em == 6 || em == 8) {
        float sp = smoothstep(0.08, -0.08, length((e2 - vec2(-0.048, 0.070)) / vec2(0.034, 0.048)) - 1.0);
        emis += vec3(2.2) * sp * eye;
      }
      if (uEye == 5 && i < 0 && uTear.y > 0.0) {   // one tear
        vec2 td = e2 - vec2(-0.045, -0.275 - uTear.x);
        float tear = smoothstep(0.006, -0.006, (length(td / (vec2(0.034, 0.050) * uTear.y)) - 1.0) * 0.034 * uTear.y);
        emis += vec3(0.30, 0.72, 1.0) * 1.7 * tear;
      }
    }
    float dm = mouthShape(f);
    emis += gC2 * 1.8 * smoothstep(0.006, -0.006, dm);
    emis += gC2 * 0.14 * exp(-max(dm, 0.0) * 18.0);
    // a breath of colour on the cheeks
    vec2 ch = vec2(abs(f.x) - 0.585, f.y + 0.165);
    emis += vec3(0.95, 0.16, 0.42) * 0.16 * exp(-dot(ch, ch) / 0.0065);
    // hairline round the glass
    emis += gC1 * 0.55 * smoothstep(0.014, 0.002, abs(sdRoundRect(f, vec2(0.80, 0.48), 0.40) + 0.036));
  } else if (m == M_SCREEN) {
    albedo = vec3(0.003, 0.005, 0.010); F0 = vec3(0.10); rough = 0.02;
    vec2 uv = (p.xy - vec2(0.0, -0.32)) / 0.275;
    if (uScreen == 0) {
      vec2 L = vec2(24.0 + 20.5 * uv.x, 24.5 - 20.5 * uv.y);
      float dg = sdLogoGem(L);
      float inside = smoothstep(0.45, -0.45, dg);
      float tt = clamp(dot(L - vec2(9.0, 12.0), vec2(30.0, 25.0)) / 1525.0, 0.0, 1.0);
      vec3 gcol = tt < 0.55 ? mix(MINT, CYAN, tt / 0.55) : mix(CYAN, DEEP, (tt - 0.55) / 0.45);
      float ln = min(min(segD(L, vec2(9.0, 19.0), vec2(39.0, 19.0)), segD(L, vec2(15.0, 12.0), vec2(20.0, 19.0))),
                 min(segD(L, vec2(33.0, 12.0), vec2(28.0, 19.0)),
                 min(segD(L, vec2(20.0, 19.0), vec2(24.0, 37.0)), segD(L, vec2(28.0, 19.0), vec2(24.0, 37.0)))));
      gcol *= mix(0.30, 1.0, smoothstep(0.35, 0.95, ln));
      // the mark's top-left highlight facet
      float hl = step(12.5, L.y) * step(L.y, 18.5) * step(L.x, 22.0 - (L.y - 12.5) * 0.5) * step(15.6 - (L.y - 12.5) * 0.85, L.x);
      gcol += vec3(0.35) * hl;
      emis += gcol * 1.45 * inside;
      emis += CYAN * 0.10 * exp(-max(dg, 0.0) * 0.35) * (1.0 - inside);
    } else if (uScreen == 1) {
      // a warning sign
      vec2 w = uv - vec2(0.0, -0.10);
      float tri = abs(sdTri(w, 0.60)) - 0.075;
      float bang = min(segD(w, vec2(0.0, 0.30), vec2(0.0, -0.02)) - 0.085, length(w - vec2(0.0, -0.20)) - 0.095);
      emis += mix(gC1, gC2, 0.35) * 2.0 * smoothstep(0.03, -0.03, min(tri, bang));
    } else if (uScreen == 2) {
      // an arrow up
      float ar = min(segD(uv, vec2(0.0, -0.52), vec2(0.0, 0.40)), min(segD(uv, vec2(0.0, 0.52), vec2(-0.40, 0.10)), segD(uv, vec2(0.0, 0.52), vec2(0.40, 0.10)))) - 0.105;
      emis += mix(CYAN, MINT, 0.7) * 1.9 * smoothstep(0.03, -0.03, ar);
    } else if (uScreen == 3) {
      // a heart, and uScreenT is how hard it beats
      float hs = 1.22 * (1.0 + 0.16 * uScreenT);
      float dh = sdHeart(uv / hs + vec2(0.0, 0.56)) * hs;
      emis += vec3(1.0, 0.07, 0.30) * 2.0 * smoothstep(0.03, -0.03, dh);
    } else if (uScreen == 4) {
      // a tick
      float ck = min(segD(uv, vec2(-0.50, -0.02), vec2(-0.15, -0.40)), segD(uv, vec2(-0.15, -0.40), vec2(0.54, 0.42))) - 0.115;
      emis += mix(CYAN, MINT, 0.8) * 1.9 * smoothstep(0.03, -0.03, ck);
    } else if (uScreen == 5) {
      // a loader: eight dots in a ring, the lit one running round; uScreenT is how far (in turns)
      float acc = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853981634;
        float w = 1.0 - fract(uScreenT - float(i) / 8.0);
        w = 0.14 + 0.86 * w * w * w;
        acc = max(acc, w * smoothstep(0.03, -0.03, length(uv - 0.54 * vec2(sin(a), cos(a))) - (0.075 + 0.055 * w)));
      }
      emis += mix(CYAN, MINT, 0.5) * 2.0 * acc;
    } else if (uScreen == 6) {
      // an arrow down, in red: the chart of a bad day
      vec2 d = vec2(uv.x, -uv.y);
      float ar = min(segD(d, vec2(0.0, -0.52), vec2(0.0, 0.40)), min(segD(d, vec2(0.0, 0.52), vec2(-0.40, 0.10)), segD(d, vec2(0.0, 0.52), vec2(0.40, 0.10)))) - 0.105;
      emis += vec3(1.0, 0.10, 0.13) * 2.0 * smoothstep(0.03, -0.03, ar);
    } else if (uScreen == 7) {
      // a crescent moon and two stars
      float mo = max(length(uv - vec2(-0.06, -0.02)) - 0.56, -(length(uv - vec2(0.20, 0.12)) - 0.50));
      float st = min(length(uv - vec2(0.46, 0.50)) - 0.075, length(uv - vec2(0.60, -0.28)) - 0.05);
      emis += vec3(1.0, 0.84, 0.42) * 1.8 * smoothstep(0.03, -0.03, min(mo, st));
    } else if (uScreen == 8) {
      // a chart going up: four green candles, each taller than the last, and the
      // line over them; uScreenT is how much of it has been drawn
      float acc = 0.0;
      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float on = clamp(uScreenT * 4.0 - fi, 0.0, 1.0);
        float x = -0.54 + fi * 0.36;
        float h = (0.16 + 0.10 * fi) * on;
        float y = -0.50 + 0.17 * fi + h;
        float body = sdRoundRect(uv - vec2(x, y), vec2(0.105, h + 0.002), 0.03);
        float wick = segD(uv, vec2(x, y - h - 0.10 * on), vec2(x, y + h + 0.10 * on)) - 0.022;
        acc = max(acc, on * smoothstep(0.025, -0.025, min(body, wick)));
      }
      emis += mix(MINT, vec3(0.6, 1.0, 0.7), 0.25) * 2.0 * acc;
    } else {
      // a dollar sign, in money's own green-gold
      float d = segD(uv, vec2(0.0, -0.70), vec2(0.0, 0.70)) - 0.07;
      vec2 pv = vec2(0.0);
      for (int k = 0; k <= 16; k++) {
        float u = float(k) / 16.0;
        vec2 pt = u < 0.5 ? vec2(0.0, 0.24) + 0.25 * vec2(cos(0.35 + u * 8.72), sin(0.35 + u * 8.72))
                          : vec2(0.0, -0.24) + 0.25 * vec2(cos(1.5708 - (u - 0.5) * 8.72), sin(1.5708 - (u - 0.5) * 8.72));
        if (k > 0) d = min(d, segD(uv, pv, pt) - 0.09);
        pv = pt;
      }
      emis += mix(vec3(1.0, 0.86, 0.25), vec3(0.25, 1.0, 0.5), smoothstep(-0.6, 0.6, -uv.y)) * 2.0 * smoothstep(0.03, -0.03, d);
    }
    float c2 = sdRoundRect(p.xy - vec2(0.0, -0.32), vec2(0.275), 0.095);
    emis += mix(gC2, gC1, uv.x * 0.5 + 0.5) * 0.9 * smoothstep(0.013, 0.002, abs(c2 + 0.030));
  } else if (m == M_GUN) {
    albedo = vec3(0.05, 0.055, 0.07); F0 = vec3(0.36, 0.39, 0.44); rough = 0.30; metal = true;
    // the neck's light ring
    float neck = step(length(p.xz), 0.30) * step(0.28, p.y) * step(p.y, 0.54);
    float nr = neck * smoothstep(0.022, 0.012, abs(p.y - 0.435));
    emis += gC1 * 1.8 * nr;
  } else if (m == M_EAR) {
    vec3 e = vec3(abs(q.x) - 1.075, q.y + 0.04, q.z);
    float rr = length(e.yz);
    vec3 bc = mix(CYAN, MINT, smoothstep(-0.30, 0.30, e.y));
    albedo = bc * 0.62; F0 = bc * 0.30 + 0.06; rough = 0.08;
    float face = smoothstep(0.06, 0.10, e.x);
    float ring = face * smoothstep(0.022, 0.012, abs(rr - 0.205));
    float cap = face * smoothstep(0.150, 0.135, rr);
    albedo = mix(albedo, vec3(0.03, 0.035, 0.05), cap); F0 = mix(F0, vec3(0.30, 0.33, 0.38), cap);
    emis += (mix(gC1, gC2, 0.5) * 1.5 + 0.35) * ring;
  } else if (m == M_BRAND) {
    vec3 bc = mix(CYAN, MINT, smoothstep(-0.55, 0.75, n.y + n.x * -0.25));
    albedo = bc * 0.62; F0 = bc * 0.30 + 0.06; rough = 0.08;
  } else if (m == M_CHROME) {
    albedo = vec3(0.0); F0 = vec3(0.92, 0.94, 0.97); rough = 0.04; metal = true;
  } else if (m == M_CORE) {
    albedo = vec3(0.0); emis += mix(gC1, vec3(1.0), 0.45) * 3.2;
  } else if (m == M_GEM) {
    vec3 bc = mix(DEEP, MINT, smoothstep(-0.75, 0.85, n.y + 0.35 * n.x));
    albedo = bc * 0.30; F0 = vec3(0.22); rough = 0.02;
    float fac = pow(max(dot(n, LK), 0.0), 1.5);
    // the gem it HOLDS is ten times the antenna's size on screen, so the same
    // glow would burn it to white: it is lit by the studio instead
    float held = (uProp.w > 0.0 && length(pos - gPropW) < uProp.w * 1.3) ? 0.42 : 1.0;
    emis += (bc * (0.22 + 1.35 * fac) + vec3(0.55) * pow(fac, 6.0)) * held;
  }

  // ── light ────────────────────────────────────────────────────────────────
  vec3 diff = vec3(1.00, 0.97, 0.93) * 2.3 * max(dot(n, LK), 0.0) * sh;
  diff += vec3(0.55, 0.70, 1.00) * 0.50 * max(dot(n, LF), 0.0);
  diff += mix(vec3(0.022, 0.040, 0.085), vec3(0.14, 0.17, 0.25), n.y * 0.5 + 0.5) * ao;
  float fr = pow(1.0 - ndv, 3.0);
  vec3 rim = CYAN * 2.4 * max(dot(n, LR1), 0.0) * (0.20 + 1.6 * fr)
           + MINT * 1.3 * max(dot(n, LR2), 0.0) * (0.20 + 1.6 * fr);
  // the thruster and the antenna gem light what is near them
  vec3 toT = gThr - pos; float dT = length(toT);
  diff += gC1 * 1.6 * uGlow * max(dot(n, toT / dT), 0.0) / (1.0 + 5.0 * dT * dT);
  vec3 toG = gGem - pos; float dG = length(toG);
  diff += MINT * 0.9 * uGlow * max(dot(n, toG / dG), 0.0) / (1.0 + 9.0 * dG * dG);
  if (gKLc != vec3(0.0)) {
    vec3 toK = gKLp - pos; float dK = length(toK);
    diff += gKLc * max(dot(n, toK / max(dK, 1e-3)), 0.0) / (1.0 + 6.0 * dK * dK);
  }
  if (uProp.w > 0.0 && m != M_GEM) {
    vec3 toP = gPropW - pos; float dP = length(toP);
    diff += mix(CYAN, MINT, 0.6) * 2.4 * max(dot(n, toP / dP), 0.0) / (1.0 + 7.0 * dP * dP);
  }

  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  vec3 env = envMap(R, rough) * mix(1.0, ao, 0.75);
  vec3 h = normalize(LK + V);
  float spec = pow(max(dot(n, h), 0.0), mix(420.0, 40.0, clamp(rough * 3.0, 0.0, 1.0))) * sh;

  emis *= uGlow;
  vec3 col;
  if (metal) {
    col = albedo * (diff + rim) * 0.55 + env * F + F0 * spec * 2.4;
  } else {
    col = albedo * (diff + rim * (dark ? 3.0 : 0.85)) * (1.0 - 0.5 * F)
        + (env * F + vec3(spec) * 1.3) * specAmt;
  }
  return col * mix(0.55, 1.0, ao);
}

vec3 bg(vec2 uv) {
  vec3 c = mix(vec3(0.0030, 0.0055, 0.0115), vec3(0.0070, 0.0125, 0.0250), uv.y);
  vec2 d = uv - vec2(0.5, 0.56);
  c += vec3(0.004, 0.022, 0.048) * exp(-dot(d, d) * 5.5);
  return c;
}

vec2 marchRobot(vec3 ro, vec3 rd, float tmin, float tmax) {
  float t = tmin, m = -1.0;
  for (int i = 0; i < 150; i++) {
    vec2 hh = mapRobot(ro + rd * t);
    if (hh.x < 0.0007 * t) { m = hh.y; break; }
    t += hh.x * 0.9;
    if (t > tmax) break;
  }
  return vec2(t, m);
}

// The thruster's beam: a soft cone of light from the nozzle to the floor.
vec3 beam(vec3 ro, vec3 rd, float tHit) {
  if (uBeam.x <= 0.0) return vec3(0.0);
  vec3 ad = gR * vec3(0.0, -1.0, 0.0);
  float len = uBeam.y;
  vec3 w0 = ro - gThr;
  float b = dot(rd, ad), d0 = dot(rd, w0), e0 = dot(ad, w0);
  float den = 1.0 - b * b;
  if (den < 1e-4) return vec3(0.0);
  float tc = (b * e0 - d0) / den, sc = (e0 - b * d0) / den;
  if (tc < 0.0 || tc > tHit) return vec3(0.0);
  float hgt = sc / len;
  if (hgt < 0.0 || hgt > 1.0) return vec3(0.0);
  float dist = length((ro + rd * tc) - (gThr + ad * sc));
  float w = mix(0.11, 0.36, hgt) * mix(1.0, 0.75, clamp(len - 0.45, 0.0, 1.0));
  float I = exp(-dist * dist / (w * w)) * (1.0 - hgt) * (1.0 - hgt) * smoothstep(0.0, 0.05, hgt);
  vec3 c = mix(gC1, vec3(0.75, 1.0, 1.0), exp(-dist * dist / (w * w * 0.12)) * (1.0 - hgt));
  return c * I * 0.9 * uBeam.x * uGlow;
}

// A rocket's flame: the thruster's beam, from the rocket's nozzle along its
// axis, longer and hotter. Its own function, so the thruster (and every still)
// renders exactly as before.
vec3 flame(vec3 ro, vec3 rd, float tHit) {
  if (!gHasRocket || uFlame.x <= 0.0) return vec3(0.0);
  float len = uFlame.y;
  vec3 w0 = ro - gFlO;
  float b = dot(rd, gFlD), d0 = dot(rd, w0), e0 = dot(gFlD, w0);
  float den = 1.0 - b * b;
  if (den < 1e-4) return vec3(0.0);
  float tc = (b * e0 - d0) / den, sc = (e0 - b * d0) / den;
  if (tc < 0.0 || tc > tHit) return vec3(0.0);
  float hgt = sc / len;
  if (hgt < 0.0 || hgt > 1.0) return vec3(0.0);
  float dist = length((ro + rd * tc) - (gFlO + gFlD * sc));
  float w = mix(0.17, 0.42, hgt) * (1.0 + 0.10 * uFlame.z * sin(hgt * 23.0 + uFlame.z * 9.0));
  float I = exp(-dist * dist / (w * w)) * pow(1.0 - hgt, 1.6) * smoothstep(0.0, 0.04, hgt);
  vec3 core = exp(-dist * dist / (w * w * 0.10)) * (1.0 - hgt) * vec3(1.0);
  vec3 c = mix(mix(gC1, gC2, smoothstep(0.1, 0.8, hgt)), vec3(0.85, 1.0, 1.0), core);
  return c * I * 1.25 * uFlame.x;
}

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toDisplay(vec3 c) { return pow(aces(c), vec3(1.0 / 2.2)); }

void main() {
  gRc = uOffset;
  gR = rotZ(uLean.y) * rotX(uLean.x) * rotY(uBodyYaw);
  gRi = transpose(gR);
  gC1 = uAlert == 1 ? vec3(1.0, 0.035, 0.06) : CYAN;
  gC2 = uAlert == 1 ? vec3(1.0, 0.20, 0.03) : MINT;
  gH = rotY(uHeadRot.x) * rotX(uHeadRot.y) * rotZ(uHeadRot.z);
  gHi = transpose(gH);
  gAi = transpose(rotZ(uAnt.x) * rotX(uAnt.y));
  gThr = gRc + gR * (vec3(0.0, -1.25, 0.0) * uSquash);
  vec3 tip = vec3(0.0, 1.25, 0.0);
  if (uAnt != vec2(0.0)) tip = vec3(0.0, 0.80, 0.0) + transpose(gAi) * vec3(0.0, 0.45, 0.0);
  gGem = gRc + gR * ((HC + gH * tip) * uSquash);
  gPropW = gRc + gR * (uProp.xyz * uSquash);
  gKLp = vec3(0.0); gKLc = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    gKr[i] = rotY(uKitR[i].x) * rotX(uKitR[i].y) * rotZ(uKitR[i].z);
    gKi[i] = transpose(gKr[i]);
    int id = uKit[i];
    if (id == K_ROCKET) {
      gHasRocket = true;
      gFlO = robotToWorld(kitToRobot(i, vec3(0.0, -1.32, 0.0)));
      gFlD = normalize(gR * (kitDirToRobot(i, vec3(0.0, -1.0, 0.0)) * uSquash));
    } else if (id == K_LENS) {
      gHasLens = true;
      gLensC = robotToWorld(kitToRobot(i, vec3(0.0)));
      gLensN = normalize(gR * (kitDirToRobot(i, vec3(0.0, 0.0, 1.0)) * uSquash));
    } else if (id == K_SIREN) {
      gKLp = robotToWorld(kitToRobot(i, vec3(0.0, 0.18, 0.0)));
      gKLc = vec3(1.0, 0.06, 0.08) * uKitX[i].w;
    } else if (id == K_HEART) {
      gKLp = robotToWorld(kitToRobot(i, vec3(0.0, 0.0, 0.2)));
      gKLc = vec3(1.0, 0.18, 0.42) * uKitX[i].w;
    }
  }

  vec3 cw = normalize(uCamTgt - uCamPos);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  float tmin = max(length(uCamPos - vec3(0.0, 0.6, 0.0)) - 4.4, 0.0);

  vec3 tot = vec3(0.0);
  float atot = 0.0;
  for (int j = 0; j < uAA; j++)
  for (int i = 0; i < uAA; i++) {
    vec2 o = (vec2(float(i), float(j)) + 0.5) / float(uAA) - 0.5;
    vec2 fc = gl_FragCoord.xy + o;
    vec2 ndc = (2.0 * fc - uRes) / uRes.y;
    vec3 rd = normalize(cw + cu * ndc.x * uFov + cv * ndc.y * uFov);
    vec2 uv = fc / uRes;

    vec2 hit = marchRobot(uCamPos, rd, tmin, tmin + 9.0);
    vec3 col = vec3(0.0), em = vec3(0.0);
    float alpha = 0.0, tHit = 1e5;

    bool lens = false;
    if (gHasLens && hit.y >= M_KIT) {
      int ls = int((hit.y - M_KIT) / 8.0 + 0.001);
      lens = uKit[ls] == K_LENS && int(hit.y - M_KIT - 8.0 * float(ls) + 0.5) == 5;
      if (lens) {
        // A magnifying glass: what is behind it, seen through it larger. A
        // ray through the glass is bent towards its axis by how far from the
        // axis it passed, which is what a converging lens does.
        vec3 hp = uCamPos + rd * hit.x;
        vec3 off = hp - gLensC; off -= gLensN * dot(off, gLensN);
        vec3 rd2 = normalize(rd - off * uKitX[ls].x);
        float F = 0.05 + 0.6 * pow(1.0 - abs(dot(rd, gLensN)), 4.0);
        vec3 refl = envMap(reflect(rd, gLensN * sign(-dot(rd, gLensN))), 0.02);
        gNoLens = true;
        vec2 h2 = marchRobot(hp + rd2 * 0.004, rd2, 0.0, 6.0);
        vec3 bcol = vec3(0.0), bem = vec3(0.0);
        float ba = 0.0;
        if (h2.y > 0.0) { bcol = shadeRobot(hp + rd2 * (0.004 + h2.x), rd2, h2.y, bem); ba = 1.0; }
        gNoLens = false;
        col = mix(bcol * vec3(0.92, 0.98, 1.0), refl, F);
        em = bem * (1.0 - F);
        alpha = max(ba, 0.16 + F);
        tHit = hit.x;
      }
    }
    if (lens) {
    } else if (hit.y > 0.0) {
      col = shadeRobot(uCamPos + rd * hit.x, rd, hit.y, em);
      alpha = 1.0; tHit = hit.x;
    } else if (hasFloor()) {
      vec3 base = bg(uv);
      col = base;
      float tf = (FLOOR_Y - uCamPos.y) / rd.y;
      if (rd.y < 0.0 && tf > 0.0) {
        vec3 pos = uCamPos + rd * tf;
        tHit = tf;
        vec3 n = vec3(0.0, 1.0, 0.0);
        float sh = softShadow(pos + n * 0.004, LK, 0.03, 9.0, 9.0);
        float ao = calcAO(pos, n);
        vec3 fcol = vec3(0.010, 0.016, 0.028) * (0.35 + 1.6 * LK.y * sh) * ao;
        vec2 dxz = pos.xz - gThr.xz;
        float g = 1.0 / (1.0 + 3.2 * dot(dxz, dxz));
        vec3 pool = gC1 * 0.50 * g * g;
        float rr = length(dxz);
        pool += mix(CYAN, MINT, 0.3) * (0.55 * smoothstep(0.016, 0.004, abs(rr - 1.18)) + 0.20 * smoothstep(0.012, 0.003, abs(rr - 1.42)));
        fcol += pool;
        vec3 R = reflect(rd, n);
        vec2 rh = marchRobot(pos + n * 0.004, R, 0.0, 7.0);
        vec3 refl = envMap(R, 0.3) * 0.12, e2 = vec3(0.0);
        if (rh.y > 0.0) {
          refl = shadeRobot(pos + R * rh.x, R, rh.y, e2);
          refl = (refl + e2 * 0.25) * exp(-rh.x * 1.5);
        }
        float F = 0.03 + 0.22 * pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
        fcol += refl * F;
        float fade = smoothstep(1.5, 4.6, length(pos.xz - vec2(0.0, 0.3)));
        col = mix(fcol, base, fade);
        em = pool * 0.6 * (1.0 - fade);
      }
    }

    vec3 bm = beam(uCamPos, rd, tHit) + flame(uCamPos, rd, tHit);
    bool emisPass = (uMode == 1 || uMode == 3);
    vec3 outc = emisPass ? toDisplay((em + bm) * 0.85) : toDisplay(col + em + bm);

    if (uMode < 2) { tot += outc; atot += 1.0; }
    else if (uMode == 2) {
      // a pixel the robot covers is opaque; one that only the beam reaches is
      // light on nothing, so its own brightness is its coverage
      float a = alpha > 0.5 ? 1.0 : max(alpha, clamp(max(outc.r, max(outc.g, outc.b)), 0.0, 1.0));
      tot += outc; atot += a;
    } else {
      float a = clamp(max(outc.r, max(outc.g, outc.b)), 0.0, 1.0);
      tot += outc; atot += a;
    }
  }
  float inv = 1.0 / float(uAA * uAA);
  fragColor = vec4(tot * inv, atot * inv);
}
