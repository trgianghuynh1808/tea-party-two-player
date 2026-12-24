// Pet rules (T1): the walk is a pure function of (seed, time), plus the catalog entries of the pets.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BUILD_TILES,
  DECOR_ROOMS,
  DECORATION_CATALOG,
  PET_ROAM_RADIUS,
  PET_SLEEP_AFTER_SECONDS,
  PET_SIGHT_DIST,
  PET_SLEEP_SPREAD_SECONDS,
  PET_WAKE_SPREAD_SECONDS,
  petHasCompany,
  petSleepAfter,
  petWakeDelay,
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
  PET_HOME_FOOT,
  cellRect,
  houseRect,
  houseWalls,
  PET_TOUR_SECONDS,
  initPetLife,
  petHomeAt,
  petPorch,
  petTour,
  stepPetLife,
  type PetBounds,
  petTileId,
  petSeedOf,
  scaled,
} from "@boba/shared";

const DEF = { roamRadius: 80, speed: 28 };
const SLOT_S = PET_REST_HOME_SECONDS + PET_REST_FAR_SECONDS + (2 * DEF.roamRadius) / DEF.speed;
/** Somewhere in the open yard. */
const YARD_SPOT = (({ left, bottom }) => ({ x: left, y: bottom }))(cellRect(30, 20));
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
const run = (st: PetState, seconds: number, company: boolean, onStep?: (p: ReturnType<typeof stepPet>) => void) => {
  for (let i = 0; i < seconds * 20; i++) {
    const p = stepPet(st, 50, company, PD);
    onStep?.(p);
  }
};

test("house cat stays within 80 px and off the cage footprint", () => {
  for (const seed of SEEDS) {
    const st = initPetState(seed, HOUSE);
    run(st, 400, true, (p) => {
      assert.ok(Math.hypot(p.dx, p.dy) <= PET_ROAM_RADIUS + 1e-6);
      assert.ok(!inFoot(p.dx, p.dy), `on the cage at ${p.dx},${p.dy}`);
    });
  }
});

test("house cat does not sleep while it has company", () => {
  const st = initPetState(SEEDS[0], HOUSE);
  run(st, PET_SLEEP_AFTER_SECONDS * 3, true, (p) => assert.equal(p.mode, "roam"));
});

