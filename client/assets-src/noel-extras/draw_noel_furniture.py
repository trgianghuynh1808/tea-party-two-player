#!/usr/bin/env python3
"""Draws the Christmas furniture (original pixel art, no source sheet) into client/public/assets/decor/noel/.

One art pixel = one world pixel, like the other furniture; the files are saved at 2x (nearest) so they stay crisp
when the camera zooms. Needs Pillow only:  python3 client/assets-src/noel-extras/draw_noel_furniture.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / "public/assets/decor/noel"
SS = 8  # shapes are rasterised at 8x, then thresholded: smooth curves without half-transparent pixels
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def rgb(s):
    return tuple(int(s[i : i + 2], 16) for i in (0, 2, 4))


def pal(*colors):
    """Palette from dark to light."""
    return [rgb(c) for c in colors]


INK = rgb("3a1f1c")
GREEN = pal("0f3b34", "17553f", "23754a", "3a9655", "66b85f")
RED = pal("6e1524", "9c1f2c", "c92f35", "e64f48", "f7867a")
GOLD = pal("8f4f16", "c97d1f", "f0b02f", "ffd95a", "fff3b0")
WHITE = pal("8fa3c4", "b9c9e0", "dbe6f3", "f3f8fd", "ffffff")
CREAM = pal("a98a68", "cfb48c", "ead6b2", "f8ecd4", "fffaf0")
WOOD = pal("4a2719", "6e3d22", "95592f", "bb7a42", "dba067")
BROWN = pal("4d2a1c", "704028", "955a36", "b67848", "d39a66")
BRICK = pal("6b2a26", "8f3c30", "b5523c", "cd6f4e", "e29570")
STONE = pal("5d5866", "7d7887", "a09cab", "c4c1cd", "e4e2ea")
BLUE = pal("1d3f73", "2a5fa3", "3f87cf", "72b3ea", "bfe2fb")
PURPLE = pal("452a6b", "66409a", "8a5cc4", "b48be0", "dcc3f5")
BLACK = pal("17161f", "24232f", "363545", "505066", "7a7a92")


class Art:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.px = {}

    # -- shapes (sets of pixels)
    def _mask(self, draw):
        im = Image.new("L", (self.w * SS, self.h * SS))
        draw(ImageDraw.Draw(im))
        im = im.resize((self.w, self.h), Image.BOX)
        data = im.load()
        return {(x, y) for y in range(self.h) for x in range(self.w) if data[x, y] >= 128}

    def ell(self, cx, cy, rx, ry):
        return self._mask(lambda d: d.ellipse([(cx - rx) * SS, (cy - ry) * SS, (cx + rx) * SS - 1, (cy + ry) * SS - 1], fill=255))

    def rect(self, x0, y0, x1, y1, r=0):
        """x1 / y1 are exclusive."""
        return self._mask(lambda d: d.rounded_rectangle([x0 * SS, y0 * SS, x1 * SS - 1, y1 * SS - 1], r * SS, fill=255))

    def poly(self, pts):
        return self._mask(lambda d: d.polygon([(x * SS, y * SS) for x, y in pts], fill=255))

    def stroke(self, pts, width):
        def draw(d):
            p = [(x * SS, y * SS) for x, y in pts]
            d.line(p, fill=255, width=int(width * SS), joint="curve")
            r = width * SS / 2
            for x, y in p:
                d.ellipse([x - r, y - r, x + r, y + r], fill=255)

        return self._mask(draw)

    # -- painting
    def put(self, x, y, c):
        if 0 <= x < self.w and 0 <= y < self.h:
            self.px[(int(x), int(y))] = c

    def flat(self, mask, c):
        for p in mask:
            self.px[p] = c

    def tone(self, mask, palette, fn, dither=0.35):
        """fn(u, v, x, y) -> 0 (dark) .. 1 (light), u / v = position in the mask's box."""
        if not mask:
            return
        x0, x1 = min(x for x, _ in mask), max(x for x, _ in mask)
        y0, y1 = min(y for _, y in mask), max(y for _, y in mask)
        for x, y in mask:
            v = fn((x - x0 + 0.5) / (x1 - x0 + 1), (y - y0 + 0.5) / (y1 - y0 + 1), x, y)
            v = v * (len(palette) - 1) + (BAYER[y % 4][x % 4] / 15 - 0.5) * dither
            self.px[(x, y)] = palette[max(0, min(len(palette) - 1, round(v)))]

    def edge(self, mask, color):
        """One-pixel line around a part, drawn outside of it."""
        for x, y in mask:
            for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if q not in mask:
                    self.put(*q, color)

    def part(self, mask, palette, fn, line=None, dither=0.35):
        self.edge(mask, line or palette[0])
        self.tone(mask, palette, fn, dither)

    def ball(self, cx, cy, r, palette, line=None):
        m = self.ell(cx, cy, r, r)
        self.part(m, palette, lambda u, v, *_: 0.95 - 0.8 * math.hypot(u - 0.3, v - 0.28), line, 0)
        if r >= 2:
            self.put(round(cx - r * 0.4 - 0.5), round(cy - r * 0.45 - 0.5), rgb("ffffff"))

    def outline(self, color=INK):
        solid = set(self.px)
        self.edge(solid, color)

    def shadow(self, cx, cy, rx, ry):
        """Soft ground shadow under everything already drawn."""
        for p in self.ell(cx, cy, rx, ry):
            if p not in self.px:
                self.px[p] = (58, 31, 28, 70)

    def save(self, name):
        im = Image.new("RGBA", (self.w, self.h))
        for (x, y), c in self.px.items():
            if 0 <= x < self.w and 0 <= y < self.h:
                im.putpixel((x, y), c if len(c) == 4 else (*c, 255))
        box = im.getbbox()
        im = im.crop(box)
        OUT.mkdir(parents=True, exist_ok=True)
        im.resize((im.width * 2, im.height * 2), Image.NEAREST).save(OUT / f"{name}.png", optimize=True)
        print(f"{name}: {im.width}x{im.height}")


