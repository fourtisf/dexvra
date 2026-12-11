// Dexbot as emoji: the mascot's own head, in ten expressions, on the pack's
// glass tile.
//
// The head is the approved Midnight robot — rendered from its own model
// (scripts/mascot/dexbot.frag, through scripts/mascot/dexbot.js `render`), not
// redrawn — so the emoji and the stickers are one robot. Each expression is a
// pose as a function of the loop position t: what the eyes, the mouth, the
// head and the antenna do. Everything is periodic in t, like every other emoji.
//
// The 3D frames are rendered ONCE into a cache (they need a Chromium) and the
// emoji renderer composites them onto the tile. A test that finds no frames
// skips the faces rather than failing: the frames are a build product.

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const K = require("./kit");
const { TAU, PAL, win, bump, wave } = K;

const ROOT = path.join(__dirname, "..", "..");
const FACE_PX = 200;     // the head is rendered at twice the emoji's size, and halved
const FRAMES = 60;       // one 2-second loop at 30 fps, like every emoji
const SHADES = { id: "shades", frame: "head", pos: [0, 0.035, 0.925], size: 1, rot: [0, 0, 0] };

const HEAD = [0.1, 0.02, 0.07]; // BASE's head: yaw, pitch, roll

// the head bobs gently on every face (it hovers)
const hover = (t) => [0, 0.035 * wave(t, 1), 0];
const sway = (t, k = 0.1) => [HEAD[0], HEAD[1], HEAD[2] + k * wave(t, 1)];

