"""Build the piggyback ("carry") sprite sheets of potion_boy and bat_girl from carry-potion_boy-original.jpg and
carry-bat_girl-original.jpg (1280x640 each, white background, pixel art, 2 rows x 7 pictures) into transparent
one-row sheets of 13 frames.

    cd client/assets-src/characters && python3 build_carry_sheets.py   # needs Pillow, NumPy, SciPy
    # writes ../../public/assets/characters/potion_boy_carry.png and bat_girl_carry.png

Each source shows one pair; the carrier is named in the file (potion_boy carries bat_girl and the other way round).
Top row: picture 0 = both stand side by side (NOT used, except to measure the carrier's height), 1 = the carrier
crouches alone, 2-5 = the other climbs onto the back (small motion marks and "!" are part of the neighbouring
picture), 6 = being carried, standing still. Bottom row: 7 pictures of the carrier walking with the rider (one
loop). Output frames: 0-4 = top pictures 1-5 (played once), 5 = top picture 6 (standing), 6-12 = bottom row (walk
loop). Every row is cut into pictures at its widest empty gaps (x projection of the foreground; the top row only
looks right of TOP_MIN_X to skip picture 0).
Output: 13 columns of CARRY_FRAME_W x CARRY_FRAME_H (80x80, keep in sync with shared/src/carry.ts), figures centred
horizontally. ONE scale factor per sheet makes the carrier of picture 0 (the left cluster of its source, CARRIER_X)
STAND_H px tall (= bodyHeight of the walk sheets). Every row keeps each picture's height above the lowest pixel of
that row, which sits on FEET_ROW.
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
WHITE_MIN = 225  # min(r, g, b) at or above this counts as background white
FRAME_W, FRAME_H = 80, 80
FEET_ROW = 77  # row of the lowest pixel of each strip
STAND_H = 60  # height of the standing carrier (picture 0) after scaling
MIN_BLOB = 30  # drop stray specks smaller than this
TOP_MIN_X = 215  # the top row starts right of picture 0
TOP_FRAMES, BOTTOM_FRAMES = 6, 7
OUT_DIR = os.path.join(HERE, "../../public/assets/characters")
# Source pixel bands (y0, y1) of the two rows, and the x range of the standing carrier in picture 0.
SHEETS = {
    "potion_boy": {"src": "carry-potion_boy-original.jpg", "top": (70, 300), "bottom": (350, 590), "carrier_x": (20, 103)},
    "bat_girl": {"src": "carry-bat_girl-original.jpg", "top": (75, 300), "bottom": (350, 590), "carrier_x": (113, 202)},
}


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


for name, cfg in SHEETS.items():
    src = np.asarray(Image.open(os.path.join(HERE, cfg["src"])).convert("RGBA")).copy()
    fg = foreground(src)
    # Scale from the standing carrier of picture 0.
    t0, t1 = cfg["top"]
    cx0, cx1 = cfg["carrier_x"]
    carrier = fg[t0:t1, cx0:cx1]
    blobs, bn = ndi.label(carrier)
    sizes = ndi.sum(carrier, blobs, range(bn + 1))
    carrier &= sizes[blobs] >= MIN_BLOB
    rows = np.where(carrier.any(axis=1))[0]
    scale = STAND_H / (rows.max() - rows.min() + 1)
    top_boxes = [(b, src[t0:t1]) for b in cut_row(fg, cfg["top"], TOP_FRAMES, TOP_MIN_X)]
    b0, b1 = cfg["bottom"]
    bottom_boxes = [(b, src[b0:b1]) for b in cut_row(fg, cfg["bottom"], BOTTOM_FRAMES)]
    # Frames 0-4 = top pictures 1-5, 5 = top picture 6, 6-12 = bottom row; each row has its own lowest pixel.
    rows_list = [top_boxes, bottom_boxes]
    out = np.zeros((FRAME_H, FRAME_W * 13, 4), np.uint8)
    col = 0
    for boxes in rows_list:
        lowest = max(b[0][0].stop for b in boxes)
        for (ys, xs, mask), band in boxes:
            fig = shrink(band[ys, xs], mask[ys, xs], scale)
            fh, fw = fig.shape[:2]
            bottom = FEET_ROW + 1 - round((lowest - ys.stop) * scale)
            top = bottom - fh
            assert fw <= FRAME_W and top >= 0 and bottom <= FRAME_H, f"{name} frame {col}: {fw}x{fh} (top {top}, bottom {bottom}) does not fit {FRAME_W}x{FRAME_H}"
            ox = col * FRAME_W + (FRAME_W - fw) // 2
            region = out[top:bottom, ox:ox + fw]
            np.copyto(region, fig, where=fig[..., 3:4] > 0)
            print(f"{name} frame {col}: {fw}x{fh}, top {top}, bottom {bottom}")
            col += 1
    assert col == 13
    path = os.path.join(OUT_DIR, f"{name}_carry.png")
    Image.fromarray(out).save(path)
    print(f"saved {path} ({out.shape[1]}x{out.shape[0]}, scale {scale:.3f})")
