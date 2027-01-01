import { expect, test, type Page } from "@playwright/test";
import {
  DISHES,
  INTERACT_RANGE,
  PLAYER_RADIUS,
  RESTAURANT,
  RESTAURANT_ENTRY_SPAWN,
  RESTAURANT_EXIT_ZONE,
  RESTAURANT_SPAWN_POINTS,
  RESTAURANT_STATIONS,
  STATIONS,
  WALL_BOTTOM,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  distanceToStation,
  findNearestStationDef,
  resolveCollisions,
  StationType,
  type Direction,
  type StationDef,
} from "@boba/shared";
import { joinAsHost, startRestaurantShift, submitPlayerName } from "./helpers";

/**
 * Layout specs for the restaurant's edge kitchen: the 12 ingredient crates in one spaced row along
 * the back wall, the savory cookers in a two-column galley down the left edge with a 70px aisle
 * between its columns, the second chop board / blender / coffee machine in one column down the
 * right edge, the shelves / handover counters / take-away counter / trash in one row along the
 * bottom, and the open middle left clear for dining.
 * The shape and reachability checks are pure Node (station coordinates are static shared data); the
 * collaboration checks drive two browser sessions through window.__GAME__.
 * RESTAURANT_STATIONS / RESTAURANT_SPAWN_POINTS are world-space (RESTAURANT.x/y already added),
 * so convert to the restaurant's local space before asserting.
 */

/** Spawn / entry points must clear every station rect by this margin. */
const SPAWN_MARGIN = 20;
/** The wooden dining middle (local px, mirrors DINING_RECT in client RestaurantView.ts): no station inside. */
const DINING_RECT: Rect = { left: 280, top: 230, right: 860, bottom: 520 };
/** The door gap in the bottom row (local px): no station inside. The crate row above may cross it. */
const DOOR_GAP_RECT: Rect = { left: 450, top: 540, right: 550, bottom: RESTAURANT.height };

type Point = { x: number; y: number };
type Rect = { left: number; top: number; right: number; bottom: number };

const local = (p: Point): Point => ({ x: p.x - RESTAURANT.x, y: p.y - RESTAURANT.y });

const rectOf = (s: StationDef): Rect => {
  const p = local(s);
  return { left: p.x - s.width / 2, top: p.y - s.height / 2, right: p.x + s.width / 2, bottom: p.y + s.height / 2 };
};

/** Do two rects share positive area? (Merely touching edges does not count.) */
const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Is the point inside the rect inflated by `margin` on every side? */
const rectContains = (r: Rect, p: Point, margin = 0): boolean =>
  p.x >= r.left - margin && p.x <= r.right + margin && p.y >= r.top - margin && p.y <= r.bottom + margin;

const station = (id: string): StationDef => {
  const def = RESTAURANT_STATIONS.find((s) => s.id === id);
  if (!def) throw new Error(`missing station ${id}`);
  return def;
};

test("edge-layout T1: twelve crates form one spaced row on top, the cookers fill the two left columns and the right one, the rest one bottom row; door gap and dining middle clear", () => {
  const crates = RESTAURANT_STATIONS.filter((s) => s.type === StationType.Crate);
  expect(crates.length, "12 ingredient crates").toBe(12);
  for (const c of crates) {
    expect(local(c).y, `${c.id} sits on the crate row`).toBe(170);
  }
  const crateRow = [...crates].sort((a, b) => a.x - b.x);
  for (let i = 1; i < crateRow.length; i++) {
    const gap = rectOf(crateRow[i]).left - rectOf(crateRow[i - 1]).right;
    expect(gap, `${crateRow[i - 1].id} <-> ${crateRow[i].id} gap`).toBeGreaterThanOrEqual(20);
  }

  const cookers = RESTAURANT_STATIONS.filter((s) => s.type === StationType.Cooker);
  expect(cookers.length, "8 cookers across the galley and the right column").toBe(8);
  for (const k of cookers) {
    expect([60, 214, 940], `${k.id} in the galley's outer or inner column, or the right column`).toContain(local(k).x);
  }

  // Every cooker type appears once, except the two chop boards; the oven is gone for good.
  const perProcess: Record<string, number> = {};
  for (const k of cookers) perProcess[k.process ?? ""] = (perProcess[k.process ?? ""] ?? 0) + 1;
  expect(perProcess, "each cooker type once, except the two chop boards").toEqual({
    chop: 2,
    fry: 1,
    boil: 1,
    grill: 1,
    deepfry: 1,
    blend: 1,
    brew: 1,
  });
  expect(RESTAURANT_STATIONS.find((s) => s.id === "r_bake_1"), "the oven is gone").toBeUndefined();

  expect(local(station("r_fry_1"))).toMatchObject({ x: 60, y: 260 });
  expect(local(station("r_boil_1"))).toMatchObject({ x: 60, y: 360 });
  expect(local(station("r_chop_1"))).toMatchObject({ x: 214, y: 260 });
  expect(local(station("r_grill_1"))).toMatchObject({ x: 214, y: 360 });
  expect(local(station("r_deepfry_1"))).toMatchObject({ x: 60, y: 460 });
  expect(local(station("r_grill_1")).y, "the grill sits on the same row as the pot").toBe(local(station("r_boil_1")).y);
  const columnIds = (x: number) =>
    cookers
      .filter((k) => local(k).x === x)
      .sort((a, b) => local(a).y - local(b).y)
      .map((k) => k.id);
  expect(columnIds(60), "the galley's outer column: pan, pot, fryer").toEqual(["r_fry_1", "r_boil_1", "r_deepfry_1"]);
  expect(columnIds(214), "the galley's inner column: chop board, grill").toEqual(["r_chop_1", "r_grill_1"]);
  const rightColumn = cookers.filter((k) => local(k).x === 940).map((k) => k.id);
  expect(rightColumn, "the right column is drink-side only").toEqual(["r_chop_2", "r_blend_1", "r_brew_1"]);

  // Machines stacked in one column leave a usable vertical gap...
  const columns = new Map<number, Rect[]>();
  for (const k of cookers) {
    const x = local(k).x;
    columns.set(x, [...(columns.get(x) ?? []), rectOf(k)]);
  }
  for (const [x, rects] of columns) {
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const [upper, lower] = rects[i].top < rects[j].top ? [rects[i], rects[j]] : [rects[j], rects[i]];
        expect(lower.top - upper.bottom, `vertical gap between the cookers stacked at x=${x}`).toBeGreaterThanOrEqual(40);
      }
    }
  }

  // ...and the galley's two columns leave a 70px aisle between them.
  const outerRight = Math.max(...(columns.get(60) ?? []).map((r) => r.right));
  const innerLeft = Math.min(...(columns.get(214) ?? []).map((r) => r.left));
  expect(innerLeft - outerRight, "aisle between the galley's outer and inner columns").toBe(70);

  const bottomRow = RESTAURANT_STATIONS.filter(
    (s) =>
      s.type === StationType.Shelf ||
      s.type === StationType.Counter ||
      s.type === StationType.DeliveryCounter ||
      s.type === StationType.Trash,
  );
  expect(bottomRow.length, "3 shelves + 4 counters + delivery + trash").toBe(9);
  expect(bottomRow.filter((s) => s.type === StationType.Counter).length, "four handover counters").toBe(4);
  for (const s of bottomRow) {
    expect(local(s).y, `${s.id} on the bottom row`).toBeGreaterThanOrEqual(565);
  }

  // The door gap and the wooden dining middle stay free of stations.
  for (const s of RESTAURANT_STATIONS) {
    expect(rectsOverlap(rectOf(s), DOOR_GAP_RECT), `${s.id} blocks the door gap`).toBe(false);
    expect(rectsOverlap(rectOf(s), DINING_RECT), `${s.id} stands in the dining middle`).toBe(false);
  }

  // Everything inside the room, nothing overlapping.
  for (const s of RESTAURANT_STATIONS) {
    const r = rectOf(s);
    expect(r.left, `${s.id} inside the room`).toBeGreaterThanOrEqual(0);
    expect(r.top, `${s.id} below the back wall`).toBeGreaterThanOrEqual(WALL_BOTTOM);
    expect(r.right, `${s.id} inside the room`).toBeLessThanOrEqual(RESTAURANT.width);
    expect(r.bottom, `${s.id} on the floor`).toBeLessThanOrEqual(RESTAURANT.height);
  }
  for (let i = 0; i < RESTAURANT_STATIONS.length; i++) {
    for (let j = i + 1; j < RESTAURANT_STATIONS.length; j++) {
      const a = RESTAURANT_STATIONS[i];
      const b = RESTAURANT_STATIONS[j];
      expect(rectsOverlap(rectOf(a), rectOf(b)), `${a.id} overlaps ${b.id}`).toBe(false);
    }
  }
});

