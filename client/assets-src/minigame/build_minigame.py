"""Builds the pictures of the mini game (gate in the street, course of "Leo núi buộc dây") from the packs in this folder.

    python3 client/assets-src/minigame/build_minigame.py        # needs Pillow, NumPy, SciPy

Writes to client/public/assets/minigame/:
- gate.png    the gate, cut out of its white background and as big as MINIGAME_GATE allows. To change the gate, replace
              gate.webp (a front view on white), check the GATE_ numbers below and run this again.
- mat.png     the round jute rug of the furniture catalog, small, as the gate's doormat
- course.png  the pixel art of the course, one art pixel each (drawn 2 or 3 times as big)
- extras.png  rope, fireflies and touch buttons (smooth pictures)
and where everything is to client/src/scenes/miniGameAtlas.json. Sources and licences: SOURCES.md.
"""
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


def scenery(name, first, last, width):
    """Rows of a 288 px wide background picture, repeated to `width`."""
    strip = Image.new("RGBA", (width, last - first))
    layers = [image(f"seasonal-tilesets/{n}.png") for n in name]
    for x in range(0, width, 288):
        for layer in layers:
            part = layer.crop((0, first, min(288, width - x), last))
            strip.alpha_composite(part, (x, 0))
    return strip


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


def course():
    terrain, things, flowers = (image(f"seasonal-tilesets/{n}.png") for n in ("terrain", "entities", "flowers"))
    flag = image("pixel-adventure-1/checkpoint-flag.png")
    out = {
        # Rows of the 288x208 background: each strip ends where the one in front covers everything.
        "sky": scenery(["sky", "clouds-far", "clouds"], 8, 142, 368),
        "hills": scenery(["hills"], 139, 153, 440),
        "foreground": scenery(["foreground"], 152, 208, 560),
        # The ground is put together in miniGameArt.ts.
        "terrain": terrain.crop((48, 16, 96, 64)),
        "tree": trim(tiles(things, 1, 1, 3, 3)),
        "fir": trim(tiles(things, 5, 1, 3, 3)),
        "blossom": trim(tiles(things, 9, 1, 3, 3)),
        "bush": trim(tiles(things, 1, 5)),
        "sign": trim(tiles(things, 3, 5)),
        "fence": trim(tiles(things, 5, 5, 3, 1)),
        "spike": image("pixel-adventure-1/spikes.png").crop((0, 9, 8, 16)),
        "box": trim(image("pixel-adventure-1/box.png")),
        "post": image("pixel-adventure-1/checkpoint.png").crop((16, 18, 64, 64)),
        "cup": trim(image("pixel-adventure-1/end.png")),
    }
    for i in range(4):
        out[f"flower{i}"] = trim(tiles(flowers, i, 0))
    for i in range(10):
        out[f"flag{i}"] = flag.crop((i * 64 + 16, 18, i * 64 + 64, 64))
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
    for name, pictures, width in (("course", course(), 576), ("extras", extras(), 256)):
        sheet, sheets[name] = pack(pictures, width)
        sheet.save(OUT / f"{name}.png", optimize=True)
    gate = cut_gate()
    gate.save(OUT / "gate.png", optimize=True)
    rug = trim(Image.open(CLIENT / "public/assets/decor/rug_jute.png").convert("RGBA"))
    fit(rug, MAT_WIDTH, round(rug.height * MAT_WIDTH / rug.width)).save(OUT / "mat.png", optimize=True)
    files = [OUT / f"{n}.png" for n in ("course", "extras", "gate", "mat")]
    version = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()[:8]
    ATLAS.write_text(json.dumps({"version": version, "sheets": sheets}, separators=(",", ":")) + "\n", encoding="utf8")
    shutil.copyfile(HERE / "LICENSE.txt", OUT / "LICENSE.txt")
    for f in files:
        print(f.relative_to(CLIENT), Image.open(f).size, f.stat().st_size)


if __name__ == "__main__":
    main()
