import assert from "node:assert/strict";
import { test } from "node:test";
import { mayShow } from "../client/src/scenes/offscreen.ts";

const VIEW = { x: 1000, y: 1000, right: 1960, bottom: 1600 };
type Fake = Record<string, unknown>;
const at = (x: number, y: number, more: Fake = {}): Fake => ({
  type: "Image", x, y, scaleX: 1, scaleY: 1, rotation: 0, visible: true, scrollFactorX: 1, scrollFactorY: 1,
  width: 100, height: 40, displayOriginX: 50, displayOriginY: 20, ...more,
});
const shows = (o: Fake) => mayShow(o as never, VIEW);
const drawing = (commandBuffer: number[], x = 0, y = 0) => at(x, y, { type: "Graphics", commandBuffer });

test("pictures: inside, touching the edge, and outside", () => {
  assert.equal(shows(at(1500, 1300)), true);
  assert.equal(shows(at(955, 1300)), true); // 5 px reach in
  assert.equal(shows(at(800, 1300)), false);
  assert.equal(shows(at(1500, 1700)), false);
});

test("origin, scale, mirroring and rotation count", () => {
  assert.equal(shows(at(950, 1300, { displayOriginX: 0 })), true);
  assert.equal(shows(at(860, 1300, { displayOriginX: 100 })), false);
  assert.equal(shows(at(860, 1300, { displayOriginX: 100, scaleX: -2 })), true); // turned over to the right
  assert.equal(shows(at(870, 1300, { displayOriginX: 100, flipX: true })), true); // unsure which way: drawn
  assert.equal(shows(at(500, 1300, { scaleX: 12 })), true);
  assert.equal(shows(at(1500, 920)), false);
  assert.equal(shows(at(1500, 920, { rotation: Math.PI / 2 })), true);
});

test("things fixed to the screen, unknown sizes and effects are always drawn", () => {
  assert.equal(shows(at(0, 0, { scrollFactorX: 0, scrollFactorY: 0 })), true);
  assert.equal(shows(at(0, 0, { type: "Blitter" })), true);
  assert.equal(shows(at(0, 0, { type: "ParticleEmitter" })), true);
  assert.equal(shows(at(0, 0, { hasPostPipeline: true })), true);
  assert.equal(shows(at(NaN, 1300)), true);
  assert.equal(shows(drawing([])), true);
});

test("containers reach as far as their visible children", () => {
  const box = (list: Fake[], more: Fake = {}) => at(700, 1300, { type: "Container", list, ...more });
  assert.equal(shows(box([at(0, 0)])), false);
  assert.equal(shows(box([at(0, 0), at(300, 0)])), true);
  assert.equal(shows(box([at(0, 0), at(300, 0, { visible: false })])), false);
  assert.equal(shows(box([at(150, 0)], { scaleX: 2 })), true);
  assert.equal(shows(box([at(0, 0), at(0, 0, { type: "Blitter" })])), true);
});

test("drawings: the box holds rectangles, arcs, paths and line widths, wherever the object is", () => {
  const commands = [6, 4, 0xffffff, 1, 3, 10, 20, 100, 50, 1, 0, 200, 40, 30, 0, 6.28, 0, 0, 5, -5, 0, 4, 60, 90, 9];
  // From -9 to 234 across and from -4 to 94 down; 32 px outside the view still count as seen.
  for (const [x, y, seen] of [[733, 1300, false], [734, 1300, true], [2001, 1300, true], [2002, 1300, false]] as const) assert.equal(shows(drawing(commands, x, y)), seen, `x ${x}`);
  for (const [x, y, seen] of [[1500, 873, false], [1500, 874, true], [1500, 1636, true], [1500, 1637, false]] as const) assert.equal(shows(drawing(commands, x, y)), seen, `y ${y}`);
  assert.equal(shows(drawing(commands, 700, 1300)), false);
  assert.equal(shows(drawing(commands, 800, 1300)), true);
  assert.equal(shows(drawing([16, 900, 0, ...commands], 700, 1300)), true); // moves its own origin: drawn
  assert.equal(shows(drawing([], 0, 0)), true); // empty: not measurable, drawn
});

test("dressed characters: alone, mirrored as a pair, lying in bed", () => {
  // A composed frame: 72 x 88 with its own pivot between the feet.
  const body = (more: Fake = {}) => at(0, 28, { type: "Sprite", width: 72, height: 88, displayOriginX: 36, displayOriginY: 84, ...more });
  const player = (x: number, y: number, ...list: Fake[]) => at(x, y, { type: "Container", list });
  assert.equal(shows(player(970, 1300, body())), true);
  assert.equal(shows(player(900, 1300, body())), false);
  // The pair stands beside the player whose own sprite is hidden; a negative scale turns it to the other side.
  const pair = (scaleX: number) => body({ x: 20, width: 140, displayOriginX: 36, scaleX });
  assert.equal(shows(player(870, 1300, body({ visible: false }), pair(1))), true);
  assert.equal(shows(player(2050, 1300, body({ visible: false }), pair(-1))), true);
  assert.equal(shows(player(850, 1300, body({ visible: false }), pair(-1))), false);
  assert.equal(shows(player(1500, 1680, body({ x: 11, y: 14, rotation: -Math.PI / 2 }))), true);
});