def star(a, cx, cy, r):
    pts = [(cx + (r if i % 2 == 0 else r * 0.45) * math.sin(math.pi * i / 5), cy - (r if i % 2 == 0 else r * 0.45) * math.cos(math.pi * i / 5)) for i in range(10)]
    a.part(a.poly(pts), GOLD, lambda u, v, *_: 1.05 - 0.55 * (u * 0.5 + v), GOLD[0], 0)


def bow(a, cx, cy, s, palette=RED, tails=True):
    """Ribbon bow, `s` = half width."""
    if tails:
        for d in (-1, 1):
            m = a.poly([(cx, cy), (cx + d * s * 0.85, cy + s * 1.25), (cx + d * s * 0.45, cy + s * 1.15), (cx + d * s * 0.2, cy + s * 1.4)])
            a.part(m, palette, lambda u, v, *_: 0.6 - 0.35 * v, None, 0)
    for d in (-1, 1):
        m = a.poly([(cx, cy), (cx + d * s * 0.55, cy - s * 0.62), (cx + d * s, cy - s * 0.5), (cx + d * s, cy + s * 0.42), (cx + d * s * 0.55, cy + s * 0.5)])
        a.part(m, palette, lambda u, v, *_: 0.95 - 0.6 * v, None, 0)
        a.flat(a.stroke([(cx + d * s * 0.35, cy), (cx + d * s * 0.7, cy - s * 0.05)], 1), palette[1])
    a.ball(cx, cy, max(1.6, s * 0.3), palette)


def boughs(a, cx, top, bottom, half, tiers, rnd):
    """Layered fir branches: scalloped tiers painted from the bottom one up."""
    h = bottom - top
    step = h / (tiers + 0.55)
    info = []
    for i in reversed(range(tiers)):
        y0 = top + i * step - (step * 0.35 if i else 0)
        y1 = top + (i + 1.35) * step
        w = half * (0.36 + 0.64 * (i + 1) / tiers) if tiers > 1 else half
        n = 5 + i * 2 if half > 25 else 3 + i * 2
        pts = [(cx, y0)]
        right = [(cx + w * 0.42, y0 + (y1 - y0) * 0.45), (cx + w, y1 - 1)]
        pts += right
        for k in range(1, n * 2):  # drooping tips along the bottom edge
            t = k / (n * 2)
            x = cx + w - 2 * w * t
            sag = 4.0 * math.sin(math.pi * t)
            pts.append((x, y1 - 1 + sag + (-3.2 if k % 2 else 0.8)))
        pts += [(cx - w, y1 - 1), (cx - w * 0.42, y0 + (y1 - y0) * 0.45)]
        m = a.poly(pts)

        def lit(u, v, x, y):
            side = 0.72 - 0.5 * u
            fold = 0.12 * math.sin((x - cx) * 0.9 + y * 0.55)
            under = -0.5 * max(0, v - 0.8) / 0.2 if v > 0.8 else 0.14 * (0.5 - v)
            return side + fold + under + 0.08

        a.part(m, GREEN, lit, GREEN[0], 0.5)
        for _ in range(int(len(m) / 26)):  # needles
            x, y = rnd.choice(sorted(m))
            c = GREEN[4] if x < cx + w * 0.1 else GREEN[3]
            for q in ((x, y), (x + (1 if x > cx else -1), y + 1)):
                if q in m:
                    a.put(*q, c)
        info.append((y0, y1, w))
    return info[::-1]


