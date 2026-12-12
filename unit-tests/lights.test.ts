// Data sanity tests for the night glow of lamp-like decorations. Pure, no client code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DECORATION_CATALOG } from "../shared/src/decor.ts";
import { DECOR_LIGHTS, LIGHT_MAX_RADIUS, decorLight } from "../shared/src/lights.ts";

test("every lit kind exists in the catalog", () => {
  const kinds = new Set(DECORATION_CATALOG.map((d) => d.kind));
  for (const kind of Object.keys(DECOR_LIGHTS)) assert.ok(kinds.has(kind), `unknown kind ${kind}`);
});

test("light values are within range", () => {
  for (const [kind, l] of Object.entries(DECOR_LIGHTS)) {
    assert.ok(l.radius > 0 && l.radius <= LIGHT_MAX_RADIUS, `${kind} radius`);
    assert.ok(l.strength > 0 && l.strength <= 1, `${kind} strength`);
    assert.ok(l.headY >= 0 && l.headY <= 1, `${kind} headY`);
    assert.ok(Number.isInteger(l.color) && l.color >= 0 && l.color <= 0xffffff, `${kind} color`);
  }
});

test("decorLight returns undefined for an unknown kind", () => {
  assert.equal(decorLight("không_tồn_tại"), undefined);
  assert.equal(decorLight("toString"), undefined);
  assert.equal(decorLight("lamp"), DECOR_LIGHTS.lamp);
});
