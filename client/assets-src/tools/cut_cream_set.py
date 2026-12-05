"""Cut the 15 cream + pale-blue furniture pieces out of ../sheets/cream-set-t125.jpg (T125).

Every piece stands on its own on flat white, so each hand-measured box (tight, left/top/
right/bottom) only needs the white removed, the way cut_seating.py does it: near-white
pixels flood-filled in from the box edges, a 1 px light fringe along the cut cleared, only
the biggest blob kept (drops neighbour slivers; the plant and the painting nearly touch),
then the pixel-art resize (whole-pixel NEAREST upscale, LANCZOS down). MARGIN px are added
around each box before cutting. The output height is 2x the in-game imageHeight (rug and
wall art: 2x the footprint / wall height in shared/src/decor.ts).

Needs Pillow, NumPy and SciPy. From client/assets-src/tools/:
    python3 cut_cream_set.py ../sheets ../../public/assets/decor            # every piece
    python3 cut_cream_set.py ../sheets ../../public/assets/decor cream_bed  # one piece
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

WHITE_MIN, WHITE_SPREAD, FRINGE_MIN = 238, 14, 215
MARGIN = 3

# output name -> ((box left, top, right, bottom), target height)
CUTS = {
    "cream_bed": ((61, 41, 225, 379), 162),
    "cream_wardrobe": ((251, 60, 389, 326), 128),
    "cream_bookshelf": ((412, 130, 572, 325), 94),
    "cream_dresser": ((591, 127, 739, 326), 96),
    "cream_nightstand": ((757, 173, 862, 317), 70),
    "cream_sofa": ((51, 397, 414, 600), 98),
    "cream_armchair": ((450, 397, 638, 600), 98),
    "cream_coffee_table": ((141, 625, 320, 767), 68),
    "rug_grey_stripe": ((471, 625, 786, 782), 120),
    "cream_dining_table": ((52, 850, 299, 1082), 112),
    "cream_chair": ((334, 851, 447, 1074), 108),
    "cream_coat_rack": ((474, 829, 582, 1118), 138),
    "plant_snake_grey": ((607, 915, 685, 1113), 96),
    "art_sailboat": ((690, 842, 858, 968), 100),
    "photo_frame_sky": ((729, 1021, 806, 1109), 70),
}

# Rectangular wall art -> sides whose ragged edge line is shaved off (see frame_edges).
# The photo frame keeps its left side: the little stand tab sticks out there.
FRAMES = {"art_sailboat": "lrtb", "photo_frame_sky": "rtb"}


def cut(im, box):
    """Crop the box (plus MARGIN), flood the white in from the edges, keep the biggest blob, trim."""
    x0, y0, x1, y1 = box
    x0, y0 = max(0, x0 - MARGIN), max(0, y0 - MARGIN)
    x1, y1 = min(im.width, x1 + MARGIN), min(im.height, y1 + MARGIN)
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
    """Pixel art: upscale by whole pixels, then smooth-downscale to the target height."""
    if img.height < height:
        k = -(-height // img.height)
        img = img.resize((img.width * k, img.height * k), Image.NEAREST)
    return img.resize((max(1, round(img.width * height / img.height)), height), Image.LANCZOS)


def frame_edges(a, sides):
    """Rectangular framed art: LANCZOS leaves a ragged line of half-transparent pixels along
    the edges. Make alpha hard (pixel art), shave edge lines that are less than 90% opaque
    (only on `sides`: l, r, t, b), then round the 4 corners by 1 px."""
    a[..., 3] = np.where(a[..., 3] < 128, 0, 255)
    ys, xs = np.nonzero(a[..., 3])
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1].copy()
    for side in sides:
        for _ in range(2):
            alpha = a[..., 3]
            line = {"l": alpha[:, 0], "r": alpha[:, -1], "t": alpha[0], "b": alpha[-1]}[side]
            if (line > 0).mean() >= 0.9:
                break
            a = {"l": a[:, 1:], "r": a[:, :-1], "t": a[1:], "b": a[:-1]}[side].copy()
    for y in (0, -1):
        for x in (0, -1):
            a[y, x, 3] = 0
    return a


def main(sheets_dir, out_dir, *only):
    im = Image.open(os.path.join(sheets_dir, "cream-set-t125.jpg"))
    for name, (box, h) in CUTS.items():
        if only and name not in only:
            continue
        path = os.path.join(out_dir, "furniture", name + ".png")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        out = resize(cut(im, box), h)
        a = np.asarray(out).copy()
        a[..., 3][a[..., 3] < 32] = 0  # resize crumbs: keep the corners really transparent
        if name in FRAMES:
            a = frame_edges(a, FRAMES[name])
        out = Image.fromarray(a)
        out.save(path)
        print(f"{path}  {out.width}x{out.height}")


if __name__ == "__main__":
    main(*sys.argv[1:])
