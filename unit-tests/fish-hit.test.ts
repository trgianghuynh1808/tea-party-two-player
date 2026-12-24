// Where a hook counts as touching a fish, against the opaque pixels of the swim strips. Pure: no browser, no server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import {
  FISH,
  FISH_BODIES,
  FISH_SLICE,
  HOOK_PAD,
  HOOK_RADIUS,
  HOOK_SPEED,
  fishMouth,
  hookTouches,
  sweepTouch,
} from "../shared/src/fishing.ts";
import { FISH_ART, FISH_SWIM_FRAMES, VIP_SPRITES, VIP_SWIM_FRAMES } from "../client/src/scenes/pondArt.ts";

const PUBLIC = fileURLToPath(new URL("../client/public/", import.meta.url));
const SPECIES = FISH.filter((f) => !f.vip);
const VIPS = FISH.filter((f) => f.vip);

/** Alpha channel of an 8-bit RGBA PNG without interlacing (what build_fishing_art.py writes). */
function readAlpha(file: string): { width: number; alpha: Uint8Array } {
  const png = readFileSync(PUBLIC + file);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.deepEqual([png[24], png[25], png[28]], [8, 6, 0], `${file} must be 8-bit RGBA, not interlaced`);
  const data: Buffer[] = [];
  for (let p = 8; p < png.length; p += 12 + png.readUInt32BE(p)) {
    if (png.toString("latin1", p + 4, p + 8) === "IDAT") data.push(png.subarray(p + 8, p + 8 + png.readUInt32BE(p)));
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 4;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? out[y * stride + x - 4] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const corner = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4] : 0;
      const guess = left + up - corner;
      const [dl, du, dc] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter];
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x] + predicted;
    }
  }
  return { width, alpha: out.filter((_, i) => i % 4 === 3) };
}

/** Frame size, frame count and display scale of any strip. */
function stripOf(id: string) {
  const vip = VIP_SPRITES[id];
  if (vip) return { width: vip.frame.width, height: vip.frame.height, frames: VIP_SWIM_FRAMES, scale: vip.height / vip.frame.height };
  const art = FISH_ART[id];
  return { width: art.frameWidth, height: art.frameHeight, frames: FISH_SWIM_FRAMES, scale: art.scale };
}

/** Opaque pixels of every frame of a strip as world-px centres from the fish's centre, nose right. */
function bodyPixels(id: string): { x: number; y: number }[] {
  const { width: frameWidth, height: frameHeight, frames, scale } = stripOf(id);
  const { width, alpha } = readAlpha(`assets/fish/${id}_swim.png`);
  const seen = new Map<number, { x: number; y: number }>();
  for (let frame = 0; frame < frames; frame++) {
    for (let y = 0; y < frameHeight; y++) {
      for (let x = 0; x < frameWidth; x++) {
        if (alpha[y * width + frame * frameWidth + x] === 0) continue;
        seen.set(y * frameWidth + x, { x: (x + 0.5 - frameWidth / 2) * scale, y: (y + 0.5 - frameHeight / 2) * scale });
      }
    }
  }
  return [...seen.values()];
}

const PIXELS = new Map(FISH.map((f) => [f.id, bodyPixels(f.id)]));

test("the body table matches the pixels of every swim strip", () => {
  assert.deepEqual(Object.keys(FISH_BODIES).sort(), FISH.map((f) => f.id).sort());
  for (const { id } of FISH) {
    const pixels = PIXELS.get(id)!;
    const half = stripOf(id).scale / 2;
    // A VIP's strip is scaled down: its edges fall between px and are rounded outwards.
    const out = (v: number, round: (n: number) => number) => round(Number(v.toFixed(6))) + 0;
    const lo = Math.min(...pixels.map((p) => p.x)) - half;
    const left = VIP_SPRITES[id] ? out(lo, Math.floor) : lo;
    const right = Math.max(...pixels.map((p) => p.x)) + half;
    const slices: [number, number][] = [];
    for (let x = left; x < right; x += FISH_SLICE) {
      const ys = pixels.filter((p) => p.x + half > x + 1e-6 && p.x - half < x + FISH_SLICE - 1e-6).map((p) => p.y);
      slices.push([out(Math.min(...ys) - half, Math.floor), out(Math.max(...ys) + half, Math.ceil)]);
    }
    assert.deepEqual(FISH_BODIES[id], { left, slices }, `${id} should be: { left: ${left}, slices: ${JSON.stringify(slices)} }`);
  }
});

