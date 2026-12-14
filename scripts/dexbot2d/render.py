"""Animated Telegram stickers made from the operator's own Dexbot picture.

    python3 scripts/dexbot2d/render.py              # every sticker
    python3 scripts/dexbot2d/render.py --only gm    # some of them
    python3 scripts/dexbot2d/render.py --look       # a contact sheet only, no encode

The robot is NOT redrawn: rig.py cuts the picture into body, head and the
waving forearm, and wipes the face off the visor screen. Each sticker then
moves those pieces, draws a face on the screen, and adds its effects and an
English caption. Output: public/brand/dexbot/animated/dexbot-<id>.webm, a
Telegram video sticker (512px, VP9 with alpha, <=3s, 30fps, <=255,000 bytes).
"""
import math, os, sys, json, random, shutil, subprocess, tempfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

import rig

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "brand", "dexbot")
FONT = os.path.join(ROOT, "bot", "assets", "fonts", "Sora-800.ttf")
FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg"
FPS = 30
W = 1024            # work size; frames are written at 512
PX = 512
BUDGET = 255_000    # under Telegram's 256 KB whichever way it is read

CYAN = (70, 232, 245)
MINT = (60, 240, 190)
WHITE = (255, 255, 255)
RED = (255, 70, 90)
PINK = (255, 120, 190)
GREEN = (60, 235, 140)
NAVY = (8, 20, 34)

TAU = math.tau
_L = None


def layers():
    global _L
    if _L is None:
        _L = rig.build()
    return _L


# ---------------------------------------------------------------- easing
def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(x):
    x = clamp(x)
    return x * x * (3 - 2 * x)


def win(t, a, b):
    """0 before a, ramps to 1 at the middle, back to 0 at b (smooth)."""
    if t <= a or t >= b:
        return 0.0
    u = (t - a) / (b - a)
    return math.sin(math.pi * u) ** 2


def ramp(t, a, b):
    return smooth((t - a) / (b - a)) if b > a else float(t >= a)


def per(t, n=1, ph=0.0):
    """A whole number of cycles a loop, so t=1 draws t=0."""
    return math.sin(TAU * (n * t + ph))


# ---------------------------------------------------------------- face
def _scan(img, color, glow=True):
    """Screen glyph look: scanlines, a soft glow under it."""
    a = np.asarray(img).copy()
    a[1::3, :, 3] = (a[1::3, :, 3] * 0.55).astype(np.uint8)
    im = Image.fromarray(a, "RGBA")
    if not glow:
        return im
    g = Image.new("RGBA", img.size, color + (0,))
    ga = img.split()[3].filter(ImageFilter.GaussianBlur(7))
    g.putalpha(ga.point(lambda v: int(v * 0.85)))
    g.alpha_composite(im)
    return g


def _ell(d, cx, cy, rx, ry, fill):
    d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=fill)


def _star_pts(cx, cy, r, inner=0.45, n=5, rot=-math.pi / 2):
    pts = []
    for i in range(n * 2):
        rr = r if i % 2 == 0 else r * inner
        a = rot + i * math.pi / n
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return pts


def _heart_pts(cx, cy, s, n=60):
    pts = []
    for i in range(n):
        u = TAU * i / n
        x = 16 * math.sin(u) ** 3
        y = -(13 * math.cos(u) - 5 * math.cos(2 * u) - 2 * math.cos(3 * u) - math.cos(4 * u))
        pts.append((cx + x * s / 16, cy + y * s / 16))
    return pts


def draw_eye(d, kind, cx, cy, col, lid=1.0, s=1.0, mirror=False):
    fill = col + (255,)
    if lid < 0.12 and kind in ("happy", "open", "big", "look"):
        d.rounded_rectangle([cx - 26 * s, cy + 4, cx + 26 * s, cy + 12], 4, fill=fill)
        return
    if kind == "happy":   # the picture's own: a dome with a curved-up base
        rx, ry = 30 * s, 34 * s * lid
        top = [(cx + rx * math.cos(a), cy + 14 - ry * math.sin(a) * 1.25)
               for a in np.linspace(0, math.pi, 30)]
        base = [(cx + x, cy + 14 - 9 * s * lid * (1 - (x / rx) ** 2))
                for x in np.linspace(-rx, rx, 20)]
        d.polygon(top + base, fill=fill)
    elif kind in ("open", "look"):
        _ell(d, cx, cy + 4, 22 * s, 28 * s * lid, fill)
    elif kind == "big":
        _ell(d, cx, cy + 2, 30 * s, 34 * s * lid, fill)
        _ell(d, cx - 8 * s, cy - 8 * s, 8 * s, 8 * s * lid, (255, 255, 255, 255))
    elif kind == "ring":
        r = 30 * s
        d.ellipse([cx - r, cy - r + 4, cx + r, cy + r + 4], outline=fill, width=int(11 * s))
    elif kind == "heart":
        d.polygon(_heart_pts(cx, cy + 4, 34 * s), fill=fill)
    elif kind == "star":
        d.polygon(_star_pts(cx, cy + 4, 36 * s), fill=fill)
    elif kind == "gem":
        r = 34 * s
        d.polygon([(cx - r, cy - 6), (cx - r * 0.55, cy - r * 0.75), (cx + r * 0.55, cy - r * 0.75),
                   (cx + r, cy - 6), (cx, cy + r * 1.0)], fill=fill)
        d.line([(cx - r, cy - 6), (cx + r, cy - 6)], fill=(10, 40, 50, 255), width=4)
    elif kind == "x":
        r = 24 * s
        d.line([(cx - r, cy - r + 4), (cx + r, cy + r + 4)], fill=fill, width=int(12 * s))
        d.line([(cx - r, cy + r + 4), (cx + r, cy - r + 4)], fill=fill, width=int(12 * s))
    elif kind == "laugh":  # > <
        r = 24 * s
        k = -1 if mirror else 1
        d.line([(cx - k * r, cy - r + 6), (cx + k * r, cy + 6), (cx - k * r, cy + r + 6)],
               fill=fill, width=int(12 * s), joint="curve")
    elif kind == "sleep":  # a closed eye: a low arc
        d.arc([cx - 28, cy - 14, cx + 28, cy + 26], 15, 165, fill=fill, width=10)
    elif kind == "sad":
        k = -1 if mirror else 1
        rx, ry = 26 * s, 22 * s
        pts = [(cx + rx * math.cos(a), cy + 10 + ry * math.sin(a) * 1.1)
               for a in np.linspace(0, math.pi, 30)]
        pts += [(cx - rx, cy + 10 - 8 * k), (cx + rx, cy + 10 + 8 * k)]
        d.polygon(pts, fill=fill)
    elif kind == "flat":
        d.rounded_rectangle([cx - 28, cy - 2, cx + 28, cy + 10], 5, fill=fill)
    elif kind == "money":
        f = ImageFont.truetype(FONT, int(78 * s))
        d.text((cx, cy + 6), "$", font=f, fill=fill, anchor="mm")
    elif kind == "angry":
        k = -1 if mirror else 1
        d.polygon([(cx - 28, cy - 14 - 10 * k), (cx + 28, cy - 14 + 10 * k),
                   (cx + 26, cy + 22), (cx - 26, cy + 22)], fill=fill)


