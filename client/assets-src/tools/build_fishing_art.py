"""Build the pond's fish and rod art from the packs in client/assets-src/fishing (see SOURCES.md there).

    python3 client/assets-src/tools/build_fishing_art.py [--out DIR]

Writes (default DIR: client/public/assets)
  fish/<id>_swim.png   6 frames side by side, nose to the right
  fish/<id>.png        the first frame, cropped tight
  rod/rod-<1..5>.png and rod/rod-<1..5>-bent.png   tip to the right
and prints the numbers client/src/scenes/pondArt.ts must hold. No randomness: the same sources
always give the same files. The two mermaids are not made here (cut_mermaid.py).
"""
import argparse
import math
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "..", "fishing")
OUT = os.path.join(HERE, "..", "..", "public", "assets")
FRAMES = 6
BLACK = (0, 0, 0, 255)
FLIP = Image.Transpose.FLIP_LEFT_RIGHT


def rgb(text):
    return [tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,) for h in text.split()]


def lum(c):
    return (c[0] * 3 + c[1] * 6 + c[2]) / 10


def load(*path):
    im = Image.open(os.path.join(SRC, *path)).convert("RGBA")
    return im.crop(im.getbbox())


def fish(name):
    """A fish of the pack, turned to face right (the pack faces left)."""
    return load("fish-db32", name + ".png").transpose(FLIP)


def recolor(im, palette):
    """Map the art's brightness onto `palette` (dark to light), keeping the black outline."""
    im = im.copy()
    p = im.load()
    cells = [(x, y) for y in range(im.height) for x in range(im.width) if p[x, y][3] and lum(p[x, y]) > 8]
    levels = [lum(p[c]) for c in cells]
    lo, hi = min(levels), max(levels)
    for c in cells:
        t = (lum(p[c]) - lo) / max(1, hi - lo)
        p[c] = palette[min(len(palette) - 1, int(t * len(palette)))]
    return im


# ---------------------------------------------------------------- swim cycles

def shift_columns(im, columns, height, top):
    """Rebuild `im` column by column: `columns` lists (source x, dy) or None per output column."""
    out = Image.new("RGBA", (len(columns), height))
    s, d = im.load(), out.load()
    for x_out, column in enumerate(columns):
        if column is None:
            continue
        x, dy = column
        for y in range(im.height):
            if s[x, y][3] and 0 <= y + top + dy < height:
                d[x_out, y + top + dy] = s[x, y]
    return out


def swim(im, amp=1.5, waves=2.2, start=0.3, squash=0.3, tail=0.74):
    """A wave running down the body, growing towards the tail, while the tail fin folds and opens."""
    w, h = im.size
    pad = math.ceil(amp) + 1
    out = []
    for f in range(FRAMES):
        phase = 2 * math.pi * f / FRAMES
        fold = 1 - squash * (0.5 - 0.5 * math.cos(phase))
        tail_w = round(w * (1 - tail))
        n = max(2, round(tail_w * fold))
        sources = [min(tail_w - 1, int((i + 0.5) * tail_w / n)) for i in range(n)] + list(range(tail_w, w))
        columns = [None] * (tail_w - n)
        for x in sources:
            t = 1 - x / (w - 1)
            grow = max(0, (t - start) / (1 - start)) ** 1.4
            columns.append((x, round(amp * grow * math.sin(phase - waves * t * math.pi / 2))))
        out.append(shift_columns(im, columns, h + 2 * pad, pad))
    return out


def swim_eel(im, amp=3):
    """The whole body snakes, not just the tail."""
    w, h = im.size
    out = []
    for f in range(FRAMES):
        phase = 2 * math.pi * f / FRAMES
        columns = []
        for x in range(w):
            t = 1 - x / (w - 1)
            columns.append((x, round(amp * (0.25 + 0.75 * t) * math.sin(phase - t * 2 * math.pi * 1.15))))
        out.append(shift_columns(im, columns, h + 2 * amp + 2, amp + 1))
    return out


