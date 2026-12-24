"""Build every Christmas picture into client/public/assets/noel/ (see MANIFEST.md for how each one is placed).

Needs Pillow only. From anywhere in the repo:
    python3 client/assets-src/noel/build_noel.py
The snow, the pine and the frosted plants come from the winter half of the pack already used for the garden
(../farm-country and ./lpcr-terrain, see CREDITS.md); hats, lights, gifts, snowman... are drawn here. The random
scatter is seeded, so running the script again writes the same files.
"""
import hashlib
import json
import math
import os
import random
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tools"))
import build_farm_country as farm  # noqa: E402

PUBLIC = os.path.join(HERE, "..", "..", "public", "assets")
DST = os.path.join(PUBLIC, "noel")
CHARACTERS = os.path.join(PUBLIC, "characters")
ATLAS_TABLE = os.path.join(HERE, "..", "..", "src", "noel", "atlas.json")

INK = (58, 34, 44)
SNOW, SNOW_MID, SNOW_DARK, SNOW_LINE = (255, 255, 255), (222, 239, 247), (178, 212, 230), (104, 146, 178)
RED, RED_HI, RED_LO = (214, 48, 56), (240, 96, 92), (156, 28, 48)
GREEN, GREEN_HI, GREEN_LO = (46, 128, 76), (92, 172, 96), (26, 84, 66)
GOLD, GOLD_HI, GOLD_LO = (250, 190, 60), (255, 232, 140), (204, 132, 40)
BLUE, PINK = (84, 176, 240), (244, 128, 176)
BULBS = [(RED, RED_HI, RED_LO), (GOLD, GOLD_HI, GOLD_LO), ((70, 190, 110), (160, 236, 160), (36, 128, 82)), (BLUE, (176, 226, 255), (48, 112, 190))]


def load(*path):
    return Image.open(os.path.join(HERE, "lpcr-terrain", *path)).convert("RGBA")


def blank(w, h):
    return Image.new("RGBA", (w, h))


class Pix:
    """Flat shapes drawn 8x too big then point-sampled: clean hard-edged pixels at the final size."""

    K = 8

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = blank(w * self.K, h * self.K)
        self.d = ImageDraw.Draw(self.im)

    def _s(self, pts):
        return [(x * self.K, y * self.K) for x, y in pts]

    def ellipse(self, cx, cy, rx, ry, c):
        self.d.ellipse(self._s([(cx - rx, cy - ry), (cx + rx, cy + ry)]), fill=c)

    def poly(self, pts, c):
        self.d.polygon(self._s(pts), fill=c)

    def rect(self, x, y, w, h, c):
        self.d.rectangle((x * self.K, y * self.K, (x + w) * self.K - 1, (y + h) * self.K - 1), fill=c)

    def line(self, pts, width, c):
        self.d.line(self._s(pts), fill=c, width=int(width * self.K), joint="curve")
        for x, y in pts:
            self.ellipse(x, y, width / 2, width / 2, c)

    def done(self, outline=INK):
        k = self.K
        im = self.im.resize((self.w, self.h), Image.NEAREST)
        return outlined(im, outline) if outline else im


def outlined(im, colour=INK):
    """1 px dark line around a drawing (the shape must leave a free pixel at the borders)."""
    a = im.getchannel("A").load()
    out = im.copy()
    p = out.load()
    for y in range(im.height):
        for x in range(im.width):
            if a[x, y] < 128 and any(
                0 <= x + dx < im.width and 0 <= y + dy < im.height and a[x + dx, y + dy] >= 128
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
            ):
                p[x, y] = (*colour, 255)
    return out