def draw_mouth(d, kind, cx, cy, col, s=1.0):
    fill = col + (255,)
    if kind == "smile":   # the picture's own half-disc
        d.pieslice([cx - 34 * s, cy - 26 * s, cx + 34 * s, cy + 18 * s], 0, 180, fill=fill)
    elif kind == "open":
        d.chord([cx - 40 * s, cy - 30 * s, cx + 40 * s, cy + 26 * s], 0, 180, fill=fill)
        _ell(d, cx, cy + 12 * s, 16 * s, 7 * s, (255, 140, 190, 255))
    elif kind == "o":
        _ell(d, cx, cy, 15 * s, 18 * s, fill)
    elif kind == "frown":
        d.arc([cx - 30, cy - 4, cx + 30, cy + 34], 200, 340, fill=fill, width=10)
    elif kind == "flat":
        d.rounded_rectangle([cx - 24, cy - 4, cx + 24, cy + 6], 5, fill=fill)
    elif kind == "small":
        d.arc([cx - 18, cy - 18, cx + 18, cy + 8], 20, 160, fill=fill, width=9)
    elif kind == "wavy":
        pts = [(cx + x, cy + 6 * math.sin(x / 7)) for x in range(-28, 29, 2)]
        d.line(pts, fill=fill, width=9, joint="curve")
    elif kind == "grin":
        d.rounded_rectangle([cx - 38, cy - 14, cx + 38, cy + 14], 12, fill=fill)
        for x in (-19, 0, 19):
            d.line([(cx + x, cy - 14), (cx + x, cy + 14)], fill=(10, 40, 50, 255), width=4)


def face(spec):
    """spec: eyes, eyeR, mouth, col, lid, lidR, look (dx,dy), s, blush."""
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = spec.get("col", CYAN)
    lx, ly = spec.get("look", (0, 0))
    s = spec.get("s", 1.0)
    (ax, ay), (bx, by) = rig.FACE["eyeL"], rig.FACE["eyeR"]
    draw_eye(d, spec.get("eyes", "happy"), ax + lx, ay + ly, col, spec.get("lid", 1), s)
    draw_eye(d, spec.get("eyeR", spec.get("eyes", "happy")), bx + lx, by + ly, col,
             spec.get("lidR", spec.get("lid", 1)), s, mirror=True)
    mx, my = rig.FACE["mouth"]
    m = spec.get("mouth", "smile")
    if m:
        draw_mouth(d, m, mx + lx * 0.6, my + ly * 0.5, col, spec.get("ms", 1.0))
    if spec.get("blush", True):
        bc = PINK if spec.get("pink") else col
        for (x, y) in (rig.FACE["blushL"], rig.FACE["blushR"]):
            for k in range(3):
                d.line([(x - 10 + k * 9 + lx, y + 6), (x - 4 + k * 9 + lx, y - 6)], fill=bc + (230,), width=4)
    x0, y0, x1, y1 = rig.SCREEN
    clip = Image.new("L", (W, W), 0)
    ImageDraw.Draw(clip).rounded_rectangle([x0 + 8, y0 + 8, x1 - 8, y1 - 8], 40, fill=255)
    img.putalpha(ImageChops.multiply(img.split()[3], clip))
    return _scan(img, col)


# ---------------------------------------------------------------- figure
def affine(src, M, size=(W, W)):
    """Draw src through the 3x3 matrix M (src -> dst)."""
    inv = np.linalg.inv(M)
    return src.transform(size, Image.AFFINE, tuple(inv[:2].ravel()), resample=Image.BICUBIC)


def T(x, y):
    return np.array([[1, 0, x], [0, 1, y], [0, 0, 1]], float)


def R(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]], float)


def S(sx, sy=None):
    return np.array([[sx, 0, 0], [0, sy if sy is not None else sx, 0], [0, 0, 1]], float)


def about(p, M):
    return T(*p) @ M @ T(-p[0], -p[1])


PLACE = T(512, 856) @ S(0.84) @ T(-570, -rig.FEET[1])   # feet at y 842, figure centred


def figure(p, fc):
    """p: arm (deg, + lifts the hand outward), head (deg), dx, dy (px at 1024),
    rot (deg), sx, sy (squash about the feet), lean (shear)."""
    L = layers()
    fig = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    fig.alpha_composite(L["body"])
    head = (L["head_orig"] if fc is None else L["head"]).copy()
    if fc is not None:
        head.alpha_composite(fc)
    hm = about(rig.NECK, R(p.get("head", 0)) )
    hm = T(p.get("hx", 0), p.get("hy", 0)) @ hm
    fig.alpha_composite(affine(head, hm))
    fig.alpha_composite(affine(L["arm"], about(rig.ELBOW, R(p.get("arm", 0)))))
    if p.get("chest", 0) > 0:
        g = Image.new("RGBA", (W, W), (0, 0, 0, 0))
        k = p["chest"]
        ImageDraw.Draw(g).ellipse([512 - 70, 538 - 55, 512 + 70, 538 + 55], fill=CYAN + (int(220 * k),))
        fig = Image.alpha_composite(fig, g.filter(ImageFilter.GaussianBlur(26)))
    body = T(p.get("dx", 0), p.get("dy", 0)) @ about((512, 560), S(p.get("zoom", 1))) @ about(rig.FEET, R(p.get("rot", 0)) @ S(p.get("sx", 1), p.get("sy", 1)))
    return affine(fig, PLACE @ body), PLACE @ body


def at(M, x, y):
    v = M @ np.array([x, y, 1.0])
    return v[0], v[1]


# ---------------------------------------------------------------- effects
def fade(img, r=460, c=(512, 470)):
    """Light behind the robot dies off before the sticker's edge: a sticker
    is a cut-out, not a square."""
    yy, xx = np.mgrid[:W, :W]
    k = np.clip(1 - (np.hypot(xx - c[0], yy - c[1]) - r * 0.55) / (r * 0.45), 0, 1) ** 1.5
    a = np.asarray(img.split()[3]).astype(float) * k
    img.putalpha(Image.fromarray(a.astype(np.uint8)))
    return img


def glow_layer(draw_fn, blur=10, strength=1.0):
    base = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(base))
    g = base.filter(ImageFilter.GaussianBlur(blur))
    if strength != 1:
        g.putalpha(g.split()[3].point(lambda v: min(255, int(v * strength))))
    g.alpha_composite(base)
    return g


def sparkle(d, x, y, r, col=WHITE, a=255):
    if r <= 0.5 or a <= 0:
        return
    pts = []
    for i in range(8):
        rr = r if i % 2 == 0 else r * 0.22
        ang = i * math.pi / 4
        pts.append((x + rr * math.cos(ang), y + rr * math.sin(ang)))
    d.polygon(pts, fill=col + (int(a),))


def heart(d, x, y, s, col=PINK, a=255):
    if s > 0.5:
        d.polygon(_heart_pts(x, y, s), fill=col + (int(a),))