def tree_small():
    a, rnd = Art(64, 96), random.Random(5)
    cx = 32
    a.part(a.rect(cx - 3, 66, cx + 3, 76), WOOD, lambda u, v, *_: 0.8 - 0.6 * u)
    tiers = boughs(a, cx, 14, 71, 22, 4, rnd)
    for y0, y1, w in tiers[1:]:  # gold garland
        for k in range(int(w * 1.5)):
            t = k / (w * 1.5 - 1)
            a.put(cx - w * 0.72 + w * 1.44 * t, y1 - 7 + 4 * math.sin(math.pi * t), GOLD[3] if k % 3 else GOLD[4])
    for x, y, p in [(26, 33, RED), (37, 37, GOLD), (21, 47, BLUE), (32, 48, RED), (43, 50, PURPLE), (17, 64, GOLD), (27, 66, RED), (38, 66, BLUE), (47, 64, RED)]:
        a.ball(x, y, 2.6, p)
    star(a, cx, 12, 8)
    pot = a.poly([(cx - 13, 76), (cx + 13, 76), (cx + 10, 91), (cx - 10, 91)])
    a.part(pot, RED, lambda u, v, *_: 0.85 - 0.6 * u)
    a.part(a.rect(cx - 14, 74, cx + 14, 79, 1), WHITE, lambda u, v, *_: 1 - 0.5 * u, WHITE[0])
    bow(a, cx, 84, 6, GOLD, tails=False)
    a.outline()
    a.shadow(cx, 91, 17, 3)
    a.save("tree_small")


def gift(a, x, y, w, h, box, ribbon, top=6, bow_size=6):
    """Wrapped box: front face w x h at (x, y) plus a lid seen slightly from above."""
    a.part(a.rect(x, y, x + w, y + h), box, lambda u, v, *_: 0.72 - 0.3 * u - 0.25 * v, None, 0.2)
    lid = a.rect(x - 1, y - top, x + w + 1, y + 3)
    a.part(lid, box, lambda u, v, *_: 0.98 - 0.12 * u if v < (top - 1) / (top + 3) else 0.55, None, 0.1)
    m = x + w / 2
    a.tone(a.rect(m - 2, y - top, m + 2, y + h), ribbon, lambda u, v, *_: 0.85 - 0.4 * u, 0)
    a.tone(a.rect(x, y + h * 0.45, x + w, y + h * 0.45 + 3), ribbon, lambda u, v, *_: 0.75 - 0.3 * v, 0)
    if bow_size:
        bow(a, m, y - top - bow_size * 0.35, bow_size, ribbon, tails=False)


def tree_large():
    a, rnd = Art(120, 168), random.Random(11)
    cx = 60
    a.part(a.rect(cx - 5, 130, cx + 5, 150), WOOD, lambda u, v, *_: 0.8 - 0.6 * u)
    a.part(a.ell(cx, 153, 34, 8), RED, lambda u, v, *_: 0.8 - 0.4 * u - 0.2 * v)
    for k in range(-30, 31, 5):  # white hem of the tree skirt
        a.flat(a.ell(cx + k, 153 + 7.0 * math.sqrt(max(0, 1 - (k / 34) ** 2)), 2.8, 1.8), WHITE[3])
    fit = lambda y: 143 - (143 - y) * 109 / 121
    tiers = boughs(a, cx, fit(22), 143, 43, 6, rnd)
    for i, (y0, y1, w) in enumerate(tiers[1:]):
        n = int(w * 1.55)
        for k in range(n):
            t = k / (n - 1)
            x, y = cx - w * 0.76 + w * 1.52 * t, y1 - 9 + 6 * math.sin(math.pi * t) + (t - 0.5) * (5 if i % 2 else -5)
            a.put(x, y, GOLD[4] if k % 3 == 0 else GOLD[3])
            a.put(x, y + 1, GOLD[1])
    balls = [(54, 47, RED), (67, 54, GOLD), (49, 66, BLUE), (62, 70, RED), (74, 71, PURPLE), (40, 84, GOLD), (55, 88, PURPLE), (69, 89, BLUE),
             (81, 87, RED), (33, 104, RED), (47, 108, BLUE), (61, 107, GOLD), (76, 108, RED), (89, 105, GOLD), (26, 129, PURPLE), (39, 131, GOLD),
             (53, 129, RED), (67, 132, BLUE), (81, 130, GOLD), (94, 128, RED)]
    for x, y, p in balls:
        a.ball(x, round(fit(y)), 3.3, p)
    for x, y in [(60, 40), (57, 58), (71, 62), (41, 73), (54, 78), (79, 79), (31, 94), (48, 97), (63, 98), (83, 97), (24, 117), (43, 119), (58, 118), (73, 120), (92, 117)]:
        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):  # fairy lights
            a.put(x + dx, round(fit(y)) + dy, GOLD[4] if dx or dy else rgb("ffffff"))
    star(a, cx, 29, 13)
    gift(a, 24, 147, 18, 13, BLUE, GOLD, 5, 5)
    gift(a, 80, 149, 15, 11, GREEN, RED, 4, 4)
    a.outline()
    a.shadow(cx, 159, 44, 5)
    a.save("tree_large")