test("edge-layout T2: from the spawns and the entry, every station has a walkable stand within INTERACT_RANGE; spawns and exit clear of stations", () => {
  const step = 2;
  const snap = (v: number) => Math.round(v / step) * step;
  const keyOf = (lx: number, ly: number) => `${lx},${ly}`;
  const isWalkable = (lx: number, ly: number): boolean => {
    const world = { x: RESTAURANT.x + lx, y: RESTAURANT.y + ly };
    const resolved = resolveCollisions(world);
    return Math.hypot(resolved.x - world.x, resolved.y - world.y) < 0.5;
  };

  // Flood the room on foot from the shift spawns and the door's entry spawn (T7's walk grid).
  const starts = [...RESTAURANT_SPAWN_POINTS, RESTAURANT_ENTRY_SPAWN].map(local);
  const visited = new Set<string>();
  const queue: [number, number][] = [];
  for (const p of starts) {
    const sx = snap(p.x);
    const sy = snap(p.y);
    if (isWalkable(sx, sy) && !visited.has(keyOf(sx, sy))) {
      visited.add(keyOf(sx, sy));
      queue.push([sx, sy]);
    }
  }

  const inRange = new Set<string>();
  const checkRange = (lx: number, ly: number) => {
    const world = { x: RESTAURANT.x + lx, y: RESTAURANT.y + ly };
    for (const s of RESTAURANT_STATIONS) {
      const r = rectOf(s);
      // Cheap bounding-box skip before the exact distance.
      if (lx < r.left - INTERACT_RANGE || lx > r.right + INTERACT_RANGE || ly < r.top - INTERACT_RANGE || ly > r.bottom + INTERACT_RANGE) {
        continue;
      }
      if (distanceToStation(world, s) <= INTERACT_RANGE) inRange.add(s.id);
    }
  };
  while (queue.length > 0) {
    const [lx, ly] = queue.shift()!;
    checkRange(lx, ly);
    for (const [dx, dy] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ] as const) {
      const nx = lx + dx;
      const ny = ly + dy;
      if (nx < PLAYER_RADIUS || nx >= RESTAURANT.width - PLAYER_RADIUS || ny < WALL_BOTTOM || ny > RESTAURANT.height - PLAYER_RADIUS) {
        continue;
      }
      const k = keyOf(nx, ny);
      if (visited.has(k)) continue;
      visited.add(k);
      if (isWalkable(nx, ny)) queue.push([nx, ny]);
    }
  }

  const unreachable = RESTAURANT_STATIONS.map((s) => s.id).filter((id) => !inRange.has(id));
  expect(unreachable, "no station has a walkable stand within INTERACT_RANGE").toEqual([]);

  // Neither the shift spawns nor the entry spawn sits on a station, and the exit mat touches none.
  for (const p of starts) {
    for (const s of RESTAURANT_STATIONS) {
      expect(rectContains(rectOf(s), p, SPAWN_MARGIN), `spawn/entry point inside ${s.id} (+margin)`).toBe(false);
    }
  }
  const exitLocal: Rect = {
    left: RESTAURANT_EXIT_ZONE.left - RESTAURANT.x,
    top: RESTAURANT_EXIT_ZONE.top - RESTAURANT.y,
    right: RESTAURANT_EXIT_ZONE.right - RESTAURANT.x,
    bottom: RESTAURANT_EXIT_ZONE.bottom - RESTAURANT.y,
  };
  for (const s of RESTAURANT_STATIONS) {
    expect(rectsOverlap(exitLocal, rectOf(s)), `${s.id} blocks the exit mat`).toBe(false);
  }
});

