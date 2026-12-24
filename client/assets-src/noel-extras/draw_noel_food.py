"""Draw the Noel menu artwork (client/public/assets/items/noel/). Original art, no source images.

    python draw_noel_food.py   # needs Pillow

- hot_cocoa, ginger_cinnamon_tea: chunky pixels and a black outline like items/drinks/*.png.
- yule_log and its egg steps (batter, sponge): smooth shading and a thin outline like assets/food/*.png.
"""
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../public/assets/items/noel")
SS = 8  # supersampling


class Pen:
    """Draws in final-pixel coordinates on a supersampled canvas."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))

    def _shape(self, paint, fill):
        layer = Image.new("RGBA", self.im.size, (0, 0, 0, 0))
        paint(ImageDraw.Draw(layer), fill)
        self.im.alpha_composite(layer)

    def ellipse(self, x0, y0, x1, y1, fill):
        self._shape(lambda d, f: d.ellipse([v * SS for v in (x0, y0, x1, y1)], fill=f), fill)

    def poly(self, pts, fill):
        self._shape(lambda d, f: d.polygon([(x * SS, y * SS) for x, y in pts], fill=f), fill)

    def rrect(self, x0, y0, x1, y1, r, fill):
        self._shape(lambda d, f: d.rounded_rectangle([v * SS for v in (x0, y0, x1, y1)], r * SS, fill=f), fill)

    def line(self, pts, width, fill):
        def paint(d, f):
            d.line([(x * SS, y * SS) for x, y in pts], fill=f, width=round(width * SS), joint="curve")
            r = width * SS / 2
            for x, y in (pts[0], pts[-1]):
                d.ellipse([x * SS - r, y * SS - r, x * SS + r, y * SS + r], fill=f)

        self._shape(paint, fill)

    def arc(self, x0, y0, x1, y1, a0, a1, width, fill):
        self._shape(lambda d, f: d.arc([v * SS for v in (x0, y0, x1, y1)], a0, a1, fill=f, width=round(width * SS)), fill)


def outlined(im, px, color):
    """Add an outline of `px` canvas pixels around everything drawn."""
    grown = im.getchannel("A").filter(ImageFilter.GaussianBlur(px * 0.6)).point(lambda v: 255 if v > 24 else 0)
    base = Image.new("RGBA", im.size, color + (0,))
    base.putalpha(grown)
    base.alpha_composite(im)
    return base


def trim(im):
    return im.crop(im.getchannel("A").getbbox())


def save(im, name):
    os.makedirs(OUT, exist_ok=True)
    im.quantize(128, method=Image.Quantize.FASTOCTREE).save(os.path.join(OUT, name), optimize=True)
    print(name, im.size)


def save_pixel(pen, name):
    """Downsample to big pixels, hard alpha, 1 px black outline, then enlarge 3x."""
    small = pen.im.resize((pen.w, pen.h), Image.Resampling.BOX)
    alpha = small.getchannel("A").point(lambda v: 255 if v > 110 else 0)
    small.putalpha(alpha)
    grown = Image.new("L", alpha.size, 0)
    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
        grown = ImageChops.lighter(grown, ImageChops.offset(alpha, dx, dy))
    out = Image.new("RGBA", small.size, (12, 10, 12, 0))
    out.putalpha(grown)
    out.alpha_composite(small)
    out = trim(out)
    save(out.resize((out.width * 3, out.height * 3), Image.Resampling.NEAREST), name)


def save_smooth(pen, name):
    im = outlined(pen.im, SS * 1.1, (84, 52, 38))
    save(trim(im.resize((pen.w, pen.h), Image.Resampling.LANCZOS)), name)


def candy_cane(p, x, y, length):
    red, white = (214, 40, 48, 255), (255, 250, 245, 255)
    path = [(x, y + length), (x, y + 4)]
    path += [(x + 3.5 - 3.5 * math.cos(math.radians(a)), y + 4 - 4 * math.sin(math.radians(a))) for a in range(0, 200, 12)]
    p.line(path, 2.8, white)
    total = len(path)
    # Stripes: short red pieces along the straight part and round the hook.
    for i in range(int(length // 4)):
        p.line([(x - 1.0, y + 6 + i * 4), (x + 1.0, y + 5 + i * 4)], 1.5, red)
    for i in range(3, total, 5):
        p.line([path[i], path[min(i + 1, total - 1)]], 2.4, red)


def hot_cocoa():
    p = Pen(38, 48)
    candy_cane(p, 21, 3, 18)
    # Handle, then the mug body (narrower at the bottom).
    p.arc(23, 23, 36, 39, -95, 95, 3, (178, 28, 38, 255))
    p.poly([(4, 18), (30, 18), (28, 43), (26, 45), (8, 45), (6, 43)], (206, 38, 46, 255))
    p.poly([(4, 18), (9, 18), (10.5, 45), (8, 45), (6, 43)], (232, 84, 84, 255))
    p.poly([(25, 18), (30, 18), (28, 43), (26, 45), (23.5, 45)], (168, 24, 36, 255))
    # Knitted white band with a small green zigzag.
    p.rrect(5, 29, 29, 37, 0, (250, 240, 230, 255))
    for x in range(6, 28, 4):
        p.line([(x, 35), (x + 2, 31), (x + 4, 35)], 1.1, (52, 128, 76, 255))
    # Rim, cocoa, cream and marshmallows.
    p.ellipse(3, 14, 31, 23, (240, 226, 216, 255))
    p.ellipse(5, 15.4, 29, 21.8, (96, 54, 36, 255))
    p.ellipse(7, 11, 18, 20, (255, 249, 238, 255))
    p.ellipse(12, 9, 21, 18, (255, 253, 247, 255))
    p.ellipse(16, 13, 27, 20.5, (244, 230, 214, 255))
    p.rrect(9, 13, 14, 17.5, 1, (255, 214, 220, 255))
    p.ellipse(16.5, 12, 18, 13.5, (110, 62, 40, 255))
    p.ellipse(21, 15.5, 22.5, 17, (110, 62, 40, 255))
    save_pixel(p, "hot_cocoa.png")


def ginger_cinnamon_tea():
    p = Pen(38, 48)
    # Cinnamon stick leaning out of the glass.
    p.line([(17, 24), (24, 4)], 4.4, (132, 74, 40, 255))
    p.line([(16.4, 24), (23.2, 5)], 1.2, (186, 116, 66, 255))
    p.ellipse(22, 2, 26.4, 5.4, (84, 44, 26, 255))
    # Glass mug with a handle.
    p.arc(23, 21, 36, 38, -95, 95, 2.6, (178, 206, 222, 255))
    p.poly([(4, 15), (30, 15), (27.5, 45), (6.5, 45)], (206, 226, 236, 255))
    p.poly([(6, 20), (28, 20), (25.8, 43), (8.2, 43)], (206, 112, 32, 255))
    p.poly([(6, 20), (28, 20), (27, 30), (7, 30)], (228, 146, 48, 255))
    p.poly([(8, 21), (11, 21), (12, 42), (9.6, 42)], (248, 196, 104, 255))
    # Ginger slices and a star anise in the tea.
    for x, y in ((18, 33), (12.5, 37)):
        p.ellipse(x, y, x + 8, y + 5.6, (250, 222, 140, 255))
        p.ellipse(x + 2, y + 1.6, x + 6, y + 4, (232, 190, 92, 255))
    for a in range(0, 360, 60):
        r = math.radians(a)
        p.line([(20, 27), (20 + 3.2 * math.cos(r), 27 + 2.8 * math.sin(r))], 1.3, (112, 52, 24, 255))
    # Rim and tea surface in front of the stick's foot.
    p.arc(4, 11, 30, 19, 0, 180, 1.8, (236, 246, 250, 255))
    p.arc(4, 11, 30, 19, 180, 360, 1.2, (160, 192, 210, 255))
    # Half a passion fruit on the rim (the tea is made with it).
    p.ellipse(1, 6, 13, 18, (122, 44, 92, 255))
    p.ellipse(2.2, 7.2, 11.8, 16.8, (250, 232, 206, 255))
    p.ellipse(3, 8, 11, 16, (255, 186, 40, 255))
    for x, y in ((5, 10), (8, 10), (4, 13), (7, 13), (10, 12)):
        p.ellipse(x - 0.8, y - 0.8, x + 0.8, y + 0.8, (62, 34, 22, 255))
    save_pixel(p, "ginger_cinnamon_tea.png")


def spiral(p, cx, cy, rx, ry, dark, light):
    """Cut end of a rolled cake: sponge with a cream swirl."""
    p.ellipse(cx - rx, cy - ry, cx + rx, cy + ry, dark)
    p.ellipse(cx - rx * 0.86, cy - ry * 0.86, cx + rx * 0.86, cy + ry * 0.86, (222, 172, 104, 255))
    pts = []
    for i in range(0, 90):
        t = i / 89
        a = t * math.pi * 4.4
        pts.append((cx + rx * 0.72 * t * math.cos(a), cy + ry * 0.72 * t * math.sin(a)))
    p.line(pts, 1.9, light)


def holly(p, x, y, s=1.0):
    for sx in (-1, 1):
        leaf = [(0, 0), (3, -3.4), (5, -2.4), (7, -4), (9.4, -1.6), (12, -1), (9.6, 1), (7.4, 2.6), (5, 1.4), (3, 2)]
        p.poly([(x + sx * lx * s, y + ly * s) for lx, ly in leaf], (44, 128, 62, 255))
        p.line([(x, y), (x + sx * 9.5 * s, y - 0.8 * s)], 0.8 * s, (120, 188, 108, 255))
    for bx, by in ((-2.2, -1), (2.4, -1), (0.2, -4)):
        p.ellipse(x + (bx - 2.3) * s, y + (by - 2.3) * s, x + (bx + 2.3) * s, y + (by + 2.3) * s, (212, 34, 44, 255))
        p.ellipse(x + (bx - 1.2) * s, y + (by - 1.5) * s, x + (bx - 0.1) * s, y + (by - 0.4) * s, (255, 170, 170, 255))


def yule_log():
    p = Pen(140, 104)
    # Plate.
    p.ellipse(4, 36, 136, 98, (214, 210, 206, 255))
    p.ellipse(4, 33, 136, 94, (250, 248, 245, 255))
    p.ellipse(17, 40, 123, 87, (232, 228, 224, 255))
    p.ellipse(19, 42, 121, 87, (246, 243, 240, 255))
    p.ellipse(20, 60, 118, 88, (206, 196, 190, 255))  # shadow of the log
    bark, mid, lightb = (104, 58, 36, 255), (130, 76, 46, 255), (160, 100, 62, 255)
    # Sawn-off branch on top.
    p.poly([(68, 22), (86, 19), (92, 44), (72, 46)], bark)
    p.poly([(68, 22), (75, 21), (79, 45), (72, 46)], mid)
    p.ellipse(67, 14, 87, 26, bark)
    p.ellipse(69, 15.4, 85, 24.6, (226, 178, 110, 255))
    p.arc(72, 17, 82, 23, 0, 300, 1.4, (128, 78, 46, 255))
    # Log body: a cylinder lying down, cut end on the left.
    p.poly([(32, 37), (112, 32), (112, 70), (32, 81)], bark)
    p.ellipse(98, 32, 124, 70.4, bark)
    p.poly([(32, 37), (112, 32), (119, 36), (122, 46), (32, 59)], mid)
    p.poly([(34, 40), (110, 35), (116, 38), (34, 47)], lightb)
    # Fork marks in the cream, like bark.
    rng = random.Random(4)
    for i in range(6):
        y = 45 + i * 6
        pts = [(48 + k * 11, y - k * 0.75 + rng.uniform(-1.1, 1.1)) for k in range(7)]
        p.line(pts, 1.1, (84, 44, 28, 255) if i % 2 else (176, 116, 74, 255))
    spiral(p, 33, 59, 17, 22.5, bark, (112, 62, 40, 255))
    # Snow (icing sugar) on top, dripping a little.
    snow = [(40, 36.5), (52, 32), (64, 34.5), (94, 31), (106, 29), (118, 34), (121, 42), (115, 44), (110, 40.5), (103, 46),
            (97, 40), (88, 41), (82, 49), (76, 43), (66, 43), (60, 50), (54, 44), (47, 44)]
    p.poly(snow, (255, 255, 255, 255))
    p.line(snow + [snow[0]], 2.2, (255, 255, 255, 255))
    p.line([(54, 45), (60, 51), (66, 44), (76, 44), (82, 50), (88, 42), (97, 41), (103, 47), (110, 41.5)], 1.1, (206, 220, 232, 255))
    p.ellipse(68.5, 13.4, 82, 18.6, (255, 255, 255, 255))
    holly(p, 101, 34, 1.15)
    # Two berries and sugar dots on the plate.
    for x, y in ((62, 86), (68, 88.5)):
        p.ellipse(x - 2.6, y - 2.6, x + 2.6, y + 2.6, (212, 34, 44, 255))
        p.ellipse(x - 1.4, y - 1.7, x - 0.2, y - 0.5, (255, 180, 180, 255))
    save_smooth(p, "yule_log.png")


def egg_batter():
    p = Pen(96, 84)
    # Whisk behind the bowl's front, in the batter.
    p.line([(56, 34), (84, 6)], 5, (150, 96, 58, 255))
    p.line([(56.5, 32), (83, 5.6)], 1.6, (204, 148, 98, 255))
    # Bowl.
    p.poly([(6, 34), (90, 34), (82, 60), (66, 76), (30, 76), (14, 60)], (118, 168, 204, 255))
    p.poly([(6, 34), (22, 34), (30, 62), (40, 76), (30, 76), (14, 60)], (166, 206, 230, 255))
    p.ellipse(30, 70, 66, 80, (96, 144, 182, 255))
    p.ellipse(4, 22, 92, 48, (232, 243, 250, 255))
    p.ellipse(9, 25, 87, 45.5, (246, 206, 104, 255))
    p.ellipse(14, 27, 74, 41, (255, 226, 142, 255))
    p.arc(30, 29, 66, 42, 20, 320, 1.8, (236, 184, 76, 255))
    for x0, x1 in ((42, 60), (46, 57)):
        p.arc(x0, 24, x1, 42, 150, 400, 1.6, (170, 178, 186, 255))
    p.ellipse(20, 31, 25, 34, (255, 244, 196, 255))
    save_smooth(p, "egg_batter.png")


def egg_sponge():
    p = Pen(100, 78)
    # A sponge sheet, half rolled up.
    p.poly([(26, 40), (84, 30), (96, 50), (40, 68)], (198, 138, 66, 255))
    p.poly([(26, 36), (84, 26), (96, 46), (40, 63)], (248, 210, 122, 255))
    for x, y in ((66, 37), (76, 41), (60, 48), (72, 50), (84, 44), (56, 41)):
        p.ellipse(x, y, x + 2.6, y + 1.8, (228, 176, 86, 255))
    p.poly([(18, 18), (64, 10), (72, 40), (26, 62)], (206, 146, 72, 255))
    p.poly([(18, 18), (64, 10), (68, 20), (22, 32)], (234, 182, 98, 255))
    p.ellipse(56, 10, 74, 42, (206, 146, 72, 255))
    p.ellipse(6, 17, 40, 64, (190, 126, 58, 255))
    p.ellipse(8.4, 20, 37.6, 61, (250, 216, 132, 255))
    pts = []
    for i in range(70):
        t = i / 69
        a = t * math.pi * 4
        pts.append((23 + 11.6 * t * math.cos(a), 40.5 + 16.4 * t * math.sin(a)))
    p.line(pts, 1.8, (196, 132, 62, 255))
    save_smooth(p, "egg_sponge.png")


if __name__ == "__main__":
    hot_cocoa()
    ginger_cinnamon_tea()
    yule_log()
    egg_batter()
    egg_sponge()