def fireplace():
    a, rnd = Art(104, 112), random.Random(3)
    x0, x1 = 12, 92
    a.part(a.rect(x0 - 4, 97, x1 + 4, 106), STONE, lambda u, v, *_: 0.95 - 0.55 * v - 0.15 * u)
    body = a.rect(x0, 34, x1, 98)
    a.flat(body, BRICK[0])
    for row, y in enumerate(range(35, 98, 6)):
        for k in range(-1, 8):
            bx = x0 + k * 12 + (6 if row % 2 else 0)
            shade = rnd.choice([0.4, 0.5, 0.58, 0.68])
            if min(x1 - 1, bx + 12) <= max(x0 + 1, bx + 1):
                continue
            brick = {p for p in a.rect(max(x0 + 1, bx + 1), y, min(x1 - 1, bx + 12), y + 5) if p in body}
            a.tone(brick, BRICK, lambda u, v, *_, s=shade: s + 0.22 * (0.5 - v), 0.1)
    # arched opening
    arch = a.rect(28, 58, 76, 98) | a.ell(52, 60, 24, 12)
    ring = a.rect(23, 58, 81, 98) | a.ell(52, 60, 29, 17)
    a.part(ring, STONE, lambda u, v, x, y: 0.72 - 0.25 * u + 0.1 * math.sin(math.atan2(y - 74, x - 52) * 14), STONE[0], 0)
    a.edge(arch, INK)
    a.tone(arch, pal("1c0f14", "2d141a", "4a1c1c", "7a2c1c"), lambda u, v, *_: 1.0 - 1.4 * math.hypot(u - 0.5, (v - 0.95) * 0.9), 0.6)
    # logs and fire
    flame = pal("c4301c", "ef5a1e", "ff9426", "ffc93c", "fff4b8")
    for w, h, k in ((17, 32, 0.0), (12, 23, 0.4), (6.5, 14, 0.85)):
        pts = []
        for i in range(25):
            t = i / 24
            y = 95 - h * math.sin(math.pi * t) * (0.66 + 0.34 * abs(math.sin(math.pi * 2.5 * t)))
            pts.append((52 - w + 2 * w * t, y))
        a.tone(a.poly(pts), flame, lambda u, v, *_, k=k: k + 0.28 * v, 0.2)
    a.part(a.stroke([(36, 95), (62, 91)], 5), WOOD, lambda u, v, *_: 0.6 - 0.4 * v)
    a.part(a.stroke([(68, 95), (43, 92)], 5), WOOD, lambda u, v, *_: 0.75 - 0.4 * v)
    a.part(a.ell(67.5, 94.5, 2.6, 2.6), WOOD, lambda *_: 0.95)
    # mantel shelf
    a.part(a.rect(x0 - 2, 33, x1 + 2, 38), WOOD, lambda u, v, *_: 0.45 - 0.3 * v)
    a.part(a.rect(x0 - 6, 26, x1 + 6, 33, 1), WOOD, lambda u, v, x, y: 0.92 - 0.45 * v - 0.15 * u + 0.05 * math.sin(x * 0.7), None, 0.2)
    # fir garland with berries and bows
    for i in range(80):
        t = i / 79
        x = x0 - 2 + (x1 - x0 + 4) * t
        y = 35 + 7 * abs(math.sin(math.pi * 2 * t))
        for _ in range(2):
            ang = rnd.uniform(0, 2 * math.pi)
            a.flat(a.stroke([(x, y), (x + 3.4 * math.cos(ang), y + 3.0 * math.sin(ang))], 1.3), rnd.choice(GREEN[:4]))
    for i in range(11):
        t = (i + 0.5) / 11
        x = x0 + (x1 - x0) * t
        a.ball(round(x), round(35 + 7 * abs(math.sin(math.pi * 2 * t))), 1.6, GOLD if i % 2 else RED)
    for x in (x0 - 1, 52, x1 + 1):
        bow(a, x, 36, 6.5)
    # on the shelf: candles, a little tree, a gift
    for x, h in ((17, 12), (24, 8), (87, 12), (80, 8)):
        a.part(a.rect(x - 2, 26 - h, x + 2, 26), CREAM, lambda u, v, *_: 0.95 - 0.5 * u)
        a.flat(a.ell(x, 26 - h - 3, 1.6, 2.8), GOLD[3])
        a.put(x, 26 - h - 3, GOLD[4])
    m = a.poly([(52, 5), (58, 14), (56, 14), (62, 24), (42, 24), (48, 14), (46, 14)])
    a.part(m, GREEN, lambda u, v, *_: 0.85 - 0.5 * u)
    for x, y in ((52, 13), (48, 20), (56, 20), (52, 18)):
        a.put(x, y, RED[3])
        a.put(x - 1, y, RED[4])
    a.flat(a.ell(52, 5, 1.8, 1.8), GOLD[3])
    for x, p in ((31, BLUE), (64, RED)):
        a.part(a.rect(x, 18, x + 10, 26), p, lambda u, v, *_: 0.85 - 0.45 * u - 0.1 * v)
        a.flat(a.rect(x + 4, 18, x + 6, 26), GOLD[3])
        a.flat(a.rect(x + 2, 15, x + 4, 17) | a.rect(x + 6, 15, x + 8, 17), GOLD[3])
        a.flat(a.rect(x + 4, 16, x + 6, 18), GOLD[2])
    a.outline()
    a.shadow(52, 106, 48, 3)
    a.save("fireplace")