test("T4: restaurant spawn points are valid", () => {
  expect(RESTAURANT_SPAWN_POINTS.length).toBeGreaterThan(0);
  for (const raw of RESTAURANT_SPAWN_POINTS) {
    const p = local(raw);
    expect(p.x, "spawn local x inside the room").toBeGreaterThanOrEqual(0);
    expect(p.x, "spawn local x inside the room").toBeLessThan(RESTAURANT.width);
    expect(p.y, "spawn local y below the back wall").toBeGreaterThanOrEqual(WALL_BOTTOM);
    for (const s of RESTAURANT_STATIONS) {
      expect(rectContains(rectOf(s), p, SPAWN_MARGIN), `spawn point inside ${s.id} (+margin)`).toBe(false);
    }
  }
});

test("T7: every restaurant station is reachable on foot from the restaurant spawn points and selectable within INTERACT_RANGE", () => {
  const step = 2;
  const snap = (v: number) => Math.round(v / step) * step;
  const keyOf = (lx: number, ly: number) => `${lx},${ly}`;
  const isWalkable = (lx: number, ly: number): boolean => {
    const world = { x: RESTAURANT.x + lx, y: RESTAURANT.y + ly };
    const resolved = resolveCollisions(world);
    return Math.hypot(resolved.x - world.x, resolved.y - world.y) < 0.5;
  };

  const visited = new Set<string>();
  const queue: [number, number][] = [];
  for (const raw of RESTAURANT_SPAWN_POINTS) {
    const p = local(raw);
    const sx = snap(p.x);
    const sy = snap(p.y);
    if (isWalkable(sx, sy)) {
      visited.add(keyOf(sx, sy));
      queue.push([sx, sy]);
    }
  }

  const reachableStations = new Set<string>();
  while (queue.length > 0) {
    const [lx, ly] = queue.shift()!;
    const nearest = findNearestStationDef({ x: RESTAURANT.x + lx, y: RESTAURANT.y + ly });
    if (nearest) reachableStations.add(nearest.id);

    for (const [dx, dy] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ] as const) {
      const nx = lx + dx;
      const ny = ly + dy;
      if (nx < PLAYER_RADIUS || nx >= RESTAURANT.width - PLAYER_RADIUS || ny < WALL_BOTTOM || ny > RESTAURANT.height - PLAYER_RADIUS) {
        continue;
      }
      const k = keyOf(nx, ny);
      if (visited.has(k)) continue;
      visited.add(k);
      if (isWalkable(nx, ny)) queue.push([nx, ny]);
    }
  }

  const unreachable = RESTAURANT_STATIONS.map((s) => s.id).filter((id) => !reachableStations.has(id));
  expect(unreachable, "stations unreachable on foot from spawn").toEqual([]);
});

test("T2: tea shop machines leave a 6px gap and counters a 40px gap, clear of the delivery counter", () => {
  const shopRectOf = (s: StationDef): Rect => ({
    left: s.x - s.width / 2,
    top: s.y - s.height / 2,
    right: s.x + s.width / 2,
    bottom: s.y + s.height / 2,
  });

  const machines = STATIONS.filter((s) => s.type === StationType.Machine).sort(
    (a, b) => a.x - b.x,
  );
  expect(machines.length, "nine machines in one row").toBe(9);
  for (let i = 1; i < machines.length; i++) {
    const gap = shopRectOf(machines[i]).left - shopRectOf(machines[i - 1]).right;
    expect(gap, `${machines[i - 1].id} <-> ${machines[i].id} gap`).toBeGreaterThanOrEqual(6);
  }

  const counters = STATIONS.filter((s) => s.type === StationType.Counter).sort((a, b) => a.x - b.x);
  expect(counters.length, "five handover counters").toBe(5);
  for (let i = 1; i < counters.length; i++) {
    const gap = shopRectOf(counters[i]).left - shopRectOf(counters[i - 1]).right;
    expect(gap, `${counters[i - 1].id} <-> ${counters[i].id} gap`).toBeGreaterThanOrEqual(40);
  }

  // Nothing overlaps (the delivery counter in particular) and every station fits the 960x600 frame.
  expect(STATIONS.find((s) => s.type === StationType.DeliveryCounter), "delivery counter exists").toBeDefined();
  for (let i = 0; i < STATIONS.length; i++) {
    const a = shopRectOf(STATIONS[i]);
    expect(a.left, `${STATIONS[i].id} inside the frame`).toBeGreaterThanOrEqual(0);
    expect(a.right, `${STATIONS[i].id} inside the frame`).toBeLessThanOrEqual(WORLD_WIDTH);
    expect(a.top, `${STATIONS[i].id} inside the frame`).toBeGreaterThanOrEqual(0);
    expect(a.bottom, `${STATIONS[i].id} inside the frame`).toBeLessThanOrEqual(WORLD_HEIGHT);
    for (let j = i + 1; j < STATIONS.length; j++) {
      expect(rectsOverlap(a, shopRectOf(STATIONS[j])), `${STATIONS[i].id} overlaps ${STATIONS[j].id}`).toBe(false);
    }
  }
});

test("T11: the station in the player's facing direction wins over the plain nearest one", () => {
  // The 40px gap between r_fry_1 and r_boil_1 in the galley's outer column: standing 18px below the
  // pan, r_fry_1 is nearer (18 vs 22), so without facing it wins; only FACING_BIAS lets facing
  // "down" pick r_boil_1.
  const fry1 = station("r_fry_1");
  const panPotGap = { x: RESTAURANT.x + local(fry1).x, y: RESTAURANT.y + rectOf(fry1).bottom + 18 };
  expect(findNearestStationDef(panPotGap)?.id).toBe("r_fry_1");
  expect(findNearestStationDef(panPotGap, "up")?.id).toBe("r_fry_1");
  expect(findNearestStationDef(panPotGap, "down")?.id).toBe("r_boil_1");

  // The 24px gap between the beef and salmon crates on the top row: standing 2px right of the beef,
  // facing "left" picks it while facing "right" picks the salmon.
  const beef = station("r_crate_beef");
  const crateGap = { x: RESTAURANT.x + rectOf(beef).right + 2, y: RESTAURANT.y + local(beef).y };
  expect(findNearestStationDef(crateGap, "left")?.id).toBe("r_crate_beef");
  expect(findNearestStationDef(crateGap, "right")?.id).toBe("r_crate_salmon");
});