def token(d, x, y, r, a=255, turn=1.0):
    """The Dexvra token: dark glass, a lit rim, the gem."""
    if r <= 1:
        return
    rx = max(2, r * abs(turn))
    d.ellipse([x - rx, y - r, x + rx, y + r], fill=(14, 34, 48, int(a)), outline=CYAN + (int(a),), width=max(2, int(r * 0.16)))
    g = r * 0.5 * abs(turn)
    d.polygon([(x - g, y - g * 0.2 / max(abs(turn), .2) * 0 - r * 0.12), (x - g * 0.55, y - r * 0.45),
               (x + g * 0.55, y - r * 0.45), (x + g, y - r * 0.12), (x, y + r * 0.5)], fill=MINT + (int(a),))


def note(d, x, y, size, col, a=255, double=False):
    """A music note, drawn: the brand font has no music glyph."""
    if a <= 0:
        return
    s = size / 60
    al = int(a)
    hs = [(x - 14 * s, y + 18 * s)] + ([(x + 22 * s, y + 10 * s)] if double else [])
    for hx, hy in hs:
        d.ellipse([hx - 12 * s, hy - 9 * s, hx + 12 * s, hy + 9 * s], fill=col + (al,), outline=NAVY + (al,), width=max(1, int(3 * s)))
        d.line([(hx + 10 * s, hy), (hx + 10 * s, hy - 46 * s)], fill=col + (al,), width=max(2, int(6 * s)))
    if double:
        d.line([(hs[0][0] + 10 * s, hs[0][1] - 46 * s), (hs[1][0] + 10 * s, hs[1][1] - 46 * s)], fill=col + (al,), width=max(2, int(9 * s)))
    else:
        tx, ty = hs[0][0] + 10 * s, hs[0][1] - 46 * s
        d.line([(tx, ty), (tx + 16 * s, ty + 14 * s), (tx + 14 * s, ty + 26 * s)], fill=col + (al,), width=max(2, int(6 * s)), joint="curve")


def text(d, x, y, s, size, col, a=255, stroke=0, anchor="mm"):
    f = ImageFont.truetype(FONT, int(size))
    d.text((x, y), s, font=f, fill=col + (int(a),), anchor=anchor,
           stroke_width=stroke, stroke_fill=NAVY + (int(a),))


def caption(img, words, t, mode="hop", col=None, beats=4):
    """The English caption at the foot, letters moving with the beat. Frame 0
    always has every letter in place."""
    size = 118 if len(words) <= 6 else 96 if len(words) <= 9 else 80
    f = ImageFont.truetype(FONT, size)
    widths = [f.getlength(ch) for ch in words]
    total = sum(widths)
    if total > 940:
        size = int(size * 940 / total)
        f = ImageFont.truetype(FONT, size)
        widths = [f.getlength(ch) for ch in words]
        total = sum(widths)
    x = 512 - total / 2
    y0 = 938
    layer = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    for i, ch in enumerate(words):
        cx = x + widths[i] / 2
        x += widths[i]
        if ch == " ":
            continue
        dy, sc, rot = 0.0, 1.0, 0.0
        ph = i / max(1, len(words))
        if mode == "hop":
            v = per(t, beats, -ph * 0.5)
            dy = -14 * max(0, v)
        elif mode == "swell":
            sc = 1 + 0.10 * max(0, per(t, beats, -ph * 0.4))
        elif mode == "shake":
            dy = 5 * per(t, 9, ph)
            rot = 5 * per(t, 7, ph * 1.7)
        elif mode == "droop":
            k = win(t, 0.35 + ph * 0.2, 0.85 + ph * 0.1)
            dy = 30 * k
            rot = (12 if i % 2 else -12) * k
        elif mode == "float":
            dy = -8 * per(t, 1, -ph)
        elif mode == "flash":
            sc = 1 + 0.06 * max(0, per(t, beats))
        cw = int(widths[i] * 1.6 + 60)
        ch_img = Image.new("RGBA", (cw, int(size * 1.9)), (0, 0, 0, 0))
        cd = ImageDraw.Draw(ch_img)
        cx2, cy2 = cw / 2, size * 0.95
        cd.text((cx2, cy2), ch, font=f, anchor="mm", fill=(255, 255, 255, 255),
                stroke_width=int(size * 0.12), stroke_fill=NAVY + (255,))
        # gradient fill: brand mint -> cyan (or the sticker's own colour)
        mask = Image.new("L", ch_img.size, 0)
        ImageDraw.Draw(mask).text((cx2, cy2), ch, font=f, anchor="mm", fill=255)
        top, bot = (col or MINT), (col or (40, 200, 255))
        grad = Image.new("RGBA", ch_img.size)
        gd = ImageDraw.Draw(grad)
        for yy in range(ch_img.size[1]):
            u = clamp((yy - cy2 + size * 0.45) / (size * 0.9))
            c = tuple(int(top[k] + (bot[k] - top[k]) * u) for k in range(3))
            gd.line([(0, yy), (cw, yy)], fill=c + (255,))
        ch_img.paste(grad, (0, 0), mask)
        hl = Image.new("L", ch_img.size, 0)   # a gloss on the top half
        ImageDraw.Draw(hl).rectangle([0, 0, cw, cy2 - size * 0.05], fill=70)
        ch_img.paste((255, 255, 255, 255), (0, 0), ImageChops.multiply(mask, hl))
        if sc != 1 or rot:
            ch_img = ch_img.resize((int(cw * sc), int(ch_img.size[1] * sc)), Image.BICUBIC).rotate(rot, Image.BICUBIC, expand=False)
        layer.alpha_composite(ch_img, (int(cx - ch_img.size[0] / 2), int(y0 + dy - ch_img.size[1] / 2)))
    img.alpha_composite(layer)


# ---------------------------------------------------------------- stickers
# A NEW set: none of the old Dexbot stickers' moments or captions. Most of
# these use the visor as what it is, a screen: it types, scrolls, loads,
# glitches and shows words, not only eyes.

def blink(t, at_=0.55, w=0.05):
    return 1 - win(t, at_ - w, at_ + w) * 0.98


def screen_layer(draw_fn, col=CYAN):
    """Something on the visor screen other than a face: clipped, scanlined, glowing."""
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(img))
    x0, y0, x1, y1 = rig.SCREEN
    clip = Image.new("L", (W, W), 0)
    ImageDraw.Draw(clip).rounded_rectangle([x0 + 8, y0 + 8, x1 - 8, y1 - 8], 40, fill=255)
    img.putalpha(ImageChops.multiply(img.split()[3], clip))
    return _scan(img, col)


SCX, SCY = (rig.SCREEN[0] + rig.SCREEN[2]) / 2, (rig.SCREEN[1] + rig.SCREEN[3]) / 2