def stocking(a, x, y, palette, pattern, trim=WHITE):
    """Sock with its cuff's top-left at (x, y); toe to the right."""
    leg = a.poly([(x + 2, y + 6), (x + 15, y + 6), (x + 15, y + 21), (x + 22, y + 26), (x + 23, y + 31), (x + 19, y + 35), (x + 9, y + 35), (x + 3, y + 30)])
    leg |= a.ell(x + 18, y + 30, 5.5, 5.5) | a.ell(x + 8, y + 29, 6, 6)
    a.part(leg, palette, lambda u, v, *_: 0.85 - 0.45 * u - 0.15 * v)
    if pattern == "stripes":
        for yy in (12, 18):
            a.tone({p for p in a.rect(x, y + yy, x + 20, y + yy + 3) if p in leg}, WHITE, lambda u, v, *_: 1 - 0.4 * u, 0)
    elif pattern == "flake":
        cx, cy = x + 9, y + 17
        for k in range(-4, 5):
            for q in ((cx + k, cy), (cx, cy + k), (cx + round(k * 0.7), cy + round(k * 0.7)), (cx - round(k * 0.7), cy + round(k * 0.7))):
                a.put(*q, WHITE[4])
    else:
        for dx, dy in ((5, 11), (11, 13), (6, 18), (12, 20), (7, 25), (14, 27), (19, 30)):
            a.flat(a.ell(x + dx + 0.5, y + dy + 0.5, 1.5, 1.5), GOLD[3])
    toe = {p for p in a.ell(x + 21, y + 32, 6, 5) if p in leg} | {p for p in a.ell(x + 4, y + 31, 5, 5) if p in leg}
    a.tone(toe, trim, lambda u, v, *_: 0.8 - 0.4 * v, 0)
    a.part(a.rect(x, y, x + 17, y + 8, 3), WHITE, lambda u, v, *_: 1 - 0.35 * u - 0.3 * v)


def stockings():
    a = Art(104, 70)
    # what sticks out of the socks
    for pts in ([(18, 26), (18, 14), (20, 11), (24, 11), (26, 15)],):
        cane = a.stroke(pts, 3.4)
        a.edge(cane, RED[0])
        for x, y in cane:
            a.px[(x, y)] = RED[2] if (x + y) % 6 < 3 else WHITE[4]
    star(a, 53, 17, 6)
    a.part(a.rect(80, 13, 88, 24, 1), BLUE, lambda u, v, *_: 0.85 - 0.4 * u)
    bow(a, 84, 13, 4, GOLD, tails=False)
    a.part(a.rect(4, 4, 100, 9, 2), WOOD, lambda u, v, *_: 0.95 - 0.6 * v)
    for i, (x, p, pat, trim) in enumerate(((11, RED, "flake", GREEN), (43, GREEN, "stripes", RED), (75, RED, "dots", GOLD))):
        loop = a.stroke([(x + 3, 23), (x + 3, 10)], 1.6)
        a.flat(loop, GOLD[2])
        a.ball(x + 3, 9, 2.2, GOLD)
        stocking(a, x, 22, p, pat, trim)
    a.outline()
    a.save("stockings")


