"""Build the tantrum (lying on the floor and kicking) sprite sheets of bat_girl and potion_boy from tantrum-original.jpg
(2 rows x 4 frames, white background, pixel art) into transparent one-row sheets of 4 frames.

    cd client/assets-src/characters && python3 build_tantrum_sheets.py   # needs Pillow, NumPy, SciPy
    # reads tantrum-original.jpg, writes ../../public/assets/characters/bat_girl_tantrum.png and potion_boy_tantrum.png

Source: top row = bat_girl, bottom row = potion_boy; each row has 4 frames from left to right (on the back with a hand
on the head, on the back kicking and punching, half sitting up and crying, face down hitting the floor). The figures lie
sideways (head left, feet right) with small motion marks next to hands and feet, so a row is cut into frames at the 3
widest empty gaps of its foreground projected on the x axis.
Output: 4 columns of TANTRUM_FRAME_W x TANTRUM_FRAME_H (80x64, keep in sync with shared/src/tantrum.ts), figures centred
horizontally. One scale factor per row makes the widest frame WIDEST_W px wide; every frame keeps its height above the
lowest pixel of the row, which sits on FEET_ROW.
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
FRAMES = 4
FRAME_W, FRAME_H = 80, 64
FEET_ROW = 61  # row of the lowest pixel of the strip
WIDEST_W = 66  # width of the widest frame of a row after scaling
ROW_SPLIT_Y = 360  # y between the two source rows
ROWS = {"bat_girl": (0, ROW_SPLIT_Y), "potion_boy": (ROW_SPLIT_Y, None)}
MIN_BLOB = 30  # drop stray specks smaller than this
OUT_DIR = os.path.join(HERE, "../../public/assets/characters")

src = np.asarray(Image.open(os.path.join(HERE, "tantrum-original.jpg")).convert("RGBA")).copy()
light = src[..., :3].min(axis=-1) >= WHITE_MIN
lab, _ = ndi.label(light)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
bg = ndi.binary_dilation(bg, iterations=2) & (src[..., :3].min(axis=-1) >= WHITE_MIN - 40)  # soft white fringe
fg = ~bg
# Enclosed pure-white pockets (between hood and wing) are background too, not only the border-connected white.
pockets, pn = ndi.label(light & ~bg)
psizes = ndi.sum(light & ~bg, pockets, range(pn + 1))
fg &= ~np.isin(pockets, [i for i in range(1, pn + 1) if psizes[i] >= 12 and src[..., :3][pockets == i].min() >= 235])

# The source carries a grey sparkle watermark over the potion_boy's last frame: paint it over with the nearest
# colour around it (box in source px: x0, y0, x1, y1).
WATERMARK_BOX = (1140, 585, 1195, 640)
x0, y0, x1, y1 = WATERMARK_BOX
box = src[y0:y1, x0:x1, :3].astype(int)
grey = ((box.max(axis=-1) - box.min(axis=-1)) < 30) & (box.mean(axis=-1) > 70) & fg[y0:y1, x0:x1]
grey = ndi.binary_dilation(grey, iterations=2) & fg[y0:y1, x0:x1]
idx = ndi.distance_transform_edt(grey, return_distances=False, return_indices=True)
patch = src[y0:y1, x0:x1].copy()
nearest_is_bg = bg[y0:y1, x0:x1][idx[0], idx[1]]  # the part that sticks out over the white becomes background again
src[y0:y1, x0:x1] = patch[idx[0], idx[1]]
fg[y0:y1, x0:x1] &= ~(grey & nearest_is_bg)
print(f"watermark: repainted {int(grey.sum())} px")


def widest_gaps(empty, n):
    """Centres of the n widest runs of empty columns (inside the foreground extent), sorted."""
    xs = np.where(~empty)[0]
    lo, hi = xs.min(), xs.max()
    runs, start = [], None
    for x in range(lo, hi + 1):
        if empty[x] and start is None:
            start = x
        if (not empty[x] or x == hi) and start is not None:
            end = x if not empty[x] else x + 1
            runs.append((end - start, (start + end) // 2))
            start = None
    assert len(runs) >= n, f"found only {len(runs)} gaps, need {n}"
    return sorted(c for _, c in sorted(runs, reverse=True)[:n]), lo, hi + 1


def shrink(fig, mask, scale):
    size = (max(1, round(fig.shape[1] * scale)), max(1, round(fig.shape[0] * scale)))
    rgb = fig[..., :3].astype(float) * mask[..., None]  # premultiply so white does not bleed into the edges
    a = mask.astype(float)
    rgb_s = np.stack([np.asarray(Image.fromarray(rgb[..., k].astype(np.float32)).resize(size, Image.BOX)) for k in range(3)], -1)
    a_s = np.asarray(Image.fromarray(a.astype(np.float32)).resize(size, Image.BOX))
    out = np.zeros((size[1], size[0], 4), np.uint8)
    keep = a_s >= 0.5  # hard pixel-art edge
    out[..., :3] = np.clip(rgb_s / np.maximum(a_s[..., None], 1e-6), 0, 255).astype(np.uint8)
    out[..., 3] = np.where(keep, 255, 0)
    out[~keep] = 0
    return out


for name, (y0, y1) in ROWS.items():
    y1 = y1 or src.shape[0]
    row_fg = fg[y0:y1].copy()
    blobs, n = ndi.label(row_fg)
    sizes = ndi.sum(row_fg, blobs, range(n + 1))
    row_fg &= sizes[blobs] >= MIN_BLOB
    gaps, lo, hi = widest_gaps(~row_fg.any(axis=0), FRAMES - 1)
    cuts = [lo] + gaps + [hi]
    boxes = []
    for c in range(FRAMES):
        mask = np.zeros_like(row_fg)
        mask[:, cuts[c]:cuts[c + 1]] = row_fg[:, cuts[c]:cuts[c + 1]]
        assert mask.any(), f"{name}: empty frame {c}"
        ys, xs = ndi.find_objects(mask.astype(int))[0]
        boxes.append((ys, xs, mask))
    scale = WIDEST_W / max(b[1].stop - b[1].start for b in boxes)
    lowest = max(b[0].stop for b in boxes)  # lowest pixel in source px
    out = np.zeros((FRAME_H, FRAME_W * FRAMES, 4), np.uint8)
    for c, (ys, xs, mask) in enumerate(boxes):
        fig = shrink(src[y0:y1][ys, xs], mask[ys, xs], scale)
        fh, fw = fig.shape[:2]
        # Bottom of this figure sits above the row's lowest pixel by the same (scaled) distance as in the source.
        bottom = FEET_ROW + 1 - round((lowest - ys.stop) * scale)
        top = bottom - fh
        assert fw <= FRAME_W and top >= 0 and bottom <= FRAME_H, f"{name} frame {c}: {fw}x{fh} (top {top}, bottom {bottom}) does not fit {FRAME_W}x{FRAME_H}"
        ox = c * FRAME_W + (FRAME_W - fw) // 2
        region = out[top:bottom, ox:ox + fw]
        np.copyto(region, fig, where=fig[..., 3:4] > 0)
        print(f"{name} frame {c}: {fw}x{fh}, top {top}, bottom {bottom}")
    path = os.path.join(OUT_DIR, f"{name}_tantrum.png")
    Image.fromarray(out).save(path)
    print(f"saved {path} ({out.shape[1]}x{out.shape[0]}, scale {scale:.3f})")