def st_hifren(t):
    """HI FREN: the screen types HI!, then turns into a face; a wave."""
    typed = "HI!"[: int(clamp(t / 0.3) * 3 + 0.999)] if t < 0.45 else None
    p = dict(arm=16 * per(t, 3), head=5 * per(t, 1), dy=-10 * max(0, per(t, 2)))
    if t < 0.45 and t > 0.0:
        fc = screen_layer(lambda d: text(d, SCX, SCY + 4, typed + ("_" if per(t, 6) > 0 else ""), 96, CYAN))
    else:
        fc = face(dict(eyes="happy", mouth="smile", lid=blink(t, .8)))
    fig, M = figure(p, fc)
    def hand(d):
        for i in range(3):
            u = (t * 1.5 + i / 3) % 1
            x, y = at(M, 830 + 40 * i, 290 - 60 * u)
            d.arc([x - 20 - 30 * u, y - 20 - 30 * u, x + 20 + 30 * u, y + 20 + 30 * u], 200, 340,
                  fill=WHITE + (int(220 * (1 - u)),), width=6)
    return None, fig, glow_layer(hand, 4), ("HI FREN", "hop", None, 3)


def st_wen(t):
    """WEN LISTING?: foot-tapping impatience, a clock that spins, eyes glance sideways."""
    tap = max(0, per(t, 6))
    look = (14 * per(t, 1), -4)
    p = dict(dy=-6 * tap, rot=1.5 * per(t, 1), head=-5 * per(t, 1), arm=12 + 4 * per(t, 6))
    fc = face(dict(eyes="look", eyeR="look", mouth="flat", look=look, lid=0.7, blush=False))
    fig, M = figure(p, fc)
    def clock(d):
        cx, cy = at(M, 790, 150)
        d.ellipse([cx - 52, cy - 52, cx + 52, cy + 52], fill=(14, 34, 48, 245), outline=CYAN + (255,), width=8)
        for k in range(12):
            a = k * TAU / 12
            d.line([(cx + 38 * math.cos(a), cy + 38 * math.sin(a)), (cx + 46 * math.cos(a), cy + 46 * math.sin(a))], fill=CYAN + (200,), width=4)
        a = TAU * t * 2 - math.pi / 2
        d.line([(cx, cy), (cx + 36 * math.cos(a), cy + 36 * math.sin(a))], fill=WHITE + (255,), width=6)
        a2 = TAU * t / 6 - math.pi / 2
        d.line([(cx, cy), (cx + 24 * math.cos(a2), cy + 24 * math.sin(a2))], fill=MINT + (255,), width=8)
        for i in range(2):
            u = (t * 2 + i / 2) % 1
            text(d, cx + 70 + 20 * u, cy - 50 - 40 * u, "?", 54, CYAN, 255 * win(u, 0, 1), stroke=6)
    return None, fig, glow_layer(clock, 5, 0.7), ("WEN LISTING?", "float", None, 1)


def st_dyor(t):
    """DYOR: the screen runs a scan: a radar sweep, numbers, then a check."""
    done = win(t, 0.72, 1.0)
    p = dict(head=4 * per(t, 1), arm=10 * per(t, 2), dy=-14 * done)
    def scr(d):
        if done > 0.2:
            draw_eye(d, "happy", rig.FACE["eyeL"][0], rig.FACE["eyeL"][1], MINT)
            draw_eye(d, "happy", rig.FACE["eyeR"][0], rig.FACE["eyeR"][1], MINT)
            draw_mouth(d, "smile", *rig.FACE["mouth"], MINT)
            return
        cx, cy = SCX - 40, SCY + 4
        for r in (30, 55, 80):
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=CYAN + (150,), width=3)
        a = TAU * t * 3
        d.pieslice([cx - 80, cy - 80, cx + 80, cy + 80], math.degrees(a) - 40, math.degrees(a), fill=CYAN + (150,))
        d.line([(cx, cy), (cx + 80 * math.cos(a), cy + 80 * math.sin(a))], fill=WHITE + (255,), width=4)
        f = ImageFont.truetype(FONT, 22)
        for i in range(4):
            v = int(abs(math.sin(i * 7.1 + t * 40)) * 999)
            d.text((SCX + 60, cy - 54 + 30 * i), f"{v:03d}", font=f, fill=CYAN + (255,))
    fc = screen_layer(scr, MINT if done > 0.2 else CYAN)
    fig, M = figure(p, fc)
    def chk(d):
        if done > 0:
            x, y = at(M, 800, 170)
            r = 46 * done
            d.ellipse([x - r, y - r, x + r, y + r], fill=MINT + (int(255 * done),))
            d.line([(x - r * 0.45, y), (x - r * 0.1, y + r * 0.35), (x + r * 0.5, y - r * 0.35)], fill=NAVY + (255,), width=max(1, int(10 * done)), joint="curve")
    return None, fig, glow_layer(chk, 6), ("DYOR", "swell", MINT, 2)


def st_sendit(t):
    """SEND IT: a wind-up, then it lunges at the lens with a speed burst."""
    wind = win(t, 0.02, 0.3)
    lunge = win(t, 0.28, 0.72)
    sc = 1 + 0.22 * lunge - 0.05 * wind
    p = dict(zoom=sc, dy=30 * wind + 20 * lunge, rot=-5 * wind + 3 * lunge, arm=-8 * wind + 30 * lunge, head=-4 * wind)
    fc = face(dict(eyes="angry" if wind > .1 or lunge > .1 else "big", mouth="grin" if lunge > .1 else "smile", blush=False))
    fig, M = figure(p, fc)
    def burst(d):
        cx, cy = 512, 470
        rnd = random.Random(11)
        for i in range(26):
            a = rnd.uniform(0, TAU)
            r0 = 230 + 300 * lunge
            ln = 60 + 160 * lunge
            al = 230 * lunge
            d.line([(cx + r0 * math.cos(a), cy + r0 * math.sin(a)), (cx + (r0 + ln) * math.cos(a), cy + (r0 + ln) * math.sin(a))],
                   fill=(CYAN if i % 2 else WHITE) + (int(al),), width=7)
    back = fade(glow_layer(burst, 4, 0.7), 470)
    return back, fig, None, ("SEND IT", "shake", None, 4)


def st_based(t):
    """BASED: shades slide down onto the screen, a slow cool nod, a glint."""
    slide = ramp(t, 0.05, 0.3) if t < 0.85 else 1 - ramp(t, 0.85, 1.0)
    nod = max(0, per(t, 2, .25))
    p = dict(head=-2 + 4 * nod, hy=6 * nod, rot=1 * per(t, 1), arm=14)
    def scr(d):
        draw_eye(d, "flat", rig.FACE["eyeL"][0], rig.FACE["eyeL"][1], CYAN)
        draw_eye(d, "flat", rig.FACE["eyeR"][0], rig.FACE["eyeR"][1], CYAN)
        draw_mouth(d, "small", *rig.FACE["mouth"], CYAN)
    fc = screen_layer(scr)
    # the shades sit ON the screen glass, so they are not scanlined
    sh = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    yo = -140 * (1 - slide)
    (ax, ay), (bx, by) = rig.FACE["eyeL"], rig.FACE["eyeR"]
    for cx in (ax, bx):
        lens = [(cx - 56, ay - 24 + yo), (cx + 56, ay - 24 + yo), (cx + 44, ay + 36 + yo), (cx - 44, ay + 36 + yo)]
        sd.polygon(lens, fill=(20, 26, 40, 255))
        sd.line(lens + [lens[0]], fill=CYAN + (255,), width=6)
        sd.polygon([(cx - 40, ay - 16 + yo), (cx - 14, ay - 16 + yo), (cx - 34, ay + 26 + yo), (cx - 46, ay + 26 + yo)], fill=(160, 230, 255, 150))
    sd.rectangle([ax + 54, ay - 20 + yo, bx - 54, ay - 8 + yo], fill=CYAN + (255,))
    x0, y0, x1, y1 = rig.SCREEN
    clip = Image.new("L", (W, W), 0)
    ImageDraw.Draw(clip).rounded_rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], 40, fill=255)
    sh.putalpha(ImageChops.multiply(sh.split()[3], clip))
    fc.alpha_composite(sh)
    fig, M = figure(p, fc)
    def glint(d):
        g = win(t, 0.32, 0.5)
        x, y = at(M, 455, 290)
        sparkle(d, x, y, 46 * g)
    return None, fig, glow_layer(glint, 6), ("BASED", "swell", None, 2)