def wreath():
    a, rnd = Art(80, 88), random.Random(8)
    cx, cy, r = 40, 38, 23
    ring = a.ell(cx, cy, r + 7, r + 7) - a.ell(cx, cy, r - 7, r - 7)
    a.flat(ring, GREEN[1])
    sprigs = []
    for i in range(210):
        ang = rnd.uniform(0, 2 * math.pi)
        rr = r + rnd.uniform(-7, 7)
        x, y = cx + rr * math.cos(ang), cy + rr * math.sin(ang)
        d = ang + math.pi / 2 + rnd.uniform(-0.9, 0.9)
        lit = 0.55 - 0.32 * (x - cx) / r - 0.34 * (y - cy) / r + (0.2 if rr < r else -0.12) + rnd.uniform(-0.15, 0.15)
        sprigs.append((lit, x, y, d))
    for lit, x, y, d in sorted(sprigs, key=lambda s: s[0]):
        c = GREEN[max(0, min(4, round(lit * 4)))]
        a.flat(a.stroke([(x, y), (x + 5 * math.cos(d), y + 5 * math.sin(d))], 1.5), c)
    for i in range(12):
        ang = 2 * math.pi * (i + 0.5) / 12
        x, y = cx + (r + (2 if i % 2 else -2)) * math.cos(ang), cy + (r + (2 if i % 2 else -2)) * math.sin(ang)
        if y > cy + r * 0.7:
            continue
        a.ball(round(x), round(y), 3.1 if i % 2 else 2.4, GOLD if i % 2 else RED)
    bow(a, cx, cy + r, 14)
    a.outline()
    a.save("wreath")


def snowman():
    a = Art(84, 104)
    cx = 42
    for d in (-1, 1):  # twig arms
        a.flat(a.stroke([(cx + d * 15, 58), (cx + d * 31, 46)], 2.4), WOOD[1])
        a.flat(a.stroke([(cx + d * 26, 50), (cx + d * 27, 42)], 1.6), WOOD[1])
        a.flat(a.stroke([(cx + d * 28, 48), (cx + d * 35, 48)], 1.6), WOOD[1])

    snow = lambda u, v, *_: 1.12 - 0.85 * math.hypot((u - 0.3), (v - 0.22))
    a.part(a.ell(cx, 80, 23, 19), WHITE, snow, WHITE[0])
    a.part(a.ell(cx, 56, 17.5, 15), WHITE, snow, WHITE[0])
    a.part(a.ell(cx, 33, 15, 13.5), WHITE, snow, WHITE[0])
    # face
    for d in (-1, 1):
        ex = cx + d * 6
        a.flat(a.ell(ex, 31, 2.1, 3.1), BLACK[0])
        a.put(ex - 1, 29, WHITE[4])
        a.flat(a.ell(cx + d * 9.5, 36, 2.4, 1.6), rgb("f7b5b0"))
    for x, y in ((-5, 39), (-3, 41), (0, 42), (3, 41), (5, 39)):
        a.flat(a.rect(cx + x - 1, y - 1, cx + x + 1, y + 1), BLACK[0])
    carrot = pal("a8481a", "d9681f", "f58a2c", "ffb05a", "ffd39a")
    a.part(a.poly([(cx - 1, 32), (cx + 12, 36), (cx - 1, 37.5)]), carrot, lambda u, v, *_: 0.8 - 0.6 * v)
    # scarf
    a.part(a.poly([(cx - 14, 44), (cx + 14, 44), (cx + 16, 50), (cx, 53), (cx - 16, 50)]), RED, lambda u, v, *_: 0.8 - 0.45 * v - 0.2 * u)
    tail = a.poly([(cx + 5, 50), (cx + 13, 49), (cx + 16, 67), (cx + 8, 68)])
    a.part(tail, RED, lambda u, v, *_: 0.7 - 0.3 * u)
    for y in (54, 60):
        a.flat({p for p in a.rect(cx + 4, y, cx + 18, y + 2) if p in tail}, WHITE[3])
    for x in range(cx + 8, cx + 17, 2):
        a.flat(a.rect(x, 67, x + 1, 71), RED[2])
    for x in range(cx - 12, cx + 13, 6):
        a.flat(a.stroke([(x, 45), (x - 2, 50)], 1.5), WHITE[3])
    for y in (62, 74, 83):
        a.ball(cx - 1, y, 2.4, BLACK)
    # top hat with holly
    a.part(a.rect(cx - 11, 4, cx + 11, 22, 2), BLACK, lambda u, v, *_: 0.75 - 0.6 * u)
    a.tone(a.rect(cx - 11, 16, cx + 11, 21), RED, lambda u, v, *_: 0.85 - 0.5 * u, 0)
    a.part(a.ell(cx, 22.5, 18, 3.6), BLACK, lambda u, v, *_: 0.8 - 0.5 * u - 0.2 * v)
    for d in (-1, 1):
        a.part(a.ell(cx + 5 + d * 4, 16, 3.6, 2.2), GREEN, lambda u, v, *_: 0.9 - 0.4 * v)
    a.ball(cx + 5, 17, 1.9, RED)
    a.outline(rgb("46506e"))
    a.shadow(cx, 98, 26, 4)
    a.save("snowman")


