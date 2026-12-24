"""Build the player's houses (outside pictures, shop thumbnails, rooms) from the packs in ../houses (see SOURCES.md there).

Pieces are cut, pasted and scaled by whole numbers only, nothing is random: running the script again writes the same
files. Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/tools/build_houses.py
Writes client/public/assets/houses/ (overwrites):

  <id>.png          the house with its ground shadow
  <id>-thumb.png    small picture for the shop card (at most THUMB px)
  floor-<look>.png  600x270, the room below the back wall
  wall-<look>.png   600x90, the back wall with its windows

It prints the `image` (size, dx, dy) and `doorX` each house needs in shared/src/houses.ts for the footprint widths in
WIDTH below; change both together.
"""
import os

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "houses")
DST = os.path.join(HERE, "..", "..", "public", "assets", "houses")

CELL = 40  # BUILD_TILE
THUMB = (120, 104)  # twice the shop card's box
# Ground shadow: how far it sticks out below the walls and on both sides.
SHADOW_BELOW, SHADOW_SIDE = 7, 6
# Footprint width (cells) and doorX (px from the footprint's left edge) of each house, as in houses.ts. Doors stand in
# the middle of a cell or on a grid line, so a one-cell path leads straight to them.
PLACE = {
    "tent": (4, 80),
    "leaf_hut": (5, 100),
    "mushroom": (5, 100),
    "tree_stump": (5, 100),
    "thatched_cottage": (4, 60),
    "plaster_cottage": (5, 60),
    "white_cottage": (4, 40),
    "forest_cabin": (7, 120),
    "windmill": (4, 80),
    "timber_house": (8, 160),
    "barn": (8, 140),
    "manor": (10, 200),
    "castle": (12, 240),
}


# ---------------------------------------------------------------- Helpers

def load(*path):
    return Image.open(os.path.join(SRC, *path)).convert("RGBA")


def new(w, h):
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def cut(im, x, y, x2, y2):
    return im.crop((x, y, x2, y2))


def box(im, x, y, w, h):
    return im.crop((x, y, x + w, y + h))


def put(canvas, piece, x, y):
    layer = new(*canvas.size)
    layer.paste(piece, (x, y))
    canvas.alpha_composite(layer)


def tile(piece, w, h=None):
    h = h or piece.height
    out = new(w, h)
    for y in range(0, h, piece.height):
        for x in range(0, w, piece.width):
            put(out, piece, x, y)
    return out


def flip(im):
    return im.transpose(Image.FLIP_LEFT_RIGHT)