def st_fomo(t):
    """FOMO: eyes dart, sweat flies, the body jitters, charts zoom past."""
    dart = 1 if (t * 6) % 2 < 1 else -1
    p = dict(dx=6 * per(t, 15), rot=2 * per(t, 11), head=4 * per(t, 9), arm=20 + 10 * per(t, 8), sy=1 + 0.01 * per(t, 15))
    fc = face(dict(eyes="ring", mouth="wavy", look=(14 * dart, 0), s=0.85, blush=False))
    fig, M = figure(p, fc)
    def fx(d):
        for i in range(4):
            u = (t * 2 + i / 4) % 1
            side = -1 if i % 2 else 1
            x, y = at(M, 512 + side * (230 + 120 * u), 140 - 60 * u + 200 * u * u)
            d.ellipse([x - 9, y - 12, x + 9, y + 10], fill=(140, 210, 255, int(255 * (1 - u))))
            d.polygon([(x - 8, y - 4), (x + 8, y - 4), (x, y - 26)], fill=(140, 210, 255, int(255 * (1 - u))))
        for i, wd in enumerate(["+300%", "+900%"]):
            u = (t + i / 2) % 1
            text(d, -60 + 1150 * u, 200 + 440 * i, wd, 76, GREEN, 255 * win(u, 0.05, 0.95), stroke=6)
    return None, fig, glow_layer(fx, 3, 0.6), ("FOMO", "shake", None, 4)


def st_ngmi(t):
    """NGMI: the screen fades grey, a slow head shake, a sigh."""
    p = dict(head=7 * per(t, 1), rot=-1 + 1 * per(t, 1), arm=30, sy=1 - 0.02 * (0.5 - 0.5 * per(t, 1, .25)))
    grey = (190, 205, 218)
    fc = face(dict(eyes="flat", mouth="frown", col=grey, blush=False, look=(0, 6)))
    fig, M = figure(p, fc)
    def sigh(d):
        u = (t * 1.0) % 1
        x, y = at(M, 600 + 60 * u, 390 - 40 * u)
        for k in range(3):
            d.ellipse([x + k * 26 - 12, y - 12 + 6 * math.sin(TAU * u + k), x + k * 26 + 12, y + 12 + 6 * math.sin(TAU * u + k)],
                      fill=(200, 210, 220, int(200 * win(u, 0, 1))))
    return None, fig, glow_layer(sigh, 4), ("NGMI", "droop", grey, 2)


def st_alpha(t):
    """ALPHA: the screen goes full hacker, code rains down it, then a wink."""
    reveal = win(t, 0.68, 1.0)
    p = dict(head=3 * per(t, 1), arm=8 * per(t, 2), dy=-10 * reveal)
    def code(d):
        if reveal > 0.25:
            draw_eye(d, "happy", rig.FACE["eyeL"][0], rig.FACE["eyeL"][1], GREEN)
            draw_eye(d, "flat", rig.FACE["eyeR"][0], rig.FACE["eyeR"][1], GREEN)
            draw_mouth(d, "smile", *rig.FACE["mouth"], GREEN)
            return
        f = ImageFont.truetype(os.path.join(ROOT, "bot", "assets", "fonts", "JetBrainsMono-800.ttf"), 22)
        rnd = random.Random(4)
        x0, y0, x1, y1 = rig.SCREEN
        for col in range(12):
            x = x0 + 18 + col * 21
            sp = rnd.uniform(0.6, 1.4)
            off = rnd.random()
            for row in range(9):
                y = y0 + ((row * 22 + (t * 3 * sp + off) * 198) % 198)
                ch = "0123456789ABCDEF$"[(col * 7 + row * 3 + int(t * 30)) % 17]
                d.text((x, y), ch, font=f, fill=GREEN + (int(120 + 135 * (row % 3 == 0)),))
    fc = screen_layer(code, GREEN)
    fig, M = figure(p, fc)
    return None, fig, None, ("ALPHA", "flash", GREEN, 2)


def st_nothing(t):
    """PROBABLY NOTHING: it whistles, looks away; notes float off."""
    p = dict(rot=2 * per(t, 1), head=-6 + 3 * per(t, 2), arm=18 + 6 * per(t, 2), dx=4 * per(t, 1))
    fc = face(dict(eyes="happy", lid=0.55, mouth="o", ms=0.7, look=(18, -10), blush=True))
    fig, M = figure(p, fc)
    def notes(d):
        for i in range(3):
            u = (t + i / 3) % 1
            x, y = at(M, 640 + 160 * u, 380 - 300 * u + 20 * math.sin(TAU * u * 2))
            note(d, x, y, 64, CYAN, 255 * win(u, 0, 1), double=bool(i % 2))
    lay = glow_layer(notes, 5)
    return None, fig, lay, ("PROBABLY NOTHING", "float", None, 1)


def st_vibing(t):
    """VIBING: a side-step dance, disco light, music notes."""
    step = per(t, 2)
    bounce = abs(per(t, 4))
    p = dict(dx=40 * step, rot=-6 * step, head=8 * step, dy=-16 * bounce, sy=1 + 0.03 * bounce, sx=1 - 0.02 * bounce, arm=22 * per(t, 4))
    fc = face(dict(eyes="happy", mouth="open", lid=0.8 + 0.2 * bounce, pink=True))
    fig, M = figure(p, fc)
    def disco(d):
        cx, cy = 512, 470
        for i in range(8):
            a = TAU * (i / 8 + t / 8 * 1)
            c = [CYAN, PINK, MINT, (120, 160, 255)][i % 4]
            d.polygon([(cx, cy - 60), (cx + 520 * math.cos(a - .12), cy + 520 * math.sin(a - .12)), (cx + 520 * math.cos(a + .12), cy + 520 * math.sin(a + .12))],
                      fill=c + (60,))
    back = fade(glow_layer(disco, 14), 450)
    def notes(d):
        for i in range(4):
            u = (t + i / 4) % 1
            side = -1 if i % 2 else 1
            note(d, 512 + side * (260 + 60 * u), 640 - 480 * u, 60 + 10 * (i % 2), [CYAN, PINK][i % 2], 255 * win(u, 0, 1), double=bool(i % 2))
    return back, fig, glow_layer(notes, 4), ("VIBING", "hop", None, 4)


