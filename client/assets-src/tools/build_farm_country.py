"""Build the garden scenery ("country farm" look) from the packs in ../farm-country (see CREDITS.md).

Everything is cut and pasted at 1x (no scaling, no smoothing) and the random scatter is seeded, so running
the script again writes the same files. Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/tools/build_farm_country.py
Writes client/public/assets/farm/scene/ (overwrites). Positions are relative to the garden box (FARM.x, FARM.y):

  background.png      960x600, opaque, top-left (0, 0): grass, paths, fence, flowers, bushes, pond, hay, barrel,
                      signpost, corner trees and the plank deck on the exit mat. No house, nest or lands.
  worker-house.png    top-left HOUSE_AT; the door's foot is FARM_WORKER_HOME (76, 138).
  bird-nest.png       top-left NEST_AT; the nest's mouth is FARM_BIRD_NEST (884, 116).
  land-owned-<0..3>   centred on farmLandSpot(land): the bought dirt patch, cut to merge with the path above it.
  land-wild-<0..1>    centred on farmLandSpot(land), variant land % 2: the overgrown, unbought land with its sign.

The numbers below mirror shared/src/world.ts; change both together.
"""
import os
import random

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "farm-country")
DST = os.path.join(HERE, "..", "..", "public", "assets", "farm", "scene")

W, H = 960, 600  # FARM
LAND_W, LAND_H = 296, 158  # FARM_LAND_W, FARM_LAND_H
HOME = (76, 138)  # FARM_WORKER_HOME
NEST = (884, 116)  # FARM_BIRD_NEST
EXIT = (24, 560, 96, 590)  # FARM_EXIT_ZONE

HOUSE_BOX = (12, 8, 140, 148)
NEST_BOX = (852, 84, 916, 148)
HOUSE_AT, NEST_AT = HOUSE_BOX[:2], NEST_BOX[:2]
OWNED_SIZE = (LAND_W + 36, LAND_H + 36)
WILD_SIZE = (LAND_W + 36, 224)  # tall grass sticks out above the land

T = 32