def up(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


def key(im, is_background):
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            if is_background(*px[x, y][:3]):
                px[x, y] = (0, 0, 0, 0)
    return im


def hard(im):
    """Drop the pack's own faint shadows: every pixel is either solid or gone."""
    im = im.copy()
    im.putalpha(im.getchannel("A").point(lambda v: 255 if v > 200 else 0))
    return im


def save(im, name):
    im.save(os.path.join(DST, name + ".png"), optimize=True)


# ---------------------------------------------------------------- Houses

def house(name, im, door_x, door_y, k=1):
    """Write a house; the door's middle and foot are in px of `im`, which is then scaled k times."""
    im = hard(im)
    b = im.getchannel("A").getbbox()
    im = up(im.crop(b), k)
    door_x, door_y = (door_x - b[0]) * k, (door_y - b[1]) * k
    w, h = im.size
    # The walls stand on the shadow; what is below the door (a step, flowers, roots) reaches over it.
    out = new(w + 2 * SHADOW_SIDE, max(h, door_y + SHADOW_BELOW))
    shadow = new(*out.size)
    ImageDraw.Draw(shadow).ellipse((SHADOW_SIDE, door_y - 14, w + 2 * SHADOW_SIDE - 1, door_y + SHADOW_BELOW - 1), fill=(30, 45, 25, 55))
    out.alpha_composite(shadow)
    put(out, im, SHADOW_SIDE, 0)
    save(out, name)
    small = im.copy()
    small.thumbnail(THUMB, Image.LANCZOS)
    save(small.quantize(96, Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE), name + "-thumb")

    cells, at = PLACE[name]
    dx = at - (door_x + SHADOW_SIDE) - (cells * CELL - out.width) / 2
    print(f"{name}: w {cells}, doorX {at}, image {out.width} x {out.height}, dx {dx:g}, dy {out.height - door_y}")


def build_simple():
    house("tent", load("tent-rework", "tent-tan.png"), 80, 152)

    v = load("primitive-village", "tileset_town_070419_zp.png")
    o = cut(v, 198, 0, 288, 72)
    put(o, cut(v, 144, 36, 158, 60), 39, 48)  # door
    put(o, cut(v, 130, 18, 140, 40), 17, 46)  # windows
    put(o, cut(v, 160, 18, 170, 40), 64, 46)
    house("leaf_hut", o, 46, 72, 2)

    house("mushroom", cut(load("mushroom-houses", "mushroom_houses-RGB.png"), 64, 0, 128, 64), 33, 63, 3)
    house("tree_stump", load("tree-house-3", "TREE_HOUSE3.png"), 112, 175)
    house("forest_cabin", cut(load("cottage-lexaei", "cabin-in-the-woods-assets.png"), 96, 0, 250, 130), 71, 124, 2)


def build_farm():
    """Thatched cottage, windmill and barn, put together from the modular barn of [LPC] Farm."""
    b = load("lpc-farm", "barn.png")

    def beam(w):
        return tile(cut(b, 10, 192, 80, 201), w)

    def frame(w, h, col):
        """Plank wall with corner posts and a top beam; col 0 = red, 192 = brown."""
        o = tile(cut(b, col + 8, 96, col + 88, 192), w, h)
        post = tile(cut(b, col + 1, 200, col + 8, 278), 7, h)
        put(o, post, 0, 0)
        put(o, flip(post), w - 7, 0)
        put(o, tile(cut(b, col + 10, 192, col + 80, 201), w), 0, 0)
        return o

    gable = cut(b, 896, 320, 1024, 386)
    door = cut(b, 914, 104, 944, 180)
    window = cut(b, 784, 346, 816, 388)

    o = new(170, 240)
    put(o, frame(126, 96, 192), 22, 126)
    put(o, gable, 21, 63)
    put(o, cut(b, 658, 512, 814, 650), 7, 0)
    put(o, door, 44, 146)
    put(o, window, 102, 152)
    put(o, cut(b, 745, 325, 760, 342), 77, 100)
    house("thatched_cottage", o, 59, 222)

    o = new(200, 420)
    put(o, frame(126, 192, 192), 37, 190)
    put(o, gable, 36, 128)
    put(o, cut(b, 410, 512, 550, 680), 30, 62)
    put(o, window, 52, 290)
    put(o, window, 116, 290)
    put(o, door, 85, 306)
    put(o, cut(load("lpc-farm", "blade.png"), 0, 0, 128, 128), 36, 118)
    house("windmill", o, 100, 382)

    o = new(330, 370)
    silo = new(64, 260)
    put(silo, cut(b, 0, 768, 64, 860), 0, 0)
    put(silo, tile(cut(b, 0, 845, 64, 893), 64, 120), 0, 90)
    put(silo, cut(b, 0, 880, 64, 924), 0, 208)
    put(o, cut(silo, 0, 0, 62, 252), 250, 104)
    x = 40
    put(o, frame(192, 192, 0), x, 160)
    put(o, cut(b, 0, 356, 192, 416), x, 100)
    put(o, beam(192), x, 160)
    put(o, cut(b, 0, 512, 192, 676), x, 0)
    put(o, cut(b, 450, 256, 512, 320), x + 65, 172)
    for wx in (18, 144):
        put(o, cut(b, 464, 344, 494, 384), x + wx, 180)
    put(o, cut(b, 590, 394, 650, 480), x + 66, 266)  # firewood seen through the open gate
    put(o, cut(b, 640, 394, 700, 480), x + 90, 266)
    put(o, beam(192), x, 254)
    put(o, cut(b, 530, 0, 592, 96), x + 7, 256)
    put(o, cut(b, 626, 0, 688, 96), x + 123, 256)
    put(o, cut(b, 228, 1164, 284, 1236), 0, 290)
    house("barn", o, x + 96, 352)


def build_medieval():
    """Plaster cottage and two-storey timber house (Medieval Tileset)."""
    m = load("medieval-tileset", "medieval_tileset_exterior.png")

    def roof(n, x0, chimney_x, chimney_at):
        o = new(n * 16, 64)
        put(o, tile(cut(m, x0, 16, x0 + 32, 64), n * 16), 0, 16)
        put(o, cut(m, chimney_x, 0, chimney_x + 16, 64), chimney_at, 0)
        return o

    flowers = cut(m, 320, 164, 352, 182)

    o = new(96, 120)
    put(o, roof(6, 128, 160, 64), 0, 0)
    put(o, tile(cut(m, 144, 64, 160, 112), 96), 0, 64)
    put(o, cut(m, 128, 64, 144, 112), 0, 64)
    put(o, cut(m, 240, 64, 256, 112), 80, 64)
    put(o, cut(m, 168, 64, 200, 112), 14, 64)
    put(o, cut(m, 208, 64, 240, 112), 49, 64)
    put(o, flowers, 50, 95)
    house("plaster_cottage", o, 30, 112, 2)

    o = new(192, 176)
    put(o, roof(10, 192, 224, 112), 0, 0)
    panel = cut(m, 128, 160, 208, 208)
    put(o, panel, 0, 64)
    put(o, flip(panel), 80, 64)
    put(o, tile(cut(m, 146, 64, 162, 112), 160), 0, 112)
    corner = cut(m, 128, 160, 184, 208)
    put(o, corner, 0, 112)
    put(o, flip(corner), 104, 112)
    for x in (14, 56, 88, 130):
        put(o, cut(m, 176, 121, 192, 145), x, 72)
    put(o, cut(m, 172, 76, 196, 112), 68, 124)
    for x in (12, 120):
        put(o, cut(m, 210, 73, 238, 97), x, 118)
        put(o, flowers, x - 2, 139)
    house("timber_house", o, 80, 160, 2)


def build_white_cottage():
    s = load("shabby-chic-cabin-remix", "shabby_chic_LPC.png")
    r = cut(s, 326, 28, 471, 196)
    px = r.load()
    for y in range(90):
        for x in range(r.width):
            if px[x, y][0] > px[x, y][2] + 45:
                px[x, y] = (0, 0, 0, 0)
    for y in (*range(114, 119), *range(145, 152)):  # stray specks left on the wall
        for x in range(59, 140):
            c, left = px[x, y], px[x - 1, y]
            if sum(c[:3]) < 560 and sum(left[:3]) > 640 and (y > 140 or sum(px[x + 1, y][:3]) > 560):
                px[x, y] = left

    def white(r_, g_, b_):
        return min(r_, g_, b_) >= 250

    o = new(160, 215)
    put(o, r, 5, 0)
    put(o, tile(cut(s, 17, 193, 48, 215), 145), 5, 155)
    put(o, key(cut(s, 180, 199, 229, 220), white), 22, 176)
    flowers = key(cut(s, 82, 250, 111, 283), white)
    for x, y in ((74, 158), (96, 162), (118, 158)):
        put(o, flowers, x, y)
    house("white_cottage", o, 44, 184)


def build_manor():
    a = load("rpg-town", "transparent-bg-tiles.png")
    main = cut(a, 144, 8, 240, 120)
    put(main, cut(a, 242, 82, 264, 104), 6, 74)  # plain wall over the INN sign
    tower = cut(a, 288, 12, 336, 144)
    o = new(192, 140)
    put(o, main, 48, 20)
    put(o, tower, 0, 0)
    put(o, flip(tower), 144, 0)
    house("manor", o, 96, 132, 2)


def build_castle():
    z = load("zelda-like", "Overworld.png")

    def wall(w, top, h):
        """Battlement walk (`top` rows) above `h` rows of wall."""
        src = cut(z, 352, 0, 400, 96)

        def column(x0, x1):
            p = new(x1 - x0, top + h)
            put(p, cut(src, x0, 0, x1, top), 0, 0)
            for y in range(0, max(1, h - 32), 16):
                put(p, cut(src, x0, 64, x1, 80), 0, top + 16 + y)
            put(p, cut(src, x0, 48, x1, 64), 0, top)
            put(p, cut(src, x0, 80, x1, 96), 0, top + h - 16)
            return p

        o = tile(column(16, 32), w)
        put(o, column(0, 16), 0, 0)
        put(o, column(32, 48), w - 16, 0)
        return o

    def tower(h):
        o = new(48, h)
        body = cut(z, 0, 392, 48, 424)
        for y in range(76, h - 23, 32):
            put(o, cut(body, 0, 0, 48, min(32, h - 23 - y)), 0, y)
        put(o, cut(z, 0, 424, 48, 447), 0, h - 23)
        put(o, cut(z, 48, 354, 96, 430), 0, 0)
        return o

    o = new(240, 250)
    for x in (60, 132):
        put(o, tower(150), x, 10)
    put(o, wall(112, 32, 96), 64, 72)
    put(o, cut(z, 54, 465, 80, 496), 107, 46)
    put(o, wall(208, 32, 64), 16, 136)
    for x in (0, 192):
        put(o, tower(154), x, 82)
    put(o, cut(z, 64, 496, 128, 549), 88, 184)
    for x in (72, 152):
        put(o, cut(z, 80, 432, 96, 464), x, 176)
    for x in (76, 148):
        put(o, cut(z, 400, 40, 416, 64), x, 112)
    house("castle", o, 120, 236, 2)


# ---------------------------------------------------------------- Rooms

# HOUSE.width, HOUSE.height - HOUSE_WALL_BOTTOM, HOUSE_WALL_BOTTOM
ROOM_W, FLOOR_H, WALL_H = 600, 270, 90
SKIRTING = 12  # WALL_SKIRTING


def soften(im, grey, contrast, tint, strength):
    """Quieter floor: less colour, less contrast around its own average, then mixed with `tint`."""
    rgb = im.convert("RGB")
    n = rgb.width * rgb.height
    data = list(rgb.getdata())
    mean = [sum(p[i] for p in data) / n for i in range(3)]
    out = []
    for p in data:
        light = 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]
        c = []
        for i in range(3):
            v = p[i] + (light - p[i]) * grey
            m = mean[i] + (0.299 * mean[0] + 0.587 * mean[1] + 0.114 * mean[2] - mean[i]) * grey
            v = m + (v - m) * contrast
            c.append(round(v + (tint[i] - v) * strength))
        out.append(tuple(c))
    rgb.putdata(out)
    return rgb.convert("RGBA")