def st_congrats(t):
    """CONGRATS: fireworks pop, it claps its hand up, gleeful eyes."""
    p = dict(arm=22 * max(0, per(t, 4)), dy=-14 * max(0, per(t, 2)), head=3 * per(t, 2))
    fc = face(dict(eyes="star", mouth="open", s=1 + 0.08 * max(0, per(t, 4)), col=MINT))
    fig, M = figure(p, fc)
    def fw(d):
        for j, (cx, cy, ph, c) in enumerate([(230, 180, 0.0, PINK), (800, 150, 0.33, CYAN), (520, 70, 0.66, MINT)]):
            u = (t + ph) % 1
            r = 170 * smooth(u * 1.4)
            al = 255 * (1 - u) ** 1.2
            for k in range(12):
                a = k * TAU / 12
                d.ellipse([cx + r * math.cos(a) - 7, cy + r * math.sin(a) + 40 * u * u - 7, cx + r * math.cos(a) + 7, cy + r * math.sin(a) + 40 * u * u + 7],
                          fill=c + (int(al),))
            sparkle(d, cx, cy, 30 * win(u, 0, 0.3))
    back = glow_layer(fw, 6)
    return back, fig, None, ("CONGRATS!", "hop", PINK, 4)


def st_ok(t):
    """OK: the whole screen becomes a big OK, a firm nod."""
    nod = max(0, per(t, 2, .25))
    p = dict(head=6 * nod, hy=8 * nod, arm=10 + 6 * nod)
    show = 0.1 < t < 0.85
    if show:
        fc = screen_layer(lambda d: text(d, SCX, SCY + 4, "OK", 120 + 10 * nod, MINT), MINT)
    else:
        fc = face(dict(eyes="happy", mouth="smile"))
    fig, M = figure(p, fc)
    return None, fig, None, ("OK", "swell", MINT, 2)


def st_no(t):
    """NO: the screen flashes a red NO, the head shakes hard."""
    p = dict(head=12 * per(t, 4), rot=2 * per(t, 4), arm=-6 + 30 * win(t, 0.1, 0.9))
    show = 0.06 < t < 0.9
    if show:
        fc = screen_layer(lambda d: text(d, SCX, SCY + 4, "NO", 120, RED), RED)
    else:
        fc = face(dict(eyes="angry", mouth="flat", col=RED, blush=False))
    fig, M = figure(p, fc)
    def ring(d):
        k = max(0, per(t, 4)) ** 2
        cx, cy = at(M, 512, 460)
        d.ellipse([cx - 360, cy - 360, cx + 360, cy + 360], fill=RED + (int(80 * k),))
    return fade(glow_layer(ring, 30), 430), fig, None, ("NO", "shake", RED, 4)


def st_brb(t):
    """BRB: it glitches into slices and beams out, then beams back in."""
    gone = win(t, 0.25, 0.85)
    p = dict(arm=16 * per(t, 2) * (1 - gone), head=3 * per(t, 1))
    fc = face(dict(eyes="happy", mouth="smile", lid=blink(t, .12)))
    fig, M = figure(p, fc)
    if gone > 0.01:   # slice it sideways and thin it out
        a = np.asarray(fig).copy()
        rnd = random.Random(int(t * 1000))
        for y in range(0, W, 16):
            sh = int(rnd.uniform(-1, 1) * 90 * gone)
            a[y:y + 16] = np.roll(a[y:y + 16], sh, axis=1)
        keep = 1 - smooth(clamp((gone - 0.15) / 0.6))
        a[..., 3] = (a[..., 3] * keep).astype(np.uint8)
        fig = Image.fromarray(a, "RGBA")
    def beam(d):
        k = win(t, 0.2, 0.9)
        cx = 512
        for j in range(10):
            w = 150 - j * 14
            d.rectangle([cx - w, 0, cx + w, 900], fill=CYAN + (int(16 * k),))
        for i in range(6):
            u = (t * 2 + i / 6) % 1
            y = 900 - 900 * u
            sparkle(d, cx - 120 + 48 * i, y, 16 * k)
    back = fade(glow_layer(beam, 40), 460)
    return back, fig, None, ("BRB", "flash", None, 2)


def st_loading(t):
    """LOADING...: a progress bar fills on the screen, then it boots up happy."""
    prog = ramp(t, 0.0, 0.7)
    up = win(t, 0.72, 1.0)
    p = dict(head=2 * per(t, 1), arm=8 * per(t, 2) + 20 * up, dy=-20 * up, sy=1 + 0.03 * up)
    def scr(d):
        if up > 0.2 or t == 0:
            draw_eye(d, "big", rig.FACE["eyeL"][0], rig.FACE["eyeL"][1], CYAN)
            draw_eye(d, "big", rig.FACE["eyeR"][0], rig.FACE["eyeR"][1], CYAN)
            draw_mouth(d, "open", *rig.FACE["mouth"], CYAN)
            return
        x0, y0, x1, y1 = SCX - 100, SCY + 10, SCX + 100, SCY + 40
        d.rounded_rectangle([x0, y0, x1, y1], 10, outline=CYAN + (255,), width=4)
        d.rounded_rectangle([x0 + 6, y0 + 6, x0 + 6 + (x1 - x0 - 12) * prog, y1 - 6], 6, fill=CYAN + (255,))
        f = ImageFont.truetype(FONT, 34)
        d.text((SCX, SCY - 30), f"{int(prog * 100)}%", font=f, fill=CYAN + (255,), anchor="mm")
        a = TAU * t * 3
        for k in range(8):
            aa = a + k * TAU / 8
            d.ellipse([SCX - 90 + 14 * math.cos(aa) - 3, SCY - 30 + 14 * math.sin(aa) - 3, SCX - 90 + 14 * math.cos(aa) + 3, SCY - 30 + 14 * math.sin(aa) + 3],
                      fill=CYAN + (int(80 + 175 * k / 8),))
    fc = screen_layer(scr)
    fig, M = figure(p, fc)
    def pop(d):
        for i in range(6):
            a = i * TAU / 6
            x, y = at(M, 512 + 320 * math.cos(a), 300 + 260 * math.sin(a))
            sparkle(d, x, y, 26 * up)
    return None, fig, glow_layer(pop, 6), ("LOADING...", "float", None, 1)


def hand_at(p, M, x=790, y=350):
    """Where a point on the waving forearm is, after the arm and the body moved."""
    v = M @ about(rig.ELBOW, R(p.get("arm", 0))) @ np.array([x, y, 1.0])
    return v[0], v[1]


def ticket(d, x, y, w, h, rot, label, col=GREEN):
    """A BUY card: a lit green ticket with its word on it."""
    c, s_ = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    def P(px, py):
        return (x + px * c - py * s_, y + px * s_ + py * c)
    pts = [P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)]
    d.polygon(pts, fill=(14, 60, 40, 255))
    d.line(pts + [pts[0]], fill=GREEN + (255,), width=8)
    inner = [P(-w / 2 + 14, -h / 2 + 14), P(w / 2 - 14, -h / 2 + 14), P(w / 2 - 14, h / 2 - 14), P(-w / 2 + 14, h / 2 - 14)]
    d.line(inner + [inner[0]], fill=GREEN + (120,), width=3)
    tl = Image.new("RGBA", (int(w), int(h)), (0, 0, 0, 0))
    text(ImageDraw.Draw(tl), w / 2, h / 2, label, h * 0.5, WHITE, 255, stroke=4)
    return tl, rot


