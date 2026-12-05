"""Build the restaurant chef sprite sheet from chef-original.jpg (4x4 grid, white background, pixel art) into a
transparent sheet with the same frame layout and body size as the maid (see build_maid.py).

    cd client/assets-src/characters && python3 build_chef_sheet.py   # needs Pillow, NumPy, SciPy
    # reads chef-original.jpg, writes ../../public/assets/characters/chef.png

Source rows: 0 = four frames facing down; 1 = frame 0 facing down, frames 1-3 walking RIGHT;
2 = frame 0 standing facing LEFT, frames 1-3 walking LEFT; 3 = four frames facing away (up).
Output rows: down, left, right, up. Columns: step, stand, step (picked per direction in FRAME_PICKS, nothing mirrored).
Every figure is scaled by the same factor so the tallest is BODY_H px, centred horizontally, feet on FEET_ROW.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SRC_COLS, SRC_ROWS = 4, 4
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
MIN_FRAME_W, FRAME_H = 40, 72  # same as the maid (wider frames only if a figure needs it)
FEET_ROW = 71  # last row of the feet in every frame
BODY_H = 60  # tallest figure after scaling (maid figures are 60-63 px)
# (source row, source column) of the step / stand / step frames for each direction.
FRAME_PICKS = {
    # Down: source columns 0 and 1 are the same pose, so the steps use columns 2 and 3.
    "down": [(0, 2), (0, 0), (0, 3)],
    "right": [(1, 1), (1, 0), (1, 3)],
    # Left: only columns 1 and 3 carry the cone in the same hand as the other directions (0 and 2 swap to the tool).
    "left": [(2, 3), (2, 1), (2, 3)],
    "up": [(3, 1), (3, 0), (3, 2)],
}

src = np.asarray(Image.open(os.path.join(HERE, "chef-original.jpg")).convert("RGBA")).copy()
light = src[..., :3].min(axis=-1) >= WHITE_MIN
lab, _ = ndi.label(light)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
bg = ndi.binary_dilation(bg, iterations=2) & (src[..., :3].min(axis=-1) >= WHITE_MIN - 40)  # soft white fringe
fg = ~bg
src[..., 3] = np.where(fg, 255, 0)



def cuts(empty, n):
    """Split points between grid cells: the empty (all background) line closest to each even split."""
    lines = np.where(empty)[0]
    size = len(empty)
    return [0] + [int(lines[np.argmin(np.abs(lines - k * size / n))]) for k in range(1, n)] + [size]


# Figures can nearly touch, so cut the sheet into cells along empty lines, then take each cell's figure.
row_cuts = cuts(~fg.any(axis=1), SRC_ROWS)
col_cuts = cuts(~fg.any(axis=0), SRC_COLS)
blobs, n = ndi.label(fg)
sizes = ndi.sum(fg, blobs, range(n + 1))
fg_clean = fg & (sizes[blobs] >= 30)  # drop stray specks
grid = []
for r in range(SRC_ROWS):
    row = []
    for c in range(SRC_COLS):
        cell = np.zeros_like(fg_clean)
        cell[row_cuts[r]:row_cuts[r + 1], col_cuts[c]:col_cuts[c + 1]] = True
        mask = fg_clean & cell
        assert mask.any(), f"empty cell {r},{c}"
        row.append((ndi.find_objects(mask.astype(int))[0], mask))
    grid.append(row)

scale = BODY_H / max(grid[r][c][0][0].stop - grid[r][c][0][0].start for picks in FRAME_PICKS.values() for r, c in picks)


def shrink(box):
    (ys, xs), mask = box
    fig = src[ys, xs].copy()
    fig[..., 3] = np.where(mask[ys, xs], fig[..., 3], 0)
    fh, fw = fig.shape[:2]
    size = (max(1, round(fw * scale)), max(1, round(fh * scale)))
    # Premultiply so transparent pixels don't bleed white into the edges, then box-filter down.
    rgb = fig[..., :3].astype(float) * (fig[..., 3:4] / 255)
    a = fig[..., 3].astype(float)
    rgb_s = np.stack([np.asarray(Image.fromarray(rgb[..., k].astype(np.float32)).resize(size, Image.BOX)) for k in range(3)], -1)
    a_s = np.asarray(Image.fromarray(a.astype(np.float32)).resize(size, Image.BOX))
    out = np.zeros((size[1], size[0], 4), np.uint8)
    keep = a_s >= 128  # hard pixel-art edge
    out[..., :3] = np.clip(rgb_s / np.maximum(a_s[..., None], 1) * 255, 0, 255).astype(np.uint8)
    out[..., 3] = np.where(keep, 255, 0)
    out[~keep] = 0
    return out


frames = {d: [shrink(grid[r][c]) for r, c in picks] for d, picks in FRAME_PICKS.items()}
widest = max(f.shape[1] for fs in frames.values() for f in fs)
FRAME_W = max(MIN_FRAME_W, widest + 2 + widest % 2)

out = np.zeros((FRAME_H * 4, FRAME_W * 3, 4), np.uint8)
for r, direction in enumerate(["down", "left", "right", "up"]):
    for c, fig in enumerate(frames[direction]):
        fh, fw = fig.shape[:2]
        assert fw <= FRAME_W and fh <= FEET_ROW + 1, f"figure {fw}x{fh} too big for the frame"
        ox = c * FRAME_W + (FRAME_W - fw) // 2
        oy = r * FRAME_H + FEET_ROW + 1 - fh
        region = out[oy:oy + fh, ox:ox + fw]
        np.copyto(region, fig, where=fig[..., 3:4] > 0)
        print(f"{direction} col {c}: {fw}x{fh}")

path = os.path.join(HERE, "../../public/assets/characters/chef.png")
Image.fromarray(out).save(path)
print(f"saved {path} ({out.shape[1]}x{out.shape[0]}, frames {FRAME_W}x{FRAME_H}, feet row {FEET_ROW}, scale {scale:.3f})")