def checks():
    """Soft two-tone tiles, 32 px each, with a light top-left and a dark bottom-right edge. Drawn here, no pack."""
    o = new(64, 64)
    d = ImageDraw.Draw(o)
    for x, y, c in ((0, 0, (217, 209, 192)), (32, 32, (217, 209, 192)), (32, 0, (193, 181, 174)), (0, 32, (193, 181, 174))):
        light, dark = (tuple(v + s for v in c) for s in (7, -13))
        d.rectangle((x, y, x + 31, y + 31), fill=c)
        d.line((x, y, x + 31, y), fill=light)
        d.line((x, y, x, y + 31), fill=light)
        d.line((x, y + 31, x + 31, y + 31), fill=dark)
        d.line((x + 31, y, x + 31, y + 31), fill=dark)
    return o


def window(frame, curtain):
    """A window 72 x 52 with a sill and two short curtains, in 2 px steps like the packs. Drawn here, no pack."""
    dark, mid, light = (tuple(max(0, min(255, v + d)) for v in frame) for d in (-45, 0, 35))
    o = new(36, 26)
    d = ImageDraw.Draw(o)
    d.rectangle((4, 1, 31, 22), fill=dark)
    d.rectangle((5, 2, 30, 21), fill=mid)
    for x in (6, 19):
        d.rectangle((x, 3, x + 10, 20), fill=(150, 200, 222))
        d.rectangle((x, 13, x + 10, 20), fill=(178, 216, 208))
        d.rectangle((x, 17, x + 10, 20), fill=(142, 184, 134))
        d.line((x + 2, 11, x + 6, 7), fill=(214, 236, 242))
        d.line((x, 12, x + 10, 12), fill=mid)
    d.rectangle((2, 22, 33, 24), fill=light)
    d.line((2, 25, 33, 25), fill=dark)
    shade = tuple(max(0, v - 28) for v in curtain)
    for x, step in ((3, 1), (32, -1)):
        for i, bottom in enumerate((21, 20, 18, 14, 9)):
            d.line((x + i * step, 1, x + i * step, bottom), fill=curtain if i % 2 == 0 else shade)
    d.rectangle((1, 0, 34, 1), fill=dark)
    return up(o, 2)


