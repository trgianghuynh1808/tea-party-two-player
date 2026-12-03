"""Cut the two farm-worker spritesheets out of the white-background sheet farm-workers-t83.jpg.

T85: the hired garden workers (sunflower / mushroom) get real walking sprites so both players see
them leave the worker house, walk to their plot, do their task and walk back. The source sheet is a
3-column x 4-row grid on flat white: rows 1-2 are the sunflower (yellow petals, brown dress), rows
3-4 the mushroom (red cap with cream spots, green leaf collar). Column 1 is the front view, column 2
the side (looking left), column 3 the back; the second row of each pair is the step pose.

The cut reuses cut_farm.py's approach: near-white pixels flood-filled in from each cell's edges (so
white enclosed by an outline - the cream spots - stays opaque), a 1 px light fringe along the cut
cleared (drops the JPEG halo), only the biggest blob kept, then every frame is normalised to the same
on-sheet body height and packed into one fixed-size grid so the foot anchor is consistent and no
frame is stretched. Each appearance becomes one spritesheet PNG.

Needs Pillow, NumPy and SciPy. From client/assets-src/tools/:
    python3 cut_farm_workers.py ../.. ../../public/assets/farm/workers   # both appearances
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

WHITE_MIN, WHITE_SPREAD, FRINGE_MIN = 238, 14, 215

# On-sheet body height (px) of every frame: both appearances share it so a sunflower and a
# mushroom worker are the same size. Widths keep each frame's own ratio (no stretching).
TARGET_BODY_PX = 64

# appearance -> frames in sheet order. Columns are front / side / back; row 0 is the stand pose,
# row 1 the step pose. Each box (left, top, right, bottom) is the source cell with a little margin
# so the flood-fill reaches the white around the character but never the next cell.
CUTS = {
    "sunflower": [
        ("front-0", (40, 40, 328, 331)),
        ("side-0", (328, 40, 601, 331)),
        ("back-0", (601, 40, 890, 331)),
        ("front-1", (40, 331, 328, 620)),
        ("side-1", (328, 331, 601, 620)),
        ("back-1", (601, 331, 890, 620)),
    ],
    "mushroom": [
        ("front-0", (40, 640, 328, 907)),
        ("side-0", (328, 640, 601, 907)),
        ("back-0", (601, 640, 890, 907)),
        ("front-1", (40, 907, 328, 1170)),
        ("side-1", (328, 907, 601, 1170)),
        ("back-1", (601, 907, 890, 1170)),
    ],
}

COLS, ROWS = 3, 2


def cut(im, box):
    """Crop the box, flood the white in from the edges, keep the biggest blob, trim."""
    x0, y0, x1, y1 = box
    a = np.asarray(im.crop((x0, y0, x1, y1)).convert("RGBA")).copy()
    rgb = a[..., :3].astype(int)
    white = (rgb.min(-1) >= WHITE_MIN) & (rgb.max(-1) - rgb.min(-1) <= WHITE_SPREAD)
    lab, _ = ndi.label(white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    bg |= ndi.binary_dilation(bg) & (rgb.min(-1) >= FRINGE_MIN)
    fg, n = ndi.label(~bg)
    if n == 0:
        sys.exit(f"{box}: nothing left after removing the white background")
    keep = fg == (int(np.argmax(ndi.sum(~bg, fg, range(1, n + 1)))) + 1)
    a[..., 3] = np.where(keep, a[..., 3], 0)
    ys, xs = np.nonzero(a[..., 3] > 8)
    return Image.fromarray(a[ys.min():ys.max() + 1, xs.min():xs.max() + 1])


def resize(img, height):
    """Downscale to the target height keeping the aspect ratio (LANCZOS; NEAREST up if it was short)."""
    if img.height == height:
        return img
    if img.height < height:
        k = -(-height // img.height)
        img = img.resize((img.width * k, img.height * k), Image.NEAREST)
    return img.resize((max(1, round(img.width * height / img.height)), height), Image.LANCZOS)


def normalise(frames):
    """Scale every frame of one appearance to the same on-sheet body height."""
    height = max(f.height for _, f in frames)
    scale = TARGET_BODY_PX / height
    return [(name, resize(img, max(1, round(img.height * scale)))) for name, img in frames]


def pack(sized, cell_w, cell_h):
    """Pack already-sized frames into a 3x2 grid, feet on each cell's bottom edge, centred."""
    sheet = Image.new("RGBA", (COLS * cell_w, ROWS * cell_h), (0, 0, 0, 0))
    for i, (_, img) in enumerate(sized):
        col, row = i % COLS, i // COLS
        x = col * cell_w + (cell_w - img.width) // 2
        y = (row + 1) * cell_h - img.height
        sheet.paste(img, (x, y), img)
    return sheet


def save(path, sheet):
    a = np.asarray(sheet).copy()
    a[..., 3][a[..., 3] < 32] = 0  # resize crumbs: keep the corners really transparent
    Image.fromarray(a).save(path)


def main(sheets_dir, out_dir, *only):
    im = Image.open(os.path.join(sheets_dir, "farm-workers-t83.jpg"))
    # Cut and size every appearance first so both sheets share one frame size (one grid in the art module).
    sized = {name: normalise([(frame, cut(im, box)) for frame, box in cells]) for name, cells in CUTS.items()}
    cell_w = max(f.width for frames in sized.values() for _, f in frames)
    cell_h = max(f.height for frames in sized.values() for _, f in frames)
    os.makedirs(out_dir, exist_ok=True)
    for name, frames in sized.items():
        if only and name not in only:
            continue
        sheet = pack(frames, cell_w, cell_h)
        path = os.path.join(out_dir, name + ".png")
        save(path, sheet)
        print(f"{path}  {sheet.width}x{sheet.height} (frame {cell_w}x{cell_h})")


if __name__ == "__main__":
    main(*sys.argv[1:])
