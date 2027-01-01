"""Builds the pictures of the mini game (gate in the street, course of "Leo núi buộc dây") from the packs in this folder.

    python3 client/assets-src/minigame/build_minigame.py        # needs Pillow, NumPy, SciPy

Writes to client/public/assets/minigame/:
- gate.png    the gate, cut out of its white background and as big as MINIGAME_GATE allows. To change the gate, replace
              gate.webp (a front view on white), check the GATE_ numbers below and run this again.
- mat.png     the round jute rug of the furniture catalog, small, as the gate's doormat
- course.png  what is the same in every level (flags, cup, springs, saws, buttons...), one art pixel each
- theme-<name>.png  one per level: its background, ground and plants (drawn 2 or 3 times as big)
- levels.png  a small view of each level for the list
- extras.png  rope, fireflies and touch buttons (smooth pictures)
and where everything is to client/src/scenes/miniGameAtlas.json. Sources and licences: SOURCES.md.
"""
import colorsys
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERE = Path(__file__).resolve().parent
CLIENT = HERE.parent.parent
OUT = CLIENT / "public/assets/minigame"
ATLAS = CLIENT / "src/scenes/miniGameAtlas.json"

# The gate in gate.webp: soles of the posts, the opening between them (left, right), a point in its glow.
GATE_FOOT, GATE_OPENING, GATE_GLOW = 967, (282, 584), (433, 700)
GATE_SIZE = (260, 280)  # MINIGAME_GATE in shared/src/world.ts
MAT_WIDTH = 72  # a little wider than MINIGAME_ENTER_ZONE
GATE_FADE = (800, 955)  # the glow in the opening fades out towards the ground


def image(name):
    return Image.open(HERE / name).convert("RGBA")


def tiles(img, col, row, w=1, h=1):
    return img.crop((col * 16, row * 16, (col + w) * 16, (row + h) * 16))


def trim(img):
    return img.crop(img.getbbox())


def fit(img, width, height):
    """Resized with the colours weighted by their opacity: no fringe of the colour behind transparent pixels."""
    a = np.asarray(img).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    channels = [np.asarray(Image.fromarray(a[..., i]).resize((width, height), Image.LANCZOS)) for i in range(4)]
    out = np.clip(np.stack(channels, -1), 0, 1)
    out[..., :3] = np.clip(out[..., :3] / np.maximum(out[..., 3:], 1e-4), 0, 1)
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8))


def cut_gate():
    rgb = np.asarray(Image.open(HERE / "gate.webp").convert("RGB")).astype(np.float32)
    low = rgb.min(-1)
    height, width = low.shape
    yy = np.arange(height)[:, None] * np.ones((1, width))
    xx = np.arange(width)[None, :] * np.ones((height, 1))

    # White connected to the border, but not what is white in the opening.
    opening = (yy > 700) & (yy <= GATE_FOOT) & (xx >= GATE_OPENING[0]) & (xx <= GATE_OPENING[1])
    labels, _ = ndi.label((low >= 243) & ~opening)
    border = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    outside = np.isin(labels, list(border))
    parts, count = ndi.label(~outside)
    largest = 1 + int(np.argmax(ndi.sum(~outside, parts, range(1, count + 1))))
    outside |= parts != largest
    # The shadow on the ground under the drawing is not part of it.
    outside |= yy > GATE_FOOT + 1

    # The glow in the opening, as far as it is light.
    glow, _ = ndi.label((low >= 165) & (xx > GATE_OPENING[0]) & (xx < GATE_OPENING[1]) & (yy > 545) & ~outside)
    glow = glow == glow[GATE_GLOW[1], GATE_GLOW[0]]
    top, bottom = GATE_FADE
    fade = np.clip((bottom - yy) / (bottom - top), 0, 1)
    fade = fade * fade * (3 - 2 * fade)

    # Pixels along the cut are a mix of the outline and white: take the white out.
    alpha = np.where(outside, 0.0, 1.0)
    mixed = ndi.binary_dilation(outside, iterations=3) & ~outside
    darkest = ndi.minimum_filter(np.where(outside, 255.0, low), size=7)
    share = np.clip((255 - low) / np.maximum(255 - darkest, 30), 0, 1)
    alpha = np.where(mixed, share, alpha)
    # The same along the glow, which lets the street through where it fades.
    rim = ndi.binary_dilation(glow, iterations=2) & ~glow & ~outside & ~mixed
    alpha = np.where(glow, np.minimum(alpha, fade), alpha)
    alpha = np.where(rim, share + (1 - share) * fade, alpha)
    unmix = (mixed | rim)[..., None]
    solid = np.maximum(share, 0.05)[..., None]
    colour = np.where(unmix, np.clip((rgb - 255 * (1 - solid)) / solid, 0, 255), rgb)

    cut = Image.fromarray(np.dstack([colour, alpha * 255]).round().astype(np.uint8))
    ys, xs = np.nonzero(alpha > 0.03)
    cut = cut.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    scale = min(GATE_SIZE[0] / cut.width, GATE_SIZE[1] / cut.height)
    return fit(cut, round(cut.width * scale), round(cut.height * scale))