def doormat(base, edge):
    """The woven mat in front of the way out, 120 x 44. Drawn here, no pack."""
    o = new(60, 22)
    d = ImageDraw.Draw(o)
    d.rectangle((2, 0, 57, 21), fill=edge)
    d.rectangle((4, 2, 55, 19), fill=base)
    d.rectangle((6, 4, 53, 17), outline=edge)
    for y in range(1, 22, 2):
        for x in (0, 1, 58, 59):
            o.putpixel((x, y), base + (255,))
    for x in range(10, 50, 6):
        d.point([(x, 10), (x + 1, 9), (x + 2, 10), (x + 1, 11)], fill=edge)
    return up(o, 2)


def build_rooms():
    b = load("lpc-farm", "barn.png")
    mi = load("medieval-tileset", "medieval_tileset_interior.png")
    mx = load("medieval-tileset", "medieval_tileset_exterior.png")
    s = load("lpc-interior-castle", "castle_2.png")

    def room(look, floor, wall, skirting, frame, curtain, mat):
        """`skirting`: the board along the wall, also used as the thin border around the floor."""
        ground = tile(floor, ROOM_W, FLOOR_H)
        shade = new(ROOM_W, FLOOR_H)
        d = ImageDraw.Draw(shade)
        for i in range(8):  # soft shadow along the side walls
            for x in (4 + i, ROOM_W - 5 - i):
                d.line((x, 0, x, FLOOR_H), fill=(40, 28, 30, 64 - i * 8))
        d.rectangle((0, 0, 3, FLOOR_H), fill=skirting)
        d.rectangle((ROOM_W - 4, 0, ROOM_W - 1, FLOOR_H), fill=skirting)
        ground.alpha_composite(shade)
        rug = doormat(*mat)
        put(ground, rug, (ROOM_W - rug.width) // 2, FLOOR_H - rug.height - 18)
        save(ground.convert("RGB"), "floor-" + look)
        d = ImageDraw.Draw(wall)
        light, dark = (tuple(max(0, min(255, v + k)) for v in skirting) for k in (30, -35))
        d.rectangle((0, WALL_H - SKIRTING, ROOM_W, WALL_H), fill=skirting)
        d.rectangle((0, WALL_H - SKIRTING, ROOM_W, WALL_H - SKIRTING + 1), fill=light)
        d.rectangle((0, WALL_H - 2, ROOM_W, WALL_H), fill=dark)
        for x in (104, ROOM_W - 104 - 72):
            put(wall, window(frame, curtain), x, 16)
        save(wall.convert("RGB"), "wall-" + look)

    # A: plain wood.
    planks = [(16, 192), (48, 192), (16, 208), (64, 192), (48, 208), (16, 176), (64, 208), (48, 176)]
    order = [0, 2, 1, 5, 3, 0, 4, 2, 6, 5, 7, 0, 2, 1, 0, 4, 5, 3, 2, 6, 0, 7, 5, 1]
    floor = new(96, 64)
    for i, p in enumerate(order):
        put(floor, box(mi, *planks[p], 16, 16), i % 6 * 16, i // 6 * 16)
    wall = tile(box(b, 200, 96, 80, 96), ROOM_W, WALL_H)
    beam = tile(box(b, 202, 192, 70, 9), ROOM_W)
    put(wall, beam, 0, 0)
    post = tile(box(b, 193, 200, 7, 78), 7, WALL_H)
    for x in (0, 193, 393, ROOM_W - 14):
        put(wall, post, x, 0)
        put(wall, flip(post), x + 7, 0)
    wall = soften(wall, 0.1, 0.75, (214, 160, 108), 0.3)  # light enough for the money counter on top of it
    room("wood", soften(floor, 0.1, 0.55, (176, 134, 96), 0.35), wall, (96, 52, 38), (110, 64, 42), (232, 196, 120), ((196, 108, 78), (122, 58, 48)))

    # B: plaster between timber posts, checked floor.
    wall = tile(up(tile(box(mx, 146, 64, 16, 48), 128), 2), ROOM_W, WALL_H)
    beam = tile(up(box(mx, 144, 109, 16, 3), 2), ROOM_W)
    put(wall, beam, 0, 0)
    for x in (0, 194, 394, ROOM_W - 12):
        put(wall, up(box(mx, 196, 112, 6, 44), 2), x, 6)
    room("plaster", soften(checks(), 0, 0.5, (222, 206, 180), 0.3), wall, (104, 76, 68), (120, 86, 66), (148, 178, 140), ((132, 158, 132), (78, 98, 84)))

    # C: flowered wallpaper over dark panels, parquet.
    wall = new(ROOM_W, WALL_H)
    cornice = tile(box(s, 32, 40, 32, 24), ROOM_W)
    put(wall, tile(box(s, 32, 64, 32, 32), ROOM_W, 78), 0, 12)
    put(wall, cornice.crop((0, 8, ROOM_W, 24)), 0, 0)
    room("wallpaper", soften(box(s, 96, 0, 32, 32), 0.3, 0.6, (206, 170, 124), 0.4), wall, (92, 52, 56), (236, 226, 208), (240, 218, 206), ((176, 92, 98), (110, 50, 62)))

    # D: stone.
    wall = tile(box(s, 128, 64, 32, 32), ROOM_W, WALL_H)
    put(wall, cornice.crop((0, 8, ROOM_W, 24)), 0, 0)
    stone = soften(wall, 0.2, 0.55, (188, 180, 172), 0.25)
    room("stone", soften(box(s, 160, 0, 32, 32), 0.55, 0.4, (168, 158, 156), 0.55), stone, (104, 96, 108), (118, 92, 78), (168, 74, 78), ((150, 62, 70), (212, 172, 104)))


if __name__ == "__main__":
    os.makedirs(DST, exist_ok=True)
    build_simple()
    build_farm()
    build_medieval()
    build_white_cottage()
    build_manor()
    build_castle()
    build_rooms()