def gifts():
    a = Art(100, 80)
    gift(a, 38, 24, 26, 24, GREEN, GOLD, 6, 9)
    gift(a, 10, 44, 32, 25, RED, CREAM, 8, 9)
    gift(a, 56, 47, 30, 22, BLUE, RED, 7, 8)
    for x, y in ((15, 51), (21, 63), (35, 50), (37, 63)):  # dots on the red paper
        a.flat(a.ell(x, y, 1.5, 1.5), RED[4])
    for x in (60, 77, 82):  # little snowflakes on the blue paper
        y = 53 if x != 77 else 64
        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
            a.put(x + dx, y + dy, BLUE[4])
    a.outline()
    a.shadow(48, 69, 44, 4)
    a.save("gifts")


def reindeer_chair():
    a = Art(84, 96)
    cx = 42
    for d in (-1, 1):  # antlers
        for pts in ([(cx + d * 9, 22), (cx + d * 14, 12), (cx + d * 23, 5)], [(cx + d * 14, 13), (cx + d * 10, 4)], [(cx + d * 18, 9), (cx + d * 26, 13)]):
            a.part(a.stroke(pts, 4), WOOD, lambda u, v, *_: 0.95 - 0.5 * v)
    for d in (-1, 1):
        for pts in ([(cx + d * 9, 22), (cx + d * 14, 12), (cx + d * 23, 5)], [(cx + d * 14, 13), (cx + d * 10, 4)], [(cx + d * 18, 9), (cx + d * 26, 13)]):
            a.tone(a.stroke(pts, 3.4), WOOD, lambda u, v, *_: 1.0 - 0.5 * v, 0.2)
        ear = a.poly([(cx + d * 15, 26), (cx + d * 29, 20), (cx + d * 31, 25), (cx + d * 24, 32), (cx + d * 16, 33)])
        a.part(ear, BROWN, lambda u, v, *_: 0.75 - 0.4 * v)
        a.flat(a.poly([(cx + d * 19, 27), (cx + d * 28, 22.5), (cx + d * 23, 30)]), rgb("efb7a0"))
    for d in (-1, 1):
        a.part(a.rect(cx + d * 20 - 3, 80, cx + d * 20 + 3, 90, 1), WOOD, lambda u, v, *_: 0.7 - 0.5 * u)
    # back = the reindeer's head
    back = a.rect(cx - 20, 17, cx + 20, 72, 14)
    a.part(back, BROWN, lambda u, v, *_: 0.95 - 0.5 * u - 0.22 * v)
    a.tone(a.ell(cx, 46, 14, 10.5), CREAM, lambda u, v, *_: 0.9 - 0.35 * v, 0.2)
    for d in (-1, 1):
        a.flat(a.ell(cx + d * 9, 33, 3, 4), BLACK[0])
        a.flat(a.rect(cx + d * 9 - 2, 30, cx + d * 9, 32), WHITE[4])
        a.put(cx + d * 9 + 1, 35, BLACK[4])
        a.flat(a.ell(cx + d * 15, 40, 2.6, 1.8), rgb("e8907c"))
    a.ball(cx, 41, 5, RED)
    a.put(cx - 2, 39, WHITE[4])
    a.flat(a.stroke([(cx - 5, 50), (cx - 2, 52), (cx + 2, 52), (cx + 5, 50)], 1.4), WOOD[0])
    # seat cushion, front and arms
    a.part(a.rect(cx - 21, 70, cx + 21, 84, 3), BROWN, lambda u, v, *_: 0.5 - 0.3 * v)
    a.part(a.rect(cx - 18, 58, cx + 18, 73, 5), RED, lambda u, v, *_: 0.95 - 0.5 * v - 0.15 * u)
    a.flat(a.rect(cx - 17, 68, cx + 17, 69), RED[1])
    for d in (-1, 1):
        x = cx + d * 23
        a.part(a.rect(x - 6, 52, x + 6, 85, 5), BROWN, lambda u, v, *_, d=d: 0.9 - 0.35 * u - 0.35 * v)
        a.part(a.rect(x - 6, 50, x + 6, 59, 4), CREAM, lambda u, v, *_: 1 - 0.35 * v - 0.15 * u)
    a.outline()
    a.shadow(cx, 90, 30, 3)
    a.save("reindeer_chair")


def snowflake(a, cx, cy, r, c, squash=0.75):
    for k in range(6):
        ang = math.pi * k / 3 + math.pi / 6
        ux, uy = math.cos(ang), math.sin(ang) * squash
        a.flat(a.stroke([(cx, cy), (cx + r * ux, cy + r * uy)], 1.7), c)
        for s in (-1, 1):
            b = ang + s * math.pi / 4
            for t, l in ((0.45, 0.32), (0.75, 0.22)):
                x, y = cx + r * t * ux, cy + r * t * uy
                a.flat(a.stroke([(x, y), (x + r * l * math.cos(b), y + r * l * math.sin(b) * squash)], 1.3), c)


