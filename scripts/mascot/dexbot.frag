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
out vec4 fragColor;

const float M_SHELL = 1.0, M_GLASS = 2.0, M_GUN = 3.0, M_BRAND = 4.0, M_CHROME = 5.0;
const float M_CORE = 6.0, M_GEM = 7.0, M_SCREEN = 8.0, M_FLOOR = 9.0, M_BODY = 10.0, M_EAR = 11.0;

const vec3  HC = vec3(0.0, 1.27, 0.0);       // head centre, robot frame
const float FLOOR_Y = -1.70;
// the brand gradient, linear light (#4BFCA6 → #22D3EE → #12B9E0)
const vec3 MINT = vec3(0.068, 0.974, 0.389);
const vec3 CYAN = vec3(0.016, 0.658, 0.859);
const vec3 DEEP = vec3(0.006, 0.490, 0.745);

mat3 gRi, gHi, gR, gH, gAi;
vec3 gRc, gThr, gGem, gPropW;
vec3 gC1, gC2;   // the two ends of the light gradient: brand cyan → mint, or alert red → orange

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
  return min(segD(e, vec2(-0.105, -0.125), vec2(0.105, 0.125)), segD(e, vec2(-0.105, 0.125), vec2(0.105, -0.125))) - 0.036;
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

vec2 mapArm(vec3 p, vec3 S, vec3 E, vec3 W, vec3 v, vec3 n, int mode, vec2 res) {
  res = opU(res, vec2(sdSphere(p - S, 0.150), M_GUN));
  res = opU(res, vec2(sdCapsule(p, mix(S, E, 0.15), E, 0.106), M_SHELL));
  res = opU(res, vec2(sdSphere(p - E, 0.124), M_GUN));
  res = opU(res, vec2(sdRoundCone(p, E, W, 0.100, 0.128), M_SHELL));
  res = opU(res, vec2(sdSphere(p - W, 0.136), M_GUN));
  res = opU(res, vec2(sdHand(p, W + v * 0.03, v, n, uSpread, mode), M_BRAND));
  return res;
}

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
  res = opU(res, vec2(sdCapsule(qa, vec3(0.0, 0.80, 0.0), vec3(0.0, 1.05, 0.0), 0.032), M_CHROME));
  res = opU(res, vec2(sdGem(rotY(uSpin) * (qa - vec3(0.0, 1.27, 0.0)) / 0.235) * 0.235, M_GEM));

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

  res = mapArm(p, uPose[0], uPose[1], uPose[2], normalize(uPose[3]), normalize(uPalm[0]), uHand[0], res);
  res = mapArm(p, uPose[4], uPose[5], uPose[6], normalize(uPose[7]), normalize(uPalm[1]), uHand[1], res);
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

  if (m == M_BODY) {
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
    } else {
      // a crescent moon and two stars
      float mo = max(length(uv - vec2(-0.06, -0.02)) - 0.56, -(length(uv - vec2(0.20, 0.12)) - 0.50));
      float st = min(length(uv - vec2(0.46, 0.50)) - 0.075, length(uv - vec2(0.60, -0.28)) - 0.05);
      emis += vec3(1.0, 0.84, 0.42) * 1.8 * smoothstep(0.03, -0.03, min(mo, st));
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

    if (hit.y > 0.0) {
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

    vec3 bm = beam(uCamPos, rd, tHit);
    bool emisPass = (uMode == 1 || uMode == 3);
    vec3 outc = emisPass ? toDisplay((em + bm) * 0.85) : toDisplay(col + em + bm);

    if (uMode < 2) { tot += outc; atot += 1.0; }
    else if (uMode == 2) {
      // a pixel the robot covers is opaque; one that only the beam reaches is
      // light on nothing, so its own brightness is its coverage
      float a = alpha > 0.5 ? 1.0 : clamp(max(outc.r, max(outc.g, outc.b)), 0.0, 1.0);
      tot += outc; atot += a;
    } else {
      float a = clamp(max(outc.r, max(outc.g, outc.b)), 0.0, 1.0);
      tot += outc; atot += a;
    }
  }
  float inv = 1.0 / float(uAA * uAA);
  fragColor = vec4(tot * inv, atot * inv);
}
