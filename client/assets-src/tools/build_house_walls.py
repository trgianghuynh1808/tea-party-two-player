"""Pack the partition walls and doors of the houses (../houses/walls, see SOURCES.md there) into one picture.

Nothing is redrawn. Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/tools/build_house_walls.py
Writes client/public/assets/houses/partitions.png (overwrites). The layout is mirrored by client/src/scenes/houseWallArt.ts:

  rows 0-2   cream, wood, blue: 16 walls of 32x64, column = connectMask
  row 3      doors of 48x64: cream closed, cream open, wood closed, wood open, blue closed, blue open

Every piece has a 1 px rim repeating its edge, so that scaled drawing never picks up its neighbour.
"""
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "houses", "walls")
OUT = os.path.join(HERE, "..", "..", "public", "assets", "houses", "partitions.png")

LOOKS = ("cream", "wood", "blue")
WALL_W, DOOR_W, H, RIM = 32, 48, 64, 1


def put(atlas, name, width, column, row):
    im = Image.open(os.path.join(SRC, name)).convert("RGBA")
    assert im.size == (width, H), (name, im.size)
    x, y = column * (width + 2 * RIM) + RIM, row * (H + 2 * RIM) + RIM
    for dx, dy in ((-RIM, 0), (RIM, 0), (0, -RIM), (0, RIM)):
        atlas.paste(im, (x + dx, y + dy))
    atlas.paste(im, (x, y))


def main():
    atlas = Image.new("RGBA", (16 * (WALL_W + 2 * RIM), 4 * (H + 2 * RIM)), (0, 0, 0, 0))
    for row, look in enumerate(LOOKS):
        for mask in range(16):
            put(atlas, f"wall_{look}_{mask}.png", WALL_W, mask, row)
        for i, state in enumerate(("closed", "open")):
            put(atlas, f"door_h_{look}_{state}.png", DOOR_W, row * 2 + i, 3)
    atlas.save(OUT, optimize=True)
    print(os.path.normpath(OUT), atlas.size, os.path.getsize(OUT))


if __name__ == "__main__":
    main()
