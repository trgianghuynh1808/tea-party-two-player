"""Build the partition walls and doors of the houses from the pictures in ../houses/walls (see SOURCES.md there).

Nothing is redrawn: the low walls are put together from rows and columns of the full-height ones, the doors from their own
capitals, shafts, feet and leaves. Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/tools/build_house_walls.py
Writes client/public/assets/houses/partitions.png (overwrites). The layout is mirrored by client/src/scenes/houseWallArt.ts:

  rows 0-2   cream, wood, blue: 16 walls of 32x64, column = connectMask
  row 3      doors of 48x64: cream closed, cream open, wood closed, wood open, blue closed, blue open
  rows 4-6   cream walls again, next to a door on the left, on the right, on both sides (their panels end at its post)

Every piece has a 1 px rim repeating its edge, so that scaled drawing never picks up its neighbour.
"""
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "houses", "walls")
OUT = os.path.join(HERE, "..", "..", "public", "assets", "houses", "partitions.png")

LOOKS = ("cream", "wood", "blue")
WALL_W, DOOR_W, H, RIM = 32, 48, 64, 1
N, E, S, W = 1, 2, 4, 8

# A low wall: an 8 px top, 28 px of front under it. All looks share these, so that they fit together.
TOP, FRONT, FOOT = 16, 24, 52  # rows where the top, the front and the floor in front of it start
LEFT, RIGHT = 12, 20  # columns of the strip running down the screen
CELL_TOP = H - WALL_W - (FOOT - FRONT)  # where the cell's 32 rows start, raised by the height of the front

# Rows of the straight wall (mask 10) used for the top and the front; columns of the one running down (mask 5) for the strip.
TOP_ROWS = {"cream": range(0, 8), "wood": (0, 1, 2, 3, 4, 5, 9, 10), "blue": range(0, 8)}
FRONT_ROWS = {
    "cream": (*range(25, 36), *range(39, 56)),
    # Three of the four planks, each one row wider.
    "wood": (*range(32, 35), 34, *range(35, 44), 43, *range(44, 49), *range(56, 60), 59, *range(60, 64)),
    "blue": tuple(range(28, 56)),
}
STRIP_COLS = {look: (*range(a, a + 4), *range(28 - a, 32 - a)) for look, a in (("cream", 8), ("wood", 4), ("blue", 8))}
# The front of the wall running down starts this many rows lower than the straight one's.
END_SHIFT = {"cream": 8, "wood": 0, "blue": 8}

# Cream panels: rows with the frame, its width on each side with the gap beside it, and the narrowest stretch that gets one.
PANEL_ROWS, PANEL_SIDE, PANEL_MIN = range(32, 48), 4, 12
# Columns of a wall hidden by the post of a door next to it.
POST = 5


def load(name, width):
    im = Image.open(os.path.join(SRC, name)).convert("RGBA")
    assert im.size == (width, H), (name, im.size)
    return im