def st_aped(t):
    """APED!: a crouch, a leap at the lens, $ eyes, Dexvra tokens splash out."""
    crouch = win(t, 0.02, 0.2)
    leap = win(t, 0.16, 0.6)
    land = win(t, 0.56, 0.72)
    p = dict(zoom=1 + 0.16 * leap, dy=22 * crouch - 30 * leap + 10 * land,
             sy=1 - 0.1 * crouch + 0.06 * win(t, 0.16, 0.32) - 0.07 * land, sx=1 + 0.06 * crouch + 0.05 * land,
             arm=-6 * crouch + 34 * leap, rot=-4 * crouch + 5 * leap, head=-3 * leap + 2 * per(t, 2))
    eyes = "money" if leap > 0.25 or land > 0.1 else "happy"
    fc = face(dict(eyes=eyes, mouth="grin" if eyes == "money" else "smile", col=GREEN if eyes == "money" else CYAN,
                   s=1 + 0.12 * leap, blush=eyes != "money"))
    fig, M = figure(p, fc)
    rnd = random.Random(21)
    coins = [(rnd.uniform(0, TAU), rnd.uniform(260, 430), rnd.uniform(0, 1)) for _ in range(14)]
    def splash(d):
        u = (t - 0.42) / 0.55
        if 0 <= u <= 1:
            ox, oy = at(M, 512, 560)
            for a, sp, ph in coins:
                x = ox + math.cos(a) * sp * smooth(u) * 1.1
                y = oy + math.sin(a) * sp * smooth(u) * 0.8 + 260 * u * u
                token(d, x, y, 42, 255 * (1 - u) ** 0.6, turn=math.cos(TAU * (2 * u + ph)))
            r = 120 + 380 * smooth(u)
            d.ellipse([ox - r, oy - r * 0.8, ox + r, oy + r * 0.8], outline=GREEN + (int(220 * (1 - u)),), width=10)
    fx = glow_layer(splash, 6)
    def dust(d):
        k = land
        cx, cy = at(M, 512, 965)
        d.ellipse([cx - 260 * (0.6 + k), cy - 26, cx + 260 * (0.6 + k), cy + 26], fill=GREEN + (int(140 * k),))
    back = glow_layer(dust, 14)
    return back, fig, fx, ("APED!", "hop", GREEN, 4)


def st_wenmoon(t):
    """WEN MOON?: surfing a rocket, a shaky climb, eyes on the moon, the stars streaking past."""
    bob = per(t, 2)
    tilt = -8 + 3 * per(t, 1)
    p = dict(zoom=0.84, dy=-190 + 14 * bob + 3 * per(t, 15), rot=tilt + 1.2 * per(t, 13), arm=-10 + 6 * per(t, 4), head=-6 + 3 * per(t, 1),
             sx=1, sy=1 + 0.015 * bob)
    blinkk = blink(t, 0.62)
    fc = face(dict(eyes="big", mouth="o" if per(t, 1) > 0.4 else "smile", look=(14, -12), lid=blinkk, ms=0.8))
    fig, M = figure(p, fc)
    def rocket(d):
        # the rocket under the boots, in the robot's own frame so it tilts with it
        def P(x, y):
            return at(M, x, y)
        body = [P(250, 960), P(760, 960), P(880, 1010), P(760, 1060), P(250, 1060)]
        for k, (col, w, h) in enumerate([((40, 160, 255), 70, 220), (CYAN, 52, 170), (WHITE, 28, 100)]):
            fl = h * (1 + 0.16 * per(t, 10, k * .3))
            a0, a1 = P(255, 1010 - w), P(255, 1010 + w)
            tip = P(255 - fl, 1010)
            mid1, mid2 = P(255 - fl * 0.55, 1010 - w * 0.4), P(255 - fl * 0.55, 1010 + w * 0.4)
            d.polygon([a0, mid1, tip, mid2, a1], fill=col + (235,))
        d.polygon(body, fill=(26, 38, 54, 255))
        d.line(body + [body[0]], fill=CYAN + (255,), width=8)
        d.polygon([P(360, 960), P(300, 890), P(440, 960)], fill=(26, 38, 54, 255), outline=CYAN + (255,))
        d.polygon([P(360, 1060), P(300, 1130), P(440, 1060)], fill=(26, 38, 54, 255), outline=CYAN + (255,))
        wx, wy = P(640, 1010)
        d.ellipse([wx - 30, wy - 30, wx + 30, wy + 30], fill=(120, 220, 255, 255), outline=WHITE + (255,), width=5)
    front = glow_layer(rocket, 10, 0.8)
    def sky(d):
        rnd = random.Random(9)
        for i in range(16):
            y = rnd.uniform(60, 900)
            ln = rnd.uniform(60, 180)
            u = (t * 2 + rnd.random()) % 1
            x = 1150 - 1500 * u
            d.line([(x, y), (x + ln, y + ln * 0.15)], fill=WHITE + (int(150 * win(u, 0, 1)),), width=5)
        mx, my = 860, 130   # the moon, with a Dexvra token on it like a flag
        d.ellipse([mx - 80, my - 80, mx + 80, my + 80], fill=(215, 230, 250, 255))
        for (ox, oy, r) in [(-28, -20, 16), (24, 18, 22), (-10, 36, 10)]:
            d.ellipse([mx + ox - r, my + oy - r, mx + ox + r, my + oy + r], fill=(180, 198, 225, 255))
        token(d, mx - 36, my - 96 + 6 * per(t, 2), 26, 255, turn=math.cos(TAU * t))
        for i in range(2):
            u = (t + i / 2) % 1
            text(d, 720 - 20 * i, 250 - 70 * u, "?", 58, CYAN, 255 * win(u, 0, 1), stroke=6)
    back = glow_layer(sky, 6, 0.6)
    lay = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    lay.alpha_composite(fig)
    lay.alpha_composite(front)
    return back, lay, None, ("WEN MOON?", "float", None, 2)


