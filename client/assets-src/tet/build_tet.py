"""Build the Tet event's pictures from the chosen ones of three packs (see CREDITS.md, "Lunar New Year").

    python build_tet.py [folder with the chosen pictures]   # needs Pillow; default: preview/tet/picked in the repo root

The packs' licences forbid passing their files on, so neither the sources nor single cut-out pictures may be in the
repository: only what the game shows, all in one sheet. Nothing is drawn here: pictures are trimmed, scaled, cut and put
together. Writes client/public/assets/tet/atlas.png + client/src/tet/atlas.json: what the scene and the lobby show, the
furniture (sizes = `imageHeight` / width x height in shared/src/decor.ts), drinks, dishes and lucky money envelopes.
"""
import hashlib
import json
import math
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "preview/tet/picked"
PUBLIC = ROOT / "client/public/assets"
BOX = Image.Resampling.BOX
FRAMES = 9


def trimmed(name):
    """A picture without its empty border and without the faint drop shadow around it.

    The blossom trees came with bits of white paper left between their branches.
    """
    im = Image.open(SOURCE / f"{name}.png").convert("RGBA")
    if name.endswith(("hoa_mai", "hoa_dao")):
        im.putdata([(0, 0, 0, 0) if min(p[:3]) > 190 and max(p[:3]) - min(p[:3]) < 28 else p for p in im.getdata()])
    return im.crop(im.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox())


def high(im, height):
    """Scaled down to this height (pictures of the big packs; the pixel art stays as it is)."""
    return im.resize((round(im.width * height / im.height), height), BOX)


def without_teal(im):
    """The lotus envelope without its stray turquoise specks: they and their rims become plain red paper."""
    im = im.copy()
    px = im.load()
    specks = [(x, y) for x in range(im.width) for y in range(im.height)
              if px[x, y][3] == 255 and px[x, y][1] > 100 and px[x, y][1] > px[x, y][0] + 20 and px[x, y][2] > 90]
    for x, y in {(x + i, y + j) for x, y in specks for i in range(-2, 3) for j in range(-2, 3)}:
        if not (0 <= x < im.width and 0 <= y < im.height):
            continue
        r, g, b, a = px[x, y]
        gold = r > 200 and g > 120 and b < 130
        edge = g < 50
        if not gold and not edge:
            px[x, y] = (230, 31, 46, a)
    return im


def framed(im, width, height, edge):
    """A framed sign made wider or lower: corners as they are, sides and middle stretched."""
    out = Image.new("RGBA", (width, height))
    xs, ys = (0, edge, im.width - edge, im.width), (0, edge, im.height - edge, im.height)
    tx, ty = (0, edge, width - edge, width), (0, edge, height - edge, height)
    for i in range(3):
        for j in range(3):
            part = im.crop((xs[i], ys[j], xs[i + 1], ys[j + 1]))
            out.paste(part.resize((tx[i + 1] - tx[i], ty[j + 1] - ty[j]), Image.Resampling.NEAREST), (tx[i], ty[j]))
    return out


def light_only(im):
    """A firework without its dark outline and shadow: only what glows."""
    im = im.copy()
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if max(r, g, b) < 120 or a < 200:
                px[x, y] = (0, 0, 0, 0)
    return im


def burst(im, size):
    """The firework opening from its middle outwards, then going out from the middle: frames side by side."""
    im = light_only(im)
    im = im.resize((size, size), BOX if im.width > size else Image.Resampling.NEAREST)
    sheet = Image.new("RGBA", (size * FRAMES, size))
    middle = (size - 1) / 2
    for f in range(FRAMES):
        t = (f + 1) / FRAMES
        outer = min(1.05, 0.2 + 1.5 * t)
        inner = max(0.0, (t - 0.55) / 0.45) * 0.95
        frame = im.copy()
        px = frame.load()
        for y in range(size):
            for x in range(size):
                far = math.hypot(x - middle, y - middle) / (size / 2)
                if not inner <= far <= outer:
                    px[x, y] = (0, 0, 0, 0)
        sheet.paste(frame, (f * size, 0))
    return sheet


