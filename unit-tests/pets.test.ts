// Pet rules (T1): the walk is a pure function of (seed, time), plus the catalog entries of the pets.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
  PET_ATLAS,
  PET_COLUMNS,
  parsePetTileId,
  petLifePose,
  petLifeSlotSeconds,
  petTileId,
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

test("retired pet pieces (Pochi's house too) are not for sale but still resolve", () => {
  for (const kind of ["pet_cat_pochi", "pet_cage", "pet_house"]) {
    assert.ok(getDecorationDef(kind), "still resolves for saved pieces");
    assert.ok(getBuildTile(`decor_${kind}`), "still resolves for saved tiles");
    assert.ok(!decorationsForSale().some((d) => d.kind === kind));
    assert.ok(!buildTilesForSale().some((t) => t.kind === `decor_${kind}`));
  }
  assert.ok(BUILD_TILES.some((t) => t.kind === "decor_pet_house"));
});

// ---- atlas pets ----
const PRICES: Record<string, [string, number]> = {
  pet_corgi: ["Chó Corgi", 400],
  pet_rabbit: ["Thỏ trắng", 300],
  pet_red_panda: ["Gấu trúc đỏ", 600],
  pet_capybara: ["Capybara", 500],
  pet_penguin: ["Chim cánh cụt", 450],
  pet_reindeer: ["Tuần lộc", 500],
  pet_duckling: ["Vịt con", 250],
};
const LIFE_KINDS = Object.keys(PRICES);
const petDefOf = (kind: string) => getDecorationDef(kind)!.pet!;
const ROOM = { minX: -30, maxX: 200, minY: -200, maxY: 12 };

/** Width and height in a PNG's header. */
const pngSize = (rel: string) => {
  const b = readFileSync(new URL(`../client/public/${rel}`, import.meta.url));
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
};

test("the seven atlas pets are on sale in both catalogs, with their names, prices and pictures", () => {
  assert.deepEqual(DECORATION_CATALOG.filter((d) => d.pet?.life).map((d) => d.kind).sort(), [...LIFE_KINDS].sort());
  assert.deepEqual(decorationsForSale().filter((d) => d.category === "pets").map((d) => d.kind), LIFE_KINDS);
  for (const [kind, [label, price]] of Object.entries(PRICES)) {
    const def = getDecorationDef(kind)!;
    assert.equal(def.label, label);
    assert.equal(def.price, scaled(price));
    assert.equal(pngSize(def.image!).height, def.imageHeight, `${kind} is drawn at its own size`);
    const tile = buildTilesForSale().find((t) => t.kind === `decor_${kind}`);
    assert.equal(tile?.price, def.price);
    assert.equal(tile?.block, undefined, "a pet's cell stays walkable");
  }
  assert.ok(getBuildTile("decor_pet_house")!.block, "the cage still blocks");
});

