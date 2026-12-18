"""Cut the operator's own Dexbot picture (dexbot-source.jpg, black ground) into
a 2D rig: body, head, the waving forearm, and the visor screen with its face
glyphs erased. Nothing here redraws the robot: every pixel of it is the
picture's own; only the face on the screen is drawn per sticker."""
import numpy as np
from PIL import Image
from scipy import ndimage as nd
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "dexbot-source.jpg")

NECK = (512.0, 455.0)        # head turns about this
ELBOW = (705.0, 497.0)       # the waving forearm turns about this
FEET = (512.0, 958.0)        # squash and stretch anchor
SCREEN = (385, 225, 655, 395)  # the visor screen, x0 y0 x1 y1
FACE = dict(eyeL=(443, 300), eyeR=(580, 300), mouth=(511, 356),
            blushL=(418, 349), blushR=(604, 349))


def cutout():
    a = np.asarray(Image.open(SRC).convert("RGB")).astype(float)
    m = a.max(2)
    lab, _ = nd.label(m <= 10)
    edge = np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    bg = np.isin(lab, edge[edge > 0])
    fg = ~bg
    dist = nd.distance_transform_edt(fg)
    alpha = (dist > 2.5).astype(float)
    band = (dist <= 2.5) & fg
    alpha[band] = np.clip(m[band] / 60.0, 0, 1) ** 0.8
    alpha = nd.gaussian_filter(alpha, 0.5) * fg
    # the ground was black, so an edge pixel is premultiplied by it: undo that
    rgb = np.clip(np.where(alpha[..., None] > 0, a / np.maximum(alpha[..., None], 0.2), 0), 0, 255)
    return rgb, alpha


def arm_mask(A):
    H, W = A.shape
    arm = np.zeros_like(A)
    for y in range(280, 531):
        row = A[y]
        x = 600
        while x < W:
            if row[x] and (x == 0 or not row[x - 1]):
                s = x
                while x < W and row[x]:
                    x += 1
                if s >= 695 or (y > 452 and s >= 690):
                    arm[y, s:x] = True
                elif y > 452:
                    arm[y, max(s, 698):x] = True
            else:
                x += 1
    yy, xx = np.mgrid[:H, :W]
    arm |= A & ((xx - ELBOW[0]) ** 2 + (yy - ELBOW[1]) ** 2 <= 17 ** 2)
    return arm


def erase_face(rgb, alpha):
    """Paint the screen back over the picture's own face glyphs, so each
    sticker can draw its own. The fill is the screen around the glyphs,
    blurred in (normalised convolution), blended in with a soft edge."""
    x0, y0, x1, y1 = SCREEN
    sub = rgb[y0:y1, x0:x1]
    glyph = (sub[..., 1] > 40) & (sub[..., 1] > sub[..., 0] + 12)
    inner = np.zeros_like(glyph)
    inner[34:158, 12:250] = True
    glyph = nd.binary_dilation(glyph & inner, iterations=6) & inner
    valid = (~glyph).astype(float)
    den = nd.gaussian_filter(valid, 22)
    soft = np.clip(nd.gaussian_filter(glyph.astype(float), 3) * 1.6, 0, 1)[..., None]
    fill = np.dstack([nd.gaussian_filter(sub[..., c] * valid, 22) / np.maximum(den, 1e-3) for c in range(3)])
    r = rgb.copy()
    r[y0:y1, x0:x1] = sub * (1 - soft) + fill * soft
    return r


def build():
    rgb, alpha = cutout()
    A = alpha > 0.03
    H, W = A.shape
    yy, xx = np.mgrid[:H, :W]
    arm = arm_mask(A)
    head = A & (yy <= 452) & ~arm
    face_rgb = erase_face(rgb, alpha)

    def layer(rgbx, mask):
        out = np.dstack([rgbx, alpha * mask * 255]).astype(np.uint8)
        return Image.fromarray(out, "RGBA")

    body = layer(rgb, A & ~arm & ~head)
    return dict(
        full=layer(rgb, A), body=body, arm=layer(rgb, arm),
        head=layer(face_rgb, head), head_orig=layer(rgb, head),
    )
