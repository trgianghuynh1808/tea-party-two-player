"""Cut the 28 crops x 4 stages (young, mature, ripe, item) out of ../sheets/farm-crops.jpg.

The sheet is flat brown with 3 columns of rows; each row is one crop, 4 pictures left to
right. The brown is made transparent by colour distance to the background (sampled from the
sheet corners), pictures are found by connected components (dilated so small parts stay
together), grouped into rows per column, and saved with a shared baseline per crop: every
picture of a crop gets the same canvas height with its bottom edge at the plant's foot.
Pixel art: no blur, whole-pixel NEAREST upscale only (SCALE).

Needs Pillow, NumPy and SciPy. From client/assets-src/tools/:
    python3 cut_farm_crops.py ../sheets/farm-crops.jpg ../../public/assets/farm/crops [contact.png]
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SCALE = 2
BG_DIST = 34  # colour distance from the background that still counts as background
COLS = [(0, 190), (190, 380), (380, 563)]
TOP = 50  # skip the "Plant" title
IDS = [
    "corn wheat strawberry sugarcane carrot rose peach pineapple mushroom".split(),
    "rubber-tree cotton lettuce chili tomato potato plum grape star-apple watermelon".split(),
    "coffee rice cauliflower cocoa sweet-potato lemon coconut jasmine banana".split(),
]
STAGES = ["young", "mature", "ripe", "item"]


def main():
    src, out = sys.argv[1], sys.argv[2]
    contact = sys.argv[3] if len(sys.argv) > 3 else None
    im = Image.open(src).convert("RGB")
    a = np.asarray(im).astype(float)
    h, w, _ = a.shape
    # background colour: median of a local smooth estimate = median of the whole sheet's mode
    bg = np.median(a[60:h - 5].reshape(-1, 3), axis=0)
    # a vertical gradient is possible: estimate per row from the leftmost/rightmost columns
    rowbg = np.median(np.concatenate([a[:, 0:4], a[:, w - 4:]], axis=1), axis=1)  # (h,3)
    dist = np.sqrt(((a - rowbg[:, None, :]) ** 2).sum(axis=2))
    fg = dist > BG_DIST
    fg[:TOP] = False
    fg[:TOP] = False
    lab, n = ndi.label(ndi.binary_dilation(fg, iterations=3))
    lab = lab * fg  # components of the dilated mask, restricted to real pixels
    objs = ndi.find_objects(lab)
    os.makedirs(out, exist_ok=True)
    rgba_full = np.dstack([a.astype(np.uint8), (fg * 255).astype(np.uint8)])
    fail = 0
    done = []
    for ci, (x0, x1) in enumerate(COLS):
        items = []
        for i, sl in enumerate(objs, 1):
            if sl is None:
                continue
            ys, xs = sl
            cx = (xs.start + xs.stop) / 2
            if not (x0 <= cx < x1):
                continue
            if (lab[sl] == i).sum() < 6:
                continue
            items.append((i, sl))
        # group into rows by vertical centre
        items.sort(key=lambda t: (t[1][0].start + t[1][0].stop) / 2)
        rows, cur = [], []
        for it in items:
            cy = (it[1][0].start + it[1][0].stop) / 2
            if cur and cy - np.mean([(c[1][0].start + c[1][0].stop) / 2 for c in cur]) > 14:
                rows.append(cur)
                cur = []
            cur.append(it)
        if cur:
            rows.append(cur)
        if len(rows) != len(IDS[ci]):
            print("col", ci, "rows", len(rows), "expected", len(IDS[ci]))
            fail += 1
        for ri, row in enumerate(rows[: len(IDS[ci])]):
            row.sort(key=lambda t: t[1][1].start)
            if len(row) == 3:
                # mature + ripe touch: split the widest blob at its thinnest column
                k = max(range(3), key=lambda j: row[j][1][1].stop - row[j][1][1].start)
                i, sl = row[k]
                ys, xs = sl
                m = lab[sl] == i
                wd = m.shape[1]
                cs = m.sum(axis=0)
                lo, hi = int(wd * 0.35), int(wd * 0.65)
                cut = lo + int(np.argmin(cs[lo:hi]))
                j1, j2 = max(lab.max(), 0) + 1, max(lab.max(), 0) + 2
                sub = lab[sl]
                left = m.copy(); left[:, cut:] = False
                right = m.copy(); right[:, :cut] = False
                sub[left] = j1
                sub[right] = j2
                def tight(msk):
                    yy, xx = np.where(msk)
                    return (slice(ys.start + yy.min(), ys.start + yy.max() + 1),
                            slice(xs.start + xx.min(), xs.start + xx.max() + 1))
                row[k:k + 1] = [(j1, tight(left)), (j2, tight(right))]
            if len(row) != 4:
                print("col", ci, "row", ri, IDS[ci][ri], [(t[1][1].start,t[1][1].stop) for t in row])
                fail += 1
                continue
            cid = IDS[ci][ri]
            pics = []
            for i, sl in row:
                m = lab == i
                ys, xs = sl
                crop = rgba_full[sl].copy()
                crop[..., 3] = np.where(m[sl], 255, 0)
                pics.append(crop)
            # shared baseline: bottom of every picture = plant foot; canvas height = tallest
            hh = max(p.shape[0] for p in pics)
            for st, p in zip(STAGES, pics):
                canvas = np.zeros((hh, p.shape[1], 4), np.uint8)
                canvas[hh - p.shape[0]:] = p
                img = Image.fromarray(canvas, "RGBA").resize(
                    (p.shape[1] * SCALE, hh * SCALE), Image.NEAREST)
                arr = np.array(img)
                arr[arr[..., 3] < 32] = 0
                img = Image.fromarray(arr, "RGBA")
                img.save(os.path.join(out, f"{cid}-{st}.png"))
                done.append((cid, st, img))
    files = [f for f in os.listdir(out) if f.endswith(".png")]
    ok = len(files) == 112
    for f in files:
        im2 = np.array(Image.open(os.path.join(out, f)))
        if im2.size == 0 or im2[0, 0, 3] != 0 or im2[0, -1, 3] != 0 or im2[..., 3].max() == 0:
            print("bad corner/empty:", f)
            ok = False
    print("files", len(files), "PASS" if ok and not fail else "FAIL")
    if contact:
        cw, chh = 4 * 150, 110
        sheet = Image.new("RGBA", (cw * 3, chh * 10), (120, 80, 60, 255))
        for k, (cid, st, img) in enumerate(done):
            r, c = divmod(k // 4, 3)
            r = (k // 4) % 10 if False else r
            idx = k // 4
            col, row = divmod(idx, 1)
            # layout: 28 crops in a 3-col grid
            gx = (idx % 3) * cw + STAGES.index(st) * 150
            gy = (idx // 3) * chh
            t = img.copy()
            t.thumbnail((140, 100))
            sheet.alpha_composite(t, (gx + 5, gy + 100 - t.height))
        sheet.save(contact)


main()
