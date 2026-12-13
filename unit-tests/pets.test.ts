// Pet rules (T1): the walk is a pure function of (seed, time), plus the catalog entries of the pets.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  BUILD_TILES,
  DECORATION_CATALOG,
  PET_ROAM_RADIUS,
  PET_SLEEP_AFTER_SECONDS,
  PET_WAKE_DIST,
  buildTilesForSale,
  decorationsForSale,
  getBuildTile,
  getDecorationDef,
  initPetState,
  stepPet,
  type PetState,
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

// ---- pet house cat state machine ----
const HOUSE_DEF = getDecorationDef("pet_house")!.pet!;
const HOUSE = HOUSE_DEF.house!;
const PD = { roamRadius: HOUSE_DEF.roamRadius, speed: HOUSE_DEF.speed, house: HOUSE };
const inFoot = (x: number, y: number) => x > HOUSE.foot.x && x < HOUSE.foot.x + HOUSE.foot.w && y > HOUSE.foot.y && y < HOUSE.foot.y + HOUSE.foot.h;
const run = (st: PetState, seconds: number, dist: number | null, onStep?: (p: ReturnType<typeof stepPet>) => void) => {
  for (let i = 0; i < seconds * 20; i++) {
    const p = stepPet(st, 50, dist, PD);
    onStep?.(p);
  }
};

test("house cat stays within 80 px and off the cage footprint", () => {
  for (const seed of SEEDS) {
    const st = initPetState(seed, HOUSE);
    run(st, 400, 120, (p) => {
      assert.ok(Math.hypot(p.dx, p.dy) <= PET_ROAM_RADIUS + 1e-6);
      assert.ok(!inFoot(p.dx, p.dy), `on the cage at ${p.dx},${p.dy}`);
    });
  }
});

test("house cat does not sleep while a player is within 150 px", () => {
  const st = initPetState(SEEDS[0], HOUSE);
  run(st, PET_SLEEP_AFTER_SECONDS * 3, 149, (p) => assert.equal(p.mode, "roam"));
});

test("house cat sleeps in front of the cage after 20 s alone, wakes at 90 px, then roams", () => {
  for (const seed of SEEDS) {
    const st = initPetState(seed, HOUSE);
    run(st, PET_SLEEP_AFTER_SECONDS - 1, null, (p) => assert.equal(p.mode, "roam"));
    let sawGo = false;
    run(st, 60, null, (p) => {
      if (p.mode === "go_sleep") sawGo = true;
      assert.ok(!inFoot(p.dx, p.dy));
    });
    assert.ok(sawGo || st.mode === "sleep");
    assert.equal(st.mode, "sleep");
    assert.equal(st.dx, HOUSE.sleep.dx);
    assert.equal(st.dy, HOUSE.sleep.dy);
    assert.ok(HOUSE.sleep.dy >= HOUSE.foot.y + HOUSE.foot.h);
    const p = stepPet(st, 50, PET_WAKE_DIST - 1, PD);
    assert.equal(p.mode, "wake");
    assert.equal(p.moving, false);
    let roamed = false;
    run(st, 10, PET_WAKE_DIST - 1, (q) => {
      if (q.mode === "roam") roamed = true;
    });
    assert.ok(roamed);
  }
});

test("a cat far from bed walks around the cage to sleep", () => {
  const st = initPetState(1, HOUSE);
  st.dx = 0;
  st.dy = -60; // behind the cage
  st.idleSeconds = PET_SLEEP_AFTER_SECONDS;
  run(st, 30, null, (p) => assert.ok(!inFoot(p.dx, p.dy)));
  assert.equal(st.mode, "sleep");
});

test("same seed gives the same walk", () => {
  const a = initPetState(7, HOUSE);
  const b = initPetState(7, HOUSE);
  for (let i = 0; i < 400; i++) assert.deepEqual(stepPet(a, 50, 120, PD), stepPet(b, 50, 120, PD));
});

test("retired pet pieces are not for sale; pet_house is, in Decorate and Build", () => {
  for (const kind of ["pet_cat_pochi", "pet_cage"]) {
    assert.ok(getDecorationDef(kind), "still resolves for saved pieces");
    assert.ok(getBuildTile(`decor_${kind}`), "still resolves for saved tiles");
    assert.ok(!decorationsForSale().some((d) => d.kind === kind));
    assert.ok(!buildTilesForSale().some((t) => t.kind === `decor_${kind}`));
  }
  assert.ok(decorationsForSale().some((d) => d.kind === "pet_house"));
  assert.ok(buildTilesForSale().some((t) => t.kind === "decor_pet_house"));
  assert.ok(BUILD_TILES.some((t) => t.kind === "decor_pet_house"));
});
