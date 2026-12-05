"""Cut the 5 top-down bathroom fixtures (T124) from sheets/bath-fixtures-t124.jpg.

    python3 cut_bath_fixtures.py   # needs Pillow, NumPy, SciPy

The source is a 208x112 JPEG on a white background that is already pixel-art,
so nothing is resampled or quantized: each box (+4 px margin) is cut, near-white
pixels connected to the crop border become transparent (white inside the brown
outline stays), a 1 px light fringe is removed, only the biggest blob is kept
(thin parts such as the sink tap are joined with a small closing first), the
sprite is trimmed and blown up x4 with nearest-neighbour.
CUTS maps name -> (left, top, right, bottom); output goes to
public/assets/decor/bathroom/<name>.png.
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SHEET = os.path.join(HERE, "../sheets/bath-fixtures-t124.jpg")
OUT = os.path.join(HERE, "../../public/assets/decor/bathroom")
MARGIN = 4
SCALE = 4
WHITE_MIN, WHITE_SPREAD, FRINGE_MIN = 238, 14, 215

CUTS = {
    "tub_empty": (15, 16, 80, 48),
    "tub_water": (15, 64, 80, 96),
    "sink_empty": (105, 13, 137, 34),
    "sink_water": (105, 61, 137, 82),
    "toilet_top": (165, 16, 187, 60),
}


def cut(sheet, box):
    left, top, right, bottom = box
    im = sheet.crop((left - MARGIN, top - MARGIN, right + MARGIN, bottom + MARGIN))
    a = np.asarray(im).copy()
    rgb = a[..., :3].astype(int)
    white = (rgb.min(-1) >= WHITE_MIN) & (rgb.max(-1) - rgb.min(-1) <= WHITE_SPREAD)
    lab, _ = ndi.label(white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    bg |= ndi.binary_dilation(bg) & (rgb.min(-1) >= FRINGE_MIN)
    solid = ~bg
    # Join thin parts (taps) for blob selection only; the mask itself stays exact.
    joined = ndi.binary_closing(solid, iterations=2)
    fg, n = ndi.label(joined)
    if n == 0:
        raise ValueError(f"nothing in {box}")
    sizes = ndi.sum(joined, fg, range(1, n + 1))
    keep = (fg == int(np.argmax(sizes)) + 1) & solid
    keep = ndi.binary_fill_holes(keep)
    a[..., 3] = np.where(keep, 255, 0)
    a[~keep, :3] = 0
    ys, xs = np.nonzero(keep)
    return Image.fromarray(a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])


def main():
    os.makedirs(OUT, exist_ok=True)
    sheet = Image.open(SHEET).convert("RGBA")
    for name, box in CUTS.items():
        img = cut(sheet, box)
        img = img.resize((img.width * SCALE, img.height * SCALE), Image.NEAREST)
        path = os.path.join(OUT, name + ".png")
        img.save(path, optimize=True)
        print(f"{name}: {img.width}x{img.height} -> {os.path.relpath(path, HERE)}")


if __name__ == "__main__":
    main()