def swim_puffer(im):
    """Swims with its tail only, and breathes: the ball grows and shrinks."""
    out = []
    for f, b in enumerate(swim(im, amp=1, squash=0.45, tail=0.8)):
        zoom = 1 + 0.1 * (0.5 - 0.5 * math.cos(2 * math.pi * f / FRAMES))
        h = b.height + 2
        frame = Image.new("RGBA", (b.width, h))
        s, d = b.load(), frame.load()
        for y in range(h):
            y0 = round((b.height - 1) / 2 + (y - (h - 1) / 2) / zoom)
            if 0 <= y0 < b.height:
                for x in range(b.width):
                    d[x, y] = s[x, y0]
        out.append(frame)
    return out


def swim_ray(im):
    """Seen from above: the wings flap (the body narrows) and the thin tail sways."""
    w, h = im.size
    pad = 2
    c = (h - 1) / 2
    out = []
    for f in range(FRAMES):
        phase = 2 * math.pi * f / FRAMES
        frame = Image.new("RGBA", (w, h + 2 * pad))
        s, d = im.load(), frame.load()
        for x in range(w):
            t = 1 - x / (w - 1)
            zoom = 1 if t > 0.55 else 1 - 0.2 * (0.5 - 0.5 * math.cos(phase - 0.9 * t))
            sway = round(2.4 * max(0, t - 0.45) * math.sin(phase - 3 * t)) if t > 0.5 else 0
            for y_out in range(h):
                y = round(c + (y_out - c) / zoom)
                if 0 <= y < h and s[x, y][3]:
                    d[x, y_out + pad + sway] = s[x, y]
        out.append(frame)
    return out


def swim_sunfish(im):
    """A sunfish has no real tail: it rows with the long top and bottom fins."""
    w, h = im.size
    pad = 3
    c = h * 0.47
    out = []
    for f in range(FRAMES):
        phase = 2 * math.pi * f / FRAMES
        frame = Image.new("RGBA", (w + 2 * pad, h))
        s, d = im.load(), frame.load()
        for y in range(h):
            reach = max(0, abs(y - c) / (h / 2) - 0.42)
            dx = round(8 * reach ** 1.25 * math.sin(phase - (0 if y < c else 0.5)))
            for x in range(w):
                if s[x, y][3]:
                    d[x + pad + dx, y] = s[x, y]
        out.append(frame)
    return out


# ---------------------------------------------------------------- reshaped fish

def outline(im):
    """Blacken every px that touches the outside."""
    w, h = im.size
    out = im.copy()
    s, d = im.load(), out.load()
    for y in range(h):
        for x in range(w):
            near = ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
            if s[x, y][3] and any(not (0 <= i < w and 0 <= j < h) or not s[i, j][3] for i, j in near):
                d[x, y] = BLACK
    return out


def halve(im):
    """Half size with a fresh 1 px outline, so big art gets the same 2x grain as the other fish."""
    w, h = (im.width + 1) // 2, (im.height + 1) // 2
    body = Image.new("RGBA", (w, h))
    s, d = im.load(), body.load()
    for y in range(h):
        for x in range(w):
            block = [s[i, j] for j in (2 * y, 2 * y + 1) for i in (2 * x, 2 * x + 1) if i < im.width and j < im.height]
            solid = [c for c in block if c[3]]
            if len(solid) < 2:
                continue
            fill = [c for c in solid if lum(c) > 8] or [BLACK]
            # The most common colour; ties go to the lighter one so spots survive.
            d[x, y] = max(fill, key=lambda c: (fill.count(c), lum(c), c))
    return outline(body)


def eagle_ray():
    """Halved; its fine white dots are lost on the way, so an even, sparser pattern is put back."""
    im = halve(load("fish-db32", "Aetobatus_ocellatus.png").transpose(Image.Transpose.ROTATE_270))
    p = im.load()
    back, dot = rgb("323c39 9badb7")
    for y in range(im.height):
        for x in range(im.width):
            if p[x, y] == back and x < im.width - 9 and (x + 3 * y) % 8 == 0:
                p[x, y] = dot
    return im


def ocean_sunfish():
    """Halved, with the eye and the mouth redrawn (both were a single px)."""
    im = halve(fish("Mola_mola"))
    p = im.load()
    white = rgb("ffffff")[0]
    p[24, 17] = p[24, 18] = p[27, 20] = p[26, 20] = BLACK
    p[23, 17] = white
    return im