def blossoms(name, box, petal):
    """One blossom of a bonsai, big and small, each turned four ways."""
    im = Image.open(SOURCE / f"{name}.png").convert("RGBA").crop(box)
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            if not petal(*px[x, y]):
                px[x, y] = (0, 0, 0, 0)
    im = im.crop(im.getchannel("A").getbbox())
    sheet = Image.new("RGBA", (8 * 14, 14))
    for i, size in enumerate((13, 9)):
        small = im.resize((size, size), BOX)
        for turn in range(4):
            turned = small.rotate(90 * turn)
            sheet.paste(turned, ((i * 4 + turn) * 14 + (14 - size) // 2, (14 - size) // 2))
    return sheet


def pack(pictures, width=1024, gap=2):
    """Shelves, highest first; `gap` keeps a piece from picking up its neighbour's edge."""
    places, x, y, shelf = {}, 0, 0, 0
    for name, im in sorted(pictures.items(), key=lambda p: (-p[1].height, p[0])):
        if x + im.width > width:
            x, y, shelf = 0, y + shelf + gap, 0
        places[name] = (x, y)
        x, shelf = x + im.width + gap, max(shelf, im.height)
    atlas = Image.new("RGBA", (width, y + shelf))
    for name, im in pictures.items():
        atlas.paste(im, places[name])
    return atlas, {name: [*places[name], im.width, im.height] for name, im in sorted(pictures.items())}


def save(im, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, optimize=True)


def main():
    furniture = {
        "hoa_mai": 150, "hoa_dao": 150, "cay_quat": 110, "bonsai_mai": None, "bonsai_dao": None, "den_long_dung": None,
        "ban_cung": None, "trong_hoi": None, "dau_lan": None, "de_bong": None, "tuong_ba_de": None, "thung_phao": None,
        "day_phao": 86,
    }
    pieces = {name: trimmed(f"furniture/{name}") for name in furniture}
    pieces = {name: high(im, furniture[name]) if furniture[name] else im for name, im in pieces.items()}
    pieces["day_long_den"] = trimmed("street/day_long_den")
    # The drum for sale; the one in the scene is smaller (below).
    pieces["trong_hoi_lon"] = pieces.pop("trong_hoi")
    couplet, plaque = trimmed("street/cau_doi_trong"), trimmed("street/hoanh_phi_trong")
    atlas = pieces | {name: trimmed(f"food/{name}") for name in ("tra_tet", "hat_dua", "banh_chung", "hop_mut", "mam_ngu_qua")}
    atlas |= {
        "li_xi_0": high(without_teal(trimmed("items/li_xi_sen")), 116),
        "li_xi_1": trimmed("items/li_xi_de"),
        # Waist-high next to the people, and no giant beside the lion head.
        "trong_hoi": high(pieces["trong_hoi_lon"], 78),
        "cau_doi": framed(couplet, 40, 106, 12),
        "hoanh_phi": framed(plaque, 164, 40, 14),
        "hoanh_phi_nho": framed(plaque, 118, 36, 14),
        "phao_do": burst(trimmed("effects/phao_hoa_do"), 96),
        "phao_tia": burst(trimmed("effects/phao_hoa_tia"), 96),
        "phao_vang": burst(trimmed("effects/phao_hoa_vang"), 96),
        "hoa_roi_mai": blossoms("furniture/bonsai_mai", (17, 46, 41, 70), lambda r, g, b, a: a > 200 and r > 200 and g > 130 and b < 190),
        "hoa_roi_dao": blossoms("furniture/bonsai_dao", (17, 46, 41, 70), lambda r, g, b, a: a > 200 and r > 190 and b > 110),
    }
    # The rest of the dressing: strings that frame a screen, the fronts of the players' houses, the flower market.
    atlas |= {
        "day_nho": high(pieces["day_long_den"], 38),
        "long_den": high(trimmed("street/long_den_do"), 34),
        "cau_doi_nho": framed(high(couplet, 64), 24, 58, 6),
        "bien_nho": framed(high(plaque, 30), 72, 24, 6),
        "mai_nho": high(pieces["hoa_mai"], 78),
        "dao_nho": high(pieces["hoa_dao"], 78),
        "quat_nho": high(pieces["cay_quat"], 58),
        "phao_treo": high(pieces["day_phao"], 60),
        "li_xi_treo": high(trimmed("items/li_xi_de"), 30),
        "quay_hoa": high(trimmed("street/quay_hoa"), 132),
        "quay_mut": high(trimmed("street/quay_mut"), 128),
        "quay_banh_chung": high(trimmed("street/quay_banh_chung"), 130),
        "bang_ron": high(trimmed("street/bang_ron_trong"), 64),
    }
    sheet, places = pack(atlas)
    path = PUBLIC / "tet/atlas.png"
    save(sheet, path)
    version = hashlib.sha256(path.read_bytes()).hexdigest()[:10]
    lines = ",\n".join(f"    {json.dumps(name)}: {json.dumps(place)}" for name, place in places.items())
    size = json.dumps([sheet.width, sheet.height])
    text = f'{{\n  "version": "{version}",\n  "size": {size},\n  "pictures": {{\n{lines}\n  }}\n}}\n'
    (ROOT / "client/src/tet/atlas.json").write_text(text)
    print("atlas", sheet.size, path.stat().st_size)


main()
