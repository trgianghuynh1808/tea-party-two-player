"""Cut the mermaid (Nàng tiên cá, T112) out of the user sheet.

    python3 cut_mermaid.py          # mermaid (nang_tien_ca); needs pillow, numpy, scipy (python3 -m venv /tmp/sprite-venv)

    python3 cut_mermaid.py merman   # merman (Chàng tiên cá, T114, ../sheets/merman-t114.jpg, same layout)

Source: ../sheets/mermaid-t112.jpg (896x1200, opaque WHITE background, 4x4 grid of
~224x300 cells; copied from .agents/attachments/T112/req-1.jpg when missing).
Row 1 = four swim frames facing RIGHT (head right, tail left); the other rows are
not used. The background is removed with a near-white threshold, keeping only the
sprite blobs that belong to each row-1 cell (blobs are merged with a small dilation
so the floating orb stays with the body), then white fringe left by JPEG
anti-aliasing is peeled off the edge.

Outputs (RGBA, transparent background):
- client/public/assets/fish/nang_tien_ca.png       -- frame 1, tight-cropped (FishGuide icon, static texture)
- client/public/assets/fish/nang_tien_ca_swim.png  -- 4 frames in one horizontal strip; every frame has
  the same size and is centred on the sprite's centre of mass so the loop does not jitter
"""
import os
import shutil
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
VARIANTS = {
    "mermaid": ("mermaid-t112.jpg", "T112", "nang_tien_ca"),
    "merman": ("merman-t114.jpg", "T114", "chang_tien_ca"),
}
OUT = os.path.join(HERE, "../../public/assets/fish")

COLS, CELL_W, CELL_H = 4, 224, 300
WHITE_MIN = 232  # a pixel whose R, G and B are all above this counts as background


def sprite_alpha(rgb: np.ndarray) -> np.ndarray:
    """Foreground mask: not near-white, with white fringe pixels on the edge peeled off."""
    fg = ~np.all(rgb >= WHITE_MIN, axis=2)
    fg = ndi.binary_opening(fg, iterations=1)
    # Peel light, low-saturation edge pixels (JPEG halo between sprite and white).
    for _ in range(2):
        edge = fg & ~ndi.binary_erosion(fg)
        light = (rgb.min(axis=2) > 190) & ((rgb.max(axis=2).astype(int) - rgb.min(axis=2)) < 45)
        fg = fg & ~(edge & light)
    return fg


def main() -> None:
    variant = sys.argv[1] if len(sys.argv) > 1 else "mermaid"
    sheet_name, task, fish_id = VARIANTS[variant]
    SHEET = os.path.join(HERE, "../sheets", sheet_name)
    ATTACH = os.path.join(HERE, f"../../../.agents/attachments/{task}/req-1.jpg")
    if not os.path.exists(SHEET):
        shutil.copy(ATTACH, SHEET)
    rgb = np.array(Image.open(SHEET).convert("RGB"))
    fg = sprite_alpha(rgb)
    labels, n = ndi.label(ndi.binary_dilation(fg, iterations=8))
    frames = []
    for col in range(COLS):
        cx = (col + 0.5) * CELL_W
        cy = 0.5 * CELL_H
        keep = np.zeros_like(fg)
        for i, sl in enumerate(ndi.find_objects(labels), start=1):
            ys, xs = sl
            mid_x, mid_y = (xs.start + xs.stop) / 2, (ys.start + ys.stop) / 2
            if abs(mid_x - cx) < CELL_W / 2 and abs(mid_y - cy) < CELL_H / 2:
                keep |= labels == i
        mask = fg & keep
        # Drop specks: keep components of the sprite itself that are not tiny.
        lab, k = ndi.label(mask)
        sizes = ndi.sum(mask, lab, range(1, k + 1))
        for j, size in enumerate(sizes, start=1):
            if size < 40:
                mask[lab == j] = False
        ys, xs = np.nonzero(mask)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        rgba = np.dstack([rgb, (mask * 255).astype(np.uint8)])
        frames.append((rgba, mask, (y0, y1, x0, x1)))

    # Frame 1, tight crop.
    rgba, _, (y0, y1, x0, x1) = frames[0]
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(rgba[y0:y1, x0:x1]).save(os.path.join(OUT, f"{fish_id}.png"))

    # Swim strip: one common frame size, each sprite centred on its centre of mass.
    coms = [ndi.center_of_mass(m) for _, m, _ in frames]
    half_w = max(max(c[1] - b[2], b[3] - c[1]) for c, (_, _, b) in zip(coms, frames))
    half_h = max(max(c[0] - b[0], b[1] - c[0]) for c, (_, _, b) in zip(coms, frames))
    fw, fh = int(np.ceil(half_w * 2)) + 4, int(np.ceil(half_h * 2)) + 4
    strip = Image.new("RGBA", (fw * COLS, fh), (0, 0, 0, 0))
    for i, ((rgba, _, (y0, y1, x0, x1)), (cy, cx)) in enumerate(zip(frames, coms)):
        crop = Image.fromarray(rgba[y0:y1, x0:x1])
        px = int(round(i * fw + fw / 2 - (cx - x0)))
        py = int(round(fh / 2 - (cy - y0)))
        strip.alpha_composite(crop, (px, py))
    strip.save(os.path.join(OUT, f"{fish_id}_swim.png"))
    print(f"frame size {fw}x{fh}, icon {x1 - x0}x{y1 - y0}")


if __name__ == "__main__":
    main()