def land(i):
    """farmLandSpot"""
    return 315 + (i % 2) * 330, 235 + (i // 2) * 225


def load(*path):
    return Image.open(os.path.join(SRC, *path)).convert("RGBA")


def tile(im, x, y):
    return im.crop((x, y, x + T, y + T))


def cut(im, x, y, w, h):
    """Crop a cell and trim its empty border."""
    c = im.crop((x, y, x + w, y + h))
    box = c.getchannel("A").getbbox()
    return c.crop(box) if box else c


def over(canvas, sprite, x, y):
    """Alpha-composite that may hang over the canvas edge."""
    layer = Image.new("RGBA", canvas.size)
    layer.paste(sprite, (x, y))
    canvas.alpha_composite(layer)


def put(canvas, sprite, cx, foot):
    over(canvas, sprite, cx - sprite.width // 2, foot - sprite.height)


def blank(size=(W, H)):
    return Image.new("RGBA", size)


TERRAIN = ("lpcr-terrain", "Terrain")
OBJECTS = ("lpcr-terrain", "Terrain Objects")
grass_dirt = load(*TERRAIN, "Grass-Dirt (Spring).png")
dirt_sheet = load(*TERRAIN, "Dirt (Non-Winter).png")
grass_dark = load(*TERRAIN, "Grass (Summer).png")
shallows = load(*TERRAIN, "Grass-Shallows (Spring).png")
aquatic = load(*OBJECTS, "Aquatic Plants (Animated).png")
bush_b = load(*OBJECTS, "Bush - Seasonal B.png")
bush_c = load(*OBJECTS, "Bush - Seasonal C.png")
flowers = load(*OBJECTS, "Flowers - Garden.png")
wildflowers = load(*OBJECTS, "Flowers - Wildflowers (Spring).png")
tall_grass = load(*OBJECTS, "Grasses, Tall.png")
mushrooms = load(*OBJECTS, "Mushrooms.png")
rocks = load(*OBJECTS, "Rocks, Grasslands.png")
trees = load(*OBJECTS, "Trees, Generic.png")
trunks = load(*OBJECTS, "Trees, Trunks.png")
bridge = load("lpcr-terrain", "Structures", "Bridge.png")
barn = load("lpc-farm", "lpc-farm", "barn.png")
sign = load("lpc-sign-post", "sign.png")
nest_art = load("bird-nest", "nest64.png")

GRASS = grass_dirt.getpixel((48, 48))
BUSH_GREEN, BUSH_PINK, BUSH_ROUND = (0, 0), (32, 32), (32, 0)

# Grass-dirt tile for the four corners (top-left, top-right, bottom-left, bottom-right) that are dirt.
CORNER_TILES = {
    (1, 1, 0, 0): (32, 0), (0, 0, 1, 1): (32, 64), (1, 0, 1, 0): (0, 32), (0, 1, 0, 1): (64, 32),
    (1, 1, 1, 0): (0, 0), (1, 1, 0, 1): (64, 0), (1, 0, 1, 1): (0, 64), (0, 1, 1, 1): (64, 64),
    (0, 0, 0, 1): (0, 96), (0, 0, 1, 0): (32, 96), (0, 1, 0, 0): (0, 128), (1, 0, 0, 0): (32, 128),
}


def flower(col, row):
    return cut(flowers, 32 * col, 32 * row, 32, 32)


def bush(at):
    return cut(bush_c, *at, 32, 32)


def dirt(rnd):
    return tile(dirt_sheet, rnd.choice((0, 32, 64)), rnd.choice((0, 32)))


def nine_patch(size, corners, edges, centre):
    """corners: tl, tr, bl, br; edges: top, left, right, bottom; centre: () -> tile."""
    w, h = size
    im = blank(size)
    for y in range(T, h - T, T):
        for x in range(T, w - T, T):
            im.paste(centre(), (x, y))
    for x in range(T, w - T, T):
        im.paste(edges[0], (x, 0))
        im.paste(edges[3], (x, h - T))
    for y in range(T, h - T, T):
        im.paste(edges[1], (0, y))
        im.paste(edges[2], (w - T, y))
    for corner, at in zip(corners, ((0, 0), (w - T, 0), (0, h - T), (w - T, h - T))):
        im.paste(corner, at)
    return im


def block_patch(sheet, oy, size):
    """Nine-patch from a plain 3x3 tile block at (0, oy)."""
    at = lambda col, row: tile(sheet, 32 * col, oy + 32 * row)
    return nine_patch(size, (at(0, 0), at(2, 0), at(0, 2), at(2, 2)), (at(1, 0), at(0, 1), at(2, 1), at(1, 2)), lambda: at(1, 1))


def owned_patch(i, rnd):
    """The dirt of a bought land on a garden-sized layer."""
    at = lambda x, y: tile(grass_dirt, x, y)
    patch = nine_patch(
        OWNED_SIZE,
        (at(0, 96), at(32, 96), at(0, 128), at(32, 128)),
        (at(32, 64), at(64, 32), at(0, 32), at(32, 0)),
        lambda: dirt(rnd),
    )
    layer = blank()
    x, y = land(i)
    layer.paste(patch, (x - patch.width // 2, y - patch.height // 2))
    return layer


def path_layer(rnd):
    """Path from the house (x 76) down to the exit, with one row above each pair of lands (y 140, 364)."""
    verts = {(0, j) for j in range(16)}
    verts |= {(i, j) for i in range(23) for j in (0, 7)}
    verts |= {(i, j) for i in (-1, 1) for j in range(13, 16)}
    layer = blank()
    for i in range(-4, 31):
        for j in range(-1, 20):
            key = tuple(int(v in verts) for v in ((i, j), (i + 1, j), (i, j + 1), (i + 1, j + 1)))
            if any(key):
                layer.paste(dirt(rnd) if all(key) else tile(grass_dirt, *CORNER_TILES[key]), (76 + T * i, 140 + T * j))
    return layer


def is_dirt(p):
    return p[3] > 200 and p[0] > p[1]


def is_blade(p):
    return p[3] > 200 and p != GRASS


def merge_path(base, path):
    """Paste dirt and grass blades, not the tiles' plain grass (it would wipe the tufts)."""
    src, dst = path.load(), base.load()
    for y in range(H):
        for x in range(W):
            if is_dirt(src[x, y]) or is_blade(src[x, y]):
                dst[x, y] = src[x, y]


def cut_owned(i, patch, path, before, after):
    """Keep the patch's pixels that win over the path (dirt first, then the darker blade) and aren't under a decoration."""
    x0, y0 = land(i)[0] - OWNED_SIZE[0] // 2, land(i)[1] - OWNED_SIZE[1] // 2
    out = blank(OWNED_SIZE)
    src, road, a, b, dst = patch.load(), path.load(), before.load(), after.load(), out.load()
    for y in range(OWNED_SIZE[1]):
        for x in range(OWNED_SIZE[0]):
            at = (x0 + x, y0 + y)
            p, q = src[at], road[at]
            wins = is_dirt(p) or (is_blade(p) and not is_dirt(q) and (not is_blade(q) or sum(p) < sum(q)))
            if wins and a[at] == b[at]:
                dst[x, y] = p
    return out


def wild_land(variant):
    """Unbought land: dark overgrown grass with weeds, rocks and a sign."""
    im = blank(WILD_SIZE)
    cx, cy = WILD_SIZE[0] // 2, WILD_SIZE[1] // 2
    patch = block_patch(grass_dark, 0, (LAND_W + 14, LAND_H + 14))
    im.alpha_composite(patch, (cx - patch.width // 2, cy - patch.height // 2))
    blades = lambda col: cut(tall_grass, 32 * col, 0, 32, 64)
    slots = [
        (-118, -34), (-70, -48), (70, -46), (120, -30), (-60, 20), (-120, 34), (62, 30),
        (118, 44), (-8, 60), (-40, -14), (36, -12), (-86, 66), (90, 70),
    ]
    art = [
        cut(rocks, 64, 192, 64, 32), blades(2), blades(4), cut(rocks, 128, 192, 32, 32), cut(trunks, 128, 0, 32, 32),
        blades(0), cut(bush_b, 0, 0, 32, 32), blades(5), blades(1), cut(mushrooms, 96, 32, 32, 32), flower(9, 2),
        blades(3), cut(rocks, 160, 192, 32, 32),
    ]
    if variant == 1:
        art = art[3:] + art[:3]
    items = [(cy + dy, cx + dx, s) for (dx, dy), s in zip(slots, art)] + [(cy + 26, cx + 4, sign)]
    for foot, x, s in sorted(items, key=lambda it: it[0]):
        put(im, s, x, foot)
    return im


def draw_pond(c):
    c.alpha_composite(block_patch(shallows, 96, (96, 72)), (852, 136))
    over(c, cut(aquatic, 0, 0, 32, 32), 882, 166)
    over(c, cut(aquatic, 0, 96, 32, 32), 890, 167)


def draw_fence(c):
    rail, post = tile(barn, 32, 1056), tile(barn, 0, 1088)
    left, right = tile(barn, 0, 1056), tile(barn, 64, 1056)
    for j in range(1, 18):
        over(c, post, 0, T * j)
        over(c, post, 936, T * j)
    for i in range(1, 29):
        over(c, rail, T * i, 0)
    over(c, left, 0, 0)
    over(c, right, 928, 0)
    for i in range(4, 29):
        over(c, rail, T * i, 568)
    over(c, left.crop((0, 0, 22, 32)), 0, 568)
    over(c, right, 928, 568)


def draw_exit_deck(c):
    planks = bridge.crop((1, 80, 31, 110))
    w, h = EXIT[2] - EXIT[0], EXIT[3] - EXIT[1]
    deck = blank((w, h))
    for x in (0, 24, 48):
        deck.paste(planks.crop((3, 0, 27, 30)), (x, 0))
    deck.paste(planks.crop((0, 0, 3, 30)), (0, 0))
    deck.paste(planks.crop((27, 0, 30, 30)), (w - 3, 0))
    ImageDraw.Draw(deck).rectangle((0, 0, w - 1, h - 1), outline=(72, 38, 30, 255))
    c.alpha_composite(deck, EXIT[:2])


def draw_house(c):
    """Log walls, thatched roof, door on HOME, soft shadow and the two flower clumps by the walls."""
    house = blank((128, 130))
    house.alpha_composite(barn.crop((192, 126, 288, 192)), (16, 64))
    house.alpha_composite(cut(barn, 976, 192, 32, 64).crop((0, 0, 32, 62)), (49, 68))
    window = cut(barn, 736, 352, 32, 48)
    house.alpha_composite(window, (18, 80))
    house.alpha_composite(window, (80, 80))
    house.alpha_composite(barn.crop((512, 1024, 640, 1088)), (0, 8))
    c.alpha_composite(Image.new("RGBA", (100, 40), (30, 35, 25, 90)), (28, 102))
    c.alpha_composite(house, (HOME[0] - 64, HOME[1] - 130))
    put(c, flower(1, 1), 36, 147)
    put(c, flower(5, 1), 117, 147)


def draw_nest(c):
    """Straw nest on a stump, its mouth on NEST."""
    put(c, cut(trunks, 25, 64, 48, 64), NEST[0], 146)
    nest = nest_art.crop(nest_art.getbbox())
    over(c, nest, NEST[0] - nest.width // 2 - 2, NEST[1] - nest.height // 2 - 6)


def draw_decorations(c, rnd):
    put(c, cut(barn, 96, 1248, 32, 64), 132, 200)  # barrel
    for s, x, foot in (
        (flower(3, 1), 826, 196), (flower(0, 1), 836, 160), (cut(rocks, 160, 96, 32, 32), 826, 226), (sign, 128, 522),
        # Hedges and flowers hugging the fence: top, bottom, right, left.
        (bush(BUSH_GREEN), 205, 46), (flower(4, 1), 238, 46), (bush(BUSH_PINK), 262, 46), (bush(BUSH_PINK), 585, 46),
        (flower(5, 1), 618, 46), (bush(BUSH_GREEN), 650, 46), (bush(BUSH_ROUND), 730, 46), (flower(1, 1), 762, 46),
        (flower(2, 1), 212, 592), (bush(BUSH_GREEN), 244, 592), (bush(BUSH_PINK), 470, 592), (flower(5, 1), 500, 592),
        (bush(BUSH_GREEN), 530, 592), (flower(1, 1), 800, 592), (bush(BUSH_PINK), 832, 592), (flower(3, 1), 866, 592),
        (bush(BUSH_GREEN), 936, 300), (flower(5, 1), 936, 330), (bush(BUSH_PINK), 936, 452), (flower(0, 1), 936, 484),
        (flower(1, 1), 24, 262), (bush(BUSH_GREEN), 24, 292), (bush(BUSH_ROUND), 24, 420), (flower(3, 1), 24, 450),
    ):
        put(c, s, x, foot)
    canopy = cut(trees, 32, 0, 96, 96)
    over(c, canopy, 898, -52)
    over(c, canopy, 900, 548)
    # Small flat wildflowers on the free lawn, off the lands and the lower path.
    for _ in range(46):
        s = cut(wildflowers, 16 * rnd.randrange(9), 32 * rnd.randrange(5), 16, 32)
        x, y = rnd.choice((
            (rnd.randrange(815, 915), rnd.randrange(225, 545)),
            (rnd.randrange(170, 790), rnd.randrange(55, 95)),
            (rnd.randrange(110, 150), rnd.randrange(210, 520)),
        ))
        if not 335 < y < 400:
            put(c, s, x, y)


def save(im, name):
    """Indexed PNG when the picture has at most 256 colours (lossless), else true colour."""
    im = im.convert("RGBA")
    im.putdata([p if p[3] else (0, 0, 0, 0) for p in im.getdata()])
    colours = sorted(p for _, p in im.getcolors(W * H))
    path = os.path.join(DST, name + ".png")
    if len(colours) > 256:
        im = im.convert("RGB") if im.getextrema()[3][0] == 255 else im
        im.save(path, optimize=True)
        return
    index = {p: i for i, p in enumerate(colours)}
    out = Image.new("P", im.size)
    out.putdata([index[p] for p in im.getdata()])
    out.putpalette([v for p in colours for v in p[:3]])
    alphas = bytes(p[3] for p in colours)
    out.save(path, optimize=True, **({"transparency": alphas} if min(alphas) < 255 else {}))


def main():
    os.makedirs(DST, exist_ok=True)
    rnd = random.Random(7)
    background = Image.new("RGBA", (W, H), GRASS)
    for _ in range(70):
        if rnd.random() < 0.75:
            tuft = tile(grass_dirt, rnd.choice((0, 32, 64)), 160)
        else:
            tuft = tile(grass_dirt, rnd.choice((0, 32)), 192)
        background.alpha_composite(tuft, (rnd.randrange(0, W - 32), rnd.randrange(0, H - 32)))
    path = path_layer(rnd)
    patches = [owned_patch(i, rnd if i < 2 else random.Random(100 + i)) for i in range(4)]
    merge_path(background, path)
    plain = background.copy()

    draw_pond(background)
    draw_fence(background)
    draw_exit_deck(background)
    hay = blank()
    put(hay, cut(barn, 224, 1160, 64, 96), 26, 204)
    background.alpha_composite(hay)
    draw_decorations(background, rnd)
    save(background, "background")

    for i, patch in enumerate(patches):
        save(cut_owned(i, patch, path, plain, background), f"land-owned-{i}")
    for variant in range(2):
        save(wild_land(variant), f"land-wild-{variant}")

    # The haystack (in the background) stands in front of the house's corner: leave its shape out.
    house = blank()
    draw_house(house)
    house.paste((0, 0, 0, 0), mask=hay.getchannel("A").point(lambda a: 255 if a else 0))
    nest = blank()
    draw_nest(nest)
    for layer, box, name in ((house, HOUSE_BOX, "worker-house"), (nest, NEST_BOX, "bird-nest")):
        left, top, right, bottom = layer.getbbox()
        assert left >= box[0] and top >= box[1] and right <= box[2] and bottom <= box[3], (name, layer.getbbox())
        save(layer.crop(box), name)


if __name__ == "__main__":
    main()
