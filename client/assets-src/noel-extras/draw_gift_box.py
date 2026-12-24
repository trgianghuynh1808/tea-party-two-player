"""Draw the yard's gift boxes (client/public/assets/items/noel/gift_box_<i>.png). Original art, no source images.

    python draw_gift_box.py   # needs Pillow; same chunky pixels (2x) as the yard props
"""
from PIL import Image, ImageChops

from draw_noel_food import Pen, save, trim


def gift_box(name, box, shade, light, ribbon, ribbon_shade, dots):
    p = Pen(36, 36)
    # Body: front face with a darker right side.
    p.poly([(5, 17), (31, 17), (30, 33), (6, 33)], box)
    p.poly([(25, 17), (31, 17), (30, 33), (25, 33)], shade)
    for x, y in dots:
        p.ellipse(x, y, x + 2.2, y + 2.2, light)
    p.poly([(15, 17), (21, 17), (21, 33), (15, 33)], ribbon)
    p.poly([(19.4, 17), (21, 17), (21, 33), (19.4, 33)], ribbon_shade)
    # Lid, a little wider than the box.
    p.rrect(3, 12, 33, 19, 1.5, box)
    p.rrect(3, 12, 33, 14.4, 1.2, light)
    p.poly([(4, 17.6), (32, 17.6), (32, 19), (4, 19)], shade)
    p.poly([(14.4, 12), (21.6, 12), (21.6, 19), (14.4, 19)], ribbon)
    p.poly([(20, 12), (21.6, 12), (21.6, 19), (20, 19)], ribbon_shade)
    # Bow.
    for side in (-1, 1):
        p.poly([(18, 11), (18 + side * 5, 3), (18 + side * 11, 3.4), (18 + side * 11.5, 9.4), (18 + side * 6, 12)], ribbon)
        p.poly([(18 + side * 3.4, 9.6), (18 + side * 6.4, 5.6), (18 + side * 9, 6), (18 + side * 9, 8.8)], ribbon_shade)
    p.ellipse(14.8, 7, 21.2, 12.8, ribbon)
    p.ellipse(16, 8, 18.4, 10, (255, 255, 255, 255))

    small = p.im.resize((p.w, p.h), Image.Resampling.BOX)
    alpha = small.getchannel("A").point(lambda v: 255 if v > 110 else 0)
    small.putalpha(alpha)
    grown = alpha
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        grown = ImageChops.lighter(grown, ImageChops.offset(alpha, dx, dy))
    out = Image.new("RGBA", small.size, (52, 24, 28, 0))
    out.putalpha(grown)
    out.alpha_composite(small)
    out = trim(out)
    save(out.resize((out.width * 2, out.height * 2), Image.Resampling.NEAREST), name)


DOTS = [(8, 21), (11, 27), (23, 22), (26.4, 28), (8, 30)]
if __name__ == "__main__":
    gift_box("gift_box_0.png", (214, 40, 57, 255), (160, 22, 42, 255), (244, 112, 116, 255), (255, 209, 92, 255), (226, 160, 44, 255), DOTS)
    gift_box("gift_box_1.png", (38, 142, 84, 255), (22, 102, 62, 255), (112, 200, 140, 255), (250, 244, 236, 255), (214, 60, 70, 255), DOTS)