for (const { id, name } of FISH) {
  for (const dir of [1, -1]) {
    test(`${name} facing ${dir > 0 ? "right" : "left"}: every point of the drawn body is a touch, points clear of it are not`, () => {
      const pixels = PIXELS.get(id)!;
      for (const p of pixels) assert.ok(hookTouches(id, dir, p.x * dir, p.y), `body point ${p.x},${p.y}`);

      // Head, middle and tail by name, on the body's own middle line.
      const { left, slices } = FISH_BODIES[id];
      const right = left + slices.length * FISH_SLICE;
      const midY = (i: number) => (slices[i][0] + slices[i][1]) / 2;
      assert.ok(hookTouches(id, dir, (right - 3) * dir, midY(slices.length - 1)), "head");
      assert.ok(hookTouches(id, dir, 0, 0), "middle");
      assert.ok(hookTouches(id, dir, (left + 3) * dir, midY(0)), "tail");

      // Well past the nose, the tail, the back and the belly.
      const top = Math.min(-HOOK_RADIUS, ...slices.map((s) => s[0]));
      const bottom = Math.max(HOOK_RADIUS, ...slices.map((s) => s[1]));
      const clear = HOOK_PAD + 2;
      assert.ok(!hookTouches(id, dir, (right + clear) * dir, 0), "past the nose");
      assert.ok(!hookTouches(id, dir, (left - clear) * dir, 0), "past the tail");
      assert.ok(!hookTouches(id, dir, 0, top - clear), "above");
      assert.ok(!hookTouches(id, dir, 0, bottom + clear), "below");
      // Anywhere around: a touch is never far from something drawn (or from the centre).
      for (let x = left - 30; x <= right + 30; x += 3) {
        for (let y = top - 30; y <= bottom + 30; y += 3) {
          if (!hookTouches(id, dir, x * dir, y) || Math.hypot(x, y) <= HOOK_RADIUS) continue;
          const gap = Math.min(...pixels.map((p) => Math.hypot(p.x - x, p.y - y)));
          assert.ok(gap <= 14, `${x},${y} is ${gap.toFixed(1)} px from the body`);
        }
      }
    });
  }
}

test("no fish is harder to touch than before", () => {
  for (const { id } of FISH) {
    for (const dir of [1, -1]) {
      for (let x = -70; x <= 70; x += 2) {
        for (let y = -70; y <= 70; y += 2) {
          if (Math.hypot(x, y) <= HOOK_RADIUS) assert.ok(hookTouches(id, dir, x, y), `${id} ${x},${y}`);
        }
      }
    }
  }
});

test("the facing matters: a point on the shark's nose is not a touch when it faces the other way", () => {
  const { left, slices } = FISH_BODIES.ca_map;
  const tailFin = { x: left + 2, y: slices[0][0] };
  assert.ok(hookTouches("ca_map", 1, tailFin.x, tailFin.y));
  assert.ok(!hookTouches("ca_map", -1, tailFin.x, tailFin.y));
});

test("a long tick does not let the hook jump over a fish, sinking or rising, at any point of its body", () => {
  for (const { id, speed } of FISH) {
    const { left, slices } = FISH_BODIES[id];
    for (const dir of [1, -1]) {
      for (const tick of [1 / 60, 0.25, 1]) {
        const hook = HOOK_SPEED * tick;
        const swum = speed * tick * dir;
        for (const [i, [top, bottom]] of slices.entries()) {
          const x = (left + (i + 0.5) * FISH_SLICE) * dir;
          const y = (top + bottom) / 2;
          for (const way of [1, -1]) {
            // The hook crosses this point of the body halfway through the tick, while the fish swims.
            const from = { x: x + swum / 2, y: y - (way * hook) / 2 };
            const to = { x: x - swum / 2, y: y + (way * hook) / 2 };
            assert.ok(sweepTouch(id, dir, from, to), `${id} slice ${i} tick ${tick}`);
          }
        }
      }
    }
  }
  // Both ends are clear of the eel, so only the path in between can touch it.
  assert.ok(!hookTouches("luon", 1, 30, -80) && !hookTouches("luon", 1, 30, 80));
  assert.ok(sweepTouch("luon", 1, { x: 30, y: -80 }, { x: 30, y: 80 }));
  assert.equal(sweepTouch("luon", 1, { x: 80, y: -80 }, { x: 80, y: 80 }), undefined);
});

test("the mouth is at the nose end of the body", () => {
  for (const { id } of SPECIES) {
    const mouth = fishMouth(id)!;
    const gap = Math.min(...PIXELS.get(id)!.map((p) => Math.hypot(p.x - mouth.x, p.y - mouth.y)));
    assert.ok(mouth.x > 15 && gap <= HOOK_PAD, `${id} mouth ${mouth.x},${mouth.y} is ${gap.toFixed(1)} px off`);
  }
  for (const { id } of VIPS) assert.equal(fishMouth(id), undefined);
});
