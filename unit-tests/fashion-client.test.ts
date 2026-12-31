// Client rules of the wardrobe that need no browser: drawing a picture again while its art is missing, and what a
// purchase reports when only putting the thing on fails.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buyAndWear } from "../client/src/fashion/buyAndWear.ts";
import { REDRAW_MS, drawUntilComplete } from "../client/src/fashion/redraw.ts";
import type { FashionResult } from "../client/src/ui/WardrobePanel.ts";

const flush = () => new Promise<void>((r) => setImmediate(r));

test("a picture whose art failed is drawn again until it is complete, then left alone", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const answers = [false, new Error("offline"), true];
  let draws = 0;
  await drawUntilComplete(async () => {
    const a = answers[draws++];
    if (a instanceof Error) throw a;
    return a ?? true;
  }, () => false);
  assert.equal(draws, 1); // resolved after the first try
  t.mock.timers.tick(REDRAW_MS[0]! - 1);
  await flush();
  assert.equal(draws, 1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(draws, 2);
  t.mock.timers.tick(REDRAW_MS[1]!);
  await flush();
  assert.equal(draws, 3);
  t.mock.timers.tick(10 * 60_000);
  await flush();
  assert.equal(draws, 3);
});

test("the tries are limited, and a picture that is no longer wanted is not drawn again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let draws = 0;
  let stale = false;
  const draw = async () => (draws++, false);
  await drawUntilComplete(draw, () => stale);
  for (let i = 0; i < REDRAW_MS.length + 5; i++) {
    t.mock.timers.tick(60_000);
    await flush();
  }
  assert.equal(draws, 1 + REDRAW_MS.length);

  draws = 0;
  await drawUntilComplete(draw, () => stale);
  stale = true;
  t.mock.timers.tick(10 * 60_000);
  await flush();
  assert.equal(draws, 1);
});

test("bought but not put on (refused, no answer or an error) is still bought; a failed purchase never wears", async () => {
  const yes = async (): Promise<FashionResult> => ({ ok: true });
  const no = async (): Promise<FashionResult> => ({ ok: false, error: "failed" });
  const boom = async (): Promise<FashionResult> => {
    throw new Error("connection lost");
  };
  assert.deepEqual(await buyAndWear(yes, yes), { ok: true, worn: true });
  assert.deepEqual(await buyAndWear(yes, no), { ok: true, worn: false });
  assert.deepEqual(await buyAndWear(yes, boom), { ok: true, worn: false });

  let wears = 0;
  const refused = await buyAndWear(async () => ({ ok: false, error: "money" }), async () => (wears++, { ok: true }));
  assert.deepEqual(refused, { ok: false, error: "money" });
  assert.equal(wears, 0);
});