def save(im, name, colours=255):
    """Indexed PNG: lossless when the picture has few colours, else reduced (soft edges and glows keep their alpha)."""
    path = os.path.join(DST, name + ".png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im = im.convert("RGBA")
    im.putdata([p if p[3] else (0, 0, 0, 0) for p in im.getdata()])
    if im.getcolors(256) is None:
        im = im.quantize(colours, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        im.save(path, optimize=True)
        return
    table = sorted(c for _, c in im.getcolors(256))
    index = {c: i for i, c in enumerate(table)}
    out = Image.new("P", im.size)
    out.putdata([index[p] for p in im.getdata()])
    out.putpalette([v for c in table for v in c[:3]])
    out.save(path, optimize=True, transparency=bytes(c[3] for c in table))


def strip(frames):
    out = blank(sum(f.width for f in frames), frames[0].height)
    x = 0
    for f in frames:
        out.paste(f, (x, 0))
        x += f.width
    return out


# ---------------------------------------------------------------- Ground

winter_grass = load("Terrain", "Grass (Winter).png")
winter_flat = load("Terrain", "Grass-Dirt (Winter).png")
winter_water = load("Terrain", "Grass-Shallows (Winter).png")
pine_sheet = load("Terrain Objects", "Trees, Pine.png")
twigs = load("Terrain Objects", "Winter Plants, Small.png")
SNOW_FLAT = winter_flat.getpixel((48, 48))


def scatter_snow(canvas, rnd, count, wrap=False):
    """Tufts and soft mounds of the pack on flat snow."""
    w, h = canvas.size
    for _ in range(count):
        if rnd.random() < 0.7:
            s = farm.tile(winter_flat, rnd.choice((0, 32, 64)), 160)
        else:
            s = farm.tile(winter_flat, rnd.choice((0, 32, 64)), 192)
        s = key_out(s, SNOW_FLAT)
        x, y = rnd.randrange(w), rnd.randrange(h)
        for ox in ((0, -w) if wrap else (0,)):
            for oy in ((0, -h) if wrap else (0,)):
                farm.over(canvas, s, x + ox, y + oy)


def key_out(im, colour):
    im = im.copy()
    im.putdata([(0, 0, 0, 0) if p == colour else p for p in im.getdata()])
    return im


def yard_snow():
    rnd = random.Random(24)
    im = Image.new("RGBA", (256, 256), SNOW_FLAT)
    scatter_snow(im, rnd, 26, wrap=True)
    return im


# ---------------------------------------------------------------- Snow lying on things


def snow_cap(im, depth=3, slope=1.0, seed=1):
    """Snow on the top edges of a drawing: every column's first `depth` solid pixels turn white, with a blue under-edge."""
    rnd = random.Random(seed)
    out = im.copy()
    p = out.load()
    d = depth
    for x in range(im.width):
        d = max(1, min(depth + 1, d + rnd.choice((-1, 0, 0, 1))))
        y = 0
        while y < im.height and p[x, y][3] < 200:
            y += 1
        for k in range(int(d * slope) + 1):
            if y + k < im.height and p[x, y + k][3] >= 200:
                p[x, y + k] = (*(SNOW_DARK if k == int(d * slope) else SNOW), 255)
    return out


def roof(width, seed, height=34, top=6, low=17, icicles=True):
    """A thick snow blanket with a wavy lower edge and icicles, for a straight roof `width` px long."""
    rnd = random.Random(seed)
    p = Pix(width, height)
    edge, x = [], 1.0
    while x < width - 1:
        w = rnd.uniform(16, 34)
        edge.append((min(x, width - 1), min(x + w, width - 1), low + rnd.uniform(-4, 4)))
        x += w
    body = [(1, top + 5)] + [(3, top + 1)] + [(i, top + 1.2 * math.sin(i / 23) + 0.8 * math.sin(i / 9 + seed)) for i in range(6, width - 5, 3)]
    body += [(width - 3, top + 1), (width - 1, top + 5), (width - 1, low - 5), (1, low - 5)]
    for shift, colour in ((1.5, SNOW_DARK), (0, SNOW_MID), (-2.5, SNOW)):
        for a, b, y in edge:
            p.ellipse((a + b) / 2, y - 6 + shift, (b - a) / 2 + 1, 6, colour)
        p.poly([(px, py + max(0, shift)) for px, py in body], colour)
    p.poly([(x, y) for x, y in body], SNOW)
    for a, b, y in edge:
        p.ellipse((a + b) / 2, y - 8, (b - a) / 2 + 0.5, 5.5, SNOW)
    if icicles:
        for a, b, y in edge:
            if rnd.random() < 0.75 and b - a > 10:
                cx, n = (a + b) / 2, rnd.uniform(6, 11)
                p.poly([(cx - 2, y), (cx + 2, y), (cx, y + n)], (190, 226, 244))
                p.poly([(cx - 1, y), (cx + 0.4, y), (cx - 0.4, y + n - 3)], SNOW)
    return p.done(SNOW_LINE)


# ---------------------------------------------------------------- Trees


def star(p, cx, cy, r, c, hi=None):
    pts = lambda k: [
        (cx + math.sin(i * math.pi / 5) * (r if i % 2 == 0 else r * 0.45) * k, cy - math.cos(i * math.pi / 5) * (r if i % 2 == 0 else r * 0.45) * k)
        for i in range(10)
    ]
    p.poly(pts(1), c)
    if hi:
        p.poly(pts(0.55), hi)


def pine():
    """The pack's pine, a little brighter, with snow lying on its boughs and a trunk."""
    art = farm.cut(pine_sheet, 0, 0, 96, 96)
    w, h = art.size
    out = blank(96, 104)
    trunk = farm.cut(farm.trunks, 25, 0, 48, 32)
    farm.over(out, trunk, 48 - trunk.width // 2, 104 - trunk.height)
    src, body = art.load(), art.copy()
    dst = body.load()
    light = lambda x, y: 0 <= x < w and 0 <= y < h and src[x, y][3] > 200 and src[x, y][1] > 70
    solid = lambda x, y: 0 <= x < w and 0 <= y < h and src[x, y][3] > 200
    for y in range(h):
        for x in range(w):
            r, g, b, a = src[x, y]
            if a < 200:
                dst[x, y] = (0, 0, 0, 0)
                continue
            dst[x, y] = (min(255, int(r * 1.15) + 6), min(255, int(g * 1.32) + 12), min(255, int(b * 1.05) + 10), 255)
            if light(x, y):
                # How many lit pixels are above: snow lies on the first ones, the under-side stays green.
                up = 0
                while up < 6 and light(x, y - up - 1):
                    up += 1
                if up < 2:
                    dst[x, y] = (*SNOW, 255)
                elif up == 2:
                    dst[x, y] = (*SNOW_DARK, 255)
    farm.over(out, body, 48 - w // 2, 104 - 8 - h)
    return out


ORNAMENTS = [  # x, y on the 96x120 tree frame, bulb colour index
    (48, 38, 1), (40, 47, 0), (55, 50, 3), (35, 59, 2), (47, 62, 0), (60, 63, 1), (29, 72, 3), (41, 75, 1), (54, 77, 2), (66, 74, 0),
    (22, 86, 0), (34, 89, 2), (47, 91, 3), (60, 90, 0), (72, 86, 1), (17, 98, 1), (28, 102, 3), (41, 104, 0), (54, 104, 1), (67, 102, 2), (78, 97, 3),
]


def bauble(im, x, y, colour, lit):
    """3x3 ball with a glow when lit."""
    base, hi, lo = BULBS[colour]
    if lit:
        glow = blank(*im.size)
        g = ImageDraw.Draw(glow)
        g.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(*hi, 70))
        g.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(*hi, 110))
        im.alpha_composite(glow)
    d = ImageDraw.Draw(im)
    d.rectangle((x - 1, y - 2, x + 1, y + 2), fill=hi if lit else base)
    d.rectangle((x - 2, y - 1, x + 2, y + 1), fill=hi if lit else base)
    d.line((x + 2, y, x + 2, y + 1), fill=base if lit else lo)
    d.line((x - 1, y + 2, x + 1, y + 2), fill=base if lit else lo)
    im.putpixel((x - 1, y - 1), (255, 255, 255, 255))


def tree_frames():
    base = blank(96, 120)
    base.alpha_composite(pine(), (0, 16))
    # Gold tinsel in three swags.
    d = ImageDraw.Draw(base)
    solid = base.getchannel("A").load()
    for (x0, y0, x1, y1, sag) in ((36, 50, 60, 46, 8), (28, 68, 70, 64, 9), (20, 90, 78, 84, 11)):
        for i in range(0, (x1 - x0) + 1):
            t = i / (x1 - x0)
            x, y = x0 + i, round(y0 + (y1 - y0) * t + sag * 4 * t * (1 - t))
            if solid[x, y] > 200:
                d.point((x, y), fill=GOLD_HI if i % 4 < 2 else GOLD)
                d.point((x, y + 1), fill=GOLD_LO)
    frames = []
    for f in range(4):
        im = base.copy()
        for i, (x, y, c) in enumerate(ORNAMENTS):
            bauble(im, x, y, c, (i + f) % 4 in (0, 2) if i % 2 else (i // 2 + f) % 4 < 2)
        p = Pix(96, 120)
        star(p, 48, 17, 12, GOLD, GOLD_HI)
        top = p.done(GOLD_LO)
        glow = blank(96, 120)
        g = ImageDraw.Draw(glow)
        r = 15 if f % 2 else 12
        g.ellipse((48 - r, 17 - r, 48 + r, 17 + r), fill=(255, 236, 150, 70))
        im.alpha_composite(glow)
        im.alpha_composite(top)
        frames.append(im)
    return frames


# ---------------------------------------------------------------- Lights and garlands (seamless every 72 px)

SEG = 72


def swag(x, top, sag):
    t = (x % SEG) / SEG
    return top + sag * 4 * t * (1 - t)


def bulb(im, x, y, colour, lit):
    """A 7x10 pear bulb hanging from (x, y)."""
    base, hi, lo = BULBS[colour]
    if lit:
        glow = blank(*im.size)
        g = ImageDraw.Draw(glow)
        for r, a in ((9, 38), (7, 60)):
            g.ellipse((x - r, y + 6 - r, x + r, y + 6 + r), fill=(*hi, a))
        im.alpha_composite(glow)
    p = Pix(*im.size)
    main, shine = (hi, SNOW) if lit else (base, hi)
    p.ellipse(x + 0.5, y + 6.5, 3.2, 4, main)
    p.rect(x - 0.6, y + 9, 2.2, 2.4, main)
    b = p.done(lo)
    d = ImageDraw.Draw(b)
    d.rectangle((x - 1, y, x + 1, y + 2), fill=GREEN_LO)
    d.line((x - 1, y + 5, x - 1, y + 7), fill=shine)
    im.alpha_composite(b)


def light_frames():
    frames = []
    for f in range(4):
        im = blank(SEG, 32)
        d = ImageDraw.Draw(im)
        for x in range(SEG):
            y = round(swag(x, 2, 7))
            d.line((x, y, x, y + 1), fill=(38, 70, 58))
        for i in range(4):
            x = 9 + 18 * i
            bulb(im, x, round(swag(x, 2, 7)), i, (i + f) % 2 == 0)
        frames.append(im)
    return frames


def needles(d, x, y, rnd, long=6):
    """A tuft of pine needles around (x, y)."""
    for _ in range(5):
        a = rnd.uniform(0, 2 * math.pi)
        n = rnd.uniform(3, long)
        d.line((x, y, x + math.cos(a) * n, y + math.sin(a) * n * 0.8), fill=rnd.choice((GREEN, GREEN, GREEN_HI, GREEN_LO)))


def bow(p, cx, cy, k=1.0):
    p.poly([(cx, cy), (cx - 9 * k, cy - 5.5 * k), (cx - 9 * k, cy + 4 * k)], RED)
    p.poly([(cx, cy), (cx + 9 * k, cy - 5.5 * k), (cx + 9 * k, cy + 4 * k)], RED)
    p.poly([(cx, cy), (cx - 7 * k, cy + 10 * k), (cx - 3 * k, cy + 10 * k)], RED_LO)
    p.poly([(cx, cy), (cx + 7 * k, cy + 10 * k), (cx + 3 * k, cy + 10 * k)], RED_LO)
    p.poly([(cx - 3 * k, cy - 1 * k), (cx - 8 * k, cy - 4 * k), (cx - 8 * k, cy - 1.5 * k)], RED_HI)
    p.poly([(cx + 3 * k, cy - 1 * k), (cx + 8 * k, cy - 4 * k), (cx + 8 * k, cy - 1.5 * k)], RED_HI)
    p.ellipse(cx, cy, 2.6 * k, 2.6 * k, RED_HI)


def garland_frames():
    rnd = random.Random(5)
    wide = blank(SEG * 3, 36)
    d = ImageDraw.Draw(wide)
    tufts = [(x, swag(x, 9, 9) + rnd.uniform(-1.5, 1.5)) for x in range(0, SEG, 2)]
    for colour_pass in range(2):
        for x, y in tufts:
            state = rnd.getstate()
            for ox in (0, SEG, 2 * SEG):
                rnd.setstate(state)
                needles(d, x + ox, y, rnd)
    green = outlined(wide, (20, 58, 52)).crop((SEG, 0, 2 * SEG, 36))
    # A bow on every joint: half on each end of the segment.
    p = Pix(SEG * 2, 36)
    bow(p, SEG, 12, 1.0)
    knot = p.done()
    frames = []
    for f in range(4):
        im = green.copy()
        for i, x in enumerate((14, 25, 36, 47, 58)):
            bauble(im, x, round(swag(x, 10, 9)), (i * 3 + 1) % 4, (i + f) % 2 == 0)
        im.alpha_composite(knot.crop((SEG, 0, 2 * SEG, 36)))
        im.alpha_composite(knot.crop((0, 0, SEG, 36)))
        frames.append(im)
    return frames


def wreath():
    rnd = random.Random(8)
    im = blank(44, 48)
    d = ImageDraw.Draw(im)
    for r in (13.5, 15.5, 12):
        for i in range(44):
            a = i * 2 * math.pi / 44
            needles(d, 21.5 + math.cos(a) * r, 21.5 + math.sin(a) * r, rnd, 4.5)
    im = outlined(im, (20, 58, 52))
    for i in range(9):
        a = i * 2 * math.pi / 9 - math.pi / 2 + 0.2
        if not 0.25 * math.pi < a % (2 * math.pi) < 0.75 * math.pi:
            bauble(im, round(21.5 + math.cos(a) * 14), round(21.5 + math.sin(a) * 14), 0 if i % 2 else 1, False)
    p = Pix(44, 48)
    bow(p, 22, 34.5, 1.15)
    im.alpha_composite(p.done())
    return im


# ---------------------------------------------------------------- Single props


def shadow(im, cx, cy, rx, ry):
    out = blank(*im.size)
    ImageDraw.Draw(out).ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=(70, 104, 138, 90))
    out.alpha_composite(im)
    return out


def snowman():
    p = Pix(64, 80)
    # Twig arms behind the body.
    for pts in ([(14, 44), (4, 34)], [(8, 38), (3, 40)], [(50, 44), (60, 33)], [(56, 37), (61, 39)]):
        p.line(pts, 2, (112, 70, 48))
    for cx, cy, r in ((32, 59, 18.5), (32, 34, 14)):
        p.ellipse(cx, cy, r, r * 0.95, SNOW_DARK)
        p.ellipse(cx - 1.5, cy - 1.5, r - 2, r * 0.95 - 2, SNOW_MID)
        p.ellipse(cx - 3.5, cy - 3.5, r - 5, r * 0.95 - 5, SNOW)
    # Scarf.
    p.poly([(20, 43), (44, 43), (45, 48), (32, 51), (19, 48)], RED)
    p.poly([(38, 47), (45, 47), (47, 63), (40, 64)], RED)
    p.rect(40, 57, 7, 2, SNOW)
    p.poly([(20, 43), (44, 43), (44, 44.5), (20, 44.5)], RED_HI)
    # Hat.
    p.poly([(21, 20), (22, 4), (42, 4), (43, 20)], (52, 48, 70))
    p.rect(23, 5, 3, 13, (84, 80, 110))
    p.poly([(21.4, 14), (42.6, 14), (43, 19), (21, 19)], RED)
    p.ellipse(32, 21, 17, 3, (52, 48, 70))
    p.ellipse(38, 15.5, 3, 2, GREEN)
    p.ellipse(41, 16, 1.6, 1.6, RED_HI)
    im = p.done((62, 84, 116))
    # Face and buttons, pixel by pixel.
    d = ImageDraw.Draw(im)
    for x in (26, 36):
        d.rectangle((x, 29, x + 2, 32), fill=INK)
        d.point((x, 29), fill=SNOW)
    d.polygon(((31, 34), (31, 37), (42, 37)), fill=(244, 140, 50))
    d.line((31, 37, 42, 37), fill=(200, 96, 34))
    for x, y in ((25, 38), (27, 40), (30, 41), (33, 41), (36, 40)):
        d.rectangle((x, y, x + 1, y), fill=INK)
    d.rectangle((22, 35, 24, 36), fill=(248, 178, 190))
    d.rectangle((41, 33, 43, 34), fill=(248, 178, 190))
    for y in (54, 60, 66):
        d.rectangle((30, y, 32, y + 2), fill=INK)
        d.point((30, y), fill=(120, 110, 130))
    return shadow(im, 32, 76, 22, 3)


GIFT_COLOURS = [((RED, RED_HI, RED_LO), (GOLD, GOLD_HI, GOLD_LO)), ((GREEN, GREEN_HI, GREEN_LO), (RED_HI, (255, 170, 160), RED)), ((GOLD, GOLD_HI, GOLD_LO), (RED, RED_HI, RED_LO))]


def draw_gift(p, x, y, w, h, colours):
    """Box with lid, ribbon and bow; (x, y) = bottom-left."""
    (c, hi, lo), (rc, rhi, rlo) = colours
    lid = max(5, h * 0.26)
    p.rect(x, y - h, w, h, c)
    p.rect(x + w - 4, y - h, 4, h, lo)
    p.rect(x, y - h + lid, w, 1.6, lo)
    p.rect(x - 1.5, y - h, w + 3, lid, c)
    p.rect(x - 1.5, y - h, w + 3, 1.6, hi)
    p.rect(x + w / 2 - 2.5, y - h, 5, h, rc)
    p.rect(x + w / 2 - 2.5, y - h, 1.6, h, rhi)
    top, cx = y - h, x + w / 2
    k = w / 26
    p.ellipse(cx - 5.5 * k, top - 3.6 * k, 5.2 * k, 3.8 * k, rc)
    p.ellipse(cx + 5.5 * k, top - 3.6 * k, 5.2 * k, 3.8 * k, rc)
    p.ellipse(cx - 5.5 * k, top - 3.4 * k, 2.4 * k, 1.5 * k, rlo)
    p.ellipse(cx + 5.5 * k, top - 3.4 * k, 2.4 * k, 1.5 * k, rlo)
    p.ellipse(cx, top - 2.2 * k, 2.8 * k, 2.6 * k, rhi)


def gifts():
    frames = []
    for colours in GIFT_COLOURS:
        p = Pix(40, 40)
        draw_gift(p, 7, 37, 26, 24, colours)
        frames.append(shadow(p.done(), 20, 37, 17, 2))
    return frames


def gift_pile():
    im = blank(96, 64)
    blue = ((BLUE, (176, 226, 255), (48, 112, 190)), (SNOW, SNOW, SNOW_DARK))
    pink = ((PINK, (255, 188, 214), (196, 80, 132)), (GOLD_HI, SNOW, GOLD))
    for x, y, w, h, c in ((34, 50, 30, 34, GIFT_COLOURS[1]), (6, 57, 28, 24, GIFT_COLOURS[0]), (62, 57, 27, 28, blue), (24, 61, 22, 17, GIFT_COLOURS[2]), (47, 61, 20, 15, pink)):
        p = Pix(96, 64)
        draw_gift(p, x, y, w, h, c)
        im.alpha_composite(p.done())
    return shadow(im, 48, 60, 44, 3)


def candy_cane():
    path = [(9.5, 57), (9.5, 17)] + [(16.5 - 7 * math.cos(a), 14 - 8 * math.sin(a)) for a in [i * math.pi / 12 for i in range(13)]] + [(23.5, 20)]
    p = Pix(28, 60)
    p.line(path, 7, SNOW)
    mask = p.done(None).getchannel("A").load()
    im = blank(28, 60)
    px = im.load()
    for y in range(60):
        for x in range(28):
            if mask[x, y] > 128:
                red = (x + y) % 11 < 5
                edge = x + 1 >= 28 or mask[x + 1, y] < 128
                px[x, y] = (*((RED_LO if edge else RED) if red else (SNOW_DARK if edge else SNOW)), 255)
    im = outlined(im)
    p = Pix(28, 60)
    bow(p, 10, 30, 0.85)
    im.alpha_composite(p.done())
    return shadow(im, 11, 57, 9, 2)


def stockings():
    im = blank(100, 44)
    d = ImageDraw.Draw(im)
    d.line((2, 4, 97, 4), fill=(120, 76, 48), width=2)
    d.line((2, 3, 97, 3), fill=(176, 120, 76))
    for i, (c, hi, lo) in enumerate(((RED, RED_HI, RED_LO), (GREEN, GREEN_HI, GREEN_LO), (RED, RED_HI, RED_LO))):
        p = Pix(100, 44)
        x = 9 + 31 * i
        p.poly([(x + 1, 10), (x + 14, 10), (x + 14, 27), (x + 21, 31), (x + 22, 37), (x + 17, 40), (x + 5, 39), (x + 1, 33)], c)
        p.rect(x + 1.5, 13, 2, 18, hi)
        p.ellipse(x + 19, 35.5, 4, 5, lo)
        p.ellipse(x + 4, 35, 4, 4.5, lo)
        p.rect(x - 1, 6, 17, 7, SNOW)
        p.rect(x - 1, 11, 17, 2, SNOW_DARK)
        star(p, x + 8, 22, 4.2, GOLD_HI)
        im.alpha_composite(p.done())
    return im


def snowflakes():
    frames = []
    for kind in range(4):
        im = blank(9, 9)
        d = ImageDraw.Draw(im)
        if kind == 0:
            d.rectangle((3, 4, 5, 4), fill=SNOW)
            d.rectangle((4, 3, 4, 5), fill=SNOW)
        elif kind == 1:
            d.rectangle((2, 3, 6, 5), fill=SNOW)
            d.rectangle((3, 2, 5, 6), fill=SNOW)
        else:
            r = 3 if kind == 2 else 4
            d.line((4, 4 - r, 4, 4 + r), fill=SNOW)
            d.line((4 - r, 4, 4 + r, 4), fill=SNOW)
            for s in (-1, 1):
                d.line((4 - r + 1, 4 - s * (r - 1), 4 + r - 1, 4 + s * (r - 1)), fill=SNOW_MID)
        frames.append(im)
    return frames


# ---------------------------------------------------------------- Santa hats


def hat(view, w=28):
    """40x32 picture, the brim's centre at (20, 24). `view`: down, left, right, up."""
    if view == "right":
        return hat("left", w).transpose(Image.FLIP_LEFT_RIGHT)
    if view == "up":
        return hat("down", w).transpose(Image.FLIP_LEFT_RIGHT)
    r = w / 2
    p = Pix(40, 32)
    side = view == "left"
    tip = (20 + r - 1, 15) if not side else (20 + r - 1.5, 16)
    # Cone leaning over to the right, its tip hanging down with the pompom.
    p.poly([(20 - r + 1.5, 23), (20 - r + 3.5, 14), (20 - 3, 6.5), (20 + 4, 5), (20 + r - 3, 7.5), (tip[0] + 1.5, tip[1]), (tip[0] - 2.5, tip[1] + 1), (20 + r - 4, 12.5), (20 + r - 1.5, 23)], RED)
    p.poly([(20 + r - 5, 12), (20 + r - 1.5, 23), (20 + 3, 23), (20 + 6, 15)], RED_LO)
    p.poly([(20 - r + 3.2, 20), (20 - r + 5.5, 14), (20 - 2, 8.6), (20 + 3, 7), (20 - 2, 11), (20 - r + 7, 17)], RED_HI)
    # Fur brim, bulging in the middle like a band around a round head.
    p.ellipse(20, 23.4, r + 1, 3.6, SNOW_DARK)
    p.ellipse(20, 22.8, r + 0.6, 3.1, SNOW)
    p.ellipse(tip[0] + 0.5, tip[1] + 2.5, 3.6, 3.6, SNOW_DARK)
    p.ellipse(tip[0], tip[1] + 2, 2.8, 2.8, SNOW)
    return p.done((96, 40, 56))


# Per character: hat width and brim centre below the head's top row, for down, left, right, up.
HATS = {
    "maid": dict(w=27, y=7),
    "young_master": dict(w=30, y=8),
    "schoolgirl": dict(w=30, y=8),
    "schoolboy": dict(w=30, y=8),
    "pink_girl": dict(w=26, y=7),
    "staff": dict(w=26, y=15),
    "chef": dict(w=30, y=10),
}
FRAMES = {"schoolgirl": 52, "staff": 46, "chef": 48}


def head_box(frame, y):
    """Leftmost and rightmost solid pixel on the row `y`."""
    a = frame.getchannel("A").load()
    xs = [x for x in range(frame.width) if a[x, y] > 128]
    return (min(xs), max(xs)) if xs else (0, frame.width - 1)


def hat_sheet(name):
    cfg = HATS[name]
    fw = FRAMES.get(name, 40)
    sheet = Image.open(os.path.join(CHARACTERS, name + ".png")).convert("RGBA")
    out = blank(*sheet.size)
    for row, view in enumerate(("down", "left", "right", "up")):
        art = hat(view, cfg["w"])
        for col in range(3):
            box = (col * fw, row * 72, (col + 1) * fw, (row + 1) * 72)
            frame = sheet.crop(box)
            top = next(y for y in range(72) if sum(1 for x in range(fw) if frame.getpixel((x, y))[3] > 128) >= 4)
            brim = top + cfg["y"]
            left, right = head_box(frame, brim)
            cx = (left + right) // 2
            cell = blank(fw, 72)
            # Nudge a hat that would leave the cell (the pompom hangs to one side).
            box_l, _, box_r, _ = art.getbbox()
            cx = max(20 - box_l, min(cx, fw + 20 - box_r))
            farm.over(cell, art, cx - 20, brim - 24)
            out.paste(cell, box[:2])
    return out


# ---------------------------------------------------------------- Garden and pond


def paste_capped(sheet, x, y, w, h, depth, seed):
    """Put snow on one drawing of a sheet, in place."""
    sheet.paste(snow_cap(sheet.crop((x, y, x + w, y + h)), depth, seed=seed), (x, y))


def holly():
    """A small evergreen under snow with red berries (stands in for the garden's flowers)."""
    rnd = random.Random(2)
    im = snow_cap(farm.cut(farm.bush_b, 64, 0, 32, 32), 3, seed=4)
    d = ImageDraw.Draw(im)
    for x, y in ((7, 11), (14, 8), (20, 12), (11, 16), (18, 18), (5, 18)):
        if x < im.width - 2 and y < im.height - 2:
            d.rectangle((x, y, x + 2, y + 2), fill=RED)
            d.point((x, y), fill=(255, 190, 180))
            d.line((x + 2, y + 1, x + 2, y + 2), fill=RED_LO)
    return im


def farm_scene():
    """Run the garden's own builder with winter sheets: every picture keeps its size and place."""
    farm.DST = os.path.join(DST, "farm")
    # Snow over the usual brown dirt (the pack's winter dirt is ice blue: bought land and paths would not stand out).
    sheet = blank(96, 224)
    for x in range(0, 96, 32):
        for y in range(0, 160, 32):
            sheet.paste(farm.tile(farm.dirt_sheet, x, y % 64), (x, y))
    sheet.alpha_composite(winter_grass.crop((0, 0, 96, 96)), (0, 0))
    sheet.alpha_composite(winter_grass.crop((0, 192, 64, 256)), (0, 96))
    sheet.paste(winter_flat.crop((0, 160, 96, 224)), (0, 160))
    farm.grass_dirt = sheet
    farm.GRASS = SNOW_FLAT
    farm.is_dirt = lambda p: p[3] > 200 and p[0] > p[2]
    farm.grass_dark = winter_grass
    farm.shallows = winter_water
    farm.aquatic = blank(*farm.aquatic.size)
    farm.BUSH_GREEN, farm.BUSH_PINK, farm.BUSH_ROUND = (0, 160), (32, 160), (0, 160)
    plant = holly()
    farm.flower = lambda col, row: plant
    farm.wildflowers = blank(144, 160)
    for i in range(45):
        farm.wildflowers.alpha_composite(twigs.crop((16 * (i % 6), 16 * (i % 3), 16 * (i % 6) + 16, 16 * (i % 3) + 16)), (16 * (i % 9), 32 * (i // 9) + 8))
    # Dry autumn grass, rocks and stumps under snow.
    grass = blank(*farm.tall_grass.size)
    for col in range(6):
        grass.paste(snow_cap(farm.tall_grass.crop((32 * col, 128, 32 * col + 32, 192)), 1, seed=col), (32 * col, 0))
    farm.tall_grass = grass
    for i, (x, y, w, h) in enumerate(((64, 192, 64, 32), (128, 192, 32, 32), (160, 192, 32, 32), (160, 96, 32, 32))):
        paste_capped(farm.rocks, x, y, w, h, 5, i)
    paste_capped(farm.trunks, 128, 0, 32, 32, 3, 2)
    paste_capped(farm.bush_b, 0, 0, 32, 32, 3, 3)
    farm.sign = snow_cap(farm.sign, 3, seed=5)
    trees = blank(*farm.trees.size)
    trees.paste(pine().crop((0, 0, 96, 96)), (32, 0))
    farm.trees = trees
    # Fence, haystack, barrel and the thatched roof.
    for i, (x, y, w, h, depth) in enumerate(((0, 1056, 32, 32, 2), (32, 1056, 32, 32, 2), (64, 1056, 32, 32, 2), (224, 1160, 64, 96, 9), (96, 1248, 32, 64, 3), (512, 1024, 128, 64, 17))):
        paste_capped(farm.barn, x, y, w, h, depth, 20 + i)

    decorate, plain_save = farm.draw_decorations, farm.save

    def decorations(c, rnd):
        decorate(c, rnd)
        for x, foot in ((14, 556), (160, 536)):
            farm.put(c, candy_cane(), x, foot)

    def capped_save(im, name):
        plain_save(snow_cap(im, 4, seed=9) if name == "bird-nest" else im, name)

    farm.draw_decorations, farm.save = decorations, capped_save
    farm.main()


def drift(d, x0, x1, y, rnd, up=False, size=(18, 40), thick=5):
    """A bumpy edge of snow along a horizontal line (hanging below it, or piled above it)."""
    x = x0
    while x < x1:
        w = min(rnd.uniform(*size), x1 - x)
        h = rnd.uniform(thick * 0.5, thick)
        for shift, colour in ((1, SNOW_LINE), (0, SNOW_DARK), (-1.5, SNOW)):
            top = y - h - shift if up else y - h + shift
            d.ellipse((x - 1, top, x + w + 1, top + 2 * h), fill=colour)
        x += w


# Rows of pond_snow() with more than its two banks, and the width and height of a bank below them.
POND_TOP = 176
POND_BANK = (20, 600 - POND_TOP)


def pond_snow():
    """Everything around the dock and the water under snow; see-through where players, water and fish are."""
    rnd = random.Random(12)
    im = blank(960, 600)
    d = ImageDraw.Draw(im)
    # Side banks with a ragged inner edge, then the bank behind the dock.
    for y in range(66, 600):
        wob = round(1.2 * math.sin(y / 7) + math.sin(y / 3.1))
        for x in range(0, 16 + wob):
            c = SNOW_FLAT if x < 14 + wob else (*SNOW_LINE, 255)
            im.putpixel((x, y), c)
            im.putpixel((959 - x, y), c)
    d.rectangle((0, 66, 23, 150), fill=SNOW_FLAT)
    d.rectangle((936, 66, 959, 150), fill=SNOW_FLAT)
    bank = Image.new("RGBA", (960, 70), SNOW_FLAT)
    scatter_snow(bank, rnd, 60)
    im.paste(bank, (0, 0))
    tree = pine()
    for x, foot in ((64, 40), (250, 34), (430, 42), (590, 36), (760, 42), (905, 38)):
        farm.put(im, tree, x, foot)
    for x in range(-8, 960, 32):
        farm.over(im, farm.tile(farm.barn, 32, 1056), x, 40)
    plant = holly()
    for x, s in (
        (30, farm.bush((0, 160))), (128, plant), (156, farm.bush((32, 160))), (338, farm.bush((0, 160))), (366, plant), (508, farm.bush((32, 160))),
        (672, plant), (700, farm.bush((0, 160))), (838, farm.bush((32, 160))), (866, plant), (934, farm.bush((0, 160))),
    ):
        farm.put(im, s, x, 69)
    # Snow swept to the back and the corners of the dock, and along its front edge.
    d = ImageDraw.Draw(im)
    drift(d, 24, 936, 70, rnd, thick=5)
    for x, w in ((190, 90), (400, 60), (610, 110), (850, 80)):
        drift(d, x, x + w, 149, rnd, up=False, size=(16, 30), thick=3)
    drift(d, 16, 944, 154, rnd, thick=4, size=(14, 34))
    x = 26
    while x < 936:
        n, y = rnd.uniform(6, 15), 156
        d.polygon(((x - 2, y), (x + 2, y), (x, y + n)), fill=(196, 230, 246))
        d.line((x - 1, y, x, y + n - 3), fill=SNOW)
        x += rnd.uniform(12, 44)
    return im


def street_ice():
    """The little pond in front of the fishing gate, frozen over (same ellipse as YardView.drawPondFront)."""
    im = blank(312, 80)
    d = ImageDraw.Draw(im)
    rnd = random.Random(17)
    for i in range(44):  # snowy rim
        a = i * 2 * math.pi / 44
        x, y, r = 156 + math.cos(a) * 148, 40 + math.sin(a) * 32, rnd.uniform(5, 8)
        d.ellipse((x - r, y - r * 0.7 + 1, x + r, y + r * 0.7 + 1), fill=SNOW_LINE)
    d.ellipse((4, 5, 308, 75), fill=SNOW)
    d.ellipse((13, 12, 299, 70), fill=(112, 172, 206))
    d.ellipse((13, 15, 299, 70), fill=(166, 220, 228))
    d.ellipse((40, 26, 272, 64), fill=(182, 230, 236))
    for _ in range(26):  # skate scratches and glints
        x, y, n = rnd.randrange(50, 250), rnd.randrange(24, 56), rnd.randrange(5, 16)
        d.line((x, y, x + n, y - n // 2), fill=(222, 246, 248))
    for x, y in ((92, 40), (206, 50)):
        for a in (0.3, 1.5, 2.6, 3.9, 5.2):
            d.line((x, y, x + math.cos(a) * 12, y + math.sin(a) * 6), fill=(112, 172, 206))
    return im


def lobby_hills():
    """Night hills for the bottom of the lobby page, seamless left to right (shown at 2x, over the page's dark blue)."""
    w, h = 480, 130
    im = blank(w, h)
    rnd = random.Random(31)
    tree = pine()
    wave = lambda x, a, n, s: a * math.sin(2 * math.pi * n * x / w + s)

    def hill(base, amp, n, seed, face, rim):
        top = lambda x: base + wave(x, amp, n, seed) + wave(x, amp * 0.4, n * 2 + 1, seed * 2)
        for x in range(w):
            y0 = round(top(x))
            for y in range(max(0, y0), h):
                im.putpixel((x, y), (*(rim if y < y0 + 2 else face), 255))
        return top

    def forest(top, xs, scale, tint, k):
        for x in xs:
            t = tree.resize((round(96 * scale), round(104 * scale)), Image.NEAREST)
            t.putdata([(*(round(v * (1 - k) + c * k) for v, c in zip(p[:3], tint)), p[3]) for p in t.getdata()])
            for ox in (-w, 0, w):
                farm.over(im, t, round(x + ox - t.width / 2), round(top(x) + 6 - t.height))

    far = hill(66, 8, 2, 1.0, (52, 62, 104), (92, 108, 158))
    forest(far, [20, 52, 118, 150, 236, 268, 300, 372, 440], 0.4, (52, 62, 104), 0.62)
    mid = hill(88, 7, 1, 2.6, (104, 126, 176), (168, 190, 224))
    forest(mid, [70, 100, 205, 330, 402], 0.6, (70, 88, 140), 0.35)
    near = hill(110, 4, 2, 4.4, (206, 224, 242), (255, 255, 255))
    d = ImageDraw.Draw(im)
    for _ in range(70):
        x = rnd.randrange(w - 3)
        y = rnd.randrange(round(near(x)) + 5, h) if near(x) + 6 < h else h - 1
        d.line((x, y, x + rnd.randrange(1, 4), y), fill=(178, 202, 230) if rnd.random() < 0.6 else SNOW)
    return im


# Everything the scene draws many of, or next to each other, in one texture: on phones each change of texture is one
# more draw call. The pictures are also kept on their own: the lobby and the gift card (HTML) use some of them.
ATLAS = [
    "yard-snow", "tree", "pine-snow", "snowman", "street-ice", "gift-pile", "candy-cane", "wreath", "stockings", "gifts",
    "garland", "lights", "hat", "roof-restaurant", "roof-pond", "roof-shop", "roof-farm", "pond-bank",
]
ATLAS_WIDTH = 760
ATLAS_GAP = 2


def atlas():
    """atlas.png, and where each picture is in it (atlas.json: x, y, width, height) for client/src/noel/noelArt.ts."""
    pictures = {name: Image.open(os.path.join(DST, name + ".png")).convert("RGBA") for name in ATLAS}
    # Tallest first, each as high up as it fits (then as far left), against the edges of those already placed.
    boxes = {}
    for name in sorted(ATLAS, key=lambda n: (-pictures[n].height, n)):
        w, h = pictures[name].size
        lefts = sorted({1} | {bx + bw + ATLAS_GAP for bx, _, bw, _ in boxes.values()})
        tops = sorted({1} | {by + bh + ATLAS_GAP for _, by, _, bh in boxes.values()})
        boxes[name] = next(
            (x, y, w, h)
            for y in tops
            for x in lefts
            if x + w < ATLAS_WIDTH
            and all(
                x + w + ATLAS_GAP <= bx or bx + bw + ATLAS_GAP <= x or y + h + ATLAS_GAP <= by or by + bh + ATLAS_GAP <= y
                for bx, by, bw, bh in boxes.values()
            )
        )
    sheet = blank(ATLAS_WIDTH, max(y + h for _, y, _, h in boxes.values()) + 1)
    for name, (x, y, w, h) in boxes.items():
        im = pictures[name]
        # The outermost pixels once more all around, so no edge can pick up a neighbour or a gap.
        sheet.paste(im.crop((0, 0, w, 1)), (x, y - 1))
        sheet.paste(im.crop((0, h - 1, w, h)), (x, y + h))
        sheet.paste(im.crop((0, 0, 1, h)), (x - 1, y))
        sheet.paste(im.crop((w - 1, 0, w, h)), (x + w, y))
        sheet.paste(im, (x, y))
    sheet.save(os.path.join(DST, "atlas.png"), optimize=True)
    # `version` goes into the picture's address: a cached old atlas.png must never be cut up by a new table.
    table = {"version": hashlib.sha1(sheet.tobytes()).hexdigest()[:8], "pictures": {n: boxes[n] for n in ATLAS}}
    with open(ATLAS_TABLE, "w") as f:
        json.dump(table, f, indent=1)
        f.write("\n")
    print("atlas", sheet.size)


def main():
    os.makedirs(DST, exist_ok=True)
    save(yard_snow(), "yard-snow")
    save(roof(440, 3), "roof-shop")
    save(roof(604, 4), "roof-restaurant")
    save(roof(492, 6, low=15), "roof-pond")
    save(roof(248, 9, low=15), "roof-farm")
    save(strip(tree_frames()), "tree")
    save(pine(), "pine-snow")
    save(strip(light_frames()), "lights")
    save(strip(garland_frames()), "garland")
    save(wreath(), "wreath")
    save(snowman(), "snowman")
    save(strip(gifts()), "gifts")
    save(gift_pile(), "gift-pile")
    save(candy_cane(), "candy-cane")
    save(stockings(), "stockings")
    save(strip(snowflakes()), "snowflakes")
    save(strip([hat(v) for v in ("down", "left", "right", "up")]), "hat")
    save(street_ice(), "street-ice")
    save(lobby_hills(), "lobby-hills")
    farm_scene()
    # The middle of it is empty: only its top and one bank (the right one is its mirror image) are kept.
    pond = pond_snow()
    save(pond.crop((0, 0, 960, POND_TOP)), "pond-snow")
    save(pond.crop((0, POND_TOP, POND_BANK[0], 600)), "pond-bank")
    for name in HATS:
        save(hat_sheet(name), f"hats/{name}")
    atlas()


if __name__ == "__main__":
    main()
