// Names over the heads of people standing close: every one readable, steady, and untouched when there is room.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeNames, BELOW, shortenName, SHORT_NAME_WIDTH, type NameBox, type View } from "../client/src/scenes/nameRows.ts";

const H = 20;
const OPEN: View = { top: -1000, hud: [] };
const box = (x: number, y = 0, fullWidth = 130): NameBox => ({
  x, y, belowY: y + 90, height: H, fullWidth, shortWidth: Math.min(fullWidth, SHORT_NAME_WIDTH), aboveWidth: 0, aboveHeight: 0, row: 0, short: false,
});
const width = (n: NameBox) => (n.short ? n.shortWidth : n.fullWidth);
const yOf = (n: NameBox) => (n.row === BELOW ? n.belowY : n.y - n.row * H);
/** Pairs of which one covers the other by more than a few px. */
const unreadable = (names: NameBox[]) =>
  names.flatMap((a, i) =>
    names.slice(i + 1).filter((b) => Math.abs(a.x - b.x) < (width(a) + width(b)) / 2 && Math.abs(yOf(a) - yOf(b)) < H * 0.6),
  ).length;
const state = (names: NameBox[]) => names.map((n) => `${n.row}${n.short ? "s" : ""}`).join();
const numbers = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test("with room between them nothing changes", () => {
  for (const names of [[], [box(0)], [box(0), box(140)], [box(0), box(10, 30)], [box(0, 0, 40), box(48, 0, 40), box(96, 0, 40)]]) {
    arrangeNames(names, OPEN);
    assert.ok(names.every((n) => n.row === 0 && !n.short));
  }
});

test("two side by side: one goes up a row, both keep the whole name", () => {
  const two = [box(0), box(48)];
  arrangeNames(two, OPEN);
  assert.deepEqual(two.map((n) => n.row).sort(), [0, 1]);
  assert.ok(two.every((n) => !n.short));
});

test("five long names 48 px apart take two rows, in whatever order they joined", () => {
  for (const order of [[0, 1, 2, 3, 4], [2, 0, 4, 1, 3], [0, 3, 1, 2, 4]]) {
    const five = order.map((i) => box(i * 48));
    arrangeNames(five, { top: -2 * H, hud: [] });
    assert.equal(unreadable(five), 0);
    assert.equal(Math.max(...five.map((n) => n.row)), 1);
    assert.equal(five.filter((n) => n.row).length, 2);
  }
});

test("five on one spot are all readable", () => {
  const five = [0, 1, 2, 3, 4].map((i) => box(i));
  arrangeNames(five, OPEN);
  assert.equal(unreadable(five), 0);
});

test("no room over the heads (the HUD, the edge of the view): names go under the feet, but nobody's who stands alone", () => {
  const hud = [{ left: 40, right: 160, top: -60, bottom: -6 }];
  for (const view of [{ top: -1000, hud }, { top: -15, hud: [] }]) {
    const five = [0, 1, 2, 3, 4].map((i) => box(i * 48));
    arrangeNames(five, view);
    assert.equal(unreadable(five), 0);
    assert.ok(five.some((n) => n.row === BELOW));
    for (const n of five) if (n.row > 0) assert.ok(view.hud.length && Math.abs(n.x - 100) >= 60 + width(n) / 2);
    const one = [box(100)];
    arrangeNames(one, view);
    assert.equal(one[0]!.row, 0);
  }
});

test("a name makes room for the drink shown over the one below it", () => {
  const two = [{ ...box(0), aboveWidth: 90, aboveHeight: 18 }, box(40)];
  arrangeNames(two, OPEN);
  const [a, b] = two.map(yOf);
  assert.ok(a! < b! ? b! - a! >= H * 0.6 : a! - b! >= 18 + H * 0.6);
});

test("walking past somebody: up once, down once, no swapping on the way", () => {
  for (const dy of [0, 6, -6]) {
    const two = [box(0), box(-300, dy)];
    const seen: string[] = [];
    for (let x = -300; x <= 300; x += 3) {
      two[1]!.x = x;
      arrangeNames(two, OPEN);
      assert.equal(unreadable(two), 0);
      if (seen.at(-1) !== state(two)) seen.push(state(two));
    }
    assert.equal(seen.length, 3, seen.join(" | "));
  }
});

test("random crowds: readable, steady at rest and against small steps to and fro", () => {
  const next = numbers(5);
  for (let scene = 0; scene < 300; scene++) {
    const spread = [40, 120, 300][scene % 3]!;
    const five = Array.from({ length: 5 }, () => box(next() * spread, next() * spread * 0.5, 30 + next() * 110));
    arrangeNames(five, OPEN);
    assert.equal(unreadable(five), 0, `scene ${scene}`);
    arrangeNames(five, OPEN);
    const home = five.map((n) => ({ x: n.x, y: n.y }));
    let changes = 0;
    let last = state(five);
    for (let frame = 0; frame < 60; frame++) {
      five.forEach((n, i) => Object.assign(n, { x: home[i]!.x + ((frame + i) % 2) * 2, y: home[i]!.y + (frame % 2) }));
      arrangeNames(five, OPEN);
      assert.equal(unreadable(five), 0);
      if (state(five) !== last) changes++;
      last = state(five);
    }
    assert.ok(changes <= 2, `scene ${scene}: ${changes} changes`);
  }
});

test("a crowd on the move is arranged within a small part of a frame", (t) => {
  const next = numbers(3);
  const five = Array.from({ length: 5 }, () => box(0));
  const times: number[] = [];
  for (let frame = 0; frame < 3000; frame++) {
    for (const n of five) {
      n.x += (next() - 0.5) * 8;
      n.y += (next() - 0.5) * 4;
    }
    const start = performance.now();
    arrangeNames(five, OPEN);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  t.diagnostic(`median ${times[1500]!.toFixed(4)} ms, 99% ${times[2970]!.toFixed(4)} ms`);
  assert.ok(times[1500]! < 0.3, `${times[1500]} ms`);
});

test("a long name is cut between letters, a short one stays", () => {
  const measure = (text: string) => text.length * 9;
  assert.equal(shortenName("Mai", SHORT_NAME_WIDTH, measure), "Mai");
  assert.equal(shortenName("Hoàng Minh Tuấn", 65, measure), "Hoàng…");
  assert.equal(shortenName("Ho\u0300a\u0300ng", 36, measure), "Ho\u0300…");
});
