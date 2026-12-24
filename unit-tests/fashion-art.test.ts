// The exported clothes (client/public/assets/fashion/): every item of the catalog, on both builds, in every pose and
// view. No browser: the PNGs are decoded here. How they are put together is checked in tests/fashion-items.spec.ts.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import { EYE_COLORS, FASHION_ITEMS, HAIR_COLORS, BASES } from "../shared/src/index.ts";
import type { Manifest, Piece } from "../client/src/fashion/assets.ts";

const DIR = "client/public/assets/fashion";
const manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, "utf8")) as Manifest;
const BUILDS = ["f", "m"] as const;
const TINTS = ["skin", "hair", "eye"] as const;

interface Picture { width: number; height: number; /** 0xRRGGBB, or -1 where transparent. */ px: Int32Array; alphas: Set<number> }

/** Palette PNGs only (what build.py writes). */
function decode(file: string): Picture {
  const data = readFileSync(file);
  const chunks: Record<string, Buffer[]> = {};
  for (let at = 8; at < data.length; ) {
    const size = data.readUInt32BE(at);
    (chunks[data.toString("latin1", at + 4, at + 8)] ??= []).push(data.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  const head = chunks.IHDR![0]!;
  const [width, height, bits] = [head.readUInt32BE(0), head.readUInt32BE(4), head[8]!];
  assert.deepEqual([head[9], head[12]], [3, 0], `${file}: a palette picture, not interlaced`);
  const palette = chunks.PLTE![0]!;
  const alpha = chunks.tRNS?.[0] ?? Buffer.alloc(0);
  const raw = inflateSync(Buffer.concat(chunks.IDAT!));
  const stride = Math.ceil((width * bits) / 8);
  let above = new Uint8Array(stride);
  const px = new Int32Array(width * height);
  const alphas = new Set<number>();
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const [a, b, c] = [i ? line[i - 1]! : 0, above[i]!, i ? above[i - 1]! : 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      line[i]! += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
    }
    for (let x = 0; x < width; x++) {
      const n = (line[(x * bits) >> 3]! >> (8 - bits - ((x * bits) % 8))) & ((1 << bits) - 1);
      const opacity = alpha[n] ?? 255;
      alphas.add(opacity);
      px[y * width + x] = opacity ? palette.readUIntBE(n * 3, 3) : -1;
    }
    above = line;
  }
  return { width, height, px, alphas };
}

const cache = new Map<string, { picture: Picture; frames: Record<string, Piece[]> }>();
function sheet(name: string) {
  let s = cache.get(name);
  if (!s) {
    const { frames } = JSON.parse(readFileSync(`${DIR}/${name}.json`, "utf8")) as { frames: Record<string, Piece[]> };
    cache.set(name, (s = { picture: decode(`${DIR}/${name}.png`), frames }));
  }
  return s;
}

/** Views where an item is hidden on purpose (CONTRACT.md, section 3): glasses and a necklace from behind, things on the back while lying. */
const hiddenIn = (id: string, slot: string, pose: string) =>
  ((slot === "kinh" || id === "vong_co") && (/_up(_|$)/.test(pose) || pose === "dance_5")) ||
  ((slot === "lung" || slot === "duoi") && /^(sleep|cry|carry_top|cradle_held)/.test(pose));

/** Draw pieces into a w x h box the way the composer does; returns the pixels, and complains about any outside. */
function paint(name: string, pose: string, w: number, h: number, ox: number, oy: number, mirror: boolean, box = new Int32Array(w * h).fill(-1)) {
  const { picture, frames } = sheet(name);
  for (const [, sx, sy, pw, ph, dx, dy] of frames[pose] ?? []) {
    assert.ok(sx >= 0 && sy >= 0 && sx + pw <= picture.width && sy + ph <= picture.height, `${name} ${pose}: reads outside its picture`);
    for (let y = 0; y < ph; y++)
      for (let x = 0; x < pw; x++) {
        const c = picture.px[(sy + y) * picture.width + sx + x]!;
        if (c < 0) continue;
        const [X, Y] = [ox + (mirror ? -dx - x - 1 : dx + x), oy + dy + y];
        assert.ok(X >= 0 && Y >= 0 && X < w && Y < h, `${name} ${pose}: drawn outside its frame at ${X},${Y} of ${w}x${h}`);
        box[Y * w + X] = c;
      }
  }
  return box;
}
const count = (box: Int32Array) => box.reduce((n, c) => n + (c >= 0 ? 1 : 0), 0);

const items = Object.values(FASHION_ITEMS);
/** Every sheet of an item: both builds, and for hair also those worn under hats. */
const sheetsOf = (id: string) => {
  const entry = manifest.items[id]!;
  return [entry.files, entry.flat ?? {}, entry.deep ?? {}].flatMap((files) => BUILDS.flatMap((b) => files[b] ?? []));
};

test("every item of the catalog has art in its own slot, for both builds, and there is no art without an item", () => {
  for (const { id, slot } of items) {
    const entry = manifest.items[id];
    assert.ok(entry, `${id} has art`);
    assert.equal(entry.slot, slot, id);
    assert.deepEqual([!!entry.flat, !!entry.deep], [slot === "toc", slot === "toc"], `${id}: hair has the versions for under hats`);
    for (const name of sheetsOf(id)) for (const ext of ["png", "json"]) assert.ok(existsSync(`${DIR}/${name}.${ext}`), `${name}.${ext}`);
  }
  assert.deepEqual(Object.keys(manifest.items).filter((id) => !FASHION_ITEMS[id]).sort(), ["fx_tim", "than"]);
});

test("every item in every pose and view: something is drawn, and all of it stays inside the frame", () => {
  let checked = 0;
  for (const id of ["than", ...items.map((i) => i.id)]) {
    const slot = manifest.items[id]!.slot;
    for (const name of new Set(sheetsOf(id))) {
      assert.deepEqual([...sheet(name).picture.alphas].filter((a) => a !== 0 && a !== 255), [], `${name}: no half transparent pixels`);
      for (const [pose, f] of Object.entries(manifest.poses)) {
        const drawn = count(paint(name, pose, f.w, f.h, f.ox, f.oy, false));
        // `right` views are this picture mirrored around the feet: it must fit that way round too.
        if (pose.includes("_left")) paint(name, pose, f.w, f.h, f.w - f.ox, f.oy, true);
        if (hiddenIn(id, slot, pose)) assert.equal(drawn, 0, `${name} ${pose} should not show`);
        else assert.ok(drawn >= 3, `${name} ${pose}: ${drawn} px`);
        checked++;
      }
    }
  }
  assert.ok(checked > 149 * 40, `${checked} pictures`);
});

test("carrying, cradling, hugging and kissing: every item fits the picture of the pair, as either of the two", () => {
  for (const id of ["than", ...items.map((i) => i.id)]) {
    for (const name of new Set(sheetsOf(id)))
      for (const pair of Object.values(manifest.pairs))
        for (const pass of pair.passes.filter((p) => p.who))
          for (let f = 0; f < pair.frames; f++) paint(name, pass.pose.replace("{f}", String(f)), pair.w, pair.h, pass.ox, pass.oy, !!pass.mirror);
  }
});

test("every colour on sale recolours: a full table of its own, and only the placeholders change", () => {
  const { placeholders, tables } = manifest.colors;
  for (const [tint, ids] of [["hair", HAIR_COLORS.map((c) => c.id)], ["eye", EYE_COLORS.map((c) => c.id)], ["skin", BASES.map((b) => b.skin)]] as const) {
    assert.equal(new Set(ids.map((id) => tables[tint][id]?.join())).size, ids.length, `${tint}: every colour differs`);
    for (const id of ids) assert.equal(tables[tint][id]?.length, placeholders[tint].length, `${tint} ${id}`);
  }
  const all = TINTS.flatMap((t) => placeholders[t]);
  assert.equal(new Set(all).size, all.length);
  // Hair takes the hair colour, on every hairstyle; eyes are in the face of both builds.
  const has = (name: string, tint: (typeof TINTS)[number]) => {
    const wanted = new Set(placeholders[tint].map((hex) => parseInt(hex.slice(1), 16)));
    return sheet(name).picture.px.some((c) => wanted.has(c));
  };
  for (const { id } of items.filter((i) => i.slot === "toc")) for (const name of sheetsOf(id)) assert.ok(has(name, "hair"), name);
  for (const name of sheetsOf("than")) for (const tint of ["skin", "eye"] as const) assert.ok(has(name, tint), `${name} ${tint}`);
});

test("trousers, skirts, tops and outfits cover the body: no skin where the default clothes had cloth", () => {
  const SKIN = new Set(manifest.colors.placeholders.skin.map((hex) => parseInt(hex.slice(1), 16)));
  /** What is seen of a person in one pose: pieces of every layer from the bottom up. */
  const wear = (ids: string[], b: "f" | "m", pose: string) => {
    const f = manifest.poses[pose]!;
    const pieces = ["than", ...ids].flatMap((id) => {
      const name = manifest.items[id]!.files[b]!;
      return (sheet(name).frames[pose] ?? []).map((piece) => ({ name, piece }));
    });
    const box = new Int32Array(f.w * f.h).fill(-1);
    for (const { name, piece: [, sx, sy, w, h, dx, dy] } of pieces.sort((a, z) => a.piece[0] - z.piece[0])) {
      const { px, width } = sheet(name).picture;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const c = px[(sy + y) * width + sx + x]!;
          if (c >= 0) box[(f.oy + dy + y) * f.w + f.ox + dx + x] = c;
        }
    }
    return box;
  };
  /** The hips of somebody standing: the shortest shorts cover them. (Sitting, a skirt shows the legs below its hem where shorts have cloth.) */
  const bottoms = items.filter((i) => i.slot === "quan" || i.slot === "bo");
  for (const b of BUILDS)
    for (const pose of ["walk_down_1", "walk_left_1", "walk_up_1"]) {
      const top = b === "f" ? "ba_lo_trang" : "ao_thun_tron";
      const f = manifest.poses[pose]!;
      const plain = wear([top, "quan_dui"], b, pose);
      const bare = wear([], b, pose);
      // Pixels of the hips that are skin on the bare body and cloth in the default clothes.
      const rows = [f.oy - 19, f.oy - 14];
      const hips = [...plain.keys()].filter((i) => {
        const [x, y] = [i % f.w, Math.floor(i / f.w)];
        return y >= rows[0]! && y <= rows[1]! && Math.abs(x - f.ox) <= 5 && SKIN.has(bare[i]!) && !SKIN.has(plain[i]!);
      });
      assert.ok(hips.length > 10, `${b} ${pose}: ${hips.length} px of hips`);
      for (const { id, slot } of bottoms) {
        const seen = wear(slot === "bo" ? [id] : [top, id], b, pose);
        const skin = hips.filter((i) => SKIN.has(seen[i]!)).length;
        assert.ok(skin <= 2, `${id} ${b} ${pose}: ${skin} px of skin`);
      }
    }
});
