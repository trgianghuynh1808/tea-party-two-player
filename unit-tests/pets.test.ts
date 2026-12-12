// Pet rules (T1): the walk is a pure function of (seed, time), plus the catalog entries of the pets.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  DECORATION_CATALOG,
  PET_REST_FAR_SECONDS,
  PET_REST_HOME_SECONDS,
  petPose,
  petSeedOf,
  scaled,
} from "@boba/shared";

const DEF = { roamRadius: 80, speed: 28 };
const SLOT_S = PET_REST_HOME_SECONDS + PET_REST_FAR_SECONDS + (2 * DEF.roamRadius) / DEF.speed;
const SEEDS = ["a", "b", "pet-1", "decor-42", "x9"].map(petSeedOf);

test("petPose stays inside the roam radius", () => {
  for (const seed of SEEDS) {
    for (let ms = 0; ms < 3_000_000; ms += 733) {
      const p = petPose(seed, ms, DEF);
      assert.ok(Math.hypot(p.dx, p.dy) <= DEF.roamRadius + 1e-6, `seed ${seed} at ${ms}`);
    }
  }
});

test("petPose is deterministic and seeds differ", () => {
  for (const seed of SEEDS) {
    assert.deepEqual(petPose(seed, 123_456, DEF), petPose(seed, 123_456, DEF));
  }
  let differ = 0;
  for (let ms = 0; ms < 600_000; ms += 5_000) {
    const a = petPose(SEEDS[0], ms, DEF);
    const b = petPose(SEEDS[1], ms, DEF);
    if (a.dx !== b.dx || a.dy !== b.dy) differ++;
  }
  assert.ok(differ > 10, `only ${differ} samples differ`);
});

test("each cycle rests at home and ends exactly at home", () => {
  for (const seed of SEEDS) {
    for (let cycle = 0; cycle < 6; cycle++) {
      const start = cycle * SLOT_S * 1000;
      const rest = petPose(seed, start + 500, DEF);
      assert.equal(rest.dx, 0);
      assert.equal(rest.dy, 0);
      assert.equal(rest.moving, false);
      const end = petPose(seed, start + SLOT_S * 1000 - 1, DEF);
      assert.ok(Math.hypot(end.dx, end.dy) < 1e-9, `end of cycle ${cycle} seed ${seed}`);
      assert.equal(end.moving, false);
    }
  }
});

test("facing follows the walk direction", () => {
  let walking = 0;
  for (const seed of SEEDS) {
    for (let ms = 0; ms < 600_000; ms += 100) {
      const p = petPose(seed, ms, DEF);
      if (!p.moving) continue;
      const next = petPose(seed, ms + 20, DEF);
      const ddx = next.dx - p.dx;
      if (Math.abs(ddx) < 1e-6 || !next.moving) continue;
      walking++;
      assert.equal(p.facing, ddx > 0 ? "right" : "left", `seed ${seed} at ${ms}`);
    }
  }
  assert.ok(walking > 100);
});

test("pet catalog entries", () => {
  const cat = DECORATION_CATALOG.find((d) => d.kind === "pet_cat_pochi");
  const cage = DECORATION_CATALOG.find((d) => d.kind === "pet_cage");
  assert.ok(cat && cage);
  assert.equal(cat.category, "pets");
  assert.equal(cage.category, "pets");
  assert.ok(cat.pet);
  assert.equal(cat.price, scaled(300));
  assert.equal(cage.price, scaled(50));
  for (const rel of [cat.image, cage.image, cat.pet.sheet]) {
    assert.ok(rel && existsSync(new URL(`../client/public/${rel}`, import.meta.url)), `missing ${rel}`);
  }
});
