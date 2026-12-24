// Livestock pictures: the frame table matches the real PNG files, frames don't bleed, and every worker job only uses
// frames that exist, with the hand on the udder, the egg or the tool.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import {
  ANIMAL_ANIMS,
  ART_AGE,
  ART_KIND,
  LIVESTOCK_LAYOUT,
  LIVESTOCK_SHEETS,
  WORKER_CARRY,
  WORKER_HANDS,
  WORK_SPOTS,
  animalRect,
  animalSet,
  animalSpots,
  hasPose,
  jobFrame,
  millLayers,
  posesOf,
  propRect,
  type AnimalSet,
  type ArtRect,
  type PropFrame,
  type WorkerJob,
} from "../client/src/scenes/livestockArt.ts";
import { ANIMAL_FRAMES, PROP_FRAMES, WORKER_JOBS } from "../client/src/scenes/livestockFrames.ts";

const PUBLIC = fileURLToPath(new URL("../client/public/", import.meta.url));
const KINDS = Object.values(ART_KIND);
const AGES = Object.values(ART_AGE);
const SETS = Object.keys(ANIMAL_FRAMES) as AnimalSet[];
const PROPS = Object.keys(PROP_FRAMES) as PropFrame[];
const JOBS = Object.keys(WORKER_JOBS) as WorkerJob[];

interface Png { width: number; height: number; at: (x: number, y: number) => number[] }

/** 8-bit PNG, indexed, RGB or RGBA, not interlaced. */
function readPng(file: string): Png {
  const png = readFileSync(PUBLIC + file);
  const [width, height, type] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
  assert.ok(png[24] <= 8 && png[28] === 0 && [2, 3, 6].includes(type), file);
  assert.equal(png[24], 8, `${file} bit depth`);
  const chunks: Record<string, Buffer[]> = {};
  for (let p = 8; p < png.length; p += 12 + png.readUInt32BE(p)) {
    (chunks[png.toString("latin1", p + 4, p + 8)] ??= []).push(png.subarray(p + 8, p + 8 + png.readUInt32BE(p)));
  }
  const raw = inflateSync(Buffer.concat(chunks.IDAT));
  const bpp = { 2: 3, 3: 1, 6: 4 }[type]!;
  const stride = width * bpp;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? out[y * stride + x - bpp] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const corner = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      const guess = left + up - corner;
      const [dl, du, dc] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x] + [0, left, up, (left + up) >> 1, paeth][filter];
    }
  }
  const [palette, alphas] = [chunks.PLTE?.[0], chunks.tRNS?.[0]];
  const at = (x: number, y: number) => {
    const i = y * stride + x * bpp;
    if (type !== 3) return [out[i], out[i + 1], out[i + 2], type === 6 ? out[i + 3] : 255];
    const c = out[i];
    return [palette![c * 3], palette![c * 3 + 1], palette![c * 3 + 2], alphas?.[c] ?? 255];
  };
  return { width, height, at };
}

const animals = readPng(LIVESTOCK_SHEETS.animals.file);
const props = readPng(LIVESTOCK_SHEETS.props.file);
const drawn = (png: Png, x: number, y: number) => x >= 0 && y >= 0 && x < png.width && y < png.height && png.at(x, y)[3] > 0;

test("the pictures have the size in the table, at most 2048 px, under 400 KB together", () => {
  let bytes = 0;
  for (const { file, width, height } of Object.values(LIVESTOCK_SHEETS)) {
    assert.ok(!file.startsWith("/"), "relative to the app base");
    const png = readPng(file);
    assert.deepEqual([png.width, png.height], [width, height], file);
    assert.ok(width <= 2048 && height <= 2048, file);
    bytes += statSync(PUBLIC + file).size;
  }
  assert.ok(bytes < 400 * 1024, `${bytes} bytes`);
  assert.deepEqual([LIVESTOCK_SHEETS.background.width, LIVESTOCK_SHEETS.background.height], [960, 600]);
});

/** Each rect is exactly the drawn box, has an empty border around it, and no two different rects are closer than 2 px. */
function checkAtlas(png: Png, rects: [string, ArtRect][]) {
  const unique = new Map<string, [string, ArtRect]>();
  for (const [name, r] of rects) {
    assert.ok(r.w > 0 && r.h > 0 && r.x >= 1 && r.y >= 1 && r.x + r.w < png.width && r.y + r.h < png.height, `${name} inside`);
    unique.set([r.x, r.y, r.w, r.h].join(), [name, r]);
  }
  const owner = new Int32Array(png.width * png.height).fill(-1);
  [...unique.values()].forEach(([name, r], i) => {
    const row = (y: number) => Array.from({ length: r.w }, (_, k) => drawn(png, r.x + k, y)).some(Boolean);
    const column = (x: number) => Array.from({ length: r.h }, (_, k) => drawn(png, x, r.y + k)).some(Boolean);
    assert.ok(row(r.y) && row(r.y + r.h - 1) && column(r.x) && column(r.x + r.w - 1), `${name} fits its picture`);
    assert.ok(!row(r.y - 1) && !row(r.y + r.h) && !column(r.x - 1) && !column(r.x + r.w), `${name} has a clear border`);
    for (let y = r.y - 1; y <= r.y + r.h; y++) {
      for (let x = r.x - 1; x <= r.x + r.w; x++) {
        const inside = x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
        const o = owner[y * png.width + x];
        assert.ok(o < 0 || !inside, `${name} overlaps the border of another frame`);
        if (inside) owner[y * png.width + x] = i;
      }
    }
  });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (owner[y * png.width + x] < 0) assert.ok(!drawn(png, x, y), `stray pixel at ${x}, ${y}`);
    }
  }
}