const FACES = [
  {
    id: "face-hi", label: "Hi", emoji: "👋", use: "hello, GM",
    pose: (t) => ({ eye: 1, mouth: 1, head: [HEAD[0] + 0.08 * wave(t, 1), HEAD[1] - 0.04 * bump(t, 0.3, 0.08), HEAD[2] + 0.14 * wave(t, 1)], offset: hover(t), ant: [0.25 * wave(t, 1, 0.15), 0.1 * wave(t, 2)] }),
  },
  {
    id: "face-wink", label: "Wink", emoji: "😉", use: "a wink, just between us",
    pose: (t) => {
      const w = t > 0.36 && t < 0.62;
      const tilt = 0.16 * bump(t, 0.49, 0.1);
      return { eye: w ? 2 : 0, mouth: w ? 1 : 0, blink: 0, head: [HEAD[0] - 0.06 * tilt, HEAD[1], HEAD[2] - tilt], offset: hover(t), ant: [-0.3 * tilt + 0.06 * wave(t, 1), 0] };
    },
  },
  {
    id: "face-love", label: "Love it", emoji: "😍", use: "love it",
    pose: (t) => { const beat = bump(t, 0.3, 0.05) + 0.7 * bump(t, 0.43, 0.05); return { eye: 3, mouth: 1, eyeScale: 1 + 0.28 * beat, head: sway(t, 0.12), offset: hover(t), ant: [0.18 * wave(t, 1, 0.2), 0.12 * beat] }; },
  },
  {
    id: "face-lfg", label: "LFG", emoji: "🤩", use: "let's go",
    pose: (t) => {
      const hop = bump(t, 0.32, 0.07);
      return { eye: 13, mouth: 1, eyeScale: 1 + 0.2 * hop, head: [HEAD[0], HEAD[1] - 0.12 * hop, HEAD[2] + 0.06 * wave(t, 1)], offset: [0, 0.035 * wave(t, 1) + 0.12 * hop, 0], squash: [1 - 0.04 * hop, 1 + 0.06 * hop, 1 - 0.04 * hop], ant: [0.1 * wave(t, 2), -0.5 * hop] };
    },
  },
  {
    id: "face-cool", label: "Cool", emoji: "😎", use: "cool, deal with it",
    pose: (t) => { const nod = bump(t, 0.3, 0.06) + bump(t, 0.44, 0.06); return { eye: 0, mouth: 0, kit: [SHADES], head: [HEAD[0] + 0.06 * wave(t, 1), HEAD[1] + 0.1 * nod, HEAD[2]], offset: hover(t), ant: [0.08 * wave(t, 1), 0.3 * nod] }; },
  },
  {
    id: "face-sad", label: "Sad", emoji: "😢", use: "sad, rekt",
    pose: (t) => {
      const size = win(t, 0.12, 0.25) * (1 - win(t, 0.82, 0.92));
      // the tear runs down, and is back at the eye (unseen, at size 0) before the loop ends
      const run = 0.24 * win(t, 0.3, 0.85) * (1 - win(t, 0.93, 0.97));
      const sob = 0.05 * (bump(t, 0.4, 0.04) + bump(t, 0.52, 0.04) + bump(t, 0.64, 0.04));
      return { eye: 5, mouth: 3, glow: 0.75, tear: [run, size], head: [HEAD[0], HEAD[1] + 0.12 + sob, HEAD[2] - 0.06], offset: [0, 0.03 * wave(t, 1) - sob * 0.4, 0], ant: [0.06 * wave(t, 1), 0.3] };
    },
  },
  {
    id: "face-wow", label: "Wow", emoji: "😮", use: "wow, surprised",
    pose: (t) => { const jolt = bump(t, 0.3, 0.05); return { eye: 8, mouth: 4, eyeScale: 1 + 0.25 * jolt, head: [HEAD[0], HEAD[1] - 0.14 * jolt, HEAD[2]], offset: [0, 0.035 * wave(t, 1) + 0.06 * jolt, -0.1 * jolt], ant: [0.35 * jolt * wave(t, 6), -0.4 * jolt] }; },
  },
  {
    id: "face-think", label: "Hmm", emoji: "🤔", use: "thinking",
    pose: (t) => ({ eye: 0, mouth: 2, blink: bump(t, 0.85, 0.025), gaze: [0.06 * wave(t, 1), 0.07], head: [HEAD[0] - 0.08, HEAD[1] - 0.06, HEAD[2] + 0.14 + 0.03 * wave(t, 1)], offset: hover(t), ant: [0.25 + 0.05 * wave(t, 1), 0] }),
    // a question mark rises beside the head
    overlay(g, t) {
      const u = (t + 0.0) % 1;
      const y = 38 - 10 * u;
      g.save(); g.globalAlpha = Math.sin(Math.PI * u) * 0.95;
      K.label(g, PAL.brand, 1, "?", 18, 79, y, null, { outline: false });
      g.restore();
    },
  },
  {
    id: "face-sleep", label: "GN", emoji: "😴", use: "good night, asleep",
    pose: (t) => { const br = wave(t, 1); return { eye: 7, mouth: 4, glow: 0.55, head: [HEAD[0], HEAD[1] + 0.12, HEAD[2] + 0.12], offset: [0, 0.03 * br, 0], squash: [1 + 0.015 * br, 1 - 0.015 * br, 1 + 0.015 * br], ant: [0.3, 0.2 + 0.05 * br] }; },
    // two z's drift up out of it, one after the other
    overlay(g, t) {
      for (let i = 0; i < 2; i++) {
        const u = (t + i * 0.5) % 1;
        g.save(); g.globalAlpha = Math.sin(Math.PI * u);
        K.label(g, PAL.brand, 1, "z", 13 + 6 * u, 72 + 8 * u, 40 - 16 * u, null, { outline: false });
        g.restore();
      }
    },
  },
  {
    id: "face-rekt", label: "Rekt", emoji: "😵", use: "rekt, knocked out",
    // X eyes, like 😵: the dizzy spiral does not read at emoji size
    pose: (t) => ({ eye: 9, mouth: 3, head: [HEAD[0] + 0.1 * wave(t, 2), HEAD[1] + 0.04, HEAD[2] + 0.16 * wave(t, 2, 0.25)], offset: hover(t), ant: [0.3 * wave(t, 2, 0.4), 0.2 * wave(t, 2)] }),
  },
];