let userSeq = 0;
const uniqueUser = (prefix = "p") => `${prefix}-${Date.now()}-${userSeq++}`;

/** Join an existing room by id as the second player in e2e test mode. */
async function joinRoomAsGuest(page: Page, roomId: string, username: string): Promise<void> {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, username);
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
}

const shopStation = (id: string): StationDef => {
  const def = STATIONS.find((s) => s.id === id);
  if (!def) throw new Error(`missing station ${id}`);
  return def;
};

/** The slice of the synced room state the shift-end spec reads from one browser session. */
async function roomSnapshot(page: Page) {
  return page.evaluate(() => {
    type PlayerState = { x: number; y: number; heldItem: string; direction: string; teleportSeq: number };
    type State = {
      phase: string;
      shiftTimeLeft: number;
      venue: string;
      players: {
        forEach(cb: (player: PlayerState, id: string) => void): void;
        get(id: string): PlayerState;
      };
      stations: { forEach(cb: (station: { item: string }, id: string) => void): void };
    };
    const game = (window as unknown as { __GAME__: { room: { sessionId: string }; state: State } }).__GAME__;
    const self = game.state.players.get(game.room.sessionId);
    const players: { id: string; heldItem: string }[] = [];
    game.state.players.forEach((player, id) => players.push({ id, heldItem: player.heldItem }));
    const stations: Record<string, string> = {};
    game.state.stations.forEach((station, id) => {
      stations[id] = station.item;
    });
    return {
      phase: game.state.phase,
      shiftTimeLeft: game.state.shiftTimeLeft,
      venue: game.state.venue,
      self: {
        x: self.x,
        y: self.y,
        heldItem: self.heldItem,
        direction: self.direction,
        teleportSeq: self.teleportSeq,
      },
      players,
      stations,
    };
  });
}

/** The local player's mirrored progression + wallet (T81) through the test hook. */
async function progressSnapshot(page: Page) {
  return page.evaluate(() => {
    type P = {
      money: number;
      xp: number;
      shopShifts: number;
      restaurantShifts: number;
      fishingSessions: number;
      harvests: number;
      earnedMoney: number;
      shiftShare: number;
    };
    const game = (window as unknown as { __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): P } } } })
      .__GAME__;
    const me = game.state.players.get(game.room.sessionId);
    return {
      money: me.money,
      xp: me.xp,
      shopShifts: me.shopShifts,
      restaurantShifts: me.restaurantShifts,
      fishingSessions: me.fishingSessions,
      harvests: me.harvests,
      earnedMoney: me.earnedMoney,
      shiftShare: me.shiftShare,
    };
  });
}

const sendToGame = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(
    ({ type, payload }) =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send(type, payload),
    { type, payload },
  );

type T86Milestone = {
  name: string;
  atMs: number;
  snapshot: Awaited<ReturnType<typeof roomSnapshot>>;
};

async function startT86FrameSampler(page: Page): Promise<void> {
  await page.evaluate(() => {
    const samples: number[] = [];
    let previous: number | undefined;
    let frameId = 0;
    const sample = (now: number) => {
      if (previous !== undefined) samples.push(now - previous);
      previous = now;
      frameId = requestAnimationFrame(sample);
    };
    frameId = requestAnimationFrame(sample);
    (
      window as unknown as {
        __T86_FRAME_SAMPLER__: { stop(): number[] };
      }
    ).__T86_FRAME_SAMPLER__ = {
      stop: () => {
        cancelAnimationFrame(frameId);
        return samples;
      },
    };
  });
}

async function stopT86FrameSampler(page: Page): Promise<{ sampleCount: number; p95Ms: number; longestMs: number }> {
  const samples = await page.evaluate(() =>
    (
      window as unknown as {
        __T86_FRAME_SAMPLER__: { stop(): number[] };
      }
    ).__T86_FRAME_SAMPLER__.stop(),
  );
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    sampleCount: samples.length,
    p95Ms: sorted.length === 0 ? 0 : sorted[Math.ceil(sorted.length * 0.95) - 1],
    longestMs: sorted.length === 0 ? 0 : sorted[sorted.length - 1],
  };
}

async function recordT86Milestone(page: Page, milestones: T86Milestone[], name: string): Promise<void> {
  milestones.push({
    name,
    atMs: await page.evaluate(() => performance.now()),
    snapshot: await roomSnapshot(page),
  });
}

async function waitForT86Shift(page: Page, venue: "restaurant" | "shop"): Promise<void> {
  await page.waitForFunction(
    (expectedVenue) => {
      const state = (window as unknown as { __GAME__?: { state?: { phase?: string; venue?: string } } }).__GAME__
        ?.state;
      return state?.phase === "playing" && state.venue === expectedVenue;
    },
    venue,
  );
  await expect(page.locator("#shift-overlay")).toBeHidden();
  await expect(page.locator("#orders-panel .order").first()).toBeVisible({ timeout: 15_000 });
}

