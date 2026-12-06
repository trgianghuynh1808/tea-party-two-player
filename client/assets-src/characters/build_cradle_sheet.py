"""Build the cradle ("bế") sprite sheet, potion_boy holding bat_girl in his arms, from cradle-original.jpg (1280x640,
white background, pixel art, 2 rows x 8 pictures) into a transparent one-row sheet of 15 frames. Both players are in
one sprite (like hug and kiss), drawn on the carrier's view.

    cd client/assets-src/characters && python3 build_cradle_sheet.py   # needs Pillow, NumPy, SciPy
    # writes ../../public/assets/characters/cradle.png

Top row: picture 0 = both stand side by side (NOT used, except to measure potion_boy's height), 1 = they step close,
2 = potion_boy crouches and slides his arms under her, 3-7 = he holds her standing still. Bottom row: 8 pictures of him
walking with her (the first stands, 7 step; one loop). Output frames: 0-2 = top pictures 1-3 (played once), 3-6 = top
pictures 4-7 (standing, slow loop), 7-14 = bottom row (walk loop). Every row is cut into pictures at its widest empty
gaps (x projection of the foreground; the top row only looks right of TOP_MIN_X to skip picture 0).
Output: 15 columns of CRADLE_FRAME_W x CRADLE_FRAME_H (80x80, keep in sync with shared/src/cradle.ts), figures centred
horizontally. ONE scale factor makes potion_boy of picture 0 (CARRIER_X) STAND_H px tall (= bodyHeight of the walk
sheets). Every row keeps each picture's height above the lowest pixel of that row, which sits on FEET_ROW.
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = "cradle-original.jpg"
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
FRAME_W, FRAME_H = 80, 80
FEET_ROW = 77  # row of the lowest pixel of each strip
STAND_H = 60  # height of standing potion_boy (picture 0) after scaling
MIN_BLOB = 30  # drop stray specks smaller than this
TOP_MIN_X = 190  # the top row starts right of picture 0
TOP_BAND, BOTTOM_BAND = (90, 290), (370, 575)
CARRIER_X = (22, 105)  # potion_boy in picture 0
TOP_FRAMES, BOTTOM_FRAMES = 7, 8
OUT_PATH = os.path.join(HERE, "../../public/assets/characters/cradle.png")


def foreground(src):
    light = src[..., :3].min(axis=-1) >= WHITE_MIN
    lab, _ = ndi.label(light)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    bg = ndi.binary_dilation(bg, iterations=2) & (src[..., :3].min(axis=-1) >= WHITE_MIN - 40)  # soft white fringe
    fg = ~bg
    pockets, pn = ndi.label(light & ~bg)
    psizes = ndi.sum(light & ~bg, pockets, range(pn + 1))
    fg &= ~np.isin(pockets, [i for i in range(1, pn + 1) if psizes[i] >= 12 and src[..., :3][pockets == i].min() >= 235])
    return fg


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


def cut_row(fg, band, n, min_x=0):
    """Boxes (ys, xs, mask) of the n pictures of one row band, left to right."""
    y0, y1 = band
    row_fg = fg[y0:y1].copy()
    row_fg[:, :min_x] = False
    blobs, bn = ndi.label(row_fg)
    sizes = ndi.sum(row_fg, blobs, range(bn + 1))
    row_fg &= sizes[blobs] >= MIN_BLOB
    gaps, lo, hi = widest_gaps(~row_fg.any(axis=0), n - 1)
    cuts = [lo] + gaps + [hi]
    boxes = []
    for c in range(n):
        mask = np.zeros_like(row_fg)
        mask[:, cuts[c]:cuts[c + 1]] = row_fg[:, cuts[c]:cuts[c + 1]]
        assert mask.any(), f"empty picture {c}"
        ys, xs = ndi.find_objects(mask.astype(int))[0]
        boxes.append((ys, xs, mask))
    return boxes


src = np.asarray(Image.open(os.path.join(HERE, SRC)).convert("RGBA")).copy()
fg = foreground(src)
t0, t1 = TOP_BAND
carrier = fg[t0:t1, CARRIER_X[0]:CARRIER_X[1]]
blobs, bn = ndi.label(carrier)
sizes = ndi.sum(carrier, blobs, range(bn + 1))
carrier &= sizes[blobs] >= MIN_BLOB
rows = np.where(carrier.any(axis=1))[0]
scale = STAND_H / (rows.max() - rows.min() + 1)
top_boxes = [(b, src[t0:t1]) for b in cut_row(fg, TOP_BAND, TOP_FRAMES, TOP_MIN_X)]
b0, b1 = BOTTOM_BAND
bottom_boxes = [(b, src[b0:b1]) for b in cut_row(fg, BOTTOM_BAND, BOTTOM_FRAMES)]
total = TOP_FRAMES + BOTTOM_FRAMES
out = np.zeros((FRAME_H, FRAME_W * total, 4), np.uint8)
col = 0
for boxes in (top_boxes, bottom_boxes):
    lowest = max(b[0][0].stop for b in boxes)
    for (ys, xs, mask), band in boxes:
        fig = shrink(band[ys, xs], mask[ys, xs], scale)
        fh, fw = fig.shape[:2]
        bottom = FEET_ROW + 1 - round((lowest - ys.stop) * scale)
        top = bottom - fh
        assert fw <= FRAME_W and top >= 0 and bottom <= FRAME_H, f"frame {col}: {fw}x{fh} (top {top}, bottom {bottom}) does not fit {FRAME_W}x{FRAME_H}"
        ox = col * FRAME_W + (FRAME_W - fw) // 2
        region = out[top:bottom, ox:ox + fw]
        np.copyto(region, fig, where=fig[..., 3:4] > 0)
        print(f"frame {col}: {fw}x{fh}, top {top}, bottom {bottom}")
        col += 1
assert col == total
Image.fromarray(out).save(OUT_PATH)
print(f"saved {OUT_PATH} ({out.shape[1]}x{out.shape[0]}, scale {scale:.3f})")