test("house cat sleeps in front of the cage after 20 s alone, wakes for company, then roams", () => {
  for (const seed of SEEDS) {
    const st = initPetState(seed, HOUSE);
    run(st, PET_SLEEP_AFTER_SECONDS - 1, false, (p) => assert.equal(p.mode, "roam"));
    let sawGo = false;
    run(st, 60, false, (p) => {
      if (p.mode === "go_sleep") sawGo = true;
      assert.ok(!inFoot(p.dx, p.dy));
    });
    assert.ok(sawGo || st.mode === "sleep");
    assert.equal(st.mode, "sleep");
    assert.equal(st.dx, HOUSE.sleep.dx);
    assert.equal(st.dy, HOUSE.sleep.dy);
    assert.ok(HOUSE.sleep.dy >= HOUSE.foot.y + HOUSE.foot.h);
    let p = stepPet(st, 50, true, PD);
    for (let s = 0.05; p.mode === "sleep"; s += 0.05) {
      assert.ok(s <= PET_WAKE_SPREAD_SECONDS + 0.1, `still asleep after ${s} s`);
      p = stepPet(st, 50, true, PD);
    }
    assert.equal(p.mode, "wake");
    assert.equal(p.moving, false);
    let roamed = false;
    run(st, 10, true, (q) => {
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
  run(st, 45, false, (p) => assert.ok(!inFoot(p.dx, p.dy)));
  assert.equal(st.mode, "sleep");
});

test("same seed gives the same walk", () => {
  const a = initPetState(7, HOUSE);
  const b = initPetState(7, HOUSE);
  for (let i = 0; i < 400; i++) assert.deepEqual(stepPet(a, 50, true, PD), stepPet(b, 50, true, PD));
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
    assert.deepEqual(pngSize(def.image!), { width: PET_ATLAS.homeWidth, height: PET_ATLAS.homeHeight }, `${kind}: as big as its empty home`);
    assert.equal(def.imageHeight, PET_ATLAS.homeHeight);
    // A new one takes the floor Pochi's cage takes.
    const cage = getDecorationDef("pet_house")!;
    assert.deepEqual([def.width, def.height], [cage.width, cage.height]);
    const tile = buildTilesForSale().find((t) => t.kind === `decor_${kind}`);
    assert.equal(tile?.price, def.price);
    assert.equal(tile?.block, undefined, "a pet's cell stays walkable");
  }
  assert.ok(getBuildTile("decor_pet_house")!.block, "the cage still blocks");
});

test("every pet has its own atlas row and the picture has room for all frames", () => {
  const { columns, frameWidth, frameHeight, spacing, margin, homeHeight } = PET_ATLAS;
  const { heartRow } = PET_ATLAS;
  assert.deepEqual(LIFE_KINDS.map((k) => petDefOf(k).life!.row), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(heartRow, LIFE_KINDS.length);
  assert.deepEqual(pngSize(PET_ATLAS.sheet), {
    width: 2 * margin + columns * (frameWidth + spacing) - spacing,
    height: petHomeAt(0).y + homeHeight + margin,
  });
  assert.equal(petHomeAt(0).y, margin + (heartRow + 1) * (frameHeight + spacing));
  assert.ok(petHomeAt(heartRow - 1).x + PET_ATLAS.homeWidth <= pngSize(PET_ATLAS.sheet).width);
});

test("petLifePose: same seed, time and room give the same pose; it stays in reach and inside the room", () => {
  for (const kind of LIFE_KINDS) {
    const def = petDefOf(kind);
    for (const seed of SEEDS) {
      const pose = tourPose(seed, kind, ROOM);
      for (let ms = 0; ms < 1_500_000; ms += 371) {
        const p = pose(ms);
        assert.ok(p.dx >= ROOM.minX && p.dx <= ROOM.maxX && p.dy >= ROOM.minY && p.dy <= ROOM.maxY, `${kind} at ${ms}`);
        assert.ok(Math.hypot(p.dx, p.dy) <= def.roamRadius + 1e-6);
        assert.ok(Number.isInteger(p.column) && p.column >= 0 && p.column < PET_ATLAS.columns);
      }
      assert.deepEqual(petLifePose(seed, 1_766_500_000_123, def, ROOM), petLifePose(seed, 1_766_500_000_123, def, ROOM));
    }
  }
});

/** petLifePose, keeping the round as the game does (planning it again for every sample takes minutes). */
function tourPose(seed: number, kind: string, room?: PetBounds) {
  let round = -1;
  let tour: ReturnType<typeof petTour>;
  return (ms: number) => {
    const now = Math.floor(ms / 1000 / PET_TOUR_SECONDS);
    if (now !== round) tour = petTour(seed, (round = now), petDefOf(kind), room);
    return petLifePose(seed, ms, petDefOf(kind), room, tour);
  };
}

/** Rooms around a home: open floor, a corner, the bottom edge (no floor in front), and a building beside it. */
const ROOMS: Record<string, PetBounds | undefined> = {
  open: undefined,
  corner: { minX: -30, maxX: 200, minY: -40, maxY: 200 },
  bottom: { minX: -200, maxX: 200, minY: -200, maxY: 0 },
  building: { minX: -200, maxX: 200, minY: -200, maxY: 200, walls: [{ x: 40, y: -100, w: 200, h: 160 }] },
  // In the yard cell right behind a building, and right beside one.
  behind: { minX: -600, maxX: 600, minY: -600, maxY: 600, walls: [{ x: -220, y: 4, w: 440, h: 200 }] },
  // Top row of the yard, a building right below.
  topRow: { minX: -600, maxX: 600, minY: -28, maxY: 1500, walls: [{ x: -100, y: 4, w: 320, h: 200 }] },
  beside: { minX: -600, maxX: 600, minY: -600, maxY: 600, walls: [{ x: 20, y: -140, w: 440, h: 200 }] },
};
const inHome = (x: number, y: number) =>
  x > PET_HOME_FOOT.x && x < PET_HOME_FOOT.x + PET_HOME_FOOT.w && y > PET_HOME_FOOT.y && y < PET_HOME_FOOT.y + PET_HOME_FOOT.h;
const inRoom = (x: number, y: number, b: PetBounds | undefined) =>
  !b || (x >= b.minX - 1e-6 && x <= b.maxX + 1e-6 && y >= b.minY - 1e-6 && y <= b.maxY + 1e-6 && !b.walls?.some((w) => x > w.x && x < w.x + w.w && y > w.y && y < w.y + w.h));

test("the tour goes around the home, stays in the room and off walls, never jumps, and mostly walks", () => {
  for (const kind of LIFE_KINDS) {
    const def = petDefOf(kind);
    for (const [name, room] of Object.entries(ROOMS)) {
      for (const seed of SEEDS) {
        const at = `${kind} ${name} ${seed}`;
        const pose = tourPose(seed, kind, room);
        let last = pose(0);
        let moving = 0;
        let rest = 0;
        let longest = 0;
        const n = 10 * PET_TOUR_SECONDS * 20;
        for (let i = 1; i <= n; i++) {
          const p = pose(i * 50);
          assert.ok(!inHome(p.dx, p.dy), `${at}: in its home at ${p.dx},${p.dy}`);
          assert.ok(inRoom(p.dx, p.dy, room), `${at}: outside at ${p.dx},${p.dy}`);
          assert.ok(Math.hypot(p.dx - last.dx, p.dy - last.dy) <= def.speed * 0.05 + 1e-6, `${at}: jump`);
          assert.notEqual(p.mode, "sleep");
          moving += +p.moving;
          rest = p.moving ? 0 : rest + 0.05;
          longest = Math.max(longest, rest);
          last = p;
        }
        assert.ok(moving / n >= 0.5, `${at}: moves ${moving / n}`);
        // The rest at the end of a round may run into nothing longer than one more second.
        assert.ok(longest <= 4.3, `${at}: rests ${longest} s`);
      }
    }
  }
});

test("a home with no floor around it keeps its pet on the porch", () => {
  const shut = { minX: -5, maxX: 5, minY: -32, maxY: 9 };
  const porch = petPorch(shut);
  for (let ms = 0; ms < 200_000; ms += 500) {
    const p = petLifePose(3, ms, petDefOf("pet_corgi"), shut);
    assert.deepEqual([p.dx, p.dy, p.moving], [porch.x, porch.y, false]);
  }
});

test("petLifePose uses every pose: walks all four ways, stands, sits and blinks", () => {
  const def = petDefOf("pet_corgi");
  assert.ok(def.life);
  const seen = new Set<string>();
  for (const seed of SEEDS) {
    const pose = tourPose(seed, "pet_corgi");
    const later = tourPose(seed, "pet_corgi");
    for (let ms = 0; ms < 1_200_000; ms += 60) {
      const p = pose(ms);
      const next = later(ms + 5);
      const { column } = p;
      if (p.mode === "walk") {
        const row = column < 4 ? "side" : column < 8 ? "front" : "back";
        seen.add(row === "side" ? `side-${p.facing}` : row);
        if (next.mode === "walk" && next.facing === p.facing && next.column === column) {
          if (row === "side") assert.equal(p.flip, next.dx < p.dx);
          else assert.equal(row === "front", next.dy > p.dy);
        }
      } else seen.add(column === PET_COLUMNS.sitBlink || column === PET_COLUMNS.standBlink ? `${p.mode}-blink` : p.mode);
    }
  }
  assert.deepEqual([...seen].sort(), ["back", "front", "side-left", "side-right", "sit", "sit-blink", "stand", "stand-blink"]);
});

/** Step a pet every 50 ms; `company` = somebody is around at that moment. */
function live(kind: string, seed: number, room: PetBounds | undefined, seconds: number, company: (s: number) => boolean) {
  const state = initPetLife();
  const start = 1_766_500_000_000;
  const poses = [];
  for (let ms = 0; ms <= seconds * 1000; ms += 50) poses.push({ s: ms / 1000, ms: start + ms, ...stepPetLife(state, seed, start + ms, company(ms / 1000), petDefOf(kind), room) });
  return poses;
}

test("a pet with somebody near follows its tour, awake", () => {
  for (const seed of SEEDS) {
    const pose = tourPose(seed, "pet_rabbit", ROOMS.corner);
    for (const p of live("pet_rabbit", seed, ROOMS.corner, 180, () => true)) {
      const want = pose(p.ms);
      assert.ok(Math.hypot(p.dx - want.dx, p.dy - want.dy) < 1e-6);
      assert.equal(p.mode, want.mode);
    }
  }
});

test("left alone it goes to bed on the porch, wakes when somebody comes and catches up with its tour", () => {
  for (const kind of LIFE_KINDS) {
    for (const [name, room] of Object.entries(ROOMS)) {
      for (const seed of SEEDS) {
        const at = `${kind} ${name} ${seed}`;
        // Alone for 60 s, then somebody stays.
        const poses = live(kind, seed, room, 110, (s) => s >= 60);
        const porch = petPorch(room);
        for (const [i, p] of poses.entries()) {
          assert.ok(!inHome(p.dx, p.dy) && inRoom(p.dx, p.dy, room), `${at}: at ${p.dx},${p.dy}`);
          if (p.s < PET_SLEEP_AFTER_SECONDS || p.s > 60 + PET_WAKE_SPREAD_SECONDS + 0.1) assert.notEqual(p.mode, "sleep", `${at}: ${p.s}`);
          if (p.mode === "sleep") assert.deepEqual([p.dx, p.dy], [porch.x, porch.y]);
          if (i) assert.ok(Math.hypot(p.dx - poses[i - 1].dx, p.dy - poses[i - 1].dy) <= petDefOf(kind).speed * 0.05 * 1.7 + 1e-6, `${at}: jump at ${p.s}`);
        }
        assert.equal(poses[59 * 20].mode, "sleep", at);
        const awake = poses.find((p) => p.s >= 60 && p.mode !== "sleep")!;
        assert.deepEqual([awake.mode, awake.dx, awake.dy], ["stand", porch.x, porch.y]);
        const end = poses.at(-1)!;
        const want = petLifePose(seed, end.ms, petDefOf(kind), room);
        assert.ok(Math.hypot(end.dx - want.dx, end.dy - want.dy) < 1e-6, `${at}: not back on its tour`);
      }
    }
  }
});

test("two screens that saw a pet fall asleep at different times agree again once it is awake", () => {
  const near = (from: number) => (s: number) => !(s > from && s < 50);
  const a = live("pet_penguin", 5, undefined, 90, near(0));
  const b = live("pet_penguin", 5, undefined, 90, near(12));
  assert.deepEqual(a.at(-1), b.at(-1));
});

test("after a hidden tab the pet is where the tour is, at once", () => {
  const state = initPetLife();
  const def = petDefOf("pet_corgi");
  stepPetLife(state, 9, 1000, true, def);
  const p = stepPetLife(state, 9, 31_000, true, def);
  assert.deepEqual(p, petLifePose(9, 31_000, def));
  assert.ok(petTour(9, 0, def).steps.length > 4);
});

test("pet tile ids go both ways and nothing else is accepted", () => {
  assert.deepEqual(parsePetTileId(petTileId(110, -25)), { cx: 110, cy: -25 });
  for (const bad of ["", "tile:", "tile:1", "tile:1,2,3", "tile:99999,1", "s:1,2", "d_1"]) assert.equal(parsePetTileId(bad), undefined);
});

test("Pochi right behind or beside the player's house still walks about, never through it, and sleeps where there is room", () => {
  const house = { kind: "castle", cx: 28, cy: 22 };
  const r = houseRect(house)!;
  // In the cells touching the house: behind it, and on both sides. The spot is 19 px above the cell's bottom edge.
  const cells = [
    { cx: house.cx + 4, cy: house.cy - 1 },
    { cx: house.cx - 1, cy: house.cy + 2 },
    { cx: Math.round((r.right - r.left) / 40) + house.cx, cy: house.cy + 2 },
  ];
  for (const { cx, cy } of cells) {
    const cell = cellRect(cx, cy);
    const home = { x: (cell.left + cell.right) / 2, y: cell.bottom - 19 };
    const walls = houseWalls(house, home);
    for (const seed of SEEDS) {
      const st = initPetState(seed, HOUSE);
      const step = (company: boolean) => stepPet(st, 50, company, PD, { walls });
      const xs: number[] = [];
      const ys: number[] = [];
      let moving = 0;
      const check = (p: { dx: number; dy: number }) => {
        const [x, y] = [home.x + p.dx, home.y + p.dy];
        assert.ok(!inFoot(p.dx, p.dy) && !(x > r.left && x < r.right && y > r.top && y < r.bottom), `${cx},${cy} seed ${seed}: at ${p.dx},${p.dy}`);
      };
      for (let i = 0; i < 6000; i++) {
        const p = step(true);
        check(p);
        xs.push(p.dx);
        ys.push(p.dy);
        moving += +p.moving;
      }
      assert.ok(moving > 1500, `${cx},${cy} seed ${seed}: moves ${moving} of 6000`);
      assert.ok(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 60);
      for (let i = 0; i < 1200; i++) check(step(false));
      assert.equal(st.mode, "sleep");
    }
  }
});

test("company: anyone in the same room or garden, and in the yard whoever is within sight", () => {
  for (const { floor } of DECOR_ROOMS) {
    const corner = { x: floor.minX + 20, y: floor.minY + 20 };
    const far = { x: floor.maxX - 20, y: floor.maxY - 20 };
    assert.ok(petHasCompany(corner, [far]), "the far corner of the room");
    assert.ok(!petHasCompany(corner, [YARD_SPOT]) && !petHasCompany(YARD_SPOT, [corner]) && !petHasCompany(corner, []));
  }
  assert.ok(petHasCompany(YARD_SPOT, [{ x: YARD_SPOT.x + PET_SIGHT_DIST, y: YARD_SPOT.y }]));
  assert.ok(!petHasCompany(YARD_SPOT, [{ x: YARD_SPOT.x + PET_SIGHT_DIST + 1, y: YARD_SPOT.y }]));
});

test("pets fall asleep after 20 s or a little more, and wake, each at its own moment", () => {
  const seeds = Array.from({ length: 30 }, (_, i) => petSeedOf(`pet-${i}`));
  for (const [of, min, spread] of [[petSleepAfter, PET_SLEEP_AFTER_SECONDS, PET_SLEEP_SPREAD_SECONDS], [petWakeDelay, 0, PET_WAKE_SPREAD_SECONDS]] as const) {
    const times = seeds.map(of);
    assert.ok(times.every((t) => t >= min && t <= min + spread));
    assert.ok(Math.max(...times) - Math.min(...times) > spread / 2);
  }
});
