"""Build the kiss sprite sheet (potion_boy + bat_girl in ONE sprite) from kiss-original.jpg (1280x640, white background,
pixel art, 2 rows x 8 pictures) into a transparent one-row sheet of 16 frames.

    cd client/assets-src/characters && python3 build_kiss_sheet.py   # needs Pillow, NumPy, SciPy
    # reads kiss-original.jpg, writes ../../public/assets/characters/kiss.png

Source, read left to right, top row then bottom row (all 16 pictures are used, in this order): top row picture 0 =
the pair stands side by side (potion_boy on the left facing right, bat_girl on the right facing left), 1-3 = bat_girl
looks up and steps in, 4-7 = they hold each other and kiss (pink hearts in 5-6); bottom row = 8-12 kissing (heart in
9), 13 = lips apart, still holding (heart), 14-15 = they stand apart again (pink cheeks). Output frames: 0-7 = top row
(played once), 8-15 = bottom row. The game loops frames 8-13 only (14-15 stay in the sheet but are not played).
Each row is cut into pictures at its 7 widest empty gaps (x projection of the foreground).
Output: 16 columns of KISS_FRAME_W x KISS_FRAME_H (64x64, keep in sync with shared/src/kiss.ts), figures centred
horizontally. ONE scale factor for the whole sheet makes potion_boy of picture 0 (x range BOY_X) STAND_H px tall
(= bodyHeight of the walk sheets). Each row keeps every picture's height above the lowest pixel of that row, which
sits on FEET_ROW (63: frames 6 and 9 are 64 px tall with their hearts; the script prints the foot drift between
frames of one row).
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
FRAMES_PER_ROW = 8
FRAME_W, FRAME_H = 64, 64
FEET_ROW = 63  # row of the lowest pixel of each row (frame 6 is 64 px tall with its hearts)
STAND_H = 60  # height of potion_boy in picture 0 after scaling
MIN_BLOB = 30  # drop stray specks smaller than this
# Source pixel bands (y0, y1) of the two rows, and the x range of potion_boy in picture 0.
ROW_BANDS = [(70, 270), (336, 540)]
BOY_X = (15, 108)
OUT_DIR = os.path.join(HERE, "../../public/assets/characters")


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


def cut_row(fg, band, n):
    """Boxes (ys, xs, mask) of the n pictures of one row band, left to right."""
    y0, y1 = band
    row_fg = fg[y0:y1].copy()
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


src = np.asarray(Image.open(os.path.join(HERE, "kiss-original.jpg")).convert("RGBA")).copy()
fg = foreground(src)
# One scale from potion_boy standing in picture 0.
t0, t1 = ROW_BANDS[0]
boy = fg[t0:t1, BOY_X[0]:BOY_X[1]].copy()
blobs, bn = ndi.label(boy)
sizes = ndi.sum(boy, blobs, range(bn + 1))
boy &= sizes[blobs] >= MIN_BLOB
rows = np.where(boy.any(axis=1))[0]
scale = STAND_H / (rows.max() - rows.min() + 1)
out = np.zeros((FRAME_H, FRAME_W * FRAMES_PER_ROW * 2, 4), np.uint8)
col = 0
for band in ROW_BANDS:
    boxes = cut_row(fg, band, FRAMES_PER_ROW)
    lowest = max(b[0].stop for b in boxes)
    bottoms = []
    for ys, xs, mask in boxes:
        fig = shrink(src[band[0]:band[1]][ys, xs], mask[ys, xs], scale)
        fh, fw = fig.shape[:2]
        bottom = FEET_ROW + 1 - round((lowest - ys.stop) * scale)
        top = bottom - fh
        assert fw <= FRAME_W and top >= 0 and bottom <= FRAME_H, f"frame {col}: {fw}x{fh} (top {top}, bottom {bottom}) does not fit {FRAME_W}x{FRAME_H}"
        ox = col * FRAME_W + (FRAME_W - fw) // 2
        region = out[top:bottom, ox:ox + fw]
        np.copyto(region, fig, where=fig[..., 3:4] > 0)
        print(f"frame {col}: {fw}x{fh}, top {top}, bottom {bottom}, src x {xs.start}-{xs.stop}")
        bottoms.append(bottom)
        col += 1
    print(f"row foot drift: {max(bottoms) - min(bottoms)} px")
assert col == FRAMES_PER_ROW * 2
path = os.path.join(OUT_DIR, "kiss.png")
Image.fromarray(out).save(path)
print(f"saved {path} ({out.shape[1]}x{out.shape[0]}, scale {scale:.3f})")
