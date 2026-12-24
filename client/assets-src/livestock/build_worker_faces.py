"""Pictures of the three livestock workers for the panel's hire buttons, composed from the fashion sheets.

Run from the repo root once the fashion sheets are there: python3 client/assets-src/livestock/build_worker_faces.py
Same people as the design sheet (LIVESTOCK_WORKER_LOOKS order: braids, leaf_hat, pigtails); cells of CELL px.
Optional argument: another client/public/assets/fashion folder.
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
FASHION = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "client/public/assets/fashion"
OUT = ROOT / "client/public/assets/livestock/workers.png"
CELL = (56, 84)
ORDER = "than toc ao quan bo giay mu kinh co lung duoi".split()
LOOKS = [
    ("f", "ngam", "den", "xanh_la", ["toc_tet_doi", "yem_jean", "mu_rom", "ung"]),
    ("m", "hong", "hat_de", "xanh_duong", ["toc_ngan_roi", "yem_jean", "non_la", "ung"]),
    ("f", "sang", "nau", "nau", ["toc_hai_chum", "yem_hong", "khan_ran", "mu_rom", "ung"]),
]

manifest = json.loads((FASHION / "manifest.json").read_text())
rgb = lambda s: tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))


def person(pose, build, skin, hair, eye, items):
    spec = manifest["poses"][pose]
    out = Image.new("RGBA", (spec["w"], spec["h"]))
    flat = any(manifest["items"][i].get("flatHair") for i in items)
    parts = []
    for item in ["than", *items]:
        it = manifest["items"][item]
        files = (it.get("flat") if flat and it["slot"] == "toc" else None) or it["files"]
        sheet = Image.open(FASHION / f"{files[build]}.png").convert("RGBA")
        frames = json.loads((FASHION / f"{files[build]}.json").read_text())["frames"]
        parts += [(q[0], ORDER.index(it["slot"]), n, sheet, q) for n, q in enumerate(frames.get(pose, []))]
    for *_, sheet, (_, sx, sy, w, h, dx, dy) in sorted(parts, key=lambda p: p[:3]):
        out.alpha_composite(sheet.crop((sx, sy, sx + w, sy + h)), (spec["ox"] + dx, spec["oy"] + dy))
    colors = manifest["colors"]
    table = {}
    for kind, value in (("skin", skin), ("hair", hair), ("eye", eye)):
        for a, b in zip(colors["placeholders"][kind], colors["tables"][kind][value]):
            table[rgb(a)] = rgb(b)
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a:
                px[x, y] = (*table.get((r, g, b), (r, g, b)), a)
    return out


sheet = Image.new("RGBA", (CELL[0] * len(LOOKS), CELL[1]))
for i, look in enumerate(LOOKS):
    im = person("walk_down_0", *look)
    im = im.crop(im.getbbox())
    assert im.width <= CELL[0] and im.height <= CELL[1], im.size
    sheet.alpha_composite(im, (i * CELL[0] + (CELL[0] - im.width) // 2, CELL[1] - im.height))
sheet.save(OUT, optimize=True)
print(OUT, sheet.size)