def catfish():
    """The pack's barbels are dark on black and vanish at game size: light ones instead."""
    base = fish("Ameiurus_nebulosus")
    im = Image.new("RGBA", (base.width + 4, base.height + 1))
    im.paste(base, (0, 0))
    p = im.load()
    light, mid = rgb("eec39a d9a066")
    for x, y in ((26, 9), (26, 10), (25, 11), (26, 11), (24, 12), (25, 12)):
        p[x, y] = light if y < 12 else mid
    for x, y in ((30, 9), (31, 10), (32, 11), (32, 12), (30, 7), (31, 6), (32, 6), (33, 5)):
        p[x, y] = light
    return im


def puffer():
    """Keeps the tail of Arothron hispidus and blows the body up into a spiny ball."""
    im = recolor(fish("Arothron_hispidus"), rgb("8a5a18 c98a1e f0bd2c ffd95a fff3c0"))
    w, h = im.size
    size = (30, 28)
    cx, cy, r = 18.5, 13.5, 9.6
    out = Image.new("RGBA", size)
    s, d = im.load(), out.load()
    top_y = round(cy - h / 2)
    for x in range(8):
        for y in range(h):
            if s[x, y][3]:
                d[x + 2, y + top_y] = s[x, y]
    back, belly = rgb("a86c14 d99a1e f3bf2e ffd95a"), rgb("d8cfc0 f1ece0 ffffff")
    for y in range(size[1]):
        for x in range(size[0]):
            e = math.hypot(x - cx, (y - cy) * 1.04)
            if e > r + 1:
                continue
            if e > r:
                d[x, y] = BLACK
                continue
            # Shading sampled from the real fish's flank.
            shade = lum(s[min(w - 3, max(9, 9 + (x - 9) * (w - 12) // 19)), min(h - 4, max(3, 3 + (y - 4) * (h - 7) // 19))]) / 190
            if y < cy + 1.5:
                d[x, y] = back[max(0, min(3, int(shade * 4.2) + (y < 8) - (y > cy)))]
            else:
                d[x, y] = belly[0 if e > r - 1.8 or (shade < 0.45 and y < cy + 4) else 2 if e < r - 4 else 1]
    for a in range(0, 360, 24):
        if 130 < a < 230:
            continue
        x = round(cx + (r + 2) * math.cos(math.radians(a)))
        y = round(cy + (r + 2) * math.sin(math.radians(a)) / 1.04)
        if 0 <= x < size[0] and 0 <= y < size[1]:
            d[x, y] = BLACK
    white, lip, fin, fin_edge = rgb("ffffff 8a3b2a c98a1e 6b4218")
    for x, y, c in ((22, 10, white), (23, 10, white), (24, 10, BLACK), (22, 11, white), (23, 11, white), (24, 11, BLACK),
                    (26, 14, lip), (27, 14, lip), (28, 14, BLACK), (28, 13, BLACK)):
        d[x, y] = c
    for x, y in ((16, 14), (15, 13), (14, 13), (14, 14), (15, 14), (15, 15), (14, 15), (13, 14)):
        d[x, y] = fin if x > 13 else fin_edge
    return out


def arowana():
    """The recoloured tarpon plus the arowana's chin barbel."""
    base = recolor(fish("Megalops_atlanticus"), rgb("8c1f1a c43a1e e8752a f7b03a ffe58a"))
    im = Image.new("RGBA", (base.width + 3, base.height))
    im.paste(base, (0, 0))
    p = im.load()
    chin = max(y for y in range(base.height) if p[base.width - 1, y][3])
    for dx, dy in ((0, 0), (1, 1), (2, 1)):
        if chin + dy < im.height:
            p[base.width + dx, chin + dy] = (140, 31, 26, 255)
    return im


def eel():
    """The pack's moray is coiled: sample its shading along a straight, tapered body."""
    im = fish("Gymnothorax_funebris")
    s = im.load()
    spans = []
    for x in range(im.width):
        ys = [y for y in range(im.height) if s[x, y][3]]
        if ys:
            spans.append((x, ys[0], ys[-1]))
    length, height = 46, 9
    pal = rgb("4a3018 6e4a22 95692e b98a42 dcb878")
    body = {}
    for x in range(length):
        t = x / (length - 1)
        half = 0.8 + 3 * min(1, t * 3.2) ** 0.8 if t < 0.9 else 3.8 - (t - 0.9) * 18
        sx, a, b = spans[int(t * (len(spans) - 1))]
        for y in range(height):
            v = (y - (height - 1) / 2) / half
            if abs(v) <= 1:
                tone = lum(s[sx, min(b, max(a, round((a + b) / 2 + v * (b - a) * 0.42)))]) / 150
                level = 3.6 - (v < -0.3) - 1.8 * (v < 0) + (v > 0.35)
                body[x + 1, y + 1] = pal[max(0, min(4, int(tone * 1.2 + level - 1.5)))]
    out = Image.new("RGBA", (length + 2, height + 2))
    d = out.load()
    for x in range(length + 2):
        for y in range(height + 2):
            if (x, y) in body:
                d[x, y] = body[x, y]
            elif any(n in body for n in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))):
                d[x, y] = BLACK
    d[length - 4, height // 2] = BLACK
    d[length - 4, height // 2 - 1] = (255, 240, 200, 255)
    return out


def build_fish():
    """id -> (frames, display scale), in the order of FISH in shared/src/fishing.ts."""
    return {
        "ca_ro": (swim(fish("Perca_flavescens")), 2),
        "ca_chep": (swim(recolor(fish("Cyprinus_carpio"), rgb("5a3320 8f563b b8783a d99a45 eec39a"))), 2),
        "ca_thu": (swim(recolor(fish("Mugil_cephalus"), rgb("1f4a78 2f6fa8 4fa3d8 9fd3ee e8f6ff"))), 2),
        "ca_tre": (swim(catfish()), 2),
        "ca_bon": (swim(recolor(fish("Platichthys_flesus"), rgb("6b4a2c 8f6a3c b48a50 d0a868 e8cb90")),
                        amp=1.4, start=0.0, squash=0.35), 2),
        "ca_he": (swim(fish("Lutjanus_griseus")), 2),
        "luon": (swim_eel(eel()), 2),
        "ca_tram": (swim(fish("Lutjanus_bohar")), 2),
        "ca_loc": (swim(recolor(fish("Esox_niger"), rgb("6b4218 9a6418 cf8f1c f0bd2c ffe56a")), amp=2, waves=2.6), 2),
        "ca_nuc": (swim_puffer(puffer()), 2),
        "ca_koi": (swim(fish("Cyprinus_rubrofuscus")), 2),
        "ca_duoi": ([outline(f) for f in swim_ray(eagle_ray())], 2),
        "ca_mat_trang": ([outline(f) for f in swim_sunfish(ocean_sunfish())], 2),
        "ca_rong": (swim(arowana(), amp=2, waves=2.4), 2),
        "ca_map": (swim(fish("Carcharhinus_melanopterus"), amp=2, waves=1.8, start=0.35, squash=0.2), 2),
    }


# ---------------------------------------------------------------- rods

# blank / grip / reel: light, mid, dark. guides: colour of the line rings. length: steps of 2 px.
RODS = {
    1: dict(blank="d8c25a a99a3c 6f6a26", grip="b98a4a 8a5f30 5f3e20", length=19, node="5c5a1c"),
    2: dict(blank="d8a06a bd7e54 8e563e", grip="7a4a2c 5e3520 41241a", reel="d8a06a a8693f 6e4028", length=20),
    3: dict(blank="6f8296 3c4656 232a38", grip="2f7fd0 1f5a9c 173c68", reel="9fd0ff 4a90d8 24548c", guides="5fb0f0", length=22),
    4: dict(blank="f4f8ff b4c2d6 7584a0", grip="8e5ac8 63379a 40226a", reel="e4ccff a470dc 6a3aa0", guides="c79af0", length=23,
            ring="f4f8ff"),
    5: dict(blank="fff2a0 f5be2a b87a12", grip="c8323c 94202e 5e1420", reel="fff2a0 f5be2a b87a12", guides="ffffff", length=25,
            ring="fff2a0", gem="e8344a"),
}
ROD_OUTLINE = (20, 14, 18, 255)
BEND = 9


def build_rod(level, bend):
    """Drawn after soreCactus's fishing pole (grip, reel hung under the blank, wood shading). Returns the
    image with the tip on the right, the grip point (in the hands) and the tip (where the line starts)."""
    c = RODS[level]
    n = c["length"]
    blank, grip = rgb(c["blank"]), rgb(c["grip"])
    butt, base = 2 * n + 11, n + 17
    px = {}

    def top(i):
        return base - i + round(bend * (i / n) ** 2.4)

    for i in range(n):
        pal = grip if i < 6 else blank
        for x in (butt - 2 * i, butt - 2 * i - 1):
            y = top(i)
            px[x, y], px[x, y + 1] = pal[0], pal[1]
            if i / n < 0.62:
                px[x, y + 2] = pal[2]
            if i < 6:
                px[x, y + 2], px[x, y + 3] = pal[1], pal[2]
        for name, hit in (("node", i > 5 and i % 4 == 1), ("ring", i in (6, 7, 12))):
            if name in c and hit:
                for q in range(3):
                    if name == "ring" or (butt - 2 * i, top(i) + q) in px:
                        px[butt - 2 * i, top(i) + q] = rgb(c[name])[0]
    if "reel" in c:
        reel = rgb(c["reel"])
        r = 4 if level < 4 else 5
        cx, cy = butt - 15, top(6) + 1 + r
        for x in range(-r, r + 1):
            for y in range(-r, r + 1):
                e = math.hypot(x, y)
                if e <= r + 0.35:
                    px[cx + x, cy + y] = reel[2] if e > r - 0.8 else reel[0] if x + y < -1 else reel[1]
        px[cx, cy] = rgb(c["gem"])[0] if "gem" in c else ROD_OUTLINE
        px[cx + r, cy + 2] = px[cx + r + 1, cy + 2] = reel[2]
        px[cx + r + 2, cy + 3] = reel[0]
    if "guides" in c:
        for i in (int(n * 0.5), int(n * 0.7), int(n * 0.87)):
            x, y = butt - 2 * i, top(i) + (3 if i / n < 0.62 else 2)
            px[x, y] = px[x - 1, y] = rgb(c["guides"])[0]
    im = Image.new("RGBA", (2 * n + 16, n + 26))
    p = im.load()
    for x, y in px:
        for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            p[q] = ROD_OUTLINE
    for q, color in px.items():
        p[q] = color
    left, up, right, down = im.getbbox()
    im = im.crop((left, up, right, down)).transpose(FLIP)
    hand, tip = (butt - 7, top(3) + 1), (butt - 2 * n + 1, top(n - 1) + 1)
    return im, *((right - 1 - x, y - up) for x, y in (hand, tip))


# ---------------------------------------------------------------- output

def save(im, *path):
    file = os.path.join(*path)
    os.makedirs(os.path.dirname(file), exist_ok=True)
    im.save(file, optimize=True)
    return os.path.getsize(file)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=OUT)
    args = parser.parse_args()
    total = 0
    for id_, (frames, scale) in build_fish().items():
        w, h = frames[0].size
        strip = Image.new("RGBA", (w * FRAMES, h))
        for i, frame in enumerate(frames):
            strip.paste(frame, (i * w, 0))
        total += save(strip, args.out, "fish", id_ + "_swim.png")
        total += save(frames[0].crop(frames[0].getbbox()), args.out, "fish", id_ + ".png")
        print(f"  {id_}: {{ frameWidth: {w}, frameHeight: {h}, scale: {scale} }},")
    for level in RODS:
        print(f"  {level}: {{")
        for pose, suffix, bend in (("straight", "", 0), ("bent", "-bent", BEND)):
            im, hand, tip = build_rod(level, bend)
            total += save(im, args.out, "rod", f"rod-{level}{suffix}.png")
            print(f"    {pose}: {{ width: {im.width}, height: {im.height}, grip: {{ x: {hand[0]}, y: {hand[1]} }},"
                  f" tip: {{ x: {tip[0]}, y: {tip[1]} }} }},")
        print("  },")
    print(f"// {total / 1024:.1f} KB")


if __name__ == "__main__":
    main()