def wall(look, mask, doors=0):
    """One low wall. `doors`: 1 = a door on its left, 2 = on its right (only matters for panels)."""
    straight, down = load(f"wall_{look}_10.png", WALL_W).load(), load(f"wall_{look}_5.png", WALL_W).load()
    tops, fronts, cols = TOP_ROWS[look], FRONT_ROWS[look], STRIP_COLS[look]
    im = Image.new("RGBA", (WALL_W, H))
    out = im.load()

    def strip(y0, y1):
        for y in range(y0, y1):
            for i, col in enumerate(cols):
                out[LEFT + i, y] = down[col, (y - CELL_TOP) % 32]

    def front(x0, x1, a, b):
        """The straight front from x0 to x1, with one whole panel between a and b if it has any."""
        for i, row in enumerate(fronts):
            for x in range(x0, x1):
                col = x
                if look == "cream" and row in PANEL_ROWS:
                    col = 0
                    if b - a >= PANEL_MIN and a <= x < b:
                        col = x - a if x - a < PANEL_SIDE else WALL_W - (b - x) if b - x <= PANEL_SIDE else WALL_W // 2
                out[x, FRONT + i] = straight[col, row]

    def end_column(x, col):
        for i, row in enumerate(fronts):
            out[x, FRONT + i] = down[col, min(row + END_SHIFT[look], H - 1)]

    across = mask & (E | W)
    x0, x1 = 0 if mask & W else LEFT, WALL_W if mask & E else RIGHT
    a, b = POST if doors & 1 and mask & W else x0, WALL_W - POST if doors & 2 and mask & E else x1

    # The top.
    if mask & N:
        strip(CELL_TOP, TOP)
    if across:
        for i, row in enumerate(tops):
            for x in range(x0, x1):
                out[x, TOP + i] = straight[x, row]
        for side, x, col in ((W, LEFT, cols[0]), (E, RIGHT - 1, cols[-1])):
            for y in range(TOP + 1, FRONT):
                if not mask & side:
                    out[x, y] = down[col, y - CELL_TOP]
        # Open towards the strips above and below.
        for x in range(LEFT + 1, RIGHT - 1):
            if mask & N:
                out[x, TOP] = out[x, TOP + 1]
            if mask & S:
                out[x, FRONT - 1] = out[x, FRONT - 2]
    else:
        strip(TOP, FRONT)
        for x in range(LEFT, RIGHT):
            if not mask & N:
                out[x, TOP] = straight[x, tops[0]]
            if not mask & S and LEFT < x < RIGHT - 1:
                out[x, FRONT - 1] = straight[x, tops[-1]]

    # The front, hidden in the middle by a strip going on towards us.
    if mask & S:
        if mask & W:
            front(0, LEFT, a, LEFT)
        if mask & E:
            front(RIGHT, WALL_W, RIGHT, b)
        strip(FRONT, CELL_TOP + 32)
    elif across:
        # An open end has an edge, which is not part of the panel's stretch.
        front(x0, x1, a if mask & W else LEFT + 1, b if mask & E else RIGHT - 1)
        if not mask & W:
            end_column(LEFT, cols[0])
        if not mask & E:
            end_column(RIGHT - 1, cols[-1])
    else:
        for i, col in enumerate(cols):
            end_column(LEFT + i, col)
    return im


def door(look, state):
    """Two low posts, and between them the lower part of the leaf under its top edge."""
    whole = load(f"door_h_{look}_{state}.png", DOOR_W)
    im = Image.new("RGBA", (DOOR_W, H))
    bottom = FOOT + 1  # a door stands one row in front of the wall
    top = bottom - 39
    if state == "closed":
        # Top edge with the start of the panels, then from the middle bar with the handle down.
        y = FOOT - 27
        im.paste(whole.crop((8, 7, 40, 10)), (8, y))
        im.paste(whole.crop((8, 31, 40, 55)), (8, y + 3))
    post = Image.new("RGBA", (10, 39))
    shaft = whole.crop((1, 7, 8, 31))
    post.paste(shaft, (1, 6))
    post.paste(whole.crop((0, 46, 8, 55)), (0, 30))
    # Both ends of the lintel make the capital.
    capital = Image.new("RGBA", (10, 6))
    capital.paste(whole.crop((1, 1, 6, 7)), (0, 0))
    capital.paste(whole.crop((42, 1, 47, 7)), (5, 0))
    post.alpha_composite(capital)
    im.alpha_composite(post, (0, top))
    im.alpha_composite(post.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (DOOR_W - 10, top))
    return im


def put(atlas, im, column, row):
    x, y = column * (im.width + 2 * RIM) + RIM, row * (H + 2 * RIM) + RIM
    for dx, dy in ((-RIM, 0), (RIM, 0), (0, -RIM), (0, RIM)):
        atlas.paste(im, (x + dx, y + dy))
    atlas.paste(im, (x, y))


def main():
    atlas = Image.new("RGBA", (16 * (WALL_W + 2 * RIM), 7 * (H + 2 * RIM)), (0, 0, 0, 0))
    for row, look in enumerate(LOOKS):
        for mask in range(16):
            put(atlas, wall(look, mask), mask, row)
        for i, state in enumerate(("closed", "open")):
            put(atlas, door(look, state), row * 2 + i, 3)
    for doors in (1, 2, 3):
        for mask in range(16):
            put(atlas, wall("cream", mask, doors), mask, 3 + doors)
    atlas.save(OUT, optimize=True)
    print(os.path.normpath(OUT), atlas.size, os.path.getsize(OUT))


if __name__ == "__main__":
    main()
