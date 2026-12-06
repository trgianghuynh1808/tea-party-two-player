"""Build the sitting sprite sheet of a character (potion_boy or bat_girl) from its source jpg (4 rows x 3
columns, white background, pixel art) into a transparent 3 x 4 sheet.

    cd client/assets-src/characters && python3 build_sit_sheet.py [potion_boy|bat_girl]   # needs Pillow, NumPy, SciPy
    # potion_boy (default): reads sit-original.jpg, writes ../../public/assets/characters/potion_boy_sit.png
    # bat_girl: reads sit-bat_girl-original.jpg, writes ../../public/assets/characters/bat_girl_sit.png

Source: 4 rows of facings in the order of DIRECTION_ROW (front/down, left, right, back/up), each with 3 columns:
0 eyes open, 1 eyes closed (blink), 2 eyes open with the hands slightly different. The rows are cut at the 3 widest
empty gaps of the foreground projected on the y axis, and each row into columns at its 2 widest empty gaps on the
x axis. The source has no watermark or caption.
Output: 3 columns x 4 rows of SIT_FRAME_W x SIT_FRAME_H (52x52, keep in sync with shared/src/sit.ts). One scale
factor for the whole sheet makes the front view, column 0 (row 0) SIT_H px tall (= bodyHeight in shared/src/sit.ts);
every frame is centred horizontally on its own bounding box and the lowest pixel of each ROW sits on FEET_ROW.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
COLS, ROWS = 3, 4
FRAME_W, FRAME_H = 52, 52
FEET_ROW = 50  # row of the lowest pixel of each sheet row
SIT_H = 46  # height of the front view (row 0, column 0) after scaling
# Per character: source image, output sheet and MIN_BLOB (drop stray specks / faint grey smears smaller than this;
# the bat_girl source has grey smears of up to ~7500 px at its bottom and right edges, her figures are 21800+ px).
CHARACTERS = {
    "potion_boy": {"source": "sit-original.jpg", "out": "potion_boy_sit.png", "min_blob": 30},
    "bat_girl": {"source": "sit-bat_girl-original.jpg", "out": "bat_girl_sit.png", "min_blob": 15000},
}
name = sys.argv[1] if len(sys.argv) > 1 else "potion_boy"
assert name in CHARACTERS, f"unknown character {name!r}, use one of {sorted(CHARACTERS)}"
CFG = CHARACTERS[name]
MIN_BLOB = CFG["min_blob"]
OUT_DIR = os.path.join(HERE, "../../public/assets/characters")

src = np.asarray(Image.open(os.path.join(HERE, CFG["source"])).convert("RGBA")).copy()
light = src[..., :3].min(axis=-1) >= WHITE_MIN
lab, _ = ndi.label(light)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
bg = ndi.binary_dilation(bg, iterations=2) & (src[..., :3].min(axis=-1) >= WHITE_MIN - 40)  # soft white fringe
fg = ~bg
blobs, n = ndi.label(fg)
sizes = ndi.sum(fg, blobs, range(n + 1))
fg &= sizes[blobs] >= MIN_BLOB


def widest_gaps(empty, n):
    """Centres of the n widest runs of empty cells (inside the foreground extent), sorted, plus the extent."""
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


ygaps, ylo, yhi = widest_gaps(~fg.any(axis=1), ROWS - 1)
ycuts = [ylo] + ygaps + [yhi]
grid = []  # grid[r][c] = (ys, xs, mask) in source px
for r in range(ROWS):
    row_fg = np.zeros_like(fg)
    row_fg[ycuts[r]:ycuts[r + 1]] = fg[ycuts[r]:ycuts[r + 1]]
    xgaps, xlo, xhi = widest_gaps(~row_fg.any(axis=0), COLS - 1)
    xcuts = [xlo] + xgaps + [xhi]
    cells = []
    for c in range(COLS):
        mask = np.zeros_like(fg)
        mask[:, xcuts[c]:xcuts[c + 1]] = row_fg[:, xcuts[c]:xcuts[c + 1]]
        assert mask.any(), f"empty frame row {r} col {c}"
        ys, xs = ndi.find_objects(mask.astype(int))[0]
        cells.append((ys, xs, mask))
    grid.append(cells)

front = grid[0][0][0]
scale = SIT_H / (front.stop - front.start)
out = np.zeros((FRAME_H * ROWS, FRAME_W * COLS, 4), np.uint8)
for r, cells in enumerate(grid):
    lowest = max(cell[0].stop for cell in cells)  # lowest pixel of the row in source px
    for c, (ys, xs, mask) in enumerate(cells):
        fig = shrink(src[ys, xs], mask[ys, xs], scale)
        fh, fw = fig.shape[:2]
        bottom = FEET_ROW + 1 - round((lowest - ys.stop) * scale)
        top = bottom - fh
        assert fw <= FRAME_W and top >= 0 and bottom <= FRAME_H, f"row {r} col {c}: {fw}x{fh} (top {top}, bottom {bottom}) does not fit {FRAME_W}x{FRAME_H}"
        ox = c * FRAME_W + (FRAME_W - fw) // 2
        oy = r * FRAME_H
        region = out[oy + top:oy + bottom, ox:ox + fw]
        np.copyto(region, fig, where=fig[..., 3:4] > 0)
        print(f"row {r} col {c}: {fw}x{fh}, top {top}, bottom {bottom}")
path = os.path.join(OUT_DIR, CFG["out"])
Image.fromarray(out).save(path)
print(f"saved {path} ({out.shape[1]}x{out.shape[0]}, scale {scale:.3f})")
