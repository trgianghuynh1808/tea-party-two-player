"""Draw the shop, restaurant and street art and pack it: python3 build_shop_art.py   (needs Pillow)

Writes client/public/assets/scene/{rooms,world,items}.png, client/src/scenes/sceneAtlas.json (where each picture is)
and the build panel's floor thumbnails client/public/assets/build/floor_*.png.

- rooms: the two interiors, floor and wall in one picture each.
- world: everything drawn at one art pixel = one world pixel (nearest-neighbour).
- items: small pictures shown at any size (smooth scaling), so they are packed at two or more times that size.
"""
import hashlib, json, os, subprocess, sys, tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(HERE, "../..")
OUT = os.path.join(CLIENT, "public/assets/scene")
MAX = 2048

STATIONS = ["black_tea", "green_tea", "pearl", "cheese_foam", "passion", "milk", "orange", "watermelon", "lemon", "cup_shelf"]
KITCHEN = ["chop", "fry", "boil", "grill", "bake", "deepfry", "blend", "brew"]
FLOORS = ["floor_wood", "floor_stone", "floor_tile", "floor_pink", "path_dirt"]
SHEETS = {
    "rooms": ["room-shop", "room-rest"],
    "world": ["grass", "front-shop", "front-rest", "front-pond", "front-farm", "pond-front", "veg-bed", "lot-shop", "lot-rest", "path-street"]
    + ["house-front", "house-frame-wall", "house-frame-roof", "house-frame-door"]
    + [f"mat-{m}" for m in ("in", "shop", "rest", "pond", "farm")]
    + ["stall-180", "stall-150", "table", "trash"]
    + [f"station-{s}" for s in STATIONS]
    + [f"kitchen-{k}" for k in (*KITCHEN, "crate", "shelf")]
    + [f"bf-{f}" for f in FLOORS],
    "items": [f"ingredient-{s}" for s in STATIONS if s not in ("cup_shelf", "green_tea")]
    + [f"dish-{d}" for d in ("plate", "bowl", "glass", "burnt")]
    + [f"mark-{m}" for m in (*KITCHEN, "smoke", "drop")],
}
WIDTH = {"rooms": MAX, "world": 1024, "items": 512}
# Pictures laid side by side: their edge pixels are repeated around them, so no gap shows between two copies.
TILED = {"grass", "lot-shop", "lot-rest", "path-street", "house-frame-wall", "house-frame-roof", *(f"bf-{f}" for f in FLOORS)}


def pack(pictures, width):
    """Rows of pictures, tallest first, 2 px apart: {name: (x, y)} and the sheet's size."""
    at, x, y, row, used = {}, 1, 1, 0, 0
    for name in sorted(pictures, key=lambda n: (-pictures[n].height, -pictures[n].width, n)):
        w, h = pictures[name].size
        if x + w + 1 > width:
            x, y, row = 1, y + row + 2, 0
        at[name] = (x, y)
        x, row, used = x + w + 2, max(row, h), max(used, x + w + 1)
    return at, (used, y + row + 1)


def main():
    os.makedirs(OUT, exist_ok=True)
    index = {"version": "", "sheets": {}}
    digest = hashlib.sha256()
    with tempfile.TemporaryDirectory() as tmp:
        for script in ("art.py", "rooms.py", "front.py", "extra.py"):
            subprocess.run([sys.executable, os.path.join(HERE, script), HERE, tmp], check=True, stdout=subprocess.DEVNULL)
        for sheet, names in SHEETS.items():
            pictures = {n: Image.open(os.path.join(tmp, n + ".png")).convert("RGBA") for n in names}
            if sheet == "items":
                for n, im in pictures.items():
                    if not n.startswith("ingredient-"):
                        pictures[n] = im.resize((im.width * 2, im.height * 2), Image.NEAREST)
            at, size = pack(pictures, WIDTH[sheet])
            assert max(size) <= MAX, (sheet, size)
            out = Image.new("RGBA", size)
            for n, im in pictures.items():
                x, y = at[n]
                if n in TILED:
                    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        out.paste(im, (x + dx, y + dy))
                out.paste(im, (x, y))
            out.save(os.path.join(OUT, sheet + ".png"), optimize=True)
            digest.update(out.tobytes())
            index["sheets"][sheet] = {n: [*at[n], *pictures[n].size] for n in names}
            print(sheet, size, os.path.getsize(os.path.join(OUT, sheet + ".png")))
        for f in FLOORS:
            Image.open(os.path.join(tmp, f"bf-{f}.png")).save(os.path.join(CLIENT, f"public/assets/build/{f}.png"), optimize=True)
        if len(sys.argv) > 1:  # keep the single pictures too, to look at them
            for n in os.listdir(tmp):
                Image.open(os.path.join(tmp, n)).save(os.path.join(sys.argv[1], n))
    index["version"] = digest.hexdigest()[:10]
    with open(os.path.join(CLIENT, "src/scenes/sceneAtlas.json"), "w") as f:
        json.dump(index, f, separators=(",", ":"))
        f.write("\n")


if __name__ == "__main__":
    main()