def rug():
    a = Art(176, 76)
    x0, y0, x1, y1 = 8, 5, 168, 70
    for y in range(y0 + 3, y1 - 2, 4):  # tassels
        for x in (x0 - 6, x1):
            a.part(a.rect(x, y, x + 6, y + 2), CREAM, lambda *_: 0.8, CREAM[0])
    body = a.rect(x0, y0, x1, y1, 5)
    a.part(body, CREAM, lambda u, v, *_: 0.9 - 0.15 * v)
    weave = lambda u, v, x, y: 0.56 - 0.12 * v + (0.05 if y % 2 else -0.04)
    a.tone(a.rect(x0 + 3, y0 + 3, x1 - 3, y1 - 3, 4), GREEN, weave, 0.2)
    a.tone(a.rect(x0 + 8, y0 + 8, x1 - 8, y1 - 8, 3), CREAM, lambda *_: 0.9, 0)
    a.tone(a.rect(x0 + 10, y0 + 10, x1 - 10, y1 - 10, 3), RED, weave, 0.2)
    for i in range(20):  # dots in the green border
        x = x0 + 9 + i * 7.5
        for y in (y0 + 5, y1 - 6):
            a.flat(a.rect(round(x), y, round(x) + 2, y + 2), GOLD[3])
    c = CREAM[4]
    cx, cy = 88, 37
    snowflake(a, cx, cy, 20, c)
    for d in (-1, 1):
        tx = cx + d * 36  # knitted fir trees
        for k, w in enumerate((3, 6, 9)):
            y = 21 + k * 7
            a.part(a.poly([(tx, y), (tx + w + 1, y + 9), (tx - w - 1, y + 9)]), GREEN, lambda u, v, *_: 0.7 - 0.3 * v, CREAM[4], 0)
        a.flat(a.rect(tx - 1.5, 45, tx + 1.5, 50), GOLD[3])
        a.flat(a.ell(tx, 20, 2, 2), GOLD[3])
        for fy in (27, 47):  # small eight-armed flakes
            fx = cx + d * 57
            for k in range(-6, 7):
                a.put(fx + k, fy, c)
                a.put(fx, fy + k, c)
                if abs(k) <= 4:
                    a.put(fx + k, fy + k, c)
                    a.put(fx + k, fy - k, c)
    a.outline(rgb("6b4636"))
    a.save("rug")


def lights():
    a, rnd = Art(184, 52), random.Random(4)
    spans = [(8, 64), (64, 120), (120, 176)]
    curve = lambda t: 8 + 19 * math.sin(math.pi * t)
    for sx, ex in spans:
        for i in range(44):
            t = i / 43
            x, y = sx + (ex - sx) * t, curve(t)
            for _ in range(2):
                ang = rnd.uniform(0, 2 * math.pi)
                a.flat(a.stroke([(x, y), (x + 3.2 * math.cos(ang), y + 3 * math.sin(ang))], 1.4), rnd.choice(GREEN[:4]))
    glow = {}
    colors = [RED, GOLD, BLUE, GOLD, PURPLE]
    n = 0
    for sx, ex in spans:
        for k in range(5):
            t = (k + 0.5) / 5
            x, y = round(sx + (ex - sx) * t), round(curve(t)) + 7
            p = colors[n % len(colors)]
            n += 1
            a.part(a.rect(x - 2, y - 6, x + 2, y - 2), GOLD, lambda u, v, *_: 0.45, INK)
            m = a.ell(x, y + 1.5, 3.4, 4.6)
            a.part(m, p[1:], lambda u, v, *_: 1.05 - 0.75 * math.hypot(u - 0.35, v - 0.35), INK, 0)
            a.put(x - 2, y, rgb("ffffff"))
            a.put(x - 2, y - 1, rgb("ffffff"))
            for q in a.ell(x, y + 1.5, 8, 9):
                d = math.hypot((q[0] + 0.5 - x) / 8, (q[1] + 0.5 - y - 1.5) / 9)
                glow[q] = (*p[4], int(120 * (1 - d) + 12))
    for x in (8, 64, 120, 176):
        bow(a, x, 9, 6.5)
    a.outline()
    for q, c in glow.items():
        if q not in a.px:
            a.put(*q, c)
    a.save("lights")


if __name__ == "__main__":
    for draw in (tree_small, tree_large, fireplace, stockings, wreath, snowman, gifts, reindeer_chair, rug, lights):
        draw()