test.describe("T86", () => {
  test("T1: Nhà hàng nhận thao tác khi có đơn", async ({ page }, testInfo) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await joinAsHost(page, uniqueUser("t86-restaurant"));

    const crate = station("r_crate_potato");
    const warp = { x: crate.x, y: crate.y + crate.height / 2 + 85 };
    const milestones: T86Milestone[] = [];
    await startT86FrameSampler(page);
    try {
      await page.locator("#shift-overlay .venue-pick", { hasText: "Nhà hàng" }).click();
      await waitForT86Shift(page, "restaurant");
      await recordT86Milestone(page, milestones, "first-order-visible");

      await sendToGame(page, "debug_warp", warp);
      await expect
        .poll(async () => {
          const { x, y } = (await roomSnapshot(page)).self;
          return { x: Math.round(x), y: Math.round(y) };
        })
        .toEqual({ x: Math.round(warp.x), y: Math.round(warp.y) });
      await page.waitForTimeout(150);
      const afterWarp = await roomSnapshot(page);
      expect(afterWarp.self.heldItem).toBe("");
      await recordT86Milestone(page, milestones, "after-warp");

      await page.keyboard.down("ArrowUp");
      try {
        await expect.poll(async () => afterWarp.self.y - (await roomSnapshot(page)).self.y).toBeGreaterThanOrEqual(30);
      } finally {
        await page.keyboard.up("ArrowUp");
      }
      await expect
        .poll(async () => distanceToStation((await roomSnapshot(page)).self, crate))
        .toBeLessThanOrEqual(INTERACT_RANGE);
      const afterWalk = await roomSnapshot(page);
      expect(Math.abs(afterWalk.self.x - afterWarp.self.x)).toBeLessThanOrEqual(2);
      expect(afterWalk.self.teleportSeq).toBe(afterWarp.self.teleportSeq);
      await recordT86Milestone(page, milestones, "after-walk");

      await page.keyboard.press("Space");
      await expect.poll(async () => (await roomSnapshot(page)).self.heldItem).toBe("food:potato");
      await expect.poll(async () => (await roomSnapshot(page)).shiftTimeLeft).toBeLessThan(afterWalk.shiftTimeLeft);
      await recordT86Milestone(page, milestones, "after-interaction");
      expect(pageErrors).toEqual([]);
    } finally {
      const frames = await stopT86FrameSampler(page);
      await testInfo.attach("t86-restaurant-measurements", {
        body: Buffer.from(JSON.stringify({ frames, milestones, pageErrors }, null, 2)),
        contentType: "application/json",
      });
    }
  });

  test("T2: Tiệm trà nhận thao tác khi có đơn", async ({ page }, testInfo) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
    await joinAsHost(page, uniqueUser("t86-shop"));

    const shelf = shopStation("cup_shelf");
    const warp = { x: shelf.x + shelf.width / 2 + 85, y: shelf.y };
    const milestones: T86Milestone[] = [];
    await startT86FrameSampler(page);
    try {
      await page.locator("#shift-overlay .venue-pick", { hasText: "Tiệm trà" }).click();
      await waitForT86Shift(page, "shop");
      await recordT86Milestone(page, milestones, "first-order-visible");

      await sendToGame(page, "debug_warp", warp);
      await expect
        .poll(async () => {
          const { x, y } = (await roomSnapshot(page)).self;
          return { x: Math.round(x), y: Math.round(y) };
        })
        .toEqual({ x: Math.round(warp.x), y: Math.round(warp.y) });
      await page.waitForTimeout(150);
      const afterWarp = await roomSnapshot(page);
      expect(afterWarp.self.heldItem).toBe("");
      await recordT86Milestone(page, milestones, "after-warp");

      await page.keyboard.down("ArrowLeft");
      try {
        await expect.poll(async () => afterWarp.self.x - (await roomSnapshot(page)).self.x).toBeGreaterThanOrEqual(30);
      } finally {
        await page.keyboard.up("ArrowLeft");
      }
      await expect
        .poll(async () => distanceToStation((await roomSnapshot(page)).self, shelf))
        .toBeLessThanOrEqual(INTERACT_RANGE);
      const afterWalk = await roomSnapshot(page);
      expect(Math.abs(afterWalk.self.y - afterWarp.self.y)).toBeLessThanOrEqual(2);
      expect(afterWalk.self.teleportSeq).toBe(afterWarp.self.teleportSeq);
      await recordT86Milestone(page, milestones, "after-walk");

      await page.keyboard.press("Space");
      await expect.poll(async () => (await roomSnapshot(page)).self.heldItem).toBe("cup");
      await expect.poll(async () => (await roomSnapshot(page)).shiftTimeLeft).toBeLessThan(afterWalk.shiftTimeLeft);
      await recordT86Milestone(page, milestones, "after-interaction");
      expect(pageErrors).toEqual([]);
    } finally {
      const frames = await stopT86FrameSampler(page);
      await testInfo.attach("t86-shop-measurements", {
        body: Buffer.from(JSON.stringify({ frames, milestones, pageErrors }, null, 2)),
        contentType: "application/json",
      });
    }
  });
});

/** Test-only teleport, then report the facing (`debug_warp` keeps the old direction). */
async function warpFacing(page: Page, x: number, y: number, direction: Direction): Promise<void> {
  await sendToGame(page, "debug_warp", { x, y });
  await expect
    .poll(async () => {
      const snap = await roomSnapshot(page);
      return { x: Math.round(snap.self.x), y: Math.round(snap.self.y) };
    })
    .toEqual({ x: Math.round(x), y: Math.round(y) });
  // Let the client settle on the teleport, then face the station, so its own report doesn't overwrite it.
  await page.waitForTimeout(150);
  await page.evaluate((dir) => {
    const game = (
      window as unknown as {
        __GAME__: {
          room: { sessionId: string };
          state: { players: { get(id: string): { x: number; y: number; teleportSeq: number } } };
          send(t: string, p?: unknown): void;
        };
      }
    ).__GAME__;
    const self = game.state.players.get(game.room.sessionId);
    game.send("position", { x: self.x, y: self.y, direction: dir, teleportSeq: self.teleportSeq });
  }, direction);
  await expect.poll(async () => (await roomSnapshot(page)).self.direction).toBe(direction);
}

/** Walk the local player along local-coordinate waypoints inside the restaurant via `window.__GAME__`. */
async function walkRestaurantPath(page: Page, waypoints: [number, number][], dir: Direction = "up"): Promise<void> {
  await page.evaluate(
    async ({ pts, direction }) => {
      type Hook = {
        room: { sessionId: string };
        send(type: string, payload?: unknown): void;
        state: { players: { get(id: string): { x: number; y: number; teleportSeq: number } } };
      };
      const g = (window as unknown as { __GAME__: Hook }).__GAME__;
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      for (const [lx, ly] of pts) {
        const tx = 1400 + lx;
        const ty = ly;
        for (let step = 0; step < 40; step++) {
          const me = g.state.players.get(g.room.sessionId);
          const dx = tx - me.x;
          const dy = ty - me.y;
          const d = Math.hypot(dx, dy);
          if (d < 1.5) break;
          const move = Math.min(d, 55);
          g.send("position", {
            x: me.x + (dx / d) * move,
            y: me.y + (dy / d) * move,
            direction,
            teleportSeq: me.teleportSeq,
          });
          await sleep(55);
        }
      }
    },
    { pts: waypoints, direction: dir },
  );
}

