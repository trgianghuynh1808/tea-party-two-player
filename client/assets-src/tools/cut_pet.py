"""Build the pet art (Cat Pack - Pochi by ToffeeCraft) for the decor catalog.

    python3 -I client/assets-src/tools/cut_pet.py   # needs Pillow, NumPy, SciPy

- sheets/pet-pochi-run.png (7 frames, one 32 px slot each, cat faces RIGHT) ->
  public/assets/decor/pets/pochi_run.png (224x32 strip, 7 frames of 32x32) and
  pochi_idle.png (frame 0). Pixel art: nothing is smoothed or resized.
- sheets/pet-cage-pochi.png (screenshot on a flat blue background) -> pet_cage.png:
  blue pixels connected to the border become transparent, a blue fringe along the
  cut is removed, the result is trimmed and shrunk to CAGE_WIDTH px (nearest neighbour).
"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SHEETS = os.path.join(ROOT, "assets-src", "sheets")
OUT = os.path.join(ROOT, "public", "assets", "decor", "pets")
FRAME, FRAMES, CAGE_WIDTH = 32, 7, 44
BG_DIST, FRINGE_DIST = 40, 90

os.makedirs(OUT, exist_ok=True)

# Cat strip: frames sit in 32 px slots from the left.
run = Image.open(os.path.join(SHEETS, "pet-pochi-run.png")).convert("RGBA")
strip = run.crop((0, 0, FRAME * FRAMES, FRAME))
strip.save(os.path.join(OUT, "pochi_run.png"))
strip.crop((0, 0, FRAME, FRAME)).save(os.path.join(OUT, "pochi_idle.png"))

# Cage: flat background colour from the corner, flood from the border.
a = np.asarray(Image.open(os.path.join(SHEETS, "pet-cage-pochi.png")).convert("RGBA")).copy()
rgb = a[..., :3].astype(int)
dist = np.abs(rgb - rgb[0, 0]).sum(-1)
lab, _ = ndi.label(dist <= BG_DIST)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
for _ in range(2):  # peel blue-tinted anti-aliased edge pixels
    bg |= ndi.binary_dilation(bg) & (dist <= FRINGE_DIST)
fg, n = ndi.label(~bg)
keep = fg == (int(np.argmax(ndi.sum(~bg, fg, range(1, n + 1)))) + 1)
keep = ndi.binary_fill_holes(keep)
a[..., 3] = np.where(keep, 255, 0)
ys, xs = np.nonzero(keep)
cage = Image.fromarray(a[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
h = max(1, round(cage.height * CAGE_WIDTH / cage.width))
cage.resize((CAGE_WIDTH, h), Image.NEAREST).save(os.path.join(OUT, "pet_cage.png"))
