"""Cut the raked-soil garden plot out of the cream-background source ../sheets/soil-tilled-raked.png.

The plot is a brown tilled-soil block with a ragged grass-tuft border, drawn on a warm cream
background. Steps:
  1. A pixel is "cream" when it is light (min channel >= 165) and nearly grey (max - min <= 45).
     Grass and brown soil never pass this test, so the cream is keyed out without touching them.
  2. Only cream reachable from the four corners through cream is cleared (flood fill), so light
     specks inside the soil or the grass stay opaque.
  3. A 2 px fringe of semi-light pixels hugging the cut is cleared too (no cream halo on the grass).
  4. Crop tightly to the remaining content and resize with LANCZOS to fit 184x148 (aspect kept).
  5. Pixels with alpha < 32 become fully transparent so the corners are truly clear.

Needs Pillow and NumPy and SciPy. From client/assets-src/tools/:
    python3 cut_soil_plot.py
Writes client/public/assets/farm/plot_soil_tilled.png (overwrites).
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "sheets", "soil-tilled-raked.png")
DST = os.path.join(HERE, "..", "..", "public", "assets", "farm", "plot_soil_tilled.png")

CREAM_MIN, CREAM_SPREAD = 165, 45
FRINGE_MIN, FRINGE_SPREAD = 150, 60
FRINGE_PX = 2
TARGET = (184, 148)


def cream_mask(rgb, min_channel, spread):
    lo = rgb.min(axis=2)
    hi = rgb.max(axis=2)
    return (lo >= min_channel) & ((hi - lo) <= spread)


def main():
    rgba = np.asarray(Image.open(SRC).convert("RGBA")).astype(np.uint8).copy()
    rgb = rgba[..., :3].astype(np.int16)

    # 1 + 2: flood-fill the cream from the four corners.
    cream = cream_mask(rgb, CREAM_MIN, CREAM_SPREAD)
    labels, _ = ndi.label(cream)
    corner_labels = {labels[0, 0], labels[0, -1], labels[-1, 0], labels[-1, -1]} - {0}
    background = np.isin(labels, list(corner_labels))

    # 3: clear a thin fringe of light, low-saturation pixels next to the cut.
    fringe_candidates = cream_mask(rgb, FRINGE_MIN, FRINGE_SPREAD) & ~background
    keep_clear = background.copy()
    for _ in range(FRINGE_PX):
        near = ndi.binary_dilation(keep_clear, iterations=1)
        grow = near & fringe_candidates & ~keep_clear
        if not grow.any():
            break
        keep_clear |= grow

    rgba[keep_clear, 3] = 0

    # 4: crop to content.
    alpha = rgba[..., 3]
    ys, xs = np.where(alpha > 0)
    y0, y1 = ys.min(), ys.max() + 1
    x0, x1 = xs.min(), xs.max() + 1
    cut = Image.fromarray(rgba[y0:y1, x0:x1], "RGBA")
    print(f"content box: x={x0}..{x1} y={y0}..{y1} size={cut.size}")

    # Fit inside TARGET keeping the aspect ratio (forcing 184x148 would stretch the plot).
    scale = min(TARGET[0] / cut.width, TARGET[1] / cut.height)
    fit = (max(1, round(cut.width * scale)), max(1, round(cut.height * scale)))
    small = cut.resize(fit, Image.LANCZOS)

    # 5: zero near-transparent alpha so the corners are truly clear.
    arr = np.asarray(small).copy()
    arr[arr[..., 3] < 32, 3] = 0
    out = Image.fromarray(arr, "RGBA")

    os.makedirs(os.path.dirname(DST), exist_ok=True)
    out.save(DST)
    print(f"wrote {os.path.normpath(DST)} size={out.size}")


if __name__ == "__main__":
    main()