test("every pet has its own atlas row and the picture has room for all frames", () => {
  const { columns, frameWidth, frameHeight, spacing, margin, heartRow } = PET_ATLAS;
  assert.deepEqual(LIFE_KINDS.map((k) => petDefOf(k).life!.row), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(heartRow, LIFE_KINDS.length);
  assert.deepEqual(pngSize(PET_ATLAS.sheet), {
    width: 2 * margin + columns * (frameWidth + spacing) - spacing,
    height: 2 * margin + (heartRow + 1) * (frameHeight + spacing) - spacing,
  });
});

test("petLifePose: same seed, time and room give the same pose; it stays in reach and inside the room", () => {
  for (const kind of LIFE_KINDS) {
    const def = petDefOf(kind);
    for (const seed of SEEDS) {
      for (let ms = 0; ms < 1_500_000; ms += 371) {
        const p = petLifePose(seed, ms, def, ROOM);
        assert.ok(p.dx >= ROOM.minX && p.dx <= ROOM.maxX && p.dy >= ROOM.minY && p.dy <= ROOM.maxY, `${kind} at ${ms}`);
        assert.ok(Math.hypot(p.dx, p.dy) <= def.roamRadius + 1e-6);
        assert.ok(Number.isInteger(p.column) && p.column >= 0 && p.column < PET_ATLAS.columns);
      }
      assert.deepEqual(petLifePose(seed, 1_766_500_000_123, def, ROOM), petLifePose(seed, 1_766_500_000_123, def, ROOM));
    }
  }
});

test("petLifePose never jumps: small steps in time move the pet at walking speed", () => {
  const def = petDefOf("pet_rabbit");
  for (const seed of SEEDS) {
    let last = petLifePose(seed, 0, def, ROOM);
    for (let ms = 20; ms < 900_000; ms += 20) {
      const p = petLifePose(seed, ms, def, ROOM);
      assert.ok(Math.hypot(p.dx - last.dx, p.dy - last.dy) <= def.speed * 0.02 + 1e-6, `seed ${seed} at ${ms}`);
      last = p;
    }
  }
});

test("petLifePose uses every pose: walks all four ways, stands, sits, naps and blinks", () => {
  const def = petDefOf("pet_corgi");
  const seen = new Set<string>();
  for (const seed of SEEDS) {
    for (let ms = 0; ms < 3_000_000; ms += 60) {
      const p = petLifePose(seed, ms, def);
      const next = petLifePose(seed, ms + 5, def);
      const { column } = p;
      if (p.mode === "sleep") {
        assert.ok(!p.moving && p.dx === 0 && p.dy === 0);
        assert.equal(column >= PET_COLUMNS.sleepLeft, p.facing === "left");
        assert.equal(p.flip, false, "the z's are never mirrored");
        seen.add(`sleep-${p.facing}`);
      } else if (p.mode === "walk") {
        const row = column < 4 ? "side" : column < 8 ? "front" : "back";
        const dx = next.dx - p.dx;
        const dy = next.dy - p.dy;
        if (next.mode === "walk" && Math.hypot(dx, dy) > 1e-6) {
          if (row === "side") assert.equal(p.flip, dx < 0);
          else assert.equal(row === "front", dy > 0);
        }
        seen.add(row === "side" ? `side-${p.facing}` : row);
      } else seen.add(column === PET_COLUMNS.sitBlink || column === PET_COLUMNS.standBlink ? `${p.mode}-blink` : p.mode);
    }
  }
  assert.deepEqual([...seen].sort(), ["back", "front", "side-left", "side-right", "sit", "sit-blink", "sleep-left", "sleep-right", "stand", "stand-blink"]);
  assert.ok(petLifeSlotSeconds(def) > 10);
});

test("pet tile ids go both ways and nothing else is accepted", () => {
  assert.deepEqual(parsePetTileId(petTileId(110, -25)), { cx: 110, cy: -25 });
  for (const bad of ["", "tile:", "tile:1", "tile:1,2,3", "tile:99999,1", "s:1,2", "d_1"]) assert.equal(parsePetTileId(bad), undefined);
});

test("petLifePose walks only as far as `limit` allows, and rests there", () => {
  const def = { roamRadius: 80, speed: 28, fps: 8 };
  const slot = petLifeSlotSeconds(def) * 1000;
  let stopped = 0;
  for (const seed of SEEDS) {
    for (let ms = 0; ms < slot * 20; ms += 100) {
      const free = petLifePose(seed, ms, def);
      const kept = petLifePose(seed, ms, def, undefined, (to) => (to.x > 20 ? { x: 20, y: (to.y * 20) / to.x } : to));
      assert.ok(kept.dx <= 20 + 1e-9, `seed ${seed} at ${ms}: ${kept.dx}`);
      if (free.dx > 20) stopped++;
      else if (free.dx < 0) assert.deepEqual(kept, free); // walks elsewhere are the same
      // A step per sample at most: it never jumps back from where it had to stop.
      const next = petLifePose(seed, ms + 100, def, undefined, (to) => (to.x > 20 ? { x: 20, y: (to.y * 20) / to.x } : to));
      assert.ok(Math.hypot(next.dx - kept.dx, next.dy - kept.dy) < 3, `seed ${seed} at ${ms}: jump`);
      // Nowhere to go at all: it stays home.
      const home = petLifePose(seed, ms, def, undefined, () => ({ x: 0, y: 0 }));
      assert.ok(home.dx === 0 && home.dy === 0 && !Number.isNaN(home.column));
    }
  }
  assert.ok(stopped > 0);
});