test("T5: starting a 2-player restaurant shift spawns both players at RESTAURANT_SPAWN_POINTS and keeps tea shop stations intact", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  try {
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    await joinAsHost(page1, uniqueUser("p1"));
    const roomId = await page1.evaluate(
      () => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId,
    );
    await joinRoomAsGuest(page2, roomId, uniqueUser("p2"));

    await page1.evaluate(() =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send("start_shift", {
        venue: "restaurant",
      }),
    );
    await page1.waitForFunction(
      () =>
        (window as unknown as { __GAME__?: { state?: { phase?: string; venue?: string } } }).__GAME__?.state?.phase ===
          "playing" &&
        (window as unknown as { __GAME__?: { state?: { phase?: string; venue?: string } } }).__GAME__?.state?.venue ===
          "restaurant",
    );

    const snapshot = await page1.evaluate(() => {
      type State = {
        players: { forEach(cb: (p: { x: number; y: number }) => void): void };
        stations: { forEach(cb: (s: { id: string; x: number; y: number }, id: string) => void): void };
      };
      const state = (window as unknown as { __GAME__: { state: State } }).__GAME__.state;
      const players: { x: number; y: number }[] = [];
      state.players.forEach((p) => players.push({ x: p.x, y: p.y }));
      const stations: Record<string, { x: number; y: number }> = {};
      state.stations.forEach((s, id) => {
        stations[id] = { x: s.x, y: s.y };
      });
      return { players, stations };
    });

    expect(snapshot.players).toEqual(RESTAURANT_SPAWN_POINTS.slice(0, 2).map((p) => ({ x: p.x, y: p.y })));
    for (const def of RESTAURANT_STATIONS) {
      expect(snapshot.stations[def.id], `restaurant station ${def.id}`).toEqual({ x: def.x, y: def.y });
    }
    for (const def of STATIONS) {
      expect(snapshot.stations[def.id], `tea shop station ${def.id} untouched`).toEqual({ x: def.x, y: def.y });
    }
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test("edge-layout T3: two players collaborate through the open middle - potato: chop, hand over, boil, plate", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  try {
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    await joinAsHost(page1, uniqueUser("p1"));
    const roomId = await page1.evaluate(
      () => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId,
    );
    await joinRoomAsGuest(page2, roomId, uniqueUser("p2"));

    await page1.evaluate(() =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send("start_shift", {
        venue: "restaurant",
      }),
    );
    await page1.waitForFunction(
      () => (window as unknown as { __GAME__?: { state?: { phase?: string } } }).__GAME__?.state?.phase === "playing",
    );

    const interact = (page: Page) =>
      page.evaluate(() => (window as unknown as { __GAME__: { send(t: string): void } }).__GAME__.send("interact"));
    const heldOf = (page: Page) =>
      page.evaluate(() => {
        const g = (
          window as unknown as {
            __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): { heldItem: string } } } };
          }
        ).__GAME__;
        return g.state.players.get(g.room.sessionId).heldItem;
      });
    const stationItemOf = (page: Page, id: string) =>
      page.evaluate(
        (stationId) =>
          (
            window as unknown as {
              __GAME__: { state: { stations: { get(k: string): { item: string } } } };
            }
          ).__GAME__.state.stations.get(stationId).item,
        id,
      );

    // Stand spots sit 18-36px off each station's edge (INTERACT_RANGE is 70); every walk crosses the
    // open middle, which has no stations at all.
    const potatoCrate = station("r_crate_potato");
    const chop1 = station("r_chop_1");
    const counter1 = station("r_counter_1");
    const boil1 = station("r_boil_1");
    const plateShelf = station("r_shelf_plate");
    const spawn = local(RESTAURANT_SPAWN_POINTS[0]);
    const potatoStand: [number, number] = [local(potatoCrate).x, rectOf(potatoCrate).bottom + 36];
    const chopStand: [number, number] = [rectOf(chop1).right + 18, local(chop1).y];
    const counterStand: [number, number] = [local(counter1).x, rectOf(counter1).top - 26];
    const boilStand: [number, number] = [rectOf(boil1).right + 18, local(boil1).y];
    const plateStand: [number, number] = [local(plateShelf).x, rectOf(plateShelf).top - 25];

    // Player 1: potato from the top crate row -> chop on r_chop_1 (left galley, inner column) -> r_counter_1.
    await walkRestaurantPath(page1, [[potatoStand[0], spawn.y], potatoStand], "up");
    await interact(page1);
    await expect.poll(() => heldOf(page1)).toBe("food:potato");

    await walkRestaurantPath(page1, [chopStand], "left");
    await interact(page1);
    await expect.poll(() => stationItemOf(page1, "r_chop_1")).toBe("food:potato.chop");
    await interact(page1);
    await expect.poll(() => heldOf(page1)).toBe("food:potato.chop");

    await walkRestaurantPath(page1, [counterStand], "down");
    await interact(page1);
    await expect.poll(() => stationItemOf(page1, "r_counter_1")).toBe("food:potato.chop");
    await expect.poll(() => heldOf(page1)).toBe("");

    await walkRestaurantPath(page1, [[spawn.x, spawn.y]], "up");

    // Player 2: take it from r_counter_1 -> boil at r_boil_1 -> scoop onto a plate from r_shelf_plate.
    await walkRestaurantPath(page2, [counterStand], "down");
    await interact(page2);
    await expect.poll(() => heldOf(page2)).toBe("food:potato.chop");

    await walkRestaurantPath(page2, [boilStand], "left");
    await interact(page2);
    await expect.poll(() => heldOf(page2)).toBe("");

    // While the pot works (5s), grab a plate from the bottom row and come back before it burns.
    await walkRestaurantPath(page2, [plateStand], "down");
    await interact(page2);
    await expect.poll(() => heldOf(page2)).toBe("plate");

    await expect.poll(() => stationItemOf(page2, "r_boil_1")).toBe("food:potato.chop.boil");
    await walkRestaurantPath(page2, [boilStand], "left");
    await interact(page2);
    await expect.poll(() => heldOf(page2)).toBe("plate:potato.chop.boil");
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test("T12: the server picks the crate the player faces, one independent room per facing", async ({ browser }) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  try {
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();
    await joinAsHost(page1, uniqueUser("p1"));
    await joinAsHost(page2, uniqueUser("p2"));
    await startRestaurantShift(page1);
    await startRestaurantShift(page2);

    const interact = (page: Page) =>
      page.evaluate(() => (window as unknown as { __GAME__: { send(t: string): void } }).__GAME__.send("interact"));
    const heldOf = (page: Page) =>
      page.evaluate(() => {
        const g = (
          window as unknown as {
            __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): { heldItem: string } } } };
          }
        ).__GAME__;
        return g.state.players.get(g.room.sessionId).heldItem;
      });

    // Both players stand below the crate row, exactly between the egg and potato crates (~22px from
    // each): only the facing direction tells the two picks apart. The route swings wide of the
    // galley's inner column (x=214) before coming back along the crates, hugging the top edge of
    // r_chop_1 (the inner column's cookers start at y=230, the stand sits at y=212).
    const egg = station("r_crate_egg");
    const potato = station("r_crate_potato");
    const spawn = local(RESTAURANT_SPAWN_POINTS[0]);
    const standX = (local(egg).x + local(potato).x) / 2;
    const standY = rectOf(egg).bottom + 18;
    const crateGapPath: [number, number][] = [
      [390, spawn.y],
      [390, standY],
      [standX, standY],
    ];
    await walkRestaurantPath(page1, crateGapPath, "left");
    await interact(page1);
    await expect.poll(() => heldOf(page1)).toBe("food:egg");

    await walkRestaurantPath(page2, crateGapPath, "right");
    await interact(page2);
    await expect.poll(() => heldOf(page2)).toBe("food:potato");
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('T1: empty counters show no "Bàn" label while functional stations keep theirs', async ({ page }) => {
  await joinAsHost(page, uniqueUser("p1"));

  const stationLabels = () =>
    page.evaluate(() =>
      (window as unknown as { __GAME__: { stationLabels(): string[] } }).__GAME__.stationLabels(),
    );

  // The hook is installed before the scene boots: wait until the stations have created their labels.
  await expect.poll(async () => (await stationLabels()).length).toBeGreaterThan(0);
  const labels = await stationLabels();
  expect(labels.some((label) => label.includes("Bàn")), "no counter keeps its Bàn label").toBe(false);
  expect(labels.some((label) => label.includes("Giao hàng")), "functional stations keep their label").toBe(true);
});

