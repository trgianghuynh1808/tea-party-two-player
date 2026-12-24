// Graphics levels: which level a device uses, what each level may draw, when the "slow device" line shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_LEVEL,
  GRAPHICS_LEVELS,
  GRAPHICS_MENU,
  SlowFrameWatch,
  Ticker,
  gfx,
  graphicsLevel,
  onGraphicsChange,
  parseLevel,
  particleCount,
  setGraphicsLevel,
  type GraphicsConfig,
} from "../client/src/graphics.ts";
import { DEFAULT_COMPOSER_LIMITS } from "../client/src/fashion/composer.ts";
import { watchFrameRate } from "../client/src/ui/GraphicsPanel.ts";

/** Feed `seconds` of frames at `fps`; how many times the line was asked for. */
const feed = (watch: SlowFrameWatch, seconds: number, fps: number, busy = false) => {
  let told = 0;
  for (let i = 0; i < seconds * fps; i++) if (watch.frame(1000 / fps, busy)) told += 1;
  return told;
};

test("every device starts at Bình thường, a stored choice wins, nonsense does not", () => {
  assert.equal(DEFAULT_LEVEL, "normal");
  assert.equal(graphicsLevel(), "normal");
  for (const stored of [null, undefined, "", "vip", "toString", "__proto__"]) assert.equal(parseLevel(stored), "normal");
  for (const { id } of GRAPHICS_MENU) assert.equal(parseLevel(id), id);
});

test("a stored level is read on browsers without Object.hasOwn", () => {
  const own = Object.getOwnPropertyDescriptor(Object, "hasOwn")!;
  Reflect.deleteProperty(Object, "hasOwn");
  try {
    assert.equal(parseLevel("low"), "low");
    assert.equal(parseLevel("toString"), "normal");
  } finally {
    Object.defineProperty(Object, "hasOwn", own);
  }
});

test("with sessionStorage blocked the slow-device line still shows, once per visit", () => {
  let next: ((now: number) => void) | undefined;
  const stubs: Record<string, PropertyDescriptor> = {
    sessionStorage: { get: () => { throw new Error("SecurityError"); } },
    document: { value: { hidden: false } },
    requestAnimationFrame: { value: (cb: (now: number) => void) => ((next = cb), 1) },
    cancelAnimationFrame: { value: () => (next = undefined) },
  };
  const before = Object.keys(stubs).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  for (const [key, stub] of Object.entries(stubs)) Object.defineProperty(globalThis, key, { ...stub, configurable: true });
  try {
    let told = 0;
    // Two rooms in one visit, 20 slow seconds each.
    for (let room = 0; room < 2; room++) {
      next = undefined;
      const stop = watchFrameRate(() => false, () => (told += 1));
      for (let now = 50; now <= 20_000 && next; now += 50) {
        const step: (now: number) => void = next;
        next = undefined;
        step(now);
      }
      stop();
      assert.equal(told, 1);
    }
  } finally {
    for (const [key, own] of before) {
      if (own) Object.defineProperty(globalThis, key, own);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("the menu lists the four levels from light to heavy, and no number shrinks on the way up", () => {
  assert.deepEqual(GRAPHICS_MENU.map((m) => m.label), ["Siêu nhẹ", "Nhẹ", "Bình thường", "Đẹp"]);
  const order = GRAPHICS_MENU.map((m) => GRAPHICS_LEVELS[m.id]);
  for (const field of Object.keys(order[0]) as (keyof GraphicsConfig)[]) {
    for (let i = 1; i < order.length; i++) assert.ok(Number(order[i][field]) >= Number(order[i - 1][field]), `${field} at ${GRAPHICS_MENU[i].id}`);
  }
});

test("Siêu nhẹ draws no particles, beams, glows or moving background", () => {
  const { weatherMax, sunBeams, lampGlow, backgroundFps, noelFlakes, noelFlakesTouch, noelGlow } = GRAPHICS_LEVELS.ultra;
  assert.deepEqual([weatherMax, sunBeams, lampGlow, backgroundFps, noelFlakes, noelFlakesTouch, noelGlow], [0, 0, 0, 0, 0, 0, false]);
  assert.equal(particleCount(110, GRAPHICS_LEVELS.ultra), 0);
  assert.equal(particleCount(110, GRAPHICS_LEVELS.low), 30);
  assert.equal(particleCount(110, GRAPHICS_LEVELS.high), 110);
});

test("a new level is used at once and told only when it changes", () => {
  const seen: string[] = [];
  const off = onGraphicsChange((l) => seen.push(l));
  setGraphicsLevel("low");
  assert.equal(gfx(), GRAPHICS_LEVELS.low);
  setGraphicsLevel("low");
  off();
  setGraphicsLevel("normal");
  assert.deepEqual(seen, ["low"]);
});

test("the slow-device line: only after 6 slow seconds in a row, once, and never while busy", () => {
  assert.equal(feed(new SlowFrameWatch(), 60, 60), 0);
  assert.equal(feed(new SlowFrameWatch(), 5, 20), 0);
  assert.equal(feed(new SlowFrameWatch(), 60, 20), 1);
  assert.equal(feed(new SlowFrameWatch(), 60, 20, true), 0);

  const mixed = new SlowFrameWatch();
  for (let i = 0; i < 10; i++) assert.equal(feed(mixed, 4, 20) + feed(mixed, 2, 60), 0);

  const paused = new SlowFrameWatch();
  assert.equal(feed(paused, 5, 20), 0);
  assert.equal(paused.frame(30_000), false); // the tab was hidden
  assert.equal(feed(paused, 5, 20), 0);
});

test("the background ticker keeps its rate at any frame rate and stops at 0", () => {
  for (const fps of [60, 144]) {
    const ticker = new Ticker();
    let runs = 0;
    for (let i = 0; i < fps * 10; i++) if (ticker.due(1 / fps, 12)) runs += 1;
    assert.ok(Math.abs(runs - 120) <= 2, `${runs} runs at ${fps} fps`);
  }
  assert.equal(new Ticker().due(1, 0), false);
});

test("Bình thường keeps the whole Noel scene: 90 flakes on a computer, 36 on a touch screen, glows and blinking", () => {
  const { noelFlakes, noelFlakesTouch, noelGlow, noelTwinkle } = GRAPHICS_LEVELS.normal;
  assert.deepEqual([noelFlakes, noelFlakesTouch, noelGlow, noelTwinkle], [90, 36, true, true]);
});

test("character sheets nobody wears follow the level in use", () => {
  const before = graphicsLevel();
  for (const { id } of GRAPHICS_MENU) {
    setGraphicsLevel(id);
    assert.equal(DEFAULT_COMPOSER_LIMITS.idleBytes, GRAPHICS_LEVELS[id].idleCharacterMB * 1024 * 1024, id);
  }
  setGraphicsLevel(before);
});
