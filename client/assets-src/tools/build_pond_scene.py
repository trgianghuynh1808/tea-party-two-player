"""Build the fishing pond scenery (cutaway view) from the packs in ../pond-scene (see its SOURCES.md).

Seeded, so running the script again writes the same files. Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/tools/build_pond_scene.py
Writes client/public/assets/pond/ (only the files listed in main()). background.png is 960x600 with its top-left
at (POND.x, POND.y); it holds everything that never moves. The other files are the loose pieces, placed and
animated by client/src/scenes/pondScenery.ts (frame sizes there must match the sheets written here).

The numbers below mirror shared/src/world.ts (relative to the pond box); change both together.
"""
import math
import os
import random

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "pond-scene")
DST = os.path.join(HERE, "..", "..", "public", "assets", "pond")

W, H = 960, 600  # POND
DOCK = (24, 70, 936, 150)  # DOCK (left, top, right, bottom)
WATER = (16, 160, 944, 580)  # WATER; drawn down to the bottom of the box, the sand covers the rest
EXIT = (24, 110, 90, 150)  # POND_EXIT_ZONE

# Surface to bottom: greener than the sea, and never so dark that the dark fish get lost.
DEPTHS = [(138, 210, 200), (110, 192, 188), (86, 173, 176), (67, 154, 165), (54, 136, 152), (45, 120, 139), (39, 106, 126), (35, 95, 114)]
PAD_H = 7  # lily pad height, px at 1x
MURK = (48, 122, 134)  # colour that far or submerged things fade to


def load(*path):
    return Image.open(os.path.join(SRC, *path)).convert("RGBA")


def cut(im, x, y, w, h):
    """The w x h tile at (x, y), trimmed to its visible part."""
    c = im.crop((x, y, x + w, y + h))
    box = c.getchannel("A").getbbox()
    return c.crop(box) if box else c


def over(canvas, sprite, x, y):
    layer = Image.new("RGBA", canvas.size)
    layer.paste(sprite, (int(x), int(y)))
    canvas.alpha_composite(layer)


