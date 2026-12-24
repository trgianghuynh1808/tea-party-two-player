import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAYER_SPEED, POSITION_SEND_INTERVAL_MS as SEND } from "@boba/shared";
import { REMOTE_INTERP_DELAY_MS as DELAY, positionAt, pushSample, type PositionSample } from "../client/src/scenes/remoteMotion.ts";

const FRAME = 1000 / 60;
/** How far someone walks between two reports. */
const STEP = (PLAYER_SPEED * SEND) / 1000;

/** The x drawn on every frame from `from` to `to`, with position `x` arriving at `at`. */
function drawn(samples: PositionSample[], arrivals: { at: number; x: number }[], from: number, to: number): number[] {
  const out: number[] = [];
  const queue = [...arrivals];
  for (let now = from; now < to; now += FRAME) {
    while (queue.length && queue[0].at <= now) {
      const { at, x } = queue.shift()!;
      pushSample(samples, at, x, 0);
    }
    out.push(positionAt(samples, now - DELAY)!.x);
  }
  return out;
}
const steps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);

test("someone who stood still starts walking evenly: no jump, no pause", () => {
  const arrivals = Array.from({ length: 20 }, (_, i) => ({ at: 5000 + i * SEND, x: (i + 1) * STEP }));
  const xs = drawn([{ t: 0, x: 0, y: 0 }], arrivals, 4900, 5900);
  const moves = steps(xs);
  const perFrame = (PLAYER_SPEED * FRAME) / 1000;
  assert.ok(Math.max(...moves) < perFrame * 1.3, `largest step ${Math.max(...moves)}`);
  const first = moves.findIndex((d) => d > 0);
  assert.ok(first > 0);
  // Once off (gently: the first step takes the whole delay), the walk never stops again before the last report was reached.
  const walking = moves.slice(first + 1, first + Math.floor((19 * SEND) / FRAME));
  assert.ok(Math.min(...walking) > perFrame * 0.3, `smallest step ${Math.min(...walking)}`);
  assert.ok(Math.min(...walking.slice(8)) > perFrame * 0.7, `smallest step at full speed ${Math.min(...walking.slice(8))}`);
});

test("the start is drawn no later than the usual delay", () => {
  const samples = [{ t: 0, x: 0, y: 0 }];
  pushSample(samples, 5000, STEP, 0);
  assert.equal(positionAt(samples, 5000)!.x, STEP);
});

test("reports that arrive bunched up are walked through instead of skipped, at most 80 ms later", () => {
  const steady = Array.from({ length: 10 }, (_, i) => ({ at: 1000 + i * SEND, x: (i + 1) * STEP }));
  const late = Array.from({ length: 5 }, (_, i) => ({ at: 1700, x: (i + 11) * STEP })); // 250 ms without news
  const samples = [{ t: 990, x: 0, y: 0 }];
  const xs = drawn(samples, [...steady, ...late], 1000, 2200);
  assert.ok(Math.max(...steps(xs)) < STEP * 1.6, `largest step ${Math.max(...steps(xs))}`);
  assert.ok(Math.min(...steps(xs)) >= 0, "never walks back");
  const again = [{ t: 990, x: 0, y: 0 }];
  for (const { at, x } of [...steady, ...late]) pushSample(again, at, x, 0);
  assert.ok(again.every((s, i) => i === 0 || s.t >= again[i - 1].t));
  assert.ok(again.at(-1)!.t <= 1700 + 80);
  assert.equal(xs.at(-1), 15 * STEP);
});

test("a repeated position adds nothing", () => {
  const samples = [{ t: 0, x: 3, y: 4 }];
  pushSample(samples, 1000, 3, 4);
  assert.equal(samples.length, 1);
  assert.deepEqual(positionAt([], 0), undefined);
});
