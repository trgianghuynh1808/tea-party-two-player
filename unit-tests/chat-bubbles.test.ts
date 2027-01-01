// Places of the speech bubbles with a full room: chosen every frame, so cheap, and steady while nobody moves.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { before, test } from "node:test";
import type { BubbleBox, Figure, Rect, Spot } from "../client/src/ui/ChatBubbles.ts";

// The page's measuring needs a browser (and Phaser); the places don't.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith("/forceLandscape") ? { url: "data:text/javascript,export const layoutRect = () => undefined;", shortCircuit: true } : next(specifier, context),
});
let placeBubbles: typeof import("../client/src/ui/ChatBubbles.ts").placeBubbles;
before(async () => void ({ placeBubbles } = await import("../client/src/ui/ChatBubbles.ts")));

const CANVAS: Rect = { left: 0, top: 0, right: 844, bottom: 528 };
const HUD: Rect[] = [
  { left: 4, top: 4, right: 190, bottom: 50 },
  { left: 600, top: 440, right: 840, bottom: 520 },
];
type Speaker = { bubble: BubbleBox; figure: Figure };

const figureAt = (x: number, y: number): Figure => ({ x, left: x - 24, right: x + 24, top: y - 40, bottom: y + 30 });
const speakerAt = (x: number, y: number, width = 120, height = 30): Speaker => ({ bubble: { width, height }, figure: figureAt(x, y) });
const place = (speaking: Speaker[]) => placeBubbles(speaking, speaking.map((s) => s.figure), HUD, CANVAS);
const settle = (speaking: Speaker[], places: Spot[]) => speaking.forEach((s, i) => (s.bubble.spot = places[i]!.id));
const meet = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Always the same row of numbers in 0..1. */
const numbers = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function crowd(next: () => number, spread: number): Speaker[] {
  const [cx, cy] = [200 + next() * 440, 170 + next() * 200];
  return Array.from({ length: 5 }, () => speakerAt(cx + (next() - 0.5) * spread, cy + (next() - 0.5) * spread * 0.6, 60 + next() * 160, next() < 0.5 ? 30 : 48));
}

test("someone alone has the bubble over the head; two side by side keep theirs apart", () => {
  assert.equal(place([speakerAt(400, 300)])[0]!.id, "above0");
  const two = [speakerAt(400, 300, 200), speakerAt(440, 300, 200)];
  const [a, b] = place(two);
  assert.ok(!meet(a!, b!));
  for (const spot of [a!, b!]) for (const { figure } of two) assert.ok(!meet(spot, figure));
});

test("five in a row: no bubble covers another one or anybody", () => {
  const five = [0, 1, 2, 3, 4].map((i) => speakerAt(260 + i * 70, 300));
  const places = place(five);
  places.forEach((spot, i) => {
    for (const other of places.slice(i + 1)) assert.ok(!meet(spot, other), `${spot.id} / ${other.id}`);
    for (const { figure } of five) assert.ok(!meet(spot, figure), spot.id);
  });
});

test("nobody moves: the bubbles stay where they are from the first frame on", () => {
  const next = numbers(7);
  for (let scene = 0; scene < 60; scene++) {
    const five = crowd(next, [60, 160, 500][scene % 3]!);
    const first = place(five);
    for (let frame = 0; frame < 30; frame++) {
      settle(five, first);
      assert.deepEqual(place(five).map((s) => s.id), first.map((s) => s.id), `scene ${scene}, frame ${frame}`);
    }
  }
});

test("small steps to and fro don't make the bubbles jump to and fro", () => {
  const next = numbers(11);
  for (let scene = 0; scene < 60; scene++) {
    const five = crowd(next, 160);
    const home = five.map((s) => s.figure);
    let ids = "";
    let changes = 0;
    for (let frame = 0; frame < 120; frame++) {
      five.forEach((s, i) => (s.figure = figureAt(home[i]!.x + (frame % 2), home[i]!.top + 40)));
      const places = place(five);
      settle(five, places);
      const now = places.map((s) => s.id).join();
      if (frame && now !== ids) changes++;
      ids = now;
    }
    assert.ok(changes <= 2, `scene ${scene}: ${changes} changes`);
  }
});

test("five bubbles in a crowd are placed within a small part of a frame", (t) => {
  const next = numbers(3);
  const scenes = Array.from({ length: 200 }, () => crowd(next, 60));
  for (const s of scenes) place(s); // warm up
  const times = scenes.map((s) => {
    const start = performance.now();
    place(s);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  t.diagnostic(`median ${times[100]!.toFixed(3)} ms, 95% ${times[190]!.toFixed(3)} ms`);
  // Some 0.2 ms; trying every combination took 2.4 ms here and up to 17. The median: other tests run beside this one.
  assert.ok(times[100]! < 1.5, `${times[100]} ms`);
});