def scenery(layers, first, last, width):
    """Rows of a 288 px wide background picture (its layers from back to front), repeated to `width`."""
    strip = Image.new("RGBA", (width, last - first))
    for x in range(0, width, 288):
        for layer in layers:
            strip.alpha_composite(layer.crop((0, first, min(288, width - x), last)), (x, 0))
    return strip


def recolour(img, change):
    """Every colour of the picture through `change(h, s, v) -> (h, s, v)`; hues in degrees."""
    a = np.asarray(img).copy()
    flat = a.reshape(-1, 4)
    for colour in np.unique(flat[flat[:, 3] > 0], axis=0):
        h, s, v = colorsys.rgb_to_hsv(*(colour[:3] / 255))
        h, s, v = change(h * 360, s, v)
        rgb = colorsys.hsv_to_rgb((h % 360) / 360, min(1, max(0, s)), min(1, max(0, v)))
        flat[(flat == colour).all(1), :3] = [round(c * 255) for c in rgb]
    return Image.fromarray(a)


def shade(img, colour):
    """Multiplied by a colour."""
    a = np.asarray(img).astype(np.float32)
    a[..., :3] *= np.array(colour, np.float32) / 255
    return Image.fromarray(a.round().astype(np.uint8))


def light(name, size, colour):
    """A white-on-black picture as a light of one colour."""
    mask = image(name).convert("L").resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", mask.size, colour)
    out.putalpha(mask)
    return out


def pack(pictures, width, gap=2):
    """Rows, tallest first. The edge pixels are repeated once around every picture, so nothing next to it shows."""
    x = y = row = 0
    places = {}
    for name, img in sorted(pictures.items(), key=lambda p: (-p[1].height, p[0])):
        if x + img.width + 2 * gap > width:
            x, y, row = 0, y + row, 0
        places[name] = (x + gap, y + gap)
        x += img.width + 2 * gap
        row = max(row, img.height + 2 * gap)
    sheet = Image.new("RGBA", (width, y + row))
    for name, img in pictures.items():
        px, py = places[name]
        padded = np.pad(np.asarray(img), ((1, 1), (1, 1), (0, 0)), mode="edge")
        sheet.paste(Image.fromarray(padded), (px - 1, py - 1))
    return sheet, {name: [*places[name], img.width, img.height] for name, img in pictures.items()}


def frames(img, width, height=None):
    return [img.crop((x, 0, x + width, height or img.height)) for x in range(0, img.width, width)]


def platform(rod, width):
    """A platform of the trap pack (32 px, its wheel in the middle) as wide as asked for, with a wheel near each end."""
    out = Image.new("RGBA", (width, rod.height))
    for x in range(0, width, 8):
        out.paste(rod.crop((2, 0, 2 + min(8, width - x), rod.height)), (x, 0))
    for x in (6, width - 16):
        out.paste(rod.crop((11, 0, 21, rod.height)), (x, 0))
    out.paste(rod.crop((0, 0, 2, rod.height)), (0, 0))
    out.paste(rod.crop((30, 0, 32, rod.height)), (width - 2, 0))
    return out