def put(canvas, sprite, cx, foot):
    over(canvas, sprite, cx - sprite.width // 2, foot - sprite.height)


def mix(a, b, k):
    return tuple(int(p * (1 - k) + q * k) for p, q in zip(a[:3], b[:3]))


def tint(im, colour, k):
    """Fade the visible pixels towards `colour` (k 0..1); alpha becomes on/off."""
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            v = px[x, y]
            px[x, y] = mix(v, colour, k) + (255,) if v[3] > 127 else (0, 0, 0, 0)
    return im


class Noise:
    def __init__(self, seed):
        r = random.Random(seed)
        self.g = [[r.random() for _ in range(64)] for _ in range(64)]

    def __call__(self, x, y):
        i, j = int(x) % 64, int(y) % 64
        u, v = x - int(x), y - int(y)
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        g, i2, j2 = self.g, (i + 1) % 64, (j + 1) % 64
        return (g[j][i] * (1 - u) + g[j][i2] * u) * (1 - v) + (g[j2][i] * (1 - u) + g[j2][i2] * u) * v


TERRAIN = "lpcr-terrain"
OBJECTS = "Terrain Objects"
grass_sheet = load(TERRAIN, "Terrain", "Grass-Dirt (Spring).png")
flowers = load(TERRAIN, OBJECTS, "Flowers - Garden.png")
wild = load(TERRAIN, OBJECTS, "Flowers - Wildflowers (Spring).png")
bushes = load(TERRAIN, OBJECTS, "Bush - Seasonal C.png")
rocks = load(TERRAIN, OBJECTS, "Rocks, Grasslands.png")
tall = load(TERRAIN, OBJECTS, "Grasses, Tall.png")
aquatic = load(TERRAIN, OBJECTS, "Aquatic Plants (Animated).png")
bridge = load(TERRAIN, "Structures", "Bridge.png")
sand_sheet = load("underwater-tiles", "underwater_2.png")
twist = load("sj-water-world-and-more", "spr_alga_strip4.png")
leaves = load("sea-world-pack", "sea_weeds.png")
bobbles = load("fishing-bobbles", "fishing_bobbles.png")


# ---------------------------------------------------------------- Background


def grass():
    r = random.Random(3)
    c = Image.new("RGBA", (W, H), grass_sheet.getpixel((48, 48)))
    for _ in range(60):
        x, y = (r.choice((0, 32, 64)), 160) if r.random() < 0.75 else (r.choice((0, 32)), 192)
        c.alpha_composite(grass_sheet.crop((x, y, x + 32, y + 32)), (r.randrange(0, W - 32), r.randrange(0, H - 32)))
    return c


def garden_strip(c):
    """Bushes and flowers behind the dock."""
    r = random.Random(9)
    for _ in range(26):
        put(c, cut(wild, 16 * r.randrange(9), 32 * r.randrange(5), 16, 32), r.randrange(20, 940), r.randrange(22, 62))
    b1, b2, b3 = cut(bushes, 0, 0, 32, 32), cut(bushes, 32, 32, 32, 32), cut(bushes, 32, 0, 32, 32)
    f = lambda i, row: cut(flowers, 32 * i, 32 * row, 32, 32)
    for x, s in (
        (40, b1), (70, f(5, 1)), (100, b2), (140, b1), (176, f(1, 1)), (206, b3), (228, b1), (360, b2), (390, b1),
        (512, b1), (540, f(0, 1)), (676, b2), (704, b1), (742, f(1, 1)), (800, b3), (832, f(3, 1)), (862, b1),
        (894, b2), (922, b1),
    ):  # fmt: skip
        put(c, s, x, 58)


def bank_width(noise, y):
    """How far the mud bank reaches into the water at height y, from either side."""
    return int(10 + 34 * ((y - 160) / 440) ** 1.3 + noise(y / 26, 3) * 14) // 2 * 2


def water(c):
    noise, p = Noise(8), c.load()
    for y in range(WATER[1], H, 2):
        depth = (y - 160) / 440 * (len(DEPTHS) - 1)
        for x in range(WATER[0], WATER[2], 2):
            u = max(0, depth + (noise(x / 60, y / 14) - 0.5) * 0.5)
            k, fr = int(u), u - int(u)
            if fr > 0.9 or (fr > 0.72 and (x // 2 + y // 2) % 2):
                k += 1
            v = DEPTHS[min(len(DEPTHS) - 1, k)] + (255,)
            p[x, y] = p[x + 1, y] = p[x, y + 1] = p[x + 1, y + 1] = v
    # Sun rays, fading with depth.
    layer = Image.new("RGBA", c.size)
    e = ImageDraw.Draw(layer)
    for i, (x, w) in enumerate(((120, 34), (210, 16), (380, 44), (470, 14), (640, 30), (700, 60), (850, 20))):
        s = 3 * math.sin(i)
        for q in range(9):
            y0, y1 = 164 + q * 42, 163 + (q + 1) * 42
            left, right = (lambda y: x + s - (y - 160) * 0.34), (lambda y: x + w + s - (y - 160) * 0.28)
            e.polygon([(left(y0), y0), (right(y0), y0), (right(y1), y1), (left(y1), y1)], fill=(226, 250, 214, 32 - q * 3))
    c.alpha_composite(layer)
    # Water line.
    d = ImageDraw.Draw(c)
    for x in range(WATER[0], WATER[2], 2):
        y = 162 + 2 * round(math.sin(x / 19) * 0.9)
        d.rectangle((x, 160, x + 1, y), fill=(200, 238, 226, 255))
        d.rectangle((x, y + 1, x + 1, y + 2), fill=(240, 255, 246, 255))


def dock_legs(c):
    """Posts under the dock, fading out with depth."""
    p = bridge.crop((31, 112, 38, 130))
    for x in range(44, 936, 112):
        layer = Image.new("RGBA", c.size)
        for y in range(152, 390, 18):
            layer.paste(p, (x, y))
        q = layer.load()
        for y in range(152, 408):
            z = max(0, (y - 165) / 200)
            for a in range(x, x + 7):
                if q[a, y][3]:
                    k = 0 if y < 160 else 0.3 + 0.4 * min(1, z)
                    q[a, y] = mix(q[a, y], MURK, k) + (max(0, int(240 * (1 - z * 1.1))),)
        c.alpha_composite(layer)


def banks(c):
    """Mud banks on both sides, a little wider towards the bottom."""
    p = c.load()
    for side, noise in ((0, Noise(21)), (1, Noise(22))):
        for y in range(WATER[1] + 4, H, 2):
            w, z = bank_width(noise, y), (y - 160) / 440
            for i in range(0, w, 2):
                edge = w - i <= 2
                speck = noise(i / 3 + 9, y / 3) > 0.66
                v = (158, 128, 84) if edge else (92, 66, 44) if speck else (112, 82, 54)
                v = mix(v, MURK, 0.14 + 0.26 * z) + (255,)
                x = WATER[0] + i if side == 0 else WATER[2] - 2 - i
                p[x, y] = p[x + 1, y] = p[x, y + 1] = p[x + 1, y + 1] = v


def bottom(c):
    """Muddy sand: darker than a beach, with mud patches."""
    tile, noise, p = sand_sheet.crop((32, 0, 64, 32)).load(), Noise(12), c.load()
    for x in range(WATER[0], WATER[2]):
        top = int(562 + 8 * math.sin(x / 90) + 5 * math.sin(x / 37)) // 2 * 2
        for y in range(top, H):
            a = tile[x % 32, (y - 536) % 32]
            v = (int(a[0] * 0.72), int(a[1] * 0.69), int(a[2] * 0.6))
            if noise(x // 2 / 20, y // 2 / 6) > 0.6:
                v = mix(v, (96, 74, 50), 0.45)
            p[x, y] = ((206, 184, 132) if y < top + 2 else v) + (255,)


def bottom_rocks(c):
    for x, y, w, h, cx, foot in (
        (0, 256, 64, 96, 66, 588), (64, 256, 64, 64, 128, 592), (64, 320, 64, 32, 210, 592), (128, 256, 64, 64, 886, 590),
        (0, 352, 64, 32, 816, 592), (128, 320, 32, 32, 470, 590), (64, 352, 64, 32, 610, 594), (160, 320, 32, 32, 500, 592),
    ):  # fmt: skip
        put(c, tint(cut(rocks, x, y, w, h), (70, 96, 78), 0.2), cx, foot)


def rim(c):
    """The pond's edge: shade under the dock, wooden side boards, grass blades over them."""
    d = ImageDraw.Draw(c)
    for x0, x1, dark in ((12, 15, 12), (944, 947, 947)):
        d.rectangle((x0, 150, x1, H - 1), fill=(110, 68, 44, 255))
        d.line((dark, 150, dark, H - 1), fill=(58, 60, 30, 255))
    r = random.Random(6)
    for y in range(170, H, 9):
        for bx in (12, 948):
            h, dy = r.randrange(3, 7), r.randrange(-2, 3)
            x0, x1 = (bx - 3, bx + h) if bx < 99 else (bx - h, bx + 3)
            d.line((x0, y, x1, y + dy), fill=r.choice(((78, 128, 36), (98, 152, 42), (60, 104, 34))) + (255,), width=2)


def dock(c):
    # Railing at the back.
    for x in range(100, 930, 37):
        over(c, bridge.crop((125, 132, 162, 150)), x, 56)
    w, h = DOCK[2] - DOCK[0], DOCK[3] - DOCK[1]
    m, plank = Image.new("RGBA", (w, h)), bridge.crop((120, 22, 160, 48))
    for row, y in enumerate((0, 26, 52)):
        for x in range(-40, w, 40):
            m.paste(plank, (x + (row * 13) % 40, y))
    d, light, dark = ImageDraw.Draw(m), (176, 126, 82, 255), (74, 42, 30, 255)
    for y in (26, 52):
        d.line((0, y, w, y), fill=dark)
        d.line((0, y + 1, w, y + 1), fill=light)
    d.rectangle((0, 0, w - 1, h - 1), outline=(58, 32, 26, 255))
    d.rectangle((0, h - 8, w - 1, h - 2), fill=(122, 76, 50, 255))
    d.line((0, h - 8, w, h - 8), fill=light)
    d.line((0, h - 2, w, h - 2), fill=(88, 50, 36, 255))
    d.line((0, h - 1, w, h - 1), fill=(48, 26, 22, 255))
    c.alpha_composite(m, DOCK[:2])


def exit_mat(c):
    x0, y0, x1, y1 = EXIT
    d, pale, cream = ImageDraw.Draw(c), (150, 200, 222, 255), (253, 246, 236, 255)
    d.rectangle((x0 + 2, y0 + 3, x1 - 2, y1 - 3), fill=(69, 123, 157, 255), outline=(33, 66, 92, 255))
    d.rectangle((x0 + 5, y0 + 6, x1 - 5, y1 - 6), outline=pale)
    for x in range(x0 + 10, x1 - 8, 6):
        d.point((x, y0 + 20), fill=pale)
    for y in range(y0 + 4, y1 - 3, 3):
        d.point((x0 + 2, y), fill=pale)
        d.point((x1 - 2, y), fill=pale)
    for i in range(7):
        d.line((46 + i, 130 - i, 46 + i, 130 + i), fill=cream)
    d.rectangle((53, 127, 66, 133), fill=cream)


def background():
    c = grass()
    garden_strip(c)
    water(c)
    shade = ImageDraw.Draw(c)
    shade.rectangle((16, 150, 943, 159), fill=(36, 62, 62, 255))
    shade.rectangle((16, 150, 943, 153), fill=(27, 44, 46, 255))
    dock_legs(c)
    banks(c)
    bottom(c)
    bottom_rocks(c)
    rim(c)
    dock(c)
    exit_mat(c)
    return c


# ---------------------------------------------------------------- Loose pieces


def strip(frames):
    """Put frames side by side, all trimmed to the same box (their feet stay aligned)."""
    boxes = [f.getchannel("A").getbbox() for f in frames]
    box = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    w, h = box[2] - box[0], box[3] - box[1]
    out = Image.new("RGBA", (w * len(frames), h))
    for i, f in enumerate(frames):
        out.paste(f.crop(box), (w * i, 0))
    return out


def reed(col, k):
    """A tall grass clump without its ground shadow (blue-grey pixels), faded k towards the water colour."""
    im = tall.crop((32 * col, 0, 32 * col + 32, 64))
    px = im.load()
    for y in range(64):
        for x in range(32):
            r, g, b, a = px[x, y]
            if a and b > g:
                px[x, y] = (0, 0, 0, 0)
    return tint(im.crop(im.getchannel("A").getbbox()), MURK, k)


def lily(row, flower, stem):
    """A lily pad seen almost from the side (flattened), its stem hanging in the water. Shown at 2x."""
    pad = aquatic.crop((0, 32 * row, 32, 32 * row + 32))
    px = pad.load()
    for y in range(32):
        for x in range(32):
            r, g, b, a = px[x, y]
            if a and b >= g * 0.9:  # ripples
                px[x, y] = (0, 0, 0, 0)
    pad = pad.crop(pad.getchannel("A").getbbox())
    pad = pad.resize((pad.width, PAD_H), Image.NEAREST)
    top = 5 if flower else 0
    im = Image.new("RGBA", (pad.width, top + PAD_H + stem))
    x0 = pad.width // 2
    for i in range(stem):
        t = i / stem
        im.putpixel((x0 + round(math.sin(t * 5) * 2), top + PAD_H + i), mix((86, 124, 48), MURK, 0.25 + 0.5 * t) + (255,))
    im.alpha_composite(pad, (0, top))
    if flower:
        f = cut(aquatic, 0, 96, 32, 32)
        im.alpha_composite(f, (x0 - f.width // 2, max(0, top + 4 - f.height)))
    return im


def bubble(size):
    im = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(im)
    d.ellipse((0, 0, size - 1, size - 1), outline=(214, 246, 240, 255))
    im.putpixel((size // 3, size // 3), (255, 255, 255, 255))
    return im


def glint():
    """Light streaks just under the water line."""
    im = Image.new("RGBA", (56, 8))
    d = ImageDraw.Draw(im)
    for x, y, w in ((0, 2, 18), (12, 4, 14), (34, 0, 14), (42, 2, 14), (30, 6, 8)):
        d.rectangle((x, y, x + w - 1, y + 1), fill=(206, 242, 230, 255))
    return im


def hook():
    """Drawn at 1x, shown at 2x. The server's hook position is the centre of pixel (3, 4)."""
    red, pale, steel, shine = (230, 57, 70), (238, 238, 230), (200, 208, 220), (240, 244, 250)
    dots = {(0, -3): red, (0, -2): red, (0, -1): pale, (0, 0): steel, (0, 1): steel, (0, 2): steel, (-1, 3): steel, (-2, 2): steel, (-2, 1): shine}
    im = Image.new("RGBA", (5, 9))
    for (x, y) in dots:
        for a, b in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            im.putpixel((x + 3 + a, y + 4 + b), (20, 24, 34, 255))
    for (x, y), v in dots.items():
        im.putpixel((x + 3, y + 4), v + (255,))
    return im


def save(im, name):
    """Indexed PNG: all the art here has few colours and on/off (or a few levels of) alpha."""
    if name == "background.png":
        im = im.convert("RGB").quantize(160, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    else:
        colours = im.getcolors(256)
        if colours:
            im = im.quantize(len(colours), method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    im.save(os.path.join(DST, name), optimize=True)
    print(f"{name} {im.width}x{im.height} {os.path.getsize(os.path.join(DST, name))} B")


def main():
    os.makedirs(DST, exist_ok=True)
    grid = lambda im, w, h, row, n: [im.crop((w * i, h * row, w * i + w, h * row + h)) for i in range(n)]
    save(background(), "background.png")
    save(strip([tint(f, MURK, 0.12) for f in grid(twist, 24, 38, 0, 4)]), "weed-twist.png")
    save(strip([tint(f, (60, 110, 60), 0.3) for f in grid(leaves, 32, 32, 0, 3)]), "weed-leaf.png")
    save(strip([tint(f, (60, 110, 60), 0.3) for f in grid(leaves, 32, 32, 1, 3)]), "weed-fern.png")
    save(reed(4, 0.0), "reed-bank.png")
    save(reed(5, 0.3), "reed-water.png")
    save(lily(0, False, 22), "lily-large.png")
    save(lily(1, False, 15), "lily-small.png")
    save(lily(2, True, 28), "lily-flower.png")
    save(bubble(4), "bubble-small.png")
    save(bubble(7), "bubble-large.png")
    save(glint(), "glint.png")
    floats = Image.new("RGBA", (96, 24))
    for i in range(4):
        floats.paste(bobbles.crop((24 * (i % 2), 24 * (i // 2), 24 * (i % 2) + 24, 24 * (i // 2) + 24)), (24 * i, 0))
    save(floats, "float.png")
    save(hook(), "hook.png")


if __name__ == "__main__":
    main()