// Every face is an emoji of the pack: the tile, the head composited on it.
const FACE_LIST = FACES.map((f) => ({
  id: f.id, group: "face", label: f.label, emoji: f.emoji, use: `Dexbot: ${f.use}`, pal: PAL.brand,
  face: true,
  draw(g, t, A) {
    const frames = A.faces && A.faces[f.id];
    if (!frames) throw new Error(`no frames for ${f.id} — render them first (node scripts/emoji/render.js renders what is missing)`);
    const img = frames[Math.round(t * FRAMES) % FRAMES];
    g.save();
    K.tilePath(g);
    g.clip();
    // a little lift of light behind the dark robot, so it reads on a dark tile
    g.fillStyle = K.radial(g, 50, 52, 2, 40, [[0, "rgba(34,211,238,0.28)"], [1, "rgba(34,211,238,0)"]]);
    g.fillRect(0, 0, 100, 100);
    g.drawImage(img, 3, 6, 94, 94);
    g.restore();
    if (f.overlay) f.overlay(g, t);
  },
}));

// Each face's frames are cached under a name made of everything that decides
// them — the shader, the mascot's renderer and pose table, the size, and the
// face's own poses — so changing a 2D overlay re-renders nothing, and changing
// one face re-renders only that face.
const BASE_DIR = () => process.env.EMOJI_FACE_CACHE || path.join(os.tmpdir(), "dexvra-emoji-faces");
let srcHash = null;
function faceDir(f) {
  if (!srcHash) {
    const h = crypto.createHash("sha1");
    for (const file of ["scripts/mascot/dexbot.frag", "scripts/mascot/dexbot.js"]) h.update(fs.readFileSync(path.join(ROOT, file)));
    srcHash = h.digest("hex");
  }
  const poses = Array.from({ length: FRAMES }, (_, i) => f.pose(i / FRAMES));
  const key = crypto.createHash("sha1").update(srcHash).update(JSON.stringify([FACE_PX, poses])).digest("hex").slice(0, 16);
  return path.join(BASE_DIR(), `${f.id}-${key}`);
}
const frameFile = (dir, i) => path.join(dir, `${String(i).padStart(3, "0")}.png`);
const haveFrames = (f) => fs.existsSync(frameFile(faceDir(f), FRAMES - 1));

// Render the frames of every face that has none yet (needs a Chromium:
// CHROMIUM_PATH, like the mascot scripts). `workers` browsers at once.
async function renderFaces(ids, { workers = 2, log = console.log } = {}) {
  const todo = FACES.filter((f) => ids.includes(f.id) && !haveFrames(f));
  if (!todo.length) return;
  const { render } = require(path.join(ROOT, "scripts", "mascot", "dexbot.js"));
  const jobs = [];
  for (const f of todo) {
    const dir = faceDir(f);
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < FRAMES; i++) {
      jobs.push({ name: `${f.id} ${i}`, file: frameFile(dir, i), pose: "idle", P: f.pose(i / FRAMES), camera: "avatar", kind: "cutout", w: FACE_PX, aa: 2, emisScale: 0.5 });
    }
  }
  log(`  rendering ${jobs.length} Dexbot frame(s) for ${todo.length} face(s) on ${workers} browser(s)…`);
  const parts = Array.from({ length: workers }, (_, w) => jobs.filter((_, i) => i % workers === w));
  let done = 0;
  await Promise.all(parts.map((part) => render(part, {
    each: async ({ buffer, job }) => {
      const tmp = `${job.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, job.file);
      if (++done % 60 === 0) log(`    ${done}/${jobs.length}`);
    },
  })));
}

// The frames, decoded, for the faces that have them. Faces with no frames are
// left out, and the caller decides what that means.
// ⚠️ Through loadImage, awaited: an Image whose src is set from a Buffer reports
// its width at once and draws NOTHING until it has finished decoding — every
// face came out as an empty tile.
async function loadFaces(C) {
  const out = {};
  for (const f of FACES) {
    if (!haveFrames(f)) continue;
    const dir = faceDir(f);
    out[f.id] = await Promise.all(Array.from({ length: FRAMES }, (_, i) => C.loadImage(fs.readFileSync(frameFile(dir, i)))));
  }
  return out;
}

module.exports = { FACES, FACE_LIST, FACE_PX, FRAMES, renderFaces, loadFaces, faceDir };