def kenney(i):
    """A tile of the Pixel Platformer pack (20 in a row)."""
    return image("kenney-pixel-platformer/tilemap_packed.png").crop((i % 20 * 18, i // 20 * 18, i % 20 * 18 + 18, i // 20 * 18 + 18))


def course():
    flag = image("pixel-adventure-1/checkpoint-flag.png")
    blocks = image("seasonal-tilesets/blocks.png")
    deck = image("seasonal-tilesets/tropics-entities.png").crop((178, 32, 254, 39))
    bridge = Image.new("RGBA", (120, 7))  # as wide as the bridges of the levels
    bridge.paste(deck.crop((0, 0, 60, 7)), (0, 0))
    bridge.paste(deck.crop((16, 0, 76, 7)), (60, 0))
    out = {
        "spike": image("pixel-adventure-1/spikes.png").crop((0, 9, 8, 16)),
        "box": trim(image("pixel-adventure-1/box.png")),
        "post": image("pixel-adventure-1/checkpoint.png").crop((16, 18, 64, 64)),
        "cup": trim(image("pixel-adventure-1/end.png")),
        "start": trim(image("pixel-adventure-1/start.png").crop((0, 0, 24, 64))),
        "chain": trim(image("pixel-adventure-1/chain.png")),
        "dust": trim(image("pixel-adventure-1/dust.png")),
        "door": blocks.crop((64, 48, 80, 80)),
        "bridge": bridge,
        "button": kenney(148).crop((0, 8, 18, 18)),
        "button-down": kenney(149).crop((0, 8, 18, 18)),
        "spring": image("pixel-adventure-1/trampoline-idle.png"),
    }
    for i, piece in enumerate(frames(image("pixel-adventure-1/confetti.png"), 16)):
        out[f"confetti{i}"] = piece.crop((4, 4, 9, 8))
    for i, piece in enumerate(frames(image("pixel-adventure-1/trampoline-jump.png"), 28)):
        out[f"spring{i}"] = piece
    for i, piece in enumerate(frames(image("pixel-adventure-1/saw.png"), 38)):
        out[f"saw{i}"] = piece
    for i, piece in enumerate(frames(image("pixel-adventure-1/end-pressed.png"), 64)):
        out[f"cup{i}"] = piece.crop((8, 8, 56, 64))
    # As wide as the platforms of the levels (shared/src/minigameLevels.ts), in art pixels.
    for kind, widths in (("brown", (50, 55, 60)), ("grey", (70,))):
        for i, rod in enumerate(frames(image(f"pixel-adventure-1/platform-{kind}.png"), 32)):
            for width in widths:
                out[f"platform{width}-{i}"] = platform(rod, width)
    for i in range(10):
        out[f"flag{i}"] = flag.crop((i * 64 + 16, 18, i * 64 + 64, 64))
    return out


def seasonal(name):
    return image(f"seasonal-tilesets/{name}.png")


def earth(name):
    """The ground tiles of the season pack: 3x3 with the inner corners in the last row, and a thin ledge next to them."""
    terrain = seasonal(name)
    out = {"terrain": terrain.crop((48, 16, 96, 64))}
    for i, x in enumerate((144, 160, 208)):
        out[f"ledge{i}"] = terrain.crop((x, 48, x + 16, 64))
    return out


def block_earth(row):
    """Ground of Pixel Adventure in the same arrangement; its grass hangs down a whole tile."""
    tiles_ = image("pixel-adventure-1/terrain.png").crop((96, row, 144, row + 48))
    out = tiles_.copy()
    for x in (0, 16, 32):
        out.paste(tiles_.crop((16, 0, 32, 16)), (x, 32))
    return {"terrain": out}


SCENERY_WIDTH = 864
# The background from back to front; "top" hangs into the view from above.
STRIPS = ("far", "middle", "near", "top")


def themes():
    """Of every theme: its pictures. `far`, `middle`, `near`: rows of the 288x208 background, each strip ends where the one
    in front covers everything ."""
    grass, plants = seasonal("entities"), seasonal("extra-plants")
    flowers = {f"flower{i}": trim(tiles(seasonal("flowers"), i, 0)) for i in range(4)}
    sign = {"sign": trim(tiles(grass, 3, 5))}
    sky = [seasonal(n) for n in ("sky", "clouds-far", "clouds")]

    def strips(**rows):
        out = {name: scenery(layers, first, last, SCENERY_WIDTH) for name, (layers, first, last) in rows.items()}
        for name, (_, first, _) in rows.items():
            out[name].info["row"] = first
        return out

    # Spring: the meadow in blossom. Green turns pink, blue turns into the sky of a warm morning.
    def petals(h, s, v):
        return (335 + (h - 120) * 0.15, s * 0.5, 0.35 + v * 0.65) if 65 < h < 185 and s > 0.1 else (h, s, v)

    def morning(h, s, v):
        return (h + 125, s * 0.42, max(v, 0.97)) if 150 < h < 260 and s > 0.05 else (h, s, v)

    # Canyon: the winter mountain in the evening sun.
    def evening(h, s, v):
        return 30 - s * 90, 0.34 + s * 1.9, 1 - s * 0.9

    def ridge(h, s, v):
        return 14, 0.5 + s * 0.6, 0.86 - s * 0.5

    def dusk(h, s, v):
        return 8 + (h - 340 if h > 180 else h) * 0.5, s * 0.8, v * 0.72

    autumn, tropics, winter = seasonal("autumn-entities"), seasonal("tropics-entities"), seasonal("winter-entities")
    trees = seasonal("autumn-trees")
    return {
        "meadow": {
            **strips(far=(sky, 8, 142), middle=([seasonal("hills")], 139, 153), near=([seasonal("foreground")], 152, 208)),
            **earth("terrain"), **flowers, **sign,
            "tree": trim(tiles(grass, 1, 1, 3, 3)),
            "fir": trim(tiles(grass, 5, 1, 3, 3)),
            "blossom": trim(tiles(grass, 9, 1, 3, 3)),
            "bush": trim(tiles(grass, 1, 5)),
            "fence": trim(tiles(grass, 5, 5, 3, 1)),
        },
        "blossom": {
            **strips(
                far=([recolour(i, morning) for i in sky], 8, 142),
                middle=([recolour(seasonal("hills"), petals)], 139, 153),
                near=([recolour(seasonal("foreground"), petals)], 152, 208),
            ),
            **block_earth(128), **flowers, **sign,
            "tree": recolour(trim(tiles(grass, 1, 1, 3, 3)), petals),
            "blossom": recolour(trim(tiles(grass, 9, 1, 3, 3)), petals),
            "bush": recolour(trim(tiles(grass, 1, 5)), petals),
            "fence": trim(autumn.crop((140, 0, 200, 32))),
            "bed": trim(plants.crop((80, 32, 160, 80))),
        },
        "autumn": {
            **strips(
                far=([seasonal("autumn-distant"), seasonal("autumn-row-2").crop((0, 0, 288, 160)).crop((0, 0, 288, 208))], 8, 150),
                middle=([seasonal("autumn-row-1")], 139, 182),
                near=([seasonal("autumn-leaf-piles")], 181, 208),
                top=([seasonal("autumn-leaf-top")], 8, 22),
            ),
            **earth("autumn-terrain"), **sign,
            "trunk0": trim(trees.crop((16, 8, 64, 182))),
            "trunk1": trim(trees.crop((64, 50, 112, 182))),
            "tree": trim(tiles(autumn, 1, 1, 3, 3)),
            "fir": trim(tiles(autumn, 5, 1, 3, 3)),
            "bush": trim(tiles(autumn, 1, 5)),
            "pile": trim(tiles(autumn, 3, 5)),
            "fence": trim(autumn.crop((140, 0, 200, 32))),
            "mushroom": trim(kenney(128)),
        },
        "beach": {
            **strips(far=([seasonal(f"tropics-{n}") for n in ("sky", "clouds-far", "clouds")], 8, 168), near=([seasonal("tropics-water")], 158, 208)),
            **earth("tropics-terrain"), **flowers, **sign,
            "water0": seasonal("water").crop((0, 0, 16, 22)),
            "water1": seasonal("water").crop((16, 0, 32, 22)),
            "palm": trim(tropics.crop((16, 16, 64, 64))),
            "fence": trim(tropics.crop((80, 40, 128, 64))),
            "rock": trim(tropics.crop((136, 40, 168, 64))),
            "bush": trim(tiles(grass, 1, 5)),
        },
        "canyon": {
            **strips(
                far=([recolour(seasonal("winter-big-mountain"), evening)], 8, 139),
                middle=([recolour(seasonal("winter-mountains"), ridge)], 136, 150),
                near=([recolour(seasonal("autumn-row-1"), dusk), recolour(seasonal("autumn-leaf-piles"), dusk)], 139, 208),
            ),
            **block_earth(64), **sign,
            "cactus": trim(kenney(127)),
            "rock": trim(tropics.crop((136, 40, 168, 64))),
            "fence": trim(seasonal("wire-fence").crop((0, 0, 64, 48))),
            "bush": trim(tiles(autumn, 1, 5)),
        },
        "snow": {
            **strips(
                far=([shade(seasonal("winter-big-mountain"), (176, 212, 250))], 8, 139),
                middle=([shade(seasonal("winter-mountains"), (214, 224, 255))], 136, 147),
                near=([seasonal("winter-foreground")], 146, 208),
            ),
            **earth("winter-terrain"), **sign,
            "tree": trim(tiles(winter, 1, 1, 3, 3)),
            "fir": trim(tiles(winter, 5, 1, 3, 3)),
            "bush": trim(tiles(winter, 1, 5)),
            "drift": trim(tiles(winter, 3, 5, 2, 1)),
            "fence": trim(winter.crop((140, 0, 200, 24))),
            "snowman": trim(kenney(145)),
        },
    }


def small_views(sets, things):
    """What a level looks like, for the list: 104x56 art pixels, all side by side. `things`: picture, left, bottom."""
    shown = {
        "meadow": [("tree", 6, 44), ("fence", 52, 44)],
        "blossom": [("blossom", 62, 44), ("bed", 4, 44), (things["spring2"], 32, 52)],
        "autumn": [("tree", 2, 44), (things["button"], 48, 44), (things["door"], 80, 44), (things["door"], 80, 12)],
        "beach": [("palm", 4, 44), (things["platform55-0"], 46, 34)],
        "canyon": [("cactus", 8, 44), (things["saw0"], 44, 63), ("rock", 84, 44)],
        "snow": [("tree", 2, 44), ("snowman", 46, 44), (things["platform50-0"], 52, 24)],
    }
    out = Image.new("RGBA", (104 * len(sets), 56))
    for n, (name, pictures) in enumerate(sets.items()):
        back = Image.new("RGBA", (104, 208))
        for strip in ("far", "middle", "near"):
            if strip in pictures:
                back.alpha_composite(pictures[strip].crop((30, 0, 134, pictures[strip].height)), (0, pictures[strip].info["row"]))
        first = {"canyon": 88, "snow": 102}.get(name, 114)
        view = back.crop((0, first, 104, first + 56))
        places = [(pictures[p] if isinstance(p, str) else p, left, foot) for p, left, foot in shown[name]]
        for picture, left, foot in places:
            view.paste(picture, (left, foot - picture.height), picture)
        for x in range(0, 104, 16):
            view.paste(pictures["terrain"].crop((16, 0, 32, 16)), (x, 44), pictures["terrain"].crop((16, 0, 32, 16)))
        out.paste(view, (n * 104, 0))
    return out


def extras():
    rope = trim(image("kenney-platformer/rope_64.png")).rotate(90, expand=True)
    rope = fit(rope, 48, 12)
    long = Image.new("RGBA", (96, 12))
    for x in (0, 48):
        long.paste(rope, (x, 0))
    controls = "kenney-mobile-controls/"
    out = {
        # A firefly: a small bright light in a wide dim one.
        "glow": light("kenney-particles/circle_05.png", 32, (255, 225, 90, 255)),
        "sparkle": light("kenney-particles/star_06.png", 40, (255, 240, 150, 255)),
        "button": fit(image(controls + "button_circle.png"), 128, 128),
        "jump": fit(image(controls + "icon_jump.png"), 64, 64),
        "rope-icon": fit(image("game-icons-net/delapouite-rope-coil.png"), 64, 64),
    }
    # Pieces of 6 px, each 2 px longer to overlap the next one.
    for i in range(8):
        out[f"rope{i}"] = long.crop((i * 6, 0, i * 6 + 8, 12))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sheets = {}
    things, looks = course(), themes()
    sets = [("course", things, 576), ("extras", extras(), 256), *((f"theme-{name}", pictures, SCENERY_WIDTH + 4) for name, pictures in looks.items())]
    for name, pictures, width in sets:
        sheet, sheets[name] = pack(pictures, width)
        sheet.save(OUT / f"{name}.png", optimize=True)
    rows = {name: {strip: pictures[strip].info["row"] for strip in STRIPS if strip in pictures} for name, pictures in looks.items()}
    small_views(looks, things).save(OUT / "levels.png", optimize=True)
    gate = cut_gate()
    gate.save(OUT / "gate.png", optimize=True)
    rug = trim(Image.open(CLIENT / "public/assets/decor/rug_jute.png").convert("RGBA"))
    fit(rug, MAT_WIDTH, round(rug.height * MAT_WIDTH / rug.width)).save(OUT / "mat.png", optimize=True)
    files = [OUT / f"{n}.png" for n in (*(name for name, _, _ in sets), "levels", "gate", "mat")]
    version = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()[:8]
    ATLAS.write_text(json.dumps({"version": version, "sheets": sheets, "rows": rows}, separators=(",", ":")) + "\n", encoding="utf8")
    shutil.copyfile(HERE / "LICENSE.txt", OUT / "LICENSE.txt")
    for f in files:
        print(f.relative_to(CLIENT), Image.open(f).size, f.stat().st_size)


if __name__ == "__main__":
    main()
