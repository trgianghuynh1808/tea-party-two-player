// Weather clock rules (T3): odd slot values must never break the look lookup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { WEATHER_LOOKS, isRaining, weatherKey, weatherLabel, weatherOfSlot } from "@boba/shared";

const ODD = [NaN, undefined as unknown as number, Infinity, -Infinity];
const range: number[] = [];
for (let s = -20; s <= 20; s++) range.push(s);

test("odd slot values count as spring day", () => {
  for (const s of ODD) assert.deepEqual(weatherOfSlot(s), { season: "spring", phase: "day" });
});

test("every slot has a look", () => {
  for (const s of [...range, ...ODD]) assert.ok(WEATHER_LOOKS[weatherKey(s)], `slot ${String(s)}`);
});

test("known slots", () => {
  assert.equal(weatherKey(2995135), "winter_night");
  assert.equal(weatherKey(2995136), "spring_day");
  assert.equal(weatherKey(-1), "winter_night");
});

test("rain only in spring_night", () => {
  assert.equal(isRaining(NaN), false);
  for (const s of range) assert.equal(isRaining(s), weatherKey(s) === "spring_night", `slot ${s}`);
});

test("weatherLabel does not throw on NaN", () => {
  assert.equal(typeof weatherLabel(NaN), "string");
});
