// Five people in five different outfits: their art is loaded, recoloured and composed once, also in the largest clothes.
// No browser: the composer runs on stand-in canvases with the sizes and colours of the real files.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { BASES, FASHION_ITEMS, HAIR_COLORS, type Look } from "../shared/src/index.ts";
import { DEFAULT_ASSET_LIMITS, FashionAssets, type Manifest } from "../client/src/fashion/assets.ts";
import { FashionComposer, type FashionSheet } from "../client/src/fashion/composer.ts";

const DIR = "client/public/assets/fashion/";
const manifest = JSON.parse(readFileSync(`${DIR}manifest.json`, "utf8")) as Manifest;

interface Picture { width: number; height: number; /** ABGR words, as in image data. */ colors: number[] }
/** Size and palette of a PNG: all the cache depends on. */
function picture(png: Buffer): Picture {
  const at = png.indexOf("PLTE");
  const size = png.readUInt32BE(at - 4);
  const colors: number[] = [];
  for (let i = at + 4; i < at + 4 + size; i += 3) colors.push(((0xff << 24) | (png[i + 2]! << 16) | (png[i + 1]! << 8) | png[i]!) >>> 0);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), colors };
}

const loads: string[] = [];
let recoloured = 0;
class FakeCanvas {
  width = 0;
  height = 0;
  colors: number[] = [];
  getContext() {
    const nothing = () => undefined;
    return {
      save: nothing, restore: nothing, beginPath: nothing, rect: nothing, clip: nothing, translate: nothing, scale: nothing, fillRect: nothing,
      drawImage: (image: Picture) => void (image.colors.length && !this.colors.length && (this.colors = image.colors)),
      getImageData: () => {
        const data = new Uint32Array(this.width * this.height);
        data.set(this.colors);
        return { data: new Uint8ClampedArray(data.buffer) };
      },
      putImageData: () => void recoloured++, // only FashionAssets.tint does this
    };
  }
}

const KEYS = ["document", "fetch", "createImageBitmap"] as const;
const real = KEYS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
before(() => {
  const fakes = {
    document: { createElement: () => new FakeCanvas() },
    fetch: async (url: string) => {
      loads.push(url);
      return new Response(readFileSync(url.split("?")[0]!));
    },
    createImageBitmap: async (png: Blob) => picture(Buffer.from(await png.arrayBuffer())),
  };
  for (const key of KEYS) Object.defineProperty(globalThis, key, { value: fakes[key], configurable: true, writable: true });
});
after(() => {
  for (const [key, own] of real) {
    if (own) Object.defineProperty(globalThis, key, own);
    else Reflect.deleteProperty(globalThis, key);
  }
});

/** The `n`th largest clothes of every slot for person `n`, so no two share a file. */
function largestLooks(): Look[] {
  const bytes = (id: string) => {
    const { width, height } = picture(readFileSync(`${DIR}${manifest.items[id]!.files.f}.png`));
    return width * height;
  };
  const bySlot = new Map<string, string[]>();
  for (const { id, slot, npcOnly } of Object.values(FASHION_ITEMS)) if (!npcOnly) bySlot.set(slot, [...(bySlot.get(slot) ?? []), id]);
  for (const ids of bySlot.values()) ids.sort((a, b) => bytes(b) - bytes(a));
  return Array.from({ length: 5 }, (_, n): Look => {
    const items: Look["items"] = {};
    for (const [slot, ids] of bySlot) if (slot !== "ao" && slot !== "quan") items[slot as keyof Look["items"]] = ids[n % ids.length]!;
    return { base: BASES[n % BASES.length]!.id, hairColor: HAIR_COLORS[n % HAIR_COLORS.length]!.id, eyeColor: "nau", items };
  });
}

test("five people in the largest clothes: everything fits the cache and nothing is made twice while they stand", async (t) => {
  const assets = new FashionAssets(DIR);
  const composer = new FashionComposer(assets, { idleSheets: 6, idleBytes: 0 }); // the lightest graphics level
  await composer.preload();
  const looks = largestLooks();
  const sheets: FashionSheet[][] = looks.map(() => []);
  const retired: string[] = [];
  composer.onRetire.add((s) => retired.push(s.id));
  const dressed = Promise.withResolvers<void>();
  const handles = looks.map((look, i) => composer.acquire(look, "full", (s) => {
    sheets[i]!.push(s);
    if (sheets.every((list) => list.length)) dressed.resolve();
  }));
  await dressed.promise;
  const stats = composer.stats();
  const mb = (n: number) => (n / 1048576).toFixed(2);
  t.diagnostic(`atlases ${mb(stats.atlases)} of ${mb(DEFAULT_ASSET_LIMITS.atlasBytes)} MB, recoloured ${mb(stats.tinted)} of ${mb(DEFAULT_ASSET_LIMITS.tintedBytes)} MB, ${stats.sheets} sheets ${mb(stats.shownBytes)} MB`);
  assert.ok(sheets.every((list) => list.length === 1 && !list[0]!.missing.length && !list[0]!.standIn));
  assert.equal(new Set(loads).size, loads.length, "no file is loaded twice");
  // The body and the hair of each of them.
  assert.equal(recoloured, 10);
  assert.ok(stats.atlases < DEFAULT_ASSET_LIMITS.atlasBytes && stats.tinted < DEFAULT_ASSET_LIMITS.tintedBytes);

  // Standing for a while, one of them changing into the clothes already worn (the state is synced again).
  const loaded = loads.length;
  handles.forEach((h, i) => h.setLook(looks[i]!));
  await new Promise((r) => setTimeout(r, 700)); // longer than a replaced sheet is kept
  assert.deepEqual([loads.length, recoloured, retired.length, composer.stats().sheets], [loaded, 10, 0, 5]);
  assert.ok(sheets.every((list) => list.length === 1));

  // Ten pairs carry each other: new sheets, from the same art.
  for (let a = 0; a < 5; a++) {
    for (let b = a + 1; b < 5; b++) {
      const pair = Promise.withResolvers<FashionSheet>();
      const handle = composer.acquirePair("carry", looks[a]!, looks[b]!, pair.resolve);
      assert.deepEqual((await pair.promise).missing, []);
      handle.release();
    }
  }
  assert.deepEqual([loads.length, recoloured], [loaded, 10]);
  for (const h of handles) h.release();
});