test("animal frames match the atlas", () => {
  checkAtlas(animals, SETS.flatMap((s) => posesOf(s).map((p): [string, ArtRect] => [`${s}/${p}`, animalRect(s, p)])));
});

test("prop frames match the atlas", () => {
  checkAtlas(props, PROPS.map((n): [string, ArtRect] => [n, propRect(n)]));
});

test("every kind, age and state has its pictures, feet on the anchor", () => {
  for (const kind of KINDS) {
    for (const age of AGES) {
      for (const look of [{}, { milk: true }, { shorn: true }, { weight: 60 }, { weight: 100 }, { weight: 150 }]) {
        const set = animalSet(kind, age, look);
        assert.ok(ANIMAL_FRAMES[set], set);
        for (const [name, { poses }] of Object.entries(ANIMAL_ANIMS)) {
          for (const pose of poses) assert.ok(hasPose(set, pose) || (name === "swim" && kind !== "vit"), `${set} ${pose}`);
        }
        const r = animalRect(set, "side0");
        assert.ok(r.left < 0 && r.left + r.w > 0, `${set} stands around its anchor`);
        assert.ok(r.top + r.h >= 1 && r.top + r.h <= 4, `${set}: only the shadow is below the feet`);
        assert.equal(animalSpots(set).tall, -r.top);
      }
      if (kind === "ga" || kind === "vit") assert.equal(hasPose(animalSet(kind, age), "nest"), age === "lon" || age === "gia");
    }
  }
  assert.equal(new Set([60, 100, 150].map((weight) => animalSet("heo", "gia", { weight }))).size, 3);
  assert.equal(animalSet("heo", "non", { weight: 10 }), "heo_non");
  assert.throws(() => animalRect("bo_lon", "swim0"));
});

test("the grown cow is the biggest animal", () => {
  const cow = animalRect("bo_lon", "side0");
  for (const set of SETS.filter((s) => /^(cuu|heo|ga|vit)_lon$/.test(s))) {
    const r = animalRect(set, "side0");
    assert.ok(cow.w > r.w && cow.h > r.h, set);
  }
});

test("worker jobs only use frames that exist", () => {
  for (const job of JOBS) {
    for (const kind of KINDS) {
      const eggs = kind === "ga" || kind === "vit";
      if (job === "trung" && !eggs) continue;
      for (let f = 0; f < WORKER_JOBS[job].frames.length; f++) {
        const q = jobFrame(job, f, kind);
        for (const layer of [...q.back, ...q.front]) assert.ok(PROP_FRAMES[layer.frame], `${job} ${f}: ${layer.frame}`);
        const hand = (WORKER_HANDS as Record<string, number[]>)[q.pose];
        assert.deepEqual(q.hand, hand ? { x: q.x + (q.right ? -hand[0] : hand[0]), y: q.y + hand[1] } : null, `${job} ${f}: hand`);
        if (q.animal && q.animal !== "shorn") assert.ok(hasPose(animalSet(kind, "lon"), q.animal), `${job} ${f}: ${q.animal}`);
      }
    }
  }
  for (const name of Object.keys(WORKER_CARRY)) for (const kind of ["ga", "vit"]) assert.ok(PROP_FRAMES[name.replace("*", kind) as PropFrame], name);
  for (const kind of KINDS) for (const phase of [null, 0, 1, 2, 3]) for (const l of millLayers(kind, phase)) assert.ok(PROP_FRAMES[l.frame], l.frame);
});

/** Whether the animal's picture has a pixel of the wanted colour within `reach` px of a point given from its feet. */
function near(set: AnimalSet, pose: "side0" | "nest", at: { x: number; y: number }, reach: number, wanted: (c: number[]) => boolean) {
  const r = animalRect(set, pose);
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const [x, y] = [at.x + dx - r.left, at.y + dy - r.top];
      if (x >= 0 && y >= 0 && x < r.w && y < r.h && wanted(animals.at(r.x + x, r.y + y))) return true;
    }
  }
  return false;
}

test("milking and egg picking: the hand touches the udder and the egg", () => {
  const pink = ([r, g, b, a]: number[]) => a === 255 && r > 220 && g > 120 && g < 200 && b > 120 && b < 205;
  const pale = ([r, g, b, a]: number[]) => a === 255 && r > 200 && g > 220 && b > 205;
  for (const kind of ["bo", "de"] as const) {
    for (const age of ["lon", "gia"] as const) {
      const { hand } = jobFrame(`sua_${kind}`, 0, kind);
      assert.ok(near(animalSet(kind, age, { milk: true }), "side0", hand!, 3, pink), `${kind} ${age}`);
    }
  }
  for (const kind of ["ga", "vit"] as const) {
    const { hand } = jobFrame("trung", 1, kind);
    assert.ok(near(animalSet(kind, "lon"), "nest", hand!, 3, pale), kind);
  }
});

test("the layout uses real props and stays inside the area", () => {
  const { flat, fences, lamps, extras, homes, troughs, mill, scale, truck, sacks } = LIVESTOCK_LAYOUT;
  const named = [...flat, ...fences, ...lamps, ...extras, ...Object.values(homes)] as [PropFrame, number, number][];
  for (const [name] of named) assert.ok(PROP_FRAMES[name], name);
  const spots = [...named.map(([, x, y]) => [x, y]), ...Object.values(troughs), mill, scale, truck, ...sacks];
  for (const [x, y] of spots) assert.ok(x >= 0 && x <= 960 && y >= 0 && y <= 600, `${x}, ${y}`);
  assert.deepEqual(Object.keys(homes), Object.keys(troughs));
  assert.equal(WORK_SPOTS.truck.length, 2);
});