def st_buy(t):
    """BUY!: a BUY card in each hand, flashed up on the beat; the screen shouts BUY."""
    beat = max(0, per(t, 4))
    p = dict(arm=-4 + 18 * beat, dy=-14 * beat, sy=1 + 0.02 * beat, head=3 * per(t, 2), rot=1.5 * per(t, 2))
    flash = t > 0.0 and (int(t * 8) % 2 == 0)
    if flash:
        fc = screen_layer(lambda d: text(d, SCX, SCY + 4, "BUY", 96 + 8 * beat, GREEN), GREEN)
    else:
        fc = face(dict(eyes="money", mouth="grin", col=GREEN, blush=False))
    fig, M = figure(p, fc)
    cards = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cards)
    for (x, y, rot, lift) in [(*at(M, 330, 700), -14 - 6 * beat, 0), (*hand_at(p, M, 800, 330), 12 + 6 * beat, 1)]:
        y -= 20 * beat
        tl, r_ = ticket(cd, x, y, 190, 110, rot, "BUY")
        tl = tl.rotate(-r_, Image.BICUBIC, expand=True)
        cards.alpha_composite(tl, (int(x - tl.size[0] / 2), int(y - tl.size[1] / 2)))
    cards = glow_layer(lambda d: None, 1)  if False else cards
    g = cards.filter(ImageFilter.GaussianBlur(10))
    g.alpha_composite(cards)
    def arrows(d):
        for i in range(5):
            u = (t + i / 5) % 1
            x = [180, 860, 250, 790, 150][i]
            y = 820 - 560 * u
            a = 255 * win(u, 0, 1)
            d.polygon([(x, y - 34), (x + 28, y), (x + 11, y), (x + 11, y + 34), (x - 11, y + 34), (x - 11, y), (x - 28, y)], fill=GREEN + (int(a),))
    back = glow_layer(arrows, 8)
    lay = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    lay.alpha_composite(fig)
    lay.alpha_composite(g)
    return back, lay, None, ("BUY!", "swell", GREEN, 4)


STICKERS = [
    ("aped", "APED!", st_aped, 2.6), ("wenmoon", "WEN MOON?", st_wenmoon, 2.8), ("buy", "BUY!", st_buy, 2.4),
    ("hifren", "HI FREN", st_hifren, 2.6), ("wen", "WEN LISTING?", st_wen, 3.0), ("dyor", "DYOR", st_dyor, 3.0),
    ("sendit", "SEND IT", st_sendit, 2.4), ("based", "BASED", st_based, 3.0), ("fomo", "FOMO", st_fomo, 2.4),
    ("ngmi", "NGMI", st_ngmi, 2.8), ("alpha", "ALPHA", st_alpha, 3.0), ("nothing", "PROBABLY NOTHING", st_nothing, 3.0),
    ("vibing", "VIBING", st_vibing, 2.4), ("congrats", "CONGRATS!", st_congrats, 2.4), ("ok", "OK", st_ok, 2.4),
    ("no", "NO", st_no, 2.4), ("brb", "BRB", st_brb, 2.8), ("loading", "LOADING...", st_loading, 3.0),
]


# ---------------------------------------------------------------- frame
def outline(img, px=6):
    """A light outline round everything solid, so a dark robot reads on a
    dark chat theme."""
    a = img.split()[3]
    hard = a.point(lambda v: 255 if v > 60 else 0)
    grown = hard.filter(ImageFilter.MaxFilter(px * 2 + 1)).filter(ImageFilter.GaussianBlur(1.2))
    base = Image.new("RGBA", img.size, (255, 255, 255, 0))
    base.putalpha(grown)
    base.alpha_composite(img)
    return base


def frame(fn, t):
    back, fig, fx, (words, mode, col, beats) = fn(t)
    solid = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    solid.alpha_composite(fig)
    caption(solid, words, t, mode, col, beats)
    solid = solid.resize((PX, PX), Image.LANCZOS)
    solid = outline(solid)
    out = Image.new("RGBA", (PX, PX), (0, 0, 0, 0))
    if back is not None:
        out.alpha_composite(back.resize((PX, PX), Image.LANCZOS))
    out.alpha_composite(solid)
    if fx is not None:
        out.alpha_composite(fx.resize((PX, PX), Image.LANCZOS))
    return out


def render_frames(job):
    sid, fn_name, secs, d = job
    fn = dict((s[0], s[2]) for s in STICKERS)[sid]
    n = round(secs * FPS)
    for i in range(n):
        frame(fn, i / n).save(os.path.join(d, f"f{i:03d}.png"))
    return sid, n


def encode(d, out, secs):
    def run(crf, passlog, deadline="good"):
        tmp = out + ".tmp.webm"
        base = [FFMPEG, "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(d, "f%03d.png"),
                "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", str(crf), "-an",
                "-auto-alt-ref", "0", "-deadline", deadline, "-row-mt", "1", "-passlogfile", passlog]
        subprocess.run(base + ["-pass", "1", "-f", "webm", os.devnull], check=True)
        subprocess.run(base + ["-pass", "2", tmp], check=True)
        return os.path.getsize(tmp), tmp
    passlog = os.path.join(d, "pass")
    lo, hi, best = 4, 63, None
    while lo <= hi:
        mid = (lo + hi) // 2
        size, tmp = run(mid, passlog)
        if size <= BUDGET:
            best = mid
            hi = mid - 1
        else:
            lo = mid + 1
    if best is None:
        raise SystemExit(f"{out}: does not fit {BUDGET} bytes even at crf 63")
    for crf in (best, best + 1, best + 2):
        size, tmp = run(crf, passlog, "best")
        if size <= BUDGET:
            os.replace(tmp, out)
            return crf, size
    raise SystemExit(f"{out}: the final encode did not fit")


def main():
    args = sys.argv[1:]
    only = None
    if "--only" in args:
        only = set(args[args.index("--only") + 1].split(","))
    look = "--look" in args
    todo = [s for s in STICKERS if only is None or s[0] in only]
    os.makedirs(os.path.join(OUT, "animated"), exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="dexbot2d-")
    if look:
        cols = 6
        at_ = [0, 0.17, 0.34, 0.5, 0.67, 0.84]
        sheet = Image.new("RGB", (cols * 256, len(todo) * 256), (24, 30, 40))
        for r, (sid, _, fn, _) in enumerate(todo):
            for c, t in enumerate(at_):
                sheet.paste(frame(fn, t).resize((256, 256)), (c * 256, r * 256), frame(fn, t).resize((256, 256)))
        p = os.path.join(tmp, "look.png")
        sheet.save(p)
        print(p)
        return
    jobs = []
    for sid, cap, fn, secs in todo:
        d = os.path.join(tmp, sid)
        os.makedirs(d)
        jobs.append((sid, fn.__name__, secs, d))
    with ProcessPoolExecutor(max_workers=os.cpu_count()) as ex:
        for sid, n in ex.map(render_frames, jobs):
            print(f"{sid}: {n} frames")
    def enc(j):
        sid, _, secs, d = j
        crf, size = encode(d, os.path.join(OUT, "animated", f"dexbot-{sid}.webm"), secs)
        return sid, crf, size
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=os.cpu_count()) as ex:
        for sid, crf, size in ex.map(enc, jobs):
            print(f"{sid}: crf {crf}, {size} bytes")
    # first frame of each as a PNG preview, and the manifest
    for sid, cap, fn, secs in todo:
        shutil.copy(os.path.join(tmp, sid, "f000.png"), os.path.join(OUT, "animated", f"dexbot-{sid}.png"))
    man = dict(mascot="Dexbot", source="scripts/dexbot2d (the operator's own picture, rigged in 2D)",
               sticker=dict(format="webm", codec="vp9", alpha=True, px=PX, fps=FPS),
               stickers=[dict(id=s, caption=c, seconds=sec, file=f"animated/dexbot-{s}.webm", preview=f"animated/dexbot-{s}.png")
                         for s, c, _, sec in STICKERS
                         if os.path.exists(os.path.join(OUT, "animated", f"dexbot-{s}.webm"))])
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(man, f, indent=2)
    shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