test("T58 T1 · T81 T3: both venues clear every held item when the shift ends, keeping a cup on the counter", async ({ browser }) => {
  test.setTimeout(285_000);
  const restaurantHostCtx = await browser.newContext();
  const restaurantGuestCtx = await browser.newContext();
  const shopHostCtx = await browser.newContext();
  try {
    const restaurantHost = await restaurantHostCtx.newPage();
    const restaurantGuest = await restaurantGuestCtx.newPage();
    const shopHost = await shopHostCtx.newPage();

    await joinAsHost(restaurantHost, uniqueUser("p1"));
    const roomId = await restaurantHost.evaluate(
      () => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId,
    );
    await joinRoomAsGuest(restaurantGuest, roomId, uniqueUser("p2"));
    await joinAsHost(shopHost, uniqueUser("p3"));

    // T81 T3: snapshot each wallet before the clock starts (the split is the only income here).
    const moneyBefore = {
      restaurantHost: (await progressSnapshot(restaurantHost)).money,
      restaurantGuest: (await progressSnapshot(restaurantGuest)).money,
      shopHost: (await progressSnapshot(shopHost)).money,
    };

    // Both shifts run side by side, so the full suite waits one clock (240s by default) instead of two.
    await sendToGame(restaurantHost, "start_shift", { venue: "restaurant" });
    await sendToGame(shopHost, "start_shift", { venue: "shop" });
    const waitPlaying = (page: Page, venue: string) =>
      page.waitForFunction(
        (v) => {
          const state = (
            window as unknown as { __GAME__?: { state?: { phase?: string; venue?: string } } }
          ).__GAME__?.state;
          return state?.phase === "playing" && state.venue === v;
        },
        venue,
        { timeout: 20_000, polling: 200 },
      );
    await Promise.all([waitPlaying(restaurantHost, "restaurant"), waitPlaying(shopHost, "shop")]);

    const potatoCrate = station("r_crate_potato");
    const eggCrate = station("r_crate_egg");
    const cupShelf = shopStation("cup_shelf");
    const counter1 = shopStation("counter_1");
    const cupShelf2 = shopStation("cup_shelf_2");
    const potatoStand = { x: potatoCrate.x, y: potatoCrate.y + potatoCrate.height / 2 + 22 };
    const eggStand = { x: eggCrate.x, y: eggCrate.y - eggCrate.height / 2 - 22 };
    const cupStand = { x: cupShelf.x + cupShelf.width / 2 + 22, y: cupShelf.y };
    const counterStand = { x: counter1.x, y: counter1.y + counter1.height / 2 + 22 };
    const cup2Stand = { x: cupShelf2.x - cupShelf2.width / 2 - 22, y: cupShelf2.y };

    // Each stand must pick its own station on distance alone (the facing bias then only helps).
    expect(findNearestStationDef(potatoStand, "up")?.id).toBe("r_crate_potato");
    expect(findNearestStationDef(eggStand, "down")?.id).toBe("r_crate_egg");
    expect(findNearestStationDef(cupStand, "left")?.id).toBe("cup_shelf");
    expect(findNearestStationDef(counterStand, "up")?.id).toBe("counter_1");
    expect(findNearestStationDef(cup2Stand, "right")?.id).toBe("cup_shelf_2");

    // Restaurant: each player picks up an ingredient before the clock runs out.
    await warpFacing(restaurantHost, potatoStand.x, potatoStand.y, "up");
    await warpFacing(restaurantGuest, eggStand.x, eggStand.y, "down");
    await sendToGame(restaurantHost, "interact");
    await expect.poll(async () => (await roomSnapshot(restaurantHost)).self.heldItem).toBe("food:potato");
    await sendToGame(restaurantGuest, "interact");
    await expect.poll(async () => (await roomSnapshot(restaurantGuest)).self.heldItem).toBe("food:egg");

    // Tea shop: leave one cup on counter_1, then pick up a second cup from the other shelf.
    await warpFacing(shopHost, cupStand.x, cupStand.y, "left");
    await sendToGame(shopHost, "interact");
    await expect.poll(async () => (await roomSnapshot(shopHost)).self.heldItem).toBe("cup");
    await warpFacing(shopHost, counterStand.x, counterStand.y, "up");
    await sendToGame(shopHost, "interact");
    await expect.poll(async () => (await roomSnapshot(shopHost)).stations["counter_1"]).toBe("cup");
    await expect.poll(async () => (await roomSnapshot(shopHost)).self.heldItem).toBe("");
    await warpFacing(shopHost, cup2Stand.x, cup2Stand.y, "right");
    await sendToGame(shopHost, "interact");
    await expect.poll(async () => (await roomSnapshot(shopHost)).self.heldItem).toBe("cup");

    // Before closing time: one ingredient per restaurant hand, a cup in the shop hand and on the counter.
    expect((await roomSnapshot(restaurantHost)).players.map((p) => p.heldItem).sort()).toEqual([
      "food:egg",
      "food:potato",
    ]);
    const shopBefore = await roomSnapshot(shopHost);
    expect(shopBefore.self.heldItem).toBe("cup");
    expect(shopBefore.stations["counter_1"]).toBe("cup");

    // T81 T3: nothing is credited while the shifts are still running.
    for (const page of [restaurantHost, restaurantGuest, shopHost]) {
      const progress = await progressSnapshot(page);
      expect(progress).toMatchObject({
        xp: 0,
        shopShifts: 0,
        restaurantShifts: 0,
        fishingSessions: 0,
        harvests: 0,
        earnedMoney: 0,
      });
    }

    // Let both clocks run out on their own: no new shift is started.
    const waitEnded = (page: Page) =>
      page.waitForFunction(
        () => (window as unknown as { __GAME__?: { state?: { phase?: string } } }).__GAME__?.state?.phase === "ended",
        undefined,
        { timeout: 260_000, polling: 500 },
      );
    await Promise.all([waitEnded(restaurantHost), waitEnded(shopHost)]);

    // Both restaurant sessions see both hands empty; the square keeps its cup.
    for (const page of [restaurantHost, restaurantGuest]) {
      const snap = await roomSnapshot(page);
      expect(snap.phase).toBe("ended");
      expect(snap.shiftTimeLeft).toBe(0);
      expect(snap.players.map((p) => p.heldItem)).toEqual(["", ""]);
    }
    const shopAfter = await roomSnapshot(shopHost);
    expect(shopAfter.phase).toBe("ended");
    expect(shopAfter.shiftTimeLeft).toBe(0);
    expect(shopAfter.self.heldItem).toBe("");
    expect(shopAfter.stations["counter_1"]).toBe("cup");

    // T81 T3: each finisher earns one turn + 20 EXP in their own venue only. The wallet moves by the
    // applied share (never below zero), and lifetime earnings count only a positive share.
    const finished = {
      restaurantHost: await progressSnapshot(restaurantHost),
      restaurantGuest: await progressSnapshot(restaurantGuest),
      shopHost: await progressSnapshot(shopHost),
    };
    for (const key of ["restaurantHost", "restaurantGuest"] as const) {
      const progress = finished[key];
      expect(progress.xp).toBe(20);
      expect(progress.restaurantShifts).toBe(1);
      expect(progress.shopShifts).toBe(0);
    }
    expect(finished.shopHost.xp).toBe(20);
    expect(finished.shopHost.shopShifts).toBe(1);
    expect(finished.shopHost.restaurantShifts).toBe(0);
    for (const key of ["restaurantHost", "restaurantGuest", "shopHost"] as const) {
      const progress = finished[key];
      expect(progress.fishingSessions).toBe(0);
      expect(progress.harvests).toBe(0);
      expect(progress.earnedMoney).toBe(Math.max(0, progress.shiftShare));
      expect(progress.money).toBe(moneyBefore[key] + progress.shiftShare);
    }
  } finally {
    await restaurantHostCtx.close();
    await restaurantGuestCtx.close();
    await shopHostCtx.close();
  }
});

test("T3: the menu is 11 dishes plus the Noel and Tet ones, every ingredient and cooking step has a crate and a machine, no spare crates", () => {
  expect(DISHES.map((d) => d.id), "the 11 kept dishes, the Noel yule log and the 3 Tet dishes").toEqual([
    "fries",
    "omurice",
    "sushi",
    "steak",
    "spaghetti",
    "salad",
    "mushroom_soup",
    "beef_stew",
    "orange_juice",
    "black_coffee",
    "latte",
    "yule_log",
    "tet_banh_chung",
    "tet_candied_fruit",
    "tet_fruit_tray",
  ]);

  const crates = RESTAURANT_STATIONS.filter((s) => s.type === StationType.Crate);
  const cookers = RESTAURANT_STATIONS.filter((s) => s.type === StationType.Cooker);
  const usedFoods = new Set<string>();
  const usedProcesses = new Set<string>();
  for (const d of DISHES) {
    for (const part of d.parts) {
      const [food, ...steps] = part.split(".");
      usedFoods.add(food);
      steps.forEach((step) => usedProcesses.add(step));
      expect(crates.some((c) => c.food === food), `${d.id}: no crate for ${food}`).toBe(true);
      for (const step of steps) {
        expect(cookers.some((k) => k.process === step), `${d.id}: no machine for ${step}`).toBe(true);
      }
    }
    expect(
      RESTAURANT_STATIONS.find((s) => s.type === StationType.Shelf && s.container === d.container),
      `${d.id}: no shelf for ${d.container}`,
    ).toBeDefined();
  }

  // Nothing in the kitchen goes unused.
  for (const c of crates) {
    expect(usedFoods.has(c.food ?? ""), `${c.id} serves no dish`).toBe(true);
  }
  for (const k of cookers) {
    expect(usedProcesses.has(k.process ?? ""), `${k.id} serves no dish`).toBe(true);
  }
});
