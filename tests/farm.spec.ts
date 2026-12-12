import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  FARM,
  FARM_BIRD_NEST,
  FARM_CROPS,
  FARM_ENTER_ZONE,
  FARM_EXIT_ZONE,
  FARM_LAND_COUNT,
  FARM_PLOT_COUNT,
  FARM_LAND_PRICES,
  FARM_POT_MAX_LEVEL,
  FARM_POT_PRICE,
  FARM_WORKER_APPEARANCES,
  FARM_WORKER_MAX,
  FARM_WORKER_HIRE_PRICE,
  FARM_WORKER_HOME,
  POND_ENTRY_SPAWN,
  RESTAURANT_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
  YARD,
  emptyFarmSave,
  farmGrowthSeconds,
  getCharacter,
  getFarmCrop,
  type FarmToolAction,
} from "@boba/shared";
import { joinAsHost, shopFile, submitPlayerName, writeShopSave } from "./helpers";

/**
 * Vegetable garden e2e (task .agents/tasks/2026-11-29-task-57-...):
 * - T1 plays a whole crop: buy plot / pot / seed from the shop buttons, till, sow, water, catch the
 *   pest, harvest through direct farm_action messages (the panel has no tending buttons any more),
 *   try a pot upgrade from the shop tab, check the warehouse, sell the harvest and leave through the exit mat.
 *   T64 made the shop sell the new succulent catalogue, so it buys an aloe pot + seed (lettuce
 *   pots retired) and checks the rendered thumbnails.
 * - T109 T1: the warehouse has one "Bán hết" button that sells every vegetable (legacy lettuce too).
 * - T2 checks the host-only rights (UI + direct messages) and that the two clients stay in sync.
 * - T70 T1: four hire slots (one per task), one sower takes both species from the shared seed store.
 * - T76 T1: opening an old garden drops its stored lettuce seeds (picker, warehouse, shop, direct
 *   messages) while the marker pot and the other species stay.
  * - T76 T2 catches the garden up offline (4 workers + a level-1 bird) on a legacy lettuce garden with
 *   a pre-sown plant: the plant is harvested once, the sower gets no retired seed, and reopening the
 *   garden neither repeats the harvest nor brings the seeds back.
 * - T89 T1 samples a full trip to the far lower plot: lane legs stay on y 372, the worker walks onto the land, the work beat lands
 *   beside the plot and the worker returns on the new absolute milestones.
 * - T103 T1-T3: birds are bought one by one (max 3, look picked), the fourth is refused, and a
 *   pre-T103 one-bird save loads as one bird of the same species.
 * Timing comes from the shared catalog; the spec waits on state patches / deadlines with expect.poll
 * instead of sleeping for the growth phases.
 */

let userSeq = 0;
/** Unique per test run: shops persist per username in server/data/. */
const uniqueUser = () => `farm-${Date.now().toString(36)}-${userSeq++}`;

const lettuce = FARM_CROPS.find((crop) => crop.id === "lettuce")!;
/** T64: the current catalogue's stand-in for "buy a new pot" cases (lettuce/carrot are legacy). */
const aloe = FARM_CROPS.find((crop) => crop.id === "aloe")!;
/** T68: pots are shared, so the seed picked at sow time decides the species. */
const echeveria = FARM_CROPS.find((crop) => crop.id === "echeveria")!;
const haworthia = FARM_CROPS.find((crop) => crop.id === "haworthia")!;
/** T108: the priciest cactus (×3.5 growth, 48 EXP) next to aloe (×1, 5 EXP). */
const saguaro = FARM_CROPS.find((crop) => crop.id === "saguaro-cactus")!;
/** T113: the pot-upgrade recipes (FARM_POT_UPGRADE_COST) use these pest species. */
const smallSucculent = FARM_CROPS.find((crop) => crop.id === "small-succulent")!;
const barrelCactus = FARM_CROPS.find((crop) => crop.id === "barrel-cactus")!;
const jadePlant = FARM_CROPS.find((crop) => crop.id === "jade-plant")!;

type PlotSnap = {
  id: number;
  owned: boolean;
  tilled: boolean;
  potSpecies: string;
  potLevel: number;
  cropSpecies: string;
  cropPhase: string;
  phaseEndsAt: number;
  pest: boolean;
};
type WorkerSnap = {
  task: string;
  appearance: string;
  nextActAt: number;
  /** -1 and all milestones 0 while the worker is free at home. */
  plotId: number;
  departAt: number;
  workAt: number;
  returnAt: number;
};
/** One bought bird (T103): `plotId` -1 and milestones 0 while it sits at the nest. */
type BirdSnap = {
  level: number;
  nextActAt: number;
  plotId: number;
  departAt: number;
  workAt: number;
  returnAt: number;
};
type Snap = {
  me: { x: number; y: number; money: number; host: boolean };
  farm: {
    plots: PlotSnap[];
    vegetables: Record<string, number>;
    seeds: Record<string, number>;
    pests: Record<string, number>;
    workers: WorkerSnap[];
    birds: BirdSnap[];
    processedAt: number;
  };
};

/** Read the local player + the synced garden from the live room state through the test hook. */
const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    type P = { x: number; y: number; money: number; host: boolean };
    type Plot = {
      id: number;
      owned: boolean;
      tilled: boolean;
      potSpecies: string;
      potLevel: number;
      cropSpecies: string;
      cropPhase: string;
      phaseEndsAt: number;
      pest: boolean;
    };
    type W = {
      task: string;
      appearance: string;
      nextActAt: number;
      plotId: number;
      departAt: number;
      workAt: number;
      returnAt: number;
    };
    type B = {
      level: number;
      nextActAt: number;
      plotId: number;
      departAt: number;
      workAt: number;
      returnAt: number;
    };
    type CountMap = { forEach(cb: (value: number, key: string) => void): void };
    const g = (
      window as unknown as {
        __GAME__: {
          room: { sessionId: string };
          state: {
            players: { get(id: string): P };
            farm: {
              plots: { forEach(cb: (plot: Plot) => void): void };
              vegetables: CountMap;
              seeds: CountMap;
              pests: CountMap;
              workers: { forEach(cb: (worker: W) => void): void };
              birds: { forEach(cb: (bird: B) => void): void };
              processedAt: number;
            };
          };
        };
      }
    ).__GAME__;
    const me = g.state.players.get(g.room.sessionId);
    const counts = (map: CountMap) => {
      const out: Record<string, number> = {};
      map.forEach((value, key) => {
        out[key] = value;
      });
      return out;
    };
    const plots: Plot[] = [];
    g.state.farm.plots.forEach((plot) =>
      plots.push({
        id: plot.id,
        owned: plot.owned,
        tilled: plot.tilled,
        potSpecies: plot.potSpecies,
        potLevel: plot.potLevel,
        cropSpecies: plot.cropSpecies,
        cropPhase: plot.cropPhase,
        phaseEndsAt: plot.phaseEndsAt,
        pest: plot.pest,
      }),
    );
    const workers: W[] = [];
    g.state.farm.workers.forEach((worker) =>
      workers.push({
        task: worker.task,
        appearance: worker.appearance,
        nextActAt: worker.nextActAt,
        plotId: worker.plotId,
        departAt: worker.departAt,
        workAt: worker.workAt,
        returnAt: worker.returnAt,
      }),
    );
    const birds: B[] = [];
    g.state.farm.birds.forEach((bird) =>
      birds.push({
        level: bird.level,
        nextActAt: bird.nextActAt,
        plotId: bird.plotId,
        departAt: bird.departAt,
        workAt: bird.workAt,
        returnAt: bird.returnAt,
      }),
    );
    return {
      me: { x: me.x, y: me.y, money: me.money, host: me.host },
      farm: {
        plots,
        vegetables: counts(g.state.farm.vegetables),
        seeds: counts(g.state.farm.seeds),
        pests: counts(g.state.farm.pests),
        workers,
        birds,
        processedAt: g.state.farm.processedAt,
      },
    };
  });

/** Send a client -> server message through the test hook. */
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(
    ({ type, payload }) =>
      (window as unknown as { __GAME__: { send(t: string, p?: unknown): void } }).__GAME__.send(type, payload),
    { type, payload },
  );

/** Test-only teleport (server env DEBUG_WARP=1). */
const warp = (page: Page, x: number, y: number) => send(page, "debug_warp", { x, y });

const FARMS_GATE_CENTER = {
  x: (FARM_ENTER_ZONE.left + FARM_ENTER_ZONE.right) / 2,
  y: (FARM_ENTER_ZONE.top + FARM_ENTER_ZONE.bottom) / 2,
};
const FARM_EXIT_CENTER = {
  x: (FARM_EXIT_ZONE.left + FARM_EXIT_ZONE.right) / 2,
  y: (FARM_EXIT_ZONE.top + FARM_EXIT_ZONE.bottom) / 2,
};

/** Stand on the gate's doormat and use the door (the server teleports into the garden). */
const enterFarm = async (page: Page): Promise<void> => {
  await warp(page, FARMS_GATE_CENTER.x, FARMS_GATE_CENTER.y);
  await send(page, "use_door");
  await expect.poll(async () => (await snap(page)).me.x, { timeout: 10_000 }).toBeGreaterThanOrEqual(FARM.x);
  await expect(page.locator("#farm-panel")).toBeVisible();
};

/** Stand on the garden's exit mat and use the door (back to the street). */
const exitFarm = async (page: Page): Promise<void> => {
  await warp(page, FARM_EXIT_CENTER.x, FARM_EXIT_CENTER.y);
  await send(page, "use_door");
  await expect.poll(async () => (await snap(page)).me.y, { timeout: 10_000 }).toBeGreaterThanOrEqual(YARD.y);
  await expect(page.locator("#farm-panel")).toBeHidden();
};

/** Open a room as host on one page, then join that room as a named guest on another page. */
const joinAsGuest = async (page: Page, roomId: string, username: string): Promise<void> => {
  await page.goto(`/?test=1&room=${encodeURIComponent(roomId)}`);
  await submitPlayerName(page, username);
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
};

const roomIdOf = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __GAME__: { room: { roomId: string } } }).__GAME__.room.roomId);

const countOf = (counts: Record<string, number>, id: string) => counts[id] ?? 0;

type ToolSnap = {
  action: string;
  textureKey: string;
  displayWidth: number;
  displayHeight: number;
};

const sessionIdOf = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __GAME__: { room: { sessionId: string } } }).__GAME__.room.sessionId);

/** The tool that session is holding on that page, through the test hook (null while hidden). */
const farmTool = (page: Page, sessionId: string): Promise<ToolSnap | null> =>
  page.evaluate((sid) => {
    const g = (
      window as unknown as {
        __GAME__?: {
          farmTool(id: string): {
            action: string;
            textureKey: string;
            displayWidth: number;
            displayHeight: number;
          } | null;
        };
      }
    ).__GAME__;
    return g ? g.farmTool(sid) : null;
  }, sessionId);

/** Texture keys recorded in the task file for each tending action (client/src/scenes/farmToolArt.ts). */
const TOOL_TEXTURE: Record<FarmToolAction, string> = {
  till: "farm-tool-hoe",
  sow: "farm-tool-shovel",
  water: "farm-tool-watering-can",
  harvest: "farm-tool-scythe",
};

/**
 * Poll every page together: the doer shows the expected tool on all of them while the other player
 * shows nothing. Captures the on-screen size inside the poll (the sprite only lasts 0.8s; no sleeps).
 */
const expectFarmToolOn = async (
  pages: Page[],
  doerSession: string,
  otherSession: string,
  action: FarmToolAction,
): Promise<{ width: number; height: number }> => {
  let seen: { width: number; height: number } | undefined;
  await expect
    .poll(
      async () => {
        const snapshots = await Promise.all(
          pages.map(async (page) => ({
            doer: await farmTool(page, doerSession),
            other: await farmTool(page, otherSession),
          })),
        );
        const ok = snapshots.every(
          (shot) => shot.doer?.action === action && shot.doer.textureKey === TOOL_TEXTURE[action] && shot.other === null,
        );
        if (ok) {
          seen = { width: snapshots[0].doer!.displayWidth, height: snapshots[0].doer!.displayHeight };
        }
        return ok;
      },
      { timeout: 2_000, intervals: [25, 40, 60] },
    )
    .toBe(true);
  expect(Math.max(seen!.width, seen!.height)).toBeGreaterThanOrEqual(20);
  expect(Math.max(seen!.width, seen!.height)).toBeLessThanOrEqual(26);
  return seen!;
};

/** No page shows a tool on this session (e.g. after a refused action, or once the window passed). */
const expectNoFarmTool = async (pages: Page[], sessionId: string): Promise<void> => {
  await expect
    .poll(
      async () => (await Promise.all(pages.map((page) => farmTool(page, sessionId)))).every((tool) => tool === null),
      { timeout: 3_000 },
    )
    .toBe(true);
};

/**
 * A save whose garden already grew offline: one legacy lettuce pot (old {species, level} shape) with a
 * pre-sown plant, a second tilled plot with an empty pot, all four workers, a bird and 3 retired seeds.
 * The workers are written in the pre-T84 shape (no appearance / trip), so the JSON really reads like an
 * old save; parseFarmSave fills a deterministic look per task.
 */
function offlineFarmSave(base: number): Record<string, unknown> {
  const farm = emptyFarmSave(base - 1000);
  // Pre-T68 save: the pot carried its crop; parseFarmSave keeps the level and turns the retired
  // lettuce species into the compatibility marker. The plant was sown before opening the garden.
  farm.plots[0].owned = true;
  farm.plots[0].tilled = true;
  Object.assign(farm.plots[0], {
    pot: { species: "lettuce", level: 2 },
    crop: { species: "lettuce", phase: "sown" as const, phaseEndsAt: 0 },
  });
  // A second, empty plot: the sower would need a seed to plant there.
  farm.plots[1].owned = true;
  farm.plots[1].tilled = true;
  farm.plots[1].pot = { level: 1 };
  // Only retired seeds are stored: the purge on open must empty them before the sower acts.
  farm.storage.seeds = { lettuce: 3 };
  // Pre-T70/T84 workers: no appearance, no trip; the pre-T70 sower still carries the retired
  // species field, which the loader ignores. parseFarmSave gives each a deterministic look.
  (farm as unknown as { workers: unknown }).workers = [
    { task: "till", nextActAt: base },
    { task: "sow", nextActAt: base, species: "lettuce" },
    { task: "water", nextActAt: base },
    { task: "harvest", nextActAt: base },
  ];
  farm.birds = [{ level: 1, nextActAt: base }];
  return farm as unknown as Record<string, unknown>;
}

test("T1: one pot, two species (buy separately, pick the seed at sow time, re-sow after harvest)", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  // Old save without a farm: the garden starts empty. The pest stock covers the level I -> II recipe (T113).
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.storage.pests = { [aloe.id]: 3, [smallSucculent.id]: 2 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });
  await joinAsHost(page, user);
  await expect(page.locator("#farm-panel")).toBeHidden();

  await enterFarm(page);
  await expect.poll(async () => (await snap(page)).me.money).toBe(200);

  // Buy the first plot, the one shared pot and one seed of each species from the shop tab.
  await page.locator('.farm-tab[data-tab="shop"]').click();

  // One shared pot button and the 10 current species: no fresh lettuce/carrot pot or seed row.
  await expect(page.locator("#farm-buy-pot")).toHaveCount(1);
  await expect(page.locator(".farm-buy-seeds:visible")).toHaveCount(10);
  await expect(page.locator('.farm-buy-pot[data-species="lettuce"]')).toHaveCount(0);
  await expect(page.locator('.farm-buy-pot[data-species="carrot"]')).toHaveCount(0);
  await expect(page.locator('.farm-buy-seeds[data-species="lettuce"]')).toBeHidden();
  await expect(page.locator('.farm-buy-seeds[data-species="carrot"]')).toBeHidden();

  // The shared pot thumbnail and a grown-plant seed preview both load a real sprite.
  for (const selector of ["#farm-buy-pot img", `.farm-buy-seeds[data-species="${aloe.id}"] img`]) {
    const thumb = page.locator(selector);
    await expect(thumb).toHaveJSProperty("complete", true);
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }

  await page.locator("#farm-buy-plot").click();
  await expect.poll(async () => (await snap(page)).me.money).toBe(200 - FARM_LAND_PRICES[0]);
  await expect.poll(async () => (await snap(page)).farm.plots[0].owned).toBe(true);

  await page.locator("#farm-buy-pot").click();
  await expect
    .poll(async () => (await snap(page)).me.money)
    .toBe(200 - FARM_LAND_PRICES[0] - FARM_POT_PRICE);
  const potBought = (await snap(page)).farm.plots[0];
  expect(potBought.potLevel).toBe(1);
  // A fresh pot carries no species marker: the seed picked at sow time decides the crop.
  expect(potBought.potSpecies).toBe("");

  await page.locator(`.farm-buy-seeds[data-species="${aloe.id}"]`).click();
  await page.locator(`.farm-buy-seeds[data-species="${echeveria.id}"]`).click();
  const afterBuys = 200 - FARM_LAND_PRICES[0] - FARM_POT_PRICE - aloe.seedPrice - echeveria.seedPrice;
  await expect.poll(async () => (await snap(page)).me.money).toBe(afterBuys);
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, aloe.id)).toBe(1);
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, echeveria.id)).toBe(1);

  await page.locator('.farm-tab[data-tab="garden"]').click();

  // Sowing before tilling is refused by the server and keeps the seed.
  await send(page, "farm_action", { action: "sow", plot: 0, species: echeveria.id });
  await expect(page.locator("#farm-msg")).toContainText("sới");
  let refused = await snap(page);
  expect(countOf(refused.farm.seeds, echeveria.id)).toBe(1);
  expect(refused.farm.plots[0].cropSpecies).toBe("");

  // The garden tab only shows the plots and the staff now: tending goes through direct messages.
  await send(page, "farm_action", { action: "till", plot: 0 });
  await expect.poll(async () => (await snap(page)).farm.plots[0].tilled).toBe(true);

  // After tilling, sowing a species with no seed in the shared store is refused too.
  await send(page, "farm_action", { action: "sow", plot: 0, species: haworthia.id });
  await expect(page.locator("#farm-msg")).toContainText("hạt");
  refused = await snap(page);
  expect(countOf(refused.farm.seeds, haworthia.id)).toBe(0);
  expect(refused.farm.plots[0].cropSpecies).toBe("");

  // Sow the echeveria seed into the shared pot.
  await send(page, "farm_action", { action: "sow", plot: 0, species: echeveria.id });
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropSpecies).toBe(echeveria.id);
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase).toBe("sown");
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, echeveria.id)).toBe(0);
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, aloe.id)).toBe(1);

  await send(page, "farm_action", { action: "water", plot: 0 });
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase, { timeout: 10_000 }).toBe("seed");
  expect((await snap(page)).farm.plots[0].pest).toBe(false);

  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase, { timeout: 15_000 }).toBe("sprout");
  expect((await snap(page)).farm.plots[0].pest).toBe(false);

  // Mature plants are where pests show up: catch it by hand into the shared warehouse.
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase, { timeout: 15_000 }).toBe("mature");
  await expect.poll(async () => (await snap(page)).farm.plots[0].pest, { timeout: 10_000 }).toBe(true);
  await send(page, "farm_action", { action: "catch_pest", plot: 0 });
  await expect.poll(async () => countOf((await snap(page)).farm.pests, echeveria.id)).toBe(1);
  await expect.poll(async () => (await snap(page)).farm.plots[0].pest).toBe(false);

  // T77: Nâng chậu previews first. The popup shows the frozen facts (plot, pot I -> II, the recipe
  // of 3 aloe + 2 small succulent pests with the stored counts, $0, 65%) and Hủy closes it without spending anything.
  const beforeUpgrade = await snap(page);
  const levelBefore = beforeUpgrade.farm.plots[0].potLevel;
  expect(levelBefore).toBe(1);
  expect(countOf(beforeUpgrade.farm.pests, echeveria.id)).toBe(1);
  const moneyBeforeUpgrade = beforeUpgrade.me.money;

  // Nâng chậu now lives in the shop tab and targets the first potted plot below the top level.
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await expect(page.locator("#farm-upgrade")).toBeEnabled();
  await page.locator("#farm-upgrade").click();
  const popup = page.locator("#farm-upgrade-popup");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Ô 1");
  await expect(popup).toContainText("Chậu I");
  await expect(popup.locator(".farm-upgrade-ingredient")).toHaveCount(2);
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="aloe"]')).toContainText("3 Sâu nha đam");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="small-succulent"]')).toContainText("2 Sâu sen đá nhỏ");
  await expect(popup).toContainText("Tiền cần: $0");
  await expect(popup).toContainText("Tỉ lệ thành công: 65%");
  await expect(popup.locator(".farm-upgrade-level")).toHaveText(["I", "II"]);

  // Both pot images are the shared sprites for level I (terracotta) and level II (pink), loaded.
  const potFrom = page.locator("#farm-upgrade-img-from");
  const potTo = page.locator("#farm-upgrade-img-to");
  await expect(potFrom).toHaveAttribute("src", /aloe-pot-terracotta\.png$/);
  await expect(potTo).toHaveAttribute("src", /aloe-pot-pink\.png$/);
  for (const img of [potFrom, potTo]) {
    await expect(img).toHaveJSProperty("complete", true);
    await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }

  await page.locator("#farm-upgrade-cancel").click();
  await expect(popup).toBeHidden();
  const afterCancel = await snap(page);
  expect(afterCancel.farm.plots[0].potLevel).toBe(levelBefore);
  expect(countOf(afterCancel.farm.pests, echeveria.id)).toBe(1);
  expect(countOf(afterCancel.farm.pests, aloe.id)).toBe(3);
  expect(countOf(afterCancel.farm.pests, smallSucculent.id)).toBe(2);
  expect(afterCancel.me.money).toBe(moneyBeforeUpgrade);

  // Opening again and confirming spends the whole recipe (3 aloe + 2 small succulent): either the pot
  // levels up or the attempt fails (the pot never drops), and the wallet stays put either way.
  await page.locator("#farm-upgrade").click();
  await expect(popup).toBeVisible();
  await page.locator("#farm-upgrade-confirm").click();
  await expect(popup).toBeHidden();
  const result = page.locator("#farm-msg");
  await expect(result).toContainText(/lên cấp|thất bại/);
  const outcome = (await result.textContent()) ?? "";
  await expect.poll(async () => countOf((await snap(page)).farm.pests, aloe.id)).toBe(0);
  const upgraded = await snap(page);
  // The echeveria pest is not part of the level I -> II recipe, so it stays in the warehouse.
  expect(countOf(upgraded.farm.pests, smallSucculent.id)).toBe(0);
  expect(countOf(upgraded.farm.pests, echeveria.id)).toBe(1);
  expect(upgraded.me.money).toBe(moneyBeforeUpgrade);
  expect(upgraded.farm.plots[0].potLevel).toBe(/lên cấp/.test(outcome) ? levelBefore + 1 : levelBefore);
  const potLevelAfter = upgraded.farm.plots[0].potLevel;

  // Wait for the ripe phase on the absolute deadline, then harvest exactly one echeveria.
  // T108: echeveria grows ×1.4 (all phases), so the ripe wait is longer than the old 35 s.
  await expect
    .poll(async () => (await snap(page)).farm.plots[0].cropPhase, { timeout: Math.ceil(30 * 1.4 * 1000) + 15_000 })
    .toBe("ripe");
  await send(page, "farm_action", { action: "harvest", plot: 0 });
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, echeveria.id)).toBe(1);
  const harvested = (await snap(page)).farm.plots[0];
  expect(harvested.cropSpecies).toBe("");
  expect(harvested.tilled).toBe(false);
  // The crop is gone but the shared pot stays at the level it reached.
  expect(harvested.potLevel).toBe(potLevelAfter);
  expect(harvested.potSpecies).toBe("");

  // The warehouse shows the harvest, and the panel only lives in the garden.
  await page.locator('.farm-tab[data-tab="store"]').click();
  await expect(
    page.locator(`.farm-store-row[data-kind="vegetables"][data-species="${echeveria.id}"] .farm-count`),
  ).toHaveText("1");

  // Selling the harvested echeveria pays exactly its sell price into the wallet before selling.
  const beforeSell = (await snap(page)).me.money;
  expect(beforeSell).toBe(afterBuys);
  await page.locator("#farm-sell-all").click();
  await expect.poll(async () => (await snap(page)).me.money).toBe(beforeSell + echeveria.sellPrice);
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, echeveria.id)).toBe(0);

  // The pot stays: till the same plot and sow the other species stored before.
  await page.locator('.farm-tab[data-tab="garden"]').click();
  await send(page, "farm_action", { action: "till", plot: 0 });
  await expect.poll(async () => (await snap(page)).farm.plots[0].tilled).toBe(true);
  await send(page, "farm_action", { action: "sow", plot: 0, species: aloe.id });
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropSpecies).toBe(aloe.id);
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase).toBe("sown");
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, aloe.id)).toBe(0);

  await exitFarm(page);
});

test("T2: guest sows into the shared pot — rights, seed pick and a shared view", async ({ browser }) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const hostFarm = emptyFarmSave(base);
  hostFarm.storage.vegetables = { [aloe.id]: 1 };

  // Seed both wallets before either shop is opened; the host already has one harvested aloe.
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm: hostFarm });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    // The guest's trading buttons are disabled, and direct messages are refused without changing anything.
    await guest.locator('.farm-tab[data-tab="shop"]').click();
    await expect(guest.locator("#farm-buy-plot")).toBeDisabled();
    await expect(guest.locator("#farm-buy-pot")).toBeDisabled();
    await send(guest, "farm_action", { action: "buy_land", land: 0 });
    await expect(guest.locator("#farm-msg")).toContainText("chủ vườn");
    await send(guest, "farm_action", { action: "sell", species: aloe.id, count: 1 });
    await expect(guest.locator("#farm-msg")).toContainText("chủ vườn");
    const refused = await snap(host);
    expect(refused.me.money).toBe(200);
    expect(countOf(refused.farm.vegetables, aloe.id)).toBe(1);
    expect(refused.farm.plots[0].owned).toBe(false);

    // The host buys the plot, the shared pot and one haworthia seed; the guest sees the same garden.
    await host.locator('.farm-tab[data-tab="shop"]').click();
    await host.locator("#farm-buy-plot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[0].owned).toBe(true);
    await host.locator("#farm-buy-pot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[0].potLevel).toBe(1);
    await expect.poll(async () => (await snap(guest)).farm.plots[0].potLevel).toBe(1);
    await host.locator(`.farm-buy-seeds[data-species="${haworthia.id}"]`).click();
    await expect.poll(async () => countOf((await snap(host)).farm.seeds, haworthia.id)).toBe(1);
    const afterBuys = 200 - FARM_LAND_PRICES[0] - FARM_POT_PRICE - haworthia.seedPrice;
    await expect.poll(async () => (await snap(host)).me.money).toBe(afterBuys);

    // Tending is open to the guest: till, pick haworthia from the shared store and sow.
    await guest.locator('.farm-tab[data-tab="garden"]').click();
    await send(guest, "farm_action", { action: "till", plot: 0 });
    await expect.poll(async () => (await snap(guest)).farm.plots[0].tilled).toBe(true);
    await expect.poll(async () => (await snap(host)).farm.plots[0].tilled).toBe(true);

    await send(guest, "farm_action", { action: "sow", plot: 0, species: haworthia.id });
    for (const page of [host, guest]) {
      await expect.poll(async () => (await snap(page)).farm.plots[0].cropSpecies).toBe(haworthia.id);
      await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase).toBe("sown");
      await expect.poll(async () => (await snap(page)).farm.plots[0].potLevel).toBe(1);
      await expect.poll(async () => countOf((await snap(page)).farm.seeds, haworthia.id)).toBe(0);
    }

    // Selling is host-only: the guest's sell button is disabled while the host sells the stored aloe.
    await guest.locator('.farm-tab[data-tab="store"]').click();
    await expect(guest.locator("#farm-sell-all")).toBeDisabled();

    await host.locator('.farm-tab[data-tab="store"]').click();
    await host.locator("#farm-sell-all").click();
    const afterSell = afterBuys + aloe.sellPrice;
    await expect.poll(async () => (await snap(host)).me.money).toBe(afterSell);
    await expect.poll(async () => countOf((await snap(host)).farm.vegetables, aloe.id)).toBe(0);
    await expect.poll(async () => (await snap(guest)).me.money).toBe(200);

    // Selling again after the warehouse is empty adds nothing.
    await send(host, "farm_action", { action: "sell", species: aloe.id, count: 1 });
    await expect(host.locator("#farm-msg")).toContainText("rau");
    expect((await snap(host)).me.money).toBe(afterSell);
    expect(countOf((await snap(host)).farm.vegetables, aloe.id)).toBe(0);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T109 T1: the warehouse sells every vegetable with one 'Bán hết' button, legacy lettuce included", async ({
  page,
}) => {
  const user = uniqueUser();
  const farm = emptyFarmSave(Date.now());
  // No pot anywhere: the lettuce row shows only because it still has stock.
  farm.storage.vegetables = { [lettuce.id]: 3, [aloe.id]: 2, [echeveria.id]: 1 };
  await writeShopSave(user, { version: 1, money: 100, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);

  await page.locator('.farm-tab[data-tab="store"]').click();
  await expect(
    page.locator(`.farm-store-row[data-kind="vegetables"][data-species="${lettuce.id}"] .farm-count`),
  ).toHaveText("3");
  await expect(
    page.locator(`.farm-store-row[data-kind="vegetables"][data-species="${aloe.id}"] .farm-count`),
  ).toHaveText("2");
  // The per-crop sell buttons are gone; only the single warehouse button is left.
  await expect(page.locator(".farm-sell")).toHaveCount(0);
  await expect(page.locator(".farm-sell-all")).toHaveCount(0);

  const total = 3 * lettuce.sellPrice + 2 * aloe.sellPrice + echeveria.sellPrice;
  const sellAll = page.locator("#farm-sell-all");
  await expect(sellAll).toBeEnabled();
  await expect(sellAll).toContainText(`+$${total}`);

  await sellAll.click();
  await expect.poll(async () => (await snap(page)).me.money).toBe(100 + total);
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, lettuce.id)).toBe(0);
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, aloe.id)).toBe(0);
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, echeveria.id)).toBe(0);
  await expect(sellAll).toBeDisabled();
});

test("T95 T1: the host's buy button takes the next land in order, while guest and insufficient-funds purchases are refused", async ({
  browser,
}) => {
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  // $60 covers plot 0 ($40) but not plot 1 ($60) once plot 0 is paid.
  await writeShopSave(hostUser, { version: 1, money: 60, decorations: [] });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    await guest.locator('.farm-tab[data-tab="shop"]').click();
    await expect(guest.locator("#farm-buy-plot")).toBeDisabled();
    await send(guest, "farm_action", { action: "buy_land", land: 0 });
    await expect(guest.locator("#farm-msg")).toContainText("chủ vườn");
    expect((await snap(host)).me.money).toBe(60);
    expect((await snap(guest)).me.money).toBe(200);
    expect((await snap(host)).farm.plots[0].owned).toBe(false);

    // No plot picking: the button buys plot 0 ($40) by itself, then the next click targets plot 1 ($60).
    await host.locator('.farm-tab[data-tab="shop"]').click();
    await expect(host.locator("#farm-buy-plot")).toContainText(`Mua Ô 1 · $${FARM_LAND_PRICES[0]}`);
    await host.locator("#farm-buy-plot").click();
    for (const page of [host, guest]) {
      await expect.poll(async () => (await snap(page)).farm.plots[0].owned).toBe(true);
      await expect.poll(async () => (await snap(page)).farm.plots[6].owned).toBe(false);
    }
    await expect.poll(async () => (await snap(host)).me.money).toBe(60 - FARM_LAND_PRICES[0]);
    await expect.poll(async () => (await snap(guest)).me.money).toBe(200);
    await expect(host.locator("#farm-buy-plot")).toContainText(`Mua Ô 2 · $${FARM_LAND_PRICES[1]}`);

    await host.locator("#farm-buy-plot").click();
    await expect(host.locator("#farm-msg")).toContainText("Không đủ tiền");
    expect((await snap(host)).me.money).toBe(60 - FARM_LAND_PRICES[0]);
    expect((await snap(host)).farm.plots[6].owned).toBe(false);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T70 T1: one hire button with a look pick, and one worker takes two species from the shared seed store", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const base = Date.now();
  // Two owned plots with a level-1 pot each, no seeds and no workers; just enough money to hire one
  // worker ($150) and buy one seed of each species ($5 + $5).
  const farm = emptyFarmSave(base);
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: 1 };
  farm.plots[1].owned = true;
  farm.plots[1].pot = { level: 1 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();

  // No per-task hire buttons any more: one hire button, two look choices, the count in the title.
  const hireBtn = page.locator("#farm-hire-worker");
  await expect(page.locator(".farm-hire")).toHaveCount(0);
  await expect(page.locator(".farm-worker-pick")).toHaveCount(2);
  await expect(page.locator("#farm-worker-title")).toHaveText(`Nhân viên 0/${FARM_WORKER_MAX} · $${FARM_WORKER_HIRE_PRICE}/người`);

  // Hire one worker with the sunflower look: the wallet pays one hire price, the worker keeps the look
  // and no task (it is free until it leaves for a plot). With $50 left the button is disabled.
  await page.locator('.farm-worker-pick[data-look="sunflower"]').click();
  await expect(page.locator('.farm-worker-pick[data-look="sunflower"]')).toHaveClass(/selected/);
  await hireBtn.click();
  await expect.poll(async () => (await snap(page)).me.money).toBe(200 - FARM_WORKER_HIRE_PRICE);
  await expect(hireBtn).toBeDisabled();
  await expect(hireBtn).toHaveAttribute("title", "Không đủ tiền");
  let afterHire = await snap(page);
  expect(afterHire.farm.workers).toHaveLength(1);
  expect(afterHire.farm.workers[0].appearance).toBe("sunflower");
  expect(afterHire.farm.workers[0].task).toBe("");

  // With only $50 left the server refuses a second hire: no second worker and no second charge.
  await send(page, "farm_action", { action: "hire_worker", appearance: "mushroom" });
  await expect(page.locator("#farm-msg")).toContainText("Không đủ tiền");
  afterHire = await snap(page);
  expect(afterHire.me.money).toBe(200 - FARM_WORKER_HIRE_PRICE);
  expect(afterHire.farm.workers).toHaveLength(1);

  // One seed of each species goes into the shared store (one sower for both).
  await page.locator(`.farm-buy-seeds[data-species="${aloe.id}"]`).click();
  await page.locator(`.farm-buy-seeds[data-species="${echeveria.id}"]`).click();
  const afterBuys = 200 - FARM_WORKER_HIRE_PRICE - aloe.seedPrice - echeveria.seedPrice;
  await expect.poll(async () => (await snap(page)).me.money).toBe(afterBuys);
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, aloe.id)).toBe(1);
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, echeveria.id)).toBe(1);

  // Till both pots: the sower takes the seeds itself in FARM_CROPS order, one per turn.
  await send(page, "farm_action", { action: "till", plot: 0 });
  await send(page, "farm_action", { action: "till", plot: 1 });
  await expect
    .poll(async () => {
      const state = await snap(page);
      return state.farm.plots[0].tilled && state.farm.plots[1].tilled;
    })
    .toBe(true);
  await expect
    .poll(
      async () => {
        const state = await snap(page);
        return `${state.farm.plots[0].cropSpecies}:${state.farm.plots[1].cropSpecies}`;
      },
      { timeout: 35_000 },
    )
    .toBe(`${aloe.id}:${echeveria.id}`);
  const sowed = await snap(page);
  // The same worker waters its own sown plant on a later trip (water comes before sow), so the phase
  // may already be past "sown": only check that both plants are still growing.
  expect(sowed.farm.plots[0].cropPhase).not.toBe("");
  expect(sowed.farm.plots[1].cropPhase).not.toBe("");
  expect(countOf(sowed.farm.seeds, aloe.id)).toBe(0);
  expect(countOf(sowed.farm.seeds, echeveria.id)).toBe(0);
  expect(sowed.me.money).toBe(afterBuys);
  expect(sowed.farm.workers).toHaveLength(1);
});

test("T76 T1: opening an old garden drops its retired lettuce seeds but keeps the rest", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const user = uniqueUser();
  // A legacy garden: plot 0 bought, tilled, an old {species, level} lettuce pot, 3 lettuce + 2 aloe seeds.
  const farm = emptyFarmSave(Date.now());
  farm.plots[0].owned = true;
  farm.plots[0].tilled = true;
  Object.assign(farm.plots[0], { pot: { species: "lettuce", level: 2 } });
  farm.storage.seeds = { lettuce: 3, aloe: 2 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // The shared seed store keeps only the seeds still sold: aloe stays, the purged lettuce does not.
  await expect.poll(async () => countOf((await snap(page)).farm.seeds, aloe.id)).toBe(2);
  expect(countOf((await snap(page)).farm.seeds, lettuce.id)).toBe(0);

  // Warehouse: the retired seed row is not generated at all (even with the marker pot), aloe still shows 2.
  await page.locator('.farm-tab[data-tab="store"]').click();
  await expect(page.locator(`.farm-store-row[data-kind="seeds"][data-species="${lettuce.id}"]`)).toHaveCount(0);
  await expect(page.locator(`.farm-store-row[data-kind="seeds"][data-species="${aloe.id}"] .farm-count`)).toHaveText("2");

  // Shop: no lettuce seed button; aloe's stays visible and enabled.
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await expect(page.locator(`.farm-buy-seeds[data-species="${lettuce.id}"]`)).toHaveCount(0);
  await expect(page.locator(`.farm-buy-seeds[data-species="${aloe.id}"]`)).toBeVisible();
  await expect(page.locator(`.farm-buy-seeds[data-species="${aloe.id}"]`)).toBeEnabled();

  // The purge is saved even with no worker: the local JSON loses the lettuce entry before any action.
  type SavedSeeds = { farm?: { storage?: { seeds?: Record<string, number> } } };
  const savedSeeds = async (): Promise<Record<string, number> | undefined> => {
    try {
      const save = JSON.parse(await readFile(shopFile(user), "utf8")) as SavedSeeds;
      return save.farm?.storage?.seeds;
    } catch {
      return undefined;
    }
  };
  await expect
    .poll(async () => {
      const seeds = await savedSeeds();
      return seeds ? "lettuce" in seeds : true;
    }, { timeout: 10_000 })
    .toBe(false);
  expect((await savedSeeds())?.aloe).toBe(2);

  // The synced state agrees: no lettuce seed, both aloe seeds still there.
  const opened = await snap(page);
  expect(countOf(opened.farm.seeds, lettuce.id)).toBe(0);
  expect(countOf(opened.farm.seeds, aloe.id)).toBe(2);

  // Directly buying the retired seed is refused: the shop no longer sells it.
  await send(page, "farm_action", { action: "buy_seed", species: lettuce.id, count: 1 });
  await expect(page.locator("#farm-msg")).toContainText("ngừng bán");

  // Directly sowing it is refused too: the shared store has no seed left.
  await send(page, "farm_action", { action: "sow", plot: 0, species: lettuce.id });
  await expect(page.locator("#farm-msg")).toContainText("Hết hạt");

  // Nothing else moved: wallet, the empty tilled plot with its level-2 marker pot, and the aloe seeds.
  const after = await snap(page);
  expect(after.me.money).toBe(200);
  expect(after.farm.plots[0].cropSpecies).toBe("");
  expect(after.farm.plots[0].potLevel).toBe(2);
  expect(after.farm.plots[0].potSpecies).toBe(lettuce.id);
  expect(countOf(after.farm.seeds, lettuce.id)).toBe(0);
  expect(countOf(after.farm.seeds, aloe.id)).toBe(2);
  const saved = await savedSeeds();
  expect(saved?.lettuce).toBeUndefined();
  expect(saved?.aloe).toBe(2);
});

test("T76 T2: a pre-sown lettuce is harvested offline, the retired seed never returns and reopening repeats nothing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  // Deadlines 2 minutes in the past: enough for one farm cycle (water -> ripe -> harvest) and a few acts.
  const base = Date.now() - 120_000;
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm: offlineFarmSave(base) });

  await joinAsHost(page, user);
  await enterFarm(page);

  // Only the pre-sown plant yields: the sower has no seed left, so plot 1 stays empty.
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, lettuce.id), { timeout: 20_000 }).toBe(1);
  // Free workers keep working after the harvest (they may re-till the emptied plot): wait until all are home.
  await expect
    .poll(async () => (await snap(page)).farm.workers.every((worker) => worker.plotId === -1), { timeout: 20_000 })
    .toBe(true);
  const caughtUp = await snap(page);
  expect(countOf(caughtUp.farm.seeds, lettuce.id)).toBe(0);
  expect(countOf(caughtUp.farm.pests, lettuce.id)).toBeGreaterThanOrEqual(1);
  // Legacy workers without a trip are free: no task is kept, and all four are general workers.
  expect(caughtUp.farm.workers.map((worker) => worker.task)).toEqual(["", "", "", ""]);
  expect(caughtUp.farm.birds.map((bird) => bird.level)).toEqual([1]);
  // Nothing is sold automatically: the wallet stays put and the vegetable stays in the warehouse.
  expect(caughtUp.me.money).toBe(200);
  expect(countOf(caughtUp.farm.vegetables, lettuce.id)).toBe(1);
  expect(caughtUp.farm.plots[1].cropSpecies).toBe("");
  expect(caughtUp.farm.plots[1].potLevel).toBe(1);
  // The legacy pot keeps its level; its old species becomes the compatibility marker.
  expect(caughtUp.farm.plots[0].potLevel).toBe(2);
  expect(caughtUp.farm.plots[0].potSpecies).toBe(lettuce.id);

  // The save reflects the catch-up counts (and no retired seeds), all four tasks and a processed marker.
  await expect
    .poll(
      async () => {
        try {
          const save = JSON.parse(await readFile(shopFile(user), "utf8")) as {
            farm?: { storage?: { vegetables?: Record<string, number> } };
          };
          return save.farm?.storage?.vegetables?.lettuce ?? 0;
        } catch {
          return -1;
        }
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  const saved = JSON.parse(await readFile(shopFile(user), "utf8")) as {
    money: number;
    farm: {
      storage: { vegetables: Record<string, number>; seeds: Record<string, number>; pests: Record<string, number> };
      workers: { task: string }[];
      birds: { level: number }[];
      processedAt: number;
    };
  };
  const state = await snap(page);
  expect(saved.money).toBe(200);
  expect(saved.farm.storage.vegetables.lettuce).toBe(countOf(state.farm.vegetables, lettuce.id));
  expect(saved.farm.storage.seeds.lettuce).toBeUndefined();
  expect(countOf(saved.farm.storage.pests, lettuce.id)).toBe(countOf(state.farm.pests, lettuce.id));
  expect(saved.farm.workers).toHaveLength(4);
  // Free workers are saved without a task key.
  expect(saved.farm.workers.map((worker) => worker.task ?? "")).toEqual(["", "", "", ""]);
  expect(saved.farm.birds.map((bird) => bird.level)).toEqual([1]);
  expect(saved.farm.processedAt).toBeGreaterThan(base);

  // No fresh lettuce seed or pot exists (T76 T1 covers the shop checks); the picker has no lettuce.
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await expect(page.locator(`.farm-buy-seeds[data-species="${lettuce.id}"]`)).toHaveCount(0);
  await expect(page.locator(`.farm-buy-pot[data-species="${lettuce.id}"]`)).toHaveCount(0);

  // The warehouse offers the harvested lettuce for sale, but keeps no retired seed row.
  await page.locator('.farm-tab[data-tab="store"]').click();
  await expect(
    page.locator(`.farm-store-row[data-kind="vegetables"][data-species="${lettuce.id}"]`),
  ).toBeVisible();
  await expect(page.locator("#farm-sell-all")).toBeEnabled();
  await expect(page.locator(`.farm-store-row[data-kind="seeds"][data-species="${lettuce.id}"]`)).toHaveCount(0);

  // Leave, then open the same garden again: the harvest is not repeated and the seed does not come back.
  const before = {
    vegetables: countOf(state.farm.vegetables, lettuce.id),
    pests: countOf(state.farm.pests, lettuce.id),
  };
  await page.locator("#leave-btn").click();
  // The name is remembered: the lobby offers "Tạo phòng" directly (same name, same browser).
  await expect(page.locator("#create-btn")).toBeVisible();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterFarm(page);

  const reopened = await snap(page);
  expect(countOf(reopened.farm.vegetables, lettuce.id)).toBe(before.vegetables);
  expect(countOf(reopened.farm.pests, lettuce.id)).toBe(before.pests);
  expect(countOf(reopened.farm.seeds, lettuce.id)).toBe(0);
  expect(reopened.me.money).toBe(200);
  expect(reopened.farm.processedAt).toBeGreaterThan(base);
});

// --------------------------------------------------------- T84: worker looks and trips

/** Both pages see the same free worker (home, no trip) with a look from the shared catalog. */
const expectIdleWorker = async (
  pages: Page[],
): Promise<{ task: string; appearance: string }> => {
  let worker: WorkerSnap | undefined;
  await expect
    .poll(async () => {
      const snaps = await Promise.all(pages.map((page) => snap(page)));
      const rows = snaps.map((state) => state.farm.workers[0]);
      const first = rows[0];
      const ok =
        !!first &&
        rows.every(
          (row) =>
            !!row &&
            row.task === first.task &&
            row.appearance === first.appearance &&
            row.plotId === -1 &&
            row.departAt === 0 &&
            row.workAt === 0 &&
            row.returnAt === 0,
        ) &&
        (FARM_WORKER_APPEARANCES as readonly string[]).includes(first.appearance);
      if (ok) worker = first;
      return ok;
    }, { timeout: 15_000, intervals: [50, 100] })
    .toBe(true);
  return { task: worker!.task, appearance: worker!.appearance };
};

/** Both pages see the same trip, and there is still a comfortable gap before its work milestone. */
const expectTripBeforeWork = async (
  pages: Page[],
  plotId: number,
): Promise<WorkerSnap> => {
  let trip: WorkerSnap | undefined;
  await expect
    .poll(async () => {
      const snaps = await Promise.all(pages.map((page) => snap(page)));
      const rows = snaps.map((state) => state.farm.workers[0]);
      const first = rows[0];
      const ok =
        !!first &&
        rows.every(
          (row) =>
            !!row &&
            row.task === first.task &&
            row.appearance === first.appearance &&
            row.plotId === plotId &&
            row.departAt === first.departAt &&
            row.workAt === first.workAt &&
            row.returnAt === first.returnAt &&
            row.departAt > 0 &&
            row.departAt < row.workAt &&
            row.workAt < row.returnAt,
        ) &&
        // Leave enough room for the caller to act and read the state before the task lands.
        Date.now() < first.workAt - 300;
      if (ok) trip = first;
      return ok;
    }, { timeout: 15_000, intervals: [50, 100] })
    .toBe(true);
  return trip!;
};

test("T84 T1: hire syncs one look and the trip milestones to both players, then the till lands and the trip ends", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 0 is bought and still unsown/untilled: only the till worker has work to do.
  farm.plots[0].owned = true;
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const pages = [host, guest];
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    // The host hires the till worker and pays exactly one hire price; the guest's wallet is untouched.
    await send(host, "farm_action", { action: "hire_worker", appearance: "mushroom" });
    await expect.poll(async () => (await snap(host)).me.money).toBe(200 - FARM_WORKER_HIRE_PRICE);
    await expect.poll(async () => (await snap(guest)).me.money).toBe(200);
    const idle = await expectIdleWorker(pages);
    // A hired worker is free (no task) and keeps the look it was hired with.
    expect(idle.task).toBe("");
    expect(idle.appearance).toBe("mushroom");

    // Both clients watch the same worker leave for plot 0 before it acts there.
    const firstTrip = await expectTripBeforeWork(pages, 0);
    expect(firstTrip.appearance).toBe(idle.appearance);
    for (const page of pages) {
      const before = await snap(page);
      expect(before.farm.plots[0].tilled).toBe(false);
      expect(before.farm.workers[0].plotId).toBe(0);
      expect(before.farm.workers[0].departAt).toBe(firstTrip.departAt);
      expect(before.farm.workers[0].workAt).toBe(firstTrip.workAt);
      expect(before.farm.workers[0].returnAt).toBe(firstTrip.returnAt);
      expect(before.me.money).toBe(page === host ? 200 - FARM_WORKER_HIRE_PRICE : 200);
    }

    // The till lands at workAt (the synced marker covers it) while the trip is still on its way home.
    let working: WorkerSnap | undefined;
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        const rows = states.map((state) => state.farm.workers[0]);
        const ok =
          states.every((state) => state.farm.plots[0].tilled && state.farm.processedAt >= firstTrip.workAt) &&
          rows.every(
            (row) =>
              !!row &&
              row.plotId === 0 &&
              row.departAt === firstTrip.departAt &&
              row.workAt === firstTrip.workAt &&
              row.returnAt === firstTrip.returnAt,
          );
        if (ok) working = rows[0];
        return ok;
      }, { timeout: 10_000, intervals: [50, 100] })
      .toBe(true);
    expect(working!.appearance).toBe(idle.appearance);

    // Back home the trip is cleared, the plot stays tilled and the look does not change.
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        return states.every((state) => {
          const worker = state.farm.workers[0];
          return (
            state.farm.plots[0].tilled &&
            worker.plotId === -1 &&
            worker.departAt === 0 &&
            worker.workAt === 0 &&
            worker.returnAt === 0 &&
            worker.appearance === idle.appearance &&
            worker.task === ""
          );
        });
      }, { timeout: 10_000 })
      .toBe(true);
    const home = await snap(host);
    expect(home.farm.plots[0].tilled).toBe(true);
    expect(home.me.money).toBe(200 - FARM_WORKER_HIRE_PRICE);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T84 T2: a guest tills the target first — the worker keeps plot 0, skips it, then takes plot 1 on the next trip", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Two bought, untilled plots: the till worker targets the first one.
  farm.plots[0].owned = true;
  farm.plots[1].owned = true;
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const pages = [host, guest];
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    await send(host, "farm_action", { action: "hire_worker", appearance: "mushroom" });
    const idle = await expectIdleWorker(pages);

    // While the worker is still walking to plot 0, the guest tills that same plot by hand.
    const firstTrip = await expectTripBeforeWork(pages, 0);
    expect(firstTrip.appearance).toBe(idle.appearance);
    await send(guest, "farm_action", { action: "till", plot: 0 });
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        return (
          states.every((state) => state.farm.plots[0].tilled && !state.farm.plots[1].tilled) &&
          Date.now() < firstTrip.workAt
        );
      }, { timeout: 10_000, intervals: [50, 100] })
      .toBe(true);

    // At workAt the worker keeps its original destination (plot 0), skips the now-tilled plot and
    // heads home; plot 1 is still untouched.
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        return states.every((state) => {
          const worker = state.farm.workers[0];
          return (
            worker.plotId === 0 &&
            worker.nextActAt === firstTrip.returnAt &&
            state.farm.plots[0].tilled &&
            !state.farm.plots[1].tilled
          );
        });
      }, { timeout: 10_000, intervals: [50, 100] })
      .toBe(true);

    // The next trip is a new one (a later departure) and only it targets and tills plot 1.
    let secondTrip: WorkerSnap | undefined;
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        const rows = states.map((state) => state.farm.workers[0]);
        const first = rows[0];
        const ok =
          !!first &&
          first.plotId === 1 &&
          first.departAt > firstTrip.departAt &&
          first.appearance === idle.appearance &&
          states.every((state) => !state.farm.plots[1].tilled);
        if (ok) secondTrip = first;
        return ok;
      }, { timeout: 15_000, intervals: [50, 100] })
      .toBe(true);
    expect(secondTrip!.workAt).toBeGreaterThan(firstTrip.workAt);
    expect(secondTrip!.returnAt).toBeGreaterThan(firstTrip.returnAt);

    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        return states.every(
          (state) =>
            state.farm.plots[0].tilled &&
            state.farm.plots[1].tilled &&
            state.farm.workers[0].appearance === idle.appearance,
        );
      }, { timeout: 10_000 })
      .toBe(true);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T84 T3: an expired trip is caught up once without replaying, and reopening keeps the looks", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const now = Date.now();
  // The harvest trip is already past by wall-clock time when the garden opens: replays once on load.
  const departAt = now - 14_000;
  const workAt = now - 12_000;
  const returnAt = now - 10_000;
  const processedAt = now - 13_000;
  const farm = emptyFarmSave(processedAt);
  farm.processedAt = processedAt;
  farm.plots[0].owned = true;
  farm.plots[0].tilled = true;
  farm.plots[0].pot = { level: 1 };
  // parseFarmSave needs a positive past phaseEndsAt to keep a ripe crop.
  farm.plots[0].crop = { species: aloe.id, phase: "ripe", phaseEndsAt: departAt - 1_000 };
  // The harvest worker's trip is written with its look; the water worker keeps the pre-T84 shape
  // (no appearance, no trip) and never finds a sown crop to water.
  (farm as unknown as { workers: unknown }).workers = [
    {
      task: "harvest",
      appearance: "mushroom",
      nextActAt: workAt,
      trip: { plotId: 0, departAt, workAt, returnAt },
    },
    { task: "water", nextActAt: workAt },
  ];
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // Harvesting leaves the plot untilled, so a free worker may re-till it on a catch-up trip: wait until
  // every worker is home, then the harvest is done exactly once and no trip is left over.
  await expect
    .poll(async () => (await snap(page)).farm.workers.every((worker) => worker.plotId === -1), { timeout: 15_000 })
    .toBe(true);
  const first = await snap(page);
  expect(first.farm.workers).toHaveLength(2);
  for (const worker of first.farm.workers) {
    expect(worker.departAt).toBe(0);
    expect(worker.workAt).toBe(0);
    expect(worker.returnAt).toBe(0);
  }
  // The legacy workers are general now: the harvest worker keeps its saved look by position.
  const harvestWorker = first.farm.workers[0];
  const waterWorker = first.farm.workers[1];
  expect(harvestWorker.appearance).toBe("mushroom");
  expect(FARM_WORKER_APPEARANCES as readonly string[]).toContain(waterWorker.appearance);
  expect(first.farm.plots[0].cropSpecies).toBe("");
  expect(countOf(first.farm.vegetables, aloe.id)).toBe(1);
  expect(first.me.money).toBe(200);

  type SavedFarm = {
    money: number;
    farm: {
      processedAt: number;
      storage: { vegetables: Record<string, number> };
      workers: { task: string; appearance?: string; trip?: unknown }[];
    };
  };
  const readSave = async (): Promise<SavedFarm | undefined> => {
    try {
      return JSON.parse(await readFile(shopFile(user), "utf8")) as SavedFarm;
    } catch {
      return undefined;
    }
  };
  // The catch-up result is written back: marker past returnAt, no trip, one aloe and valid looks.
  await expect
    .poll(async () => {
      const save = await readSave();
      const worker = save?.farm.workers[0];
      return !!(
        save &&
        worker &&
        worker.trip === undefined &&
        save.farm.processedAt >= returnAt &&
        (save.farm.storage.vegetables[aloe.id] ?? 0) === 1
      );
    }, { timeout: 15_000 })
    .toBe(true);
  const saved = (await readSave())!;
  expect(saved.money).toBe(200);
  const savedHarvest = saved.farm.workers[0];
  const savedWater = saved.farm.workers[1];
  expect(savedHarvest.appearance).toBe("mushroom");
  expect(savedHarvest.trip).toBeUndefined();
  expect(FARM_WORKER_APPEARANCES as readonly string[]).toContain(savedWater.appearance);
  expect(saved.farm.processedAt).toBeGreaterThanOrEqual(returnAt);

  // Leave and reopen the same shop: neither the harvest nor the trip is replayed.
  await page.locator("#leave-btn").click();
  await expect(page.locator("#create-btn")).toBeVisible();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterFarm(page);

  const reopened = await snap(page);
  for (const worker of reopened.farm.workers) {
    expect(worker.plotId).toBe(-1);
    expect(worker.departAt).toBe(0);
    expect(worker.workAt).toBe(0);
    expect(worker.returnAt).toBe(0);
  }
  expect(reopened.farm.workers[0].appearance).toBe("mushroom");
  expect(reopened.farm.workers[1].appearance).toBe(waterWorker.appearance);
  expect(reopened.farm.plots[0].cropSpecies).toBe("");
  expect(countOf(reopened.farm.vegetables, aloe.id)).toBe(1);
  expect(reopened.me.money).toBe(200);
});

// --------------------------------------------------------- T101: shared workers, look pick, status

test("T101 T1: thuê tối đa 8 nhân viên, chọn nhân vật trước khi thuê, người thứ 9 bị từ chối", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const base = Date.now();
  // Nothing bought yet, so the hired workers have no job and the counts stay exact.
  await writeShopSave(user, { version: 1, money: 2000, decorations: [], farm: emptyFarmSave(base) });

  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();

  // Two looks to pick from, one hire button, the count in the title.
  const hireBtn = page.locator("#farm-hire-worker");
  await expect(page.locator("#farm-worker-title")).toHaveText(`Nhân viên 0/${FARM_WORKER_MAX} · $${FARM_WORKER_HIRE_PRICE}/người`);
  await expect(page.locator(".farm-worker-pick")).toHaveCount(2);

  // Pick the mushroom look and hire: one hire price, the look is kept, the worker is free (no task).
  await page.locator('.farm-worker-pick[data-look="mushroom"]').click();
  await expect(page.locator('.farm-worker-pick[data-look="mushroom"]')).toHaveClass(/selected/);
  await hireBtn.click();
  await expect.poll(async () => (await snap(page)).farm.workers.length).toBe(1);
  let state = await snap(page);
  expect(state.farm.workers[0]).toMatchObject({ appearance: "mushroom", task: "", plotId: -1 });
  expect(state.me.money).toBe(2000 - FARM_WORKER_HIRE_PRICE);
  await expect(page.locator("#farm-worker-title")).toHaveText(`Nhân viên 1/${FARM_WORKER_MAX} · $${FARM_WORKER_HIRE_PRICE}/người`);

  // Pick the sunflower look and hire the second one.
  await page.locator('.farm-worker-pick[data-look="sunflower"]').click();
  await hireBtn.click();
  await expect.poll(async () => (await snap(page)).farm.workers.length).toBe(2);
  state = await snap(page);
  expect(state.farm.workers[1].appearance).toBe("sunflower");
  expect(state.me.money).toBe(2000 - 2 * FARM_WORKER_HIRE_PRICE);

  // More hires through the message (the total reaches the cap of 8).
  for (let i = 0; i < FARM_WORKER_MAX - 2; i++) {
    await send(page, "farm_action", { action: "hire_worker", appearance: "sunflower" });
  }
  await expect.poll(async () => (await snap(page)).farm.workers.length).toBe(FARM_WORKER_MAX);
  state = await snap(page);
  expect(state.me.money).toBe(2000 - FARM_WORKER_MAX * FARM_WORKER_HIRE_PRICE);
  await expect(hireBtn).toBeDisabled();
  await expect(hireBtn).toContainText(`✓ Đã đủ ${FARM_WORKER_MAX} nhân viên`);

  // The ninth hire is refused by the server, and the old task payload is refused too: no charge, no new worker.
  await send(page, "farm_action", { action: "hire_worker", appearance: "mushroom" });
  await expect(page.locator("#farm-msg")).toContainText(`Đã đủ ${FARM_WORKER_MAX} nhân viên`);
  await send(page, "farm_action", { action: "hire_worker", task: "till" });
  state = await snap(page);
  expect(state.farm.workers).toHaveLength(FARM_WORKER_MAX);
  expect(state.me.money).toBe(2000 - FARM_WORKER_MAX * FARM_WORKER_HIRE_PRICE);

  // The per-task hire buttons and the extra-worker block are gone.
  await expect(page.locator(".farm-hire")).toHaveCount(0);
  await expect(page.locator("#farm-hire-extra")).toHaveCount(0);
});

test("T101 T2: mỗi nhân viên tự làm cả 4 việc và hai người không nhắm cùng một ô", async ({ page }) => {
  test.setTimeout(150_000);
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 0: ripe crop (harvest). Plot 1: sown crop (water). Plot 2: tilled with an empty pot and one
  // seed in the store (sow). Plot 3: bought but untilled (till). Both free workers start together.
  farm.plots[0].owned = true;
  farm.plots[0].tilled = true;
  farm.plots[0].pot = { level: 1 };
  farm.plots[0].crop = { species: aloe.id, phase: "ripe", phaseEndsAt: base - 1_000 };
  farm.plots[1].owned = true;
  farm.plots[1].tilled = true;
  farm.plots[1].pot = { level: 1 };
  farm.plots[1].crop = { species: aloe.id, phase: "sown", phaseEndsAt: 0 };
  farm.plots[2].owned = true;
  farm.plots[2].tilled = true;
  farm.plots[2].pot = { level: 1 };
  farm.plots[3].owned = true;
  farm.storage.seeds = { [aloe.id]: 1 };
  (farm as unknown as { workers: unknown }).workers = [
    { appearance: "sunflower", nextActAt: base + 1_000 },
    { appearance: "mushroom", nextActAt: base + 1_000 },
  ];
  await writeShopSave(user, { version: 1, money: 0, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // Over the whole run: every task shows up on some worker, and no moment has both workers on one plot.
  const seen = new Set<string>();
  let sharedPlot = false;
  await expect
    .poll(
      async () => {
        const state = await snap(page);
        for (const worker of state.farm.workers) if (worker.task) seen.add(worker.task);
        const [a, b] = state.farm.workers;
        if (a && b && a.plotId >= 0 && a.plotId === b.plotId) sharedPlot = true;
        return (
          seen.size === 4 &&
          state.farm.plots[3].tilled &&
          countOf(state.farm.vegetables, aloe.id) >= 1
        );
      },
      { timeout: 130_000, intervals: [500] },
    )
    .toBe(true);
  expect([...seen].sort()).toEqual(["harvest", "sow", "till", "water"]);
  expect(sharedPlot).toBe(false);

  // Nothing is sold automatically; the wallet stays put.
  const done = await snap(page);
  expect(done.me.money).toBe(0);
  expect(done.farm.workers).toHaveLength(2);
});

test("T101 T3: sidebar hiện trạng thái từng nhân viên cho cả hai người chơi, save cũ theo việc vẫn đọc đúng", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 1 is bought, tilled and sown: worker A is on a trip to water it (its milestones are saved).
  farm.plots[1].owned = true;
  farm.plots[1].tilled = true;
  farm.plots[1].pot = { level: 1 };
  farm.plots[1].crop = { species: aloe.id, phase: "sown", phaseEndsAt: 0 };
  // Old saves: A carries its task with the trip, C has a task but no trip (its task is dropped on load).
  (farm as unknown as { workers: unknown }).workers = [
    {
      task: "water",
      appearance: "sunflower",
      nextActAt: base + 60_000,
      trip: { plotId: 1, departAt: base, workAt: base + 60_000, returnAt: base + 66_800 },
    },
    { appearance: "mushroom", nextActAt: base + 600_000 },
    { task: "harvest", appearance: "mushroom", nextActAt: base + 600_000 },
  ];
  await writeShopSave(hostUser, { version: 1, money: 0, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 0, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);
    for (const page of [host, guest]) {
      await page.locator('.farm-tab[data-tab="garden"]').click();
    }

    // Both pages list the three workers; only the one on a trip is active, and it says where it is going.
    for (const page of [host, guest]) {
      const rows = page.locator(".farm-worker-row");
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(0)).toContainText("Nhân viên 1");
      await expect(rows.nth(0)).toContainText("Đi tới ô 2 để tưới nước");
      await expect(rows.nth(0)).toHaveClass(/active/);
      for (const i of [1, 2]) {
        await expect(rows.nth(i)).toContainText("Đang nghỉ ở nhà");
        await expect(rows.nth(i)).not.toHaveClass(/active/);
      }
    }

    // The saved state: the old task survives only on the trip; the free workers have no task.
    const state = await snap(host);
    expect(state.farm.workers[0]).toMatchObject({ task: "water", appearance: "sunflower", plotId: 1 });
    expect(state.farm.workers[1]).toMatchObject({ task: "", plotId: -1 });
    expect(state.farm.workers[2]).toMatchObject({ task: "", plotId: -1 });
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T65 T1: garden tools show on the doer for both players and only after successful tending", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 0: owned shared pot with one aloe seed, still unsown and untilled.
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: 1 };
  farm.storage.seeds = { [aloe.id]: 1 };
  // Plot 1: a ripe aloe ready to harvest.
  farm.plots[1].owned = true;
  farm.plots[1].tilled = true;
  farm.plots[1].pot = { level: 1 };
  // phaseEndsAt must be a positive past time: parseFarmSave drops a ripe crop saved with 0.
  farm.plots[1].crop = { species: aloe.id, phase: "ripe", phaseEndsAt: base - 1_000 };
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);
    const hostId = await sessionIdOf(host);
    const guestId = await sessionIdOf(guest);
    const pages = [host, guest];

    // A sow before tilling is refused: the message says so, no crop appears and no tool is held.
    await send(guest, "farm_action", { action: "sow", plot: 0, species: aloe.id });
    await expect(guest.locator("#farm-msg")).toContainText("sới");
    expect((await snap(host)).farm.plots[0].cropSpecies).toBe("");
    await expectNoFarmTool(pages, guestId);
    await expectNoFarmTool(pages, hostId);

    // Till: the hoe shows on the guest on both pages; the host never holds anything.
    await send(guest, "farm_action", { action: "till", plot: 0 });
    await expectFarmToolOn(pages, guestId, hostId, "till");
    await expect.poll(async () => (await snap(host)).farm.plots[0].tilled).toBe(true);

    // Sow: the shovel replaces the hoe, and the picked seed is spent.
    await send(guest, "farm_action", { action: "sow", plot: 0, species: aloe.id });
    await expectFarmToolOn(pages, guestId, hostId, "sow");
    await expect.poll(async () => (await snap(host)).farm.plots[0].cropPhase).toBe("sown");
    expect(countOf((await snap(host)).farm.seeds, aloe.id)).toBe(0);

    // Water: the watering can shows and the crop starts growing.
    await send(guest, "farm_action", { action: "water", plot: 0 });
    await expectFarmToolOn(pages, guestId, hostId, "water");
    await expect.poll(async () => (await snap(host)).farm.plots[0].cropPhase).toBe("seed");

    // Harvest the ripe plot 1: the scythe shows, the crop is gone and the warehouse has one aloe.
    await send(guest, "farm_action", { action: "harvest", plot: 1 });
    await expectFarmToolOn(pages, guestId, hostId, "harvest");
    await expect.poll(async () => (await snap(host)).farm.plots[1].cropSpecies).toBe("");
    expect(countOf((await snap(host)).farm.vegetables, aloe.id)).toBe(1);

    // Once the window passes both pages hide the tool again.
    await expectNoFarmTool(pages, guestId);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});


// --------------------------------------------------------- T81: EXP, levels and the profile HUD

type ProgressSnap = {
  xp: number;
  shopShifts: number;
  restaurantShifts: number;
  fishingSessions: number;
  harvests: number;
  earnedMoney: number;
  money: number;
};

/** The local player's mirrored progression + wallet through the test hook. */
const readProgress = (page: Page): Promise<ProgressSnap> =>
  page.evaluate(() => {
    type P = ProgressSnap;
    const g = (
      window as unknown as {
        __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): P } } };
      }
    ).__GAME__;
    const me = g.state.players.get(g.room.sessionId);
    return {
      xp: me.xp,
      shopShifts: me.shopShifts,
      restaurantShifts: me.restaurantShifts,
      fishingSessions: me.fishingSessions,
      harvests: me.harvests,
      earnedMoney: me.earnedMoney,
      money: me.money,
    };
  });

/** The popup avatar's --sheet value next to the local player's character sheet. */
const avatarSheetOf = (page: Page): Promise<{ sheet: string; applied: string }> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): { character: string } } } };
      }
    ).__GAME__;
    const avatar = document.querySelector<HTMLElement>(".profile-popup .profile-avatar");
    return {
      sheet: g.state.players.get(g.room.sessionId).character,
      applied: avatar?.style.getPropertyValue("--sheet") ?? "",
    };
  });

const openProfile = async (page: Page): Promise<void> => {
  await page.locator("#profile-button").click();
  await expect(page.locator("#modal")).toBeVisible();
  await expect(page.locator(".profile-popup")).toBeVisible();
};

test("T81 T1: harvesting levels the doer and selling credits the host, then both persist", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  // Two ripe aloe plants (a positive past phaseEndsAt, like the T65 fixture) and no saved progress.
  const farm = emptyFarmSave(base);
  for (const plot of [farm.plots[0], farm.plots[1]]) {
    plot.owned = true;
    plot.tilled = true;
    plot.pot = { level: 1 };
    plot.crop = { species: aloe.id, phase: "ripe", phaseEndsAt: base - 1_000 };
  }
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 40, decorations: [], progress: { xp: 45 } });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    const popup = (page: Page) => page.locator(".profile-popup");

    // The host opens the profile with a fresh save: level 1, empty bar, no turns, $200 wallet/$0 earned.
    await openProfile(host);
    await expect(popup(host).locator(".profile-level")).toHaveText("Cấp 1");
    await expect(popup(host).locator(".profile-exp")).toHaveText("0 / 50 EXP · tổng 0 EXP");
    await expect(popup(host).locator(".profile-stats b")).toHaveText(["0", "0", "0", "0"]);
    await expect(popup(host).locator(".profile-money-list b")).toHaveText(["$200", "$0"]);
    const hostAvatar = await avatarSheetOf(host);
    expect(hostAvatar.applied).toContain(getCharacter(hostAvatar.sheet)!.sheet);

    // The close button puts the modal away and leaves the HUD button.
    await host.locator("#modal-close").click();
    await expect(host.locator("#modal")).toBeHidden();
    await expect(host.locator("#profile-button")).toBeVisible();

    // The guest starts at 45/50; one hand harvest (a shared crop, but the guest's own progress) levels up.
    await openProfile(guest);
    await expect(popup(guest).locator(".profile-exp")).toHaveText("45 / 50 EXP · tổng 45 EXP");
    await send(guest, "farm_action", { action: "harvest", plot: 0 });
    await expect(popup(guest).locator(".profile-level")).toHaveText("Cấp 2");
    await expect(popup(guest).locator(".profile-exp")).toHaveText("0 / 100 EXP · tổng 50 EXP");
    await expect(popup(guest).locator(".profile-stats b")).toHaveText(["0", "0", "0", "1"]);
    await expect(popup(guest).locator(".profile-money-list b")).toHaveText(["$40", "$0"]);

    // Harvesting the same empty plot again is refused and adds nothing.
    await send(guest, "farm_action", { action: "harvest", plot: 0 });
    await expect(guest.locator("#farm-msg")).toContainText("chưa gieo hạt");
    const guestAfterRepeat = await readProgress(guest);
    expect(guestAfterRepeat.xp).toBe(50);
    expect(guestAfterRepeat.harvests).toBe(1);

    // The host is still untouched by the guest's harvest.
    const hostBefore = await readProgress(host);
    expect(hostBefore).toMatchObject({ xp: 0, harvests: 0, earnedMoney: 0, money: 200 });

    // The host harvests the second plant (5 EXP, 1 turn), then sells one aloe from the shared warehouse:
    // the sale credits the host's wallet + lifetime earnings without another EXP.
    await send(host, "farm_action", { action: "harvest", plot: 1 });
    await expect.poll(async () => (await readProgress(host)).harvests).toBe(1);
    await send(host, "farm_action", { action: "sell", species: aloe.id, count: 1 });
    await expect.poll(async () => (await readProgress(host)).earnedMoney).toBe(12);
    const hostAfter = await readProgress(host);
    expect(hostAfter).toMatchObject({ xp: 5, harvests: 1, shopShifts: 0, restaurantShifts: 0, fishingSessions: 0, money: 212 });

    // Its popup shows the same numbers (kept live while open).
    await openProfile(host);
    await expect(popup(host).locator(".profile-exp")).toHaveText("5 / 50 EXP · tổng 5 EXP");
    await expect(popup(host).locator(".profile-stats b")).toHaveText(["0", "0", "0", "1"]);
    await expect(popup(host).locator(".profile-money-list b")).toHaveText(["$212", "$12"]);

    // The save carries both players' progression (after the shop's save debounce).
    type SavedShop = { money?: number; progress?: ProgressSnap };
    const savedShop = async (name: string): Promise<SavedShop | undefined> => {
      try {
        return JSON.parse(await readFile(shopFile(name), "utf8")) as SavedShop;
      } catch {
        return undefined;
      }
    };
    await expect.poll(async () => (await savedShop(hostUser))?.progress?.xp, { timeout: 10_000 }).toBe(5);
    const hostSaved = await savedShop(hostUser);
    expect(hostSaved?.money).toBe(212);
    expect(hostSaved?.progress).toEqual({
      xp: 5,
      shopShifts: 0,
      restaurantShifts: 0,
      fishingSessions: 0,
      harvests: 1,
      earnedMoney: 12,
    });
    const guestSaved = await savedShop(guestUser);
    expect(guestSaved?.money).toBe(40);
    expect(guestSaved?.progress).toEqual({
      xp: 50,
      shopShifts: 0,
      restaurantShifts: 0,
      fishingSessions: 0,
      harvests: 1,
      earnedMoney: 0,
    });

    // Reloading the guest rejoins the same room with the saved level and turns intact.
    await guest.reload();
    await guest.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    await enterFarm(guest);
    await openProfile(guest);
    await expect(popup(guest).locator(".profile-level")).toHaveText("Cấp 2");
    await expect(popup(guest).locator(".profile-exp")).toHaveText("0 / 100 EXP · tổng 50 EXP");
    await expect(popup(guest).locator(".profile-stats b")).toHaveText(["0", "0", "0", "1"]);
    await expect(popup(guest).locator(".profile-money-list b")).toHaveText(["$40", "$0"]);
    const guestAvatar = await avatarSheetOf(guest);
    expect(guestAvatar.applied).toContain(getCharacter(guestAvatar.sheet)!.sheet);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

// --------------------------------------------------------- T82: the player's name on the HUD and popup

/** The local player's synced username through the test hook. */
const stateNameOf = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const g = (
      window as unknown as {
        __GAME__: { room: { sessionId: string }; state: { players: { get(id: string): { name: string } } } };
      }
    ).__GAME__;
    return g.state.players.get(g.room.sessionId).name;
  });

test("T82 T1: tên hiện trên nút và popup", async ({ page }) => {
  test.setTimeout(60_000);
  const user = uniqueUser();
  await joinAsHost(page, user);

  // The corner button shows the player's name on its first line.
  const btnName = page.locator("#profile-button .profile-name");
  await expect(btnName).toHaveText(user);
  await expect(btnName).toHaveText(await stateNameOf(page));

  // It grew: taller than the old compact button (boundingBox height > 40).
  const box = await page.locator("#profile-button").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThan(40);

  // The popup repeats the same name at the top of the meta block.
  await openProfile(page);
  const popName = page.locator(".profile-popup .profile-name");
  await expect(popName).toHaveText(user);
  await expect(popName).toHaveText(await stateNameOf(page));
});

// --------------------------------------------------------- T85: workers walking to and from plots

type WorkerSprite = {
  task: string;
  x: number;
  y: number;
  textureKey: string;
  frame: number;
  tool: string | null;
};

/** The hired workers' sprites currently on screen, through the test hook (FarmView.workerRenderInfo). */
const workerSprites = (page: Page): Promise<WorkerSprite[]> =>
  page.evaluate(() => {
    const g = (window as unknown as { __GAME__?: { farmWorkers(): WorkerSprite[] } }).__GAME__;
    return g ? g.farmWorkers() : [];
  });

const spriteOf = (sprites: WorkerSprite[], task: string) => sprites.find((sprite) => sprite.task === task);

/**
 * Where a worker stands to work plot i (a pot, 6 per land). Mirrors client/src/scenes/FarmView.ts
 * (plotSpot, workerStand): the land centre is (FARM.x + 315 + (land % 2) * 330, 235 + floor(land / 2) * 225),
 * the pot centre is landCentre + ((cell % 3) - 1) * 96, (floor(cell / 3) - 0.5) * 75, and the worker stands
 * 44 px right of the pot with its feet on the pot's ground line (+22).
 */
const potCenter = (i: number) => {
  const land = Math.floor(i / 6);
  const cell = i % 6;
  return {
    x: FARM.x + 315 + (land % 2) * 330 + ((cell % 3) - 1) * 96,
    y: 235 + Math.floor(land / 2) * 225 + (Math.floor(cell / 3) - 0.5) * 75,
  };
};
const workerStandX = (i: number) => potCenter(i).x + 44;
const workerStandY = (i: number) => potCenter(i).y + 22;

test("T85 T1: host sees the whole trip, a guest entering mid-walk lands on the right leg, the hoe shows at the plot", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  // A free till worker (sunflower) with its first check far enough ahead that the test can open the
  // garden, buy plot 0 and post the guest at the gate before the trip starts.
  const farm = emptyFarmSave(base);
  (farm as unknown as { workers: unknown }).workers = [
    { appearance: "sunflower", nextActAt: base + 15_000 },
  ];
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const pages = [host, guest];
  const homeX = FARM_WORKER_HOME.x;
  const standX = workerStandX(0);
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    // The guest waits outside at the garden gate, ready to walk in mid-trip.
    await warp(guest, FARMS_GATE_CENTER.x, FARMS_GATE_CENTER.y);

    // The till worker is free at home and no sprite is drawn yet.
    await expect.poll(async () => (await snap(host)).farm.workers[0]?.plotId).toBe(-1);
    expect((await snap(host)).farm.workers[0]).toMatchObject({ task: "", appearance: "sunflower", plotId: -1 });
    expect(await workerSprites(host)).toEqual([]);

    // Buying plot 0 gives it work; both schemas see the same trip to plot 0 before it acts.
    await send(host, "farm_action", { action: "buy_land", land: 0 });
    await expectTripBeforeWork(pages, 0);

    // The host sees a sunflower leave the door and advance toward the plot.
    let firstX = -1;
    await expect
      .poll(async () => {
        const sprite = spriteOf(await workerSprites(host), "till");
        if (sprite && sprite.textureKey === "farm-worker-sunflower" && sprite.x > homeX + 3 && sprite.x < standX - 3) {
          firstX = sprite.x;
          return true;
        }
        return false;
      }, { timeout: 10_000, intervals: [25, 40] })
      .toBe(true);
    await expect
      .poll(async () => {
        const sprite = spriteOf(await workerSprites(host), "till");
        return !!sprite && sprite.x > firstX + 5 && sprite.x < standX + 1;
      }, { timeout: 2_000, intervals: [20, 30] })
      .toBe(true);

    // The guest walks in mid-trip: its first sample is already partway, not back at the door.
    await enterFarm(guest);
    const guestSample = spriteOf(await workerSprites(guest), "till");
    expect(guestSample).toBeDefined();
    expect(guestSample!.textureKey).toBe("farm-worker-sunflower");
    expect(guestSample!.x).toBeGreaterThan(homeX + 5);

    // Both sessions agree on the same foot position within sampling skew.
    const [hostNow, guestNow] = await Promise.all([
      workerSprites(host).then((sprites) => spriteOf(sprites, "till")),
      workerSprites(guest).then((sprites) => spriteOf(sprites, "till")),
    ]);
    expect(hostNow).toBeDefined();
    expect(guestNow).toBeDefined();
    expect(Math.abs(hostNow!.x - guestNow!.x)).toBeLessThan(30);
    expect(Math.abs(hostNow!.y - guestNow!.y)).toBeLessThan(30);

    // At the work beat both pages show the hoe at the standing foot beside the plot.
    await expect
      .poll(async () => {
        const all = await Promise.all(pages.map((page) => workerSprites(page)));
        return all.every((sprites) => {
          const sprite = spriteOf(sprites, "till");
          return !!sprite && sprite.tool === TOOL_TEXTURE.till && Math.abs(sprite.x - standX) < 3 && Math.abs(sprite.y - workerStandY(0)) < 3;
        });
      }, { timeout: 4_000, intervals: [25, 40, 60] })
      .toBe(true);

    // Walking home the hoe is gone before the sprite reaches the door.
    await expect
      .poll(async () => {
        const all = await Promise.all(pages.map((page) => workerSprites(page)));
        return all.every((sprites) => {
          const sprite = spriteOf(sprites, "till");
          return !!sprite && sprite.tool === null && sprite.x < standX - 5 && sprite.x > homeX + 5;
        });
      }, { timeout: 8_000, intervals: [25, 40, 60] })
      .toBe(true);

    // After returnAt the sprite is gone on both pages.
    await expect
      .poll(async () => {
        const all = await Promise.all(pages.map((page) => workerSprites(page)));
        return all.every((sprites) => spriteOf(sprites, "till") === undefined);
      }, { timeout: 5_000 })
      .toBe(true);
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T85 T2: two same-look workers act in parallel with their own tools at two plots", async ({ page }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 0 bought but untilled (the till worker's target); plot 1 bought, tilled, with an empty pot
  // and one aloe seed in the store (the sow worker's target).
  farm.plots[0].owned = true;
  farm.plots[1].owned = true;
  farm.plots[1].tilled = true;
  farm.plots[1].pot = { level: 1 };
  farm.storage.seeds = { [aloe.id]: 1 };
  (farm as unknown as { workers: unknown }).workers = [
    { appearance: "mushroom", nextActAt: base + 15_000 },
    { appearance: "mushroom", nextActAt: base + 15_000 },
  ];
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // Both workers leave together, each for its own plot, before they act.
  await expect
    .poll(async () => {
      const state = await snap(page);
      const till = state.farm.workers.find((worker) => worker.task === "till");
      const sow = state.farm.workers.find((worker) => worker.task === "sow");
      return (
        !!till &&
        !!sow &&
        till.plotId === 0 &&
        sow.plotId === 1 &&
        till.departAt > 0 &&
        sow.departAt > 0 &&
        till.departAt === sow.departAt &&
        Date.now() < till.workAt - 300
      );
    }, { timeout: 15_000, intervals: [50, 100] })
    .toBe(true);

  // Two independent mushroom sprites are visible at once, each walking to its own plot.
  await expect
    .poll(async () => {
      const sprites = await workerSprites(page);
      const till = spriteOf(sprites, "till");
      const sow = spriteOf(sprites, "sow");
      return (
        !!till &&
        !!sow &&
        till.textureKey === "farm-worker-mushroom" &&
        sow.textureKey === "farm-worker-mushroom" &&
        till.x > FARM_WORKER_HOME.x + 3 &&
        till.x < workerStandX(0) - 3 &&
        sow.x > FARM_WORKER_HOME.x + 3 &&
        sow.x < workerStandX(1) - 3
      );
    }, { timeout: 10_000, intervals: [25, 40] })
    .toBe(true);

  // At the work beat each one wields its own tool at its own plot's standing foot.
  await expect
    .poll(async () => {
      const sprites = await workerSprites(page);
      const till = spriteOf(sprites, "till");
      const sow = spriteOf(sprites, "sow");
      return (
        !!till &&
        !!sow &&
        till.tool === TOOL_TEXTURE.till &&
        Math.abs(till.x - workerStandX(0)) < 3 &&
        Math.abs(till.y - workerStandY(0)) < 3 &&
        sow.tool === TOOL_TEXTURE.sow &&
        Math.abs(sow.x - workerStandX(1)) < 3 &&
        Math.abs(sow.y - workerStandY(1)) < 3
      );
    }, { timeout: 4_000, intervals: [25, 40, 60] })
    .toBe(true);

  // The two standing feet are two different spots (beside plots 0 and 1).
  const atWork = await workerSprites(page);
  expect(Math.abs(spriteOf(atWork, "till")!.x - spriteOf(atWork, "sow")!.x)).toBeGreaterThan(50);

  // Both walk home and disappear when their trips end — no shared sprite is overwritten, no tool left.
  await expect
    .poll(async () => {
      const sprites = await workerSprites(page);
      return spriteOf(sprites, "till") === undefined && spriteOf(sprites, "sow") === undefined;
    }, { timeout: 10_000 })
    .toBe(true);
});

// --------------------------------------------------------- T89: slow grass-lane worker trips

type WorkerTripSample = WorkerSprite & {
  at: number;
  tilled: boolean;
};

test("T89 T1: far lower land uses both slow lane legs, then walks onto the land and returns on the synced milestones", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.plots[18].owned = true;
  (farm as unknown as { workers: unknown }).workers = [
    { appearance: "sunflower", nextActAt: base + 15_000 },
  ];
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  let trip: WorkerSnap | undefined;
  await expect
    .poll(async () => {
      const worker = (await snap(page)).farm.workers[0];
      if (worker?.plotId === 18 && Date.now() < worker.workAt) trip = worker;
      return !!trip;
    }, { timeout: 20_000, intervals: [25, 50] })
    .toBe(true);

  expect(trip!.workAt - trip!.departAt).toBe(4_000);
  expect(trip!.returnAt - trip!.workAt).toBe(5_800);

  const samples = await page.evaluate(
    async ({ returnAt }) => {
      type Sprite = {
        task: string;
        x: number;
        y: number;
        textureKey: string;
        frame: number;
        tool: string | null;
      };
      type Game = {
        farmWorkers(): Sprite[];
        state: { farm: { plots: ArrayLike<{ tilled: boolean }> } };
      };
      const game = (window as unknown as { __GAME__: Game }).__GAME__;
      const out: Array<Sprite & { at: number; tilled: boolean }> = [];
      await new Promise<void>((resolve) => {
        const sample = () => {
          const at = Date.now();
          const sprite = game.farmWorkers().find((row) => row.task === "till");
          if (sprite) out.push({ ...sprite, at, tilled: game.state.farm.plots[18].tilled });
          if (at >= returnAt + 250 && !sprite) {
            resolve();
            return;
          }
          requestAnimationFrame(sample);
        };
        sample();
      });
      return out;
    },
    { returnAt: trip!.returnAt },
  ) as WorkerTripSample[];

  expect(samples.length).toBeGreaterThan(0);
  const laneY = 372;
  const outboundLane = samples.filter(
    (sample) => sample.at < trip!.workAt && Math.abs(sample.y - laneY) <= 1,
  );
  const inboundLane = samples.filter(
    (sample) => sample.at >= trip!.workAt + 800 && Math.abs(sample.y - laneY) <= 1,
  );
  expect(outboundLane.length).toBeGreaterThan(1);
  expect(outboundLane.at(-1)!.x).toBeGreaterThan(outboundLane[0].x);
  expect(inboundLane.length).toBeGreaterThan(1);
  expect(inboundLane.at(-1)!.x).toBeLessThan(inboundLane[0].x);

  // The worker now walks onto the land: some samples lie inside land 3 (centre FARM.x + 645, 460), the
  // standing sample is beside plot 18 (first cell of that land), and the lane legs stay on y 372 above it.
  const land3 = { x: FARM.x + 315 + 330, y: 235 + 225 };
  const onLand = samples.filter(
    (sample) => sample.x >= land3.x - 145 && sample.x <= land3.x + 145 && sample.y >= land3.y - 75 && sample.y <= land3.y + 75,
  );
  expect(onLand.length).toBeGreaterThan(0);

  const workSample = samples.find((sample) => sample.tool === TOOL_TEXTURE.till);
  expect(workSample).toBeDefined();
  expect(Math.abs(workSample!.x - workerStandX(18))).toBeLessThanOrEqual(3);
  expect(Math.abs(workSample!.y - workerStandY(18))).toBeLessThanOrEqual(3);
  expect(samples.some((sample) => sample.at < trip!.returnAt && sample.tilled)).toBe(true);

  const lateReturn = samples.find(
    (sample) => sample.at >= trip!.workAt + 3_800 && sample.at < trip!.returnAt,
  );
  expect(lateReturn).toBeDefined();
  expect(lateReturn!.tool).toBeNull();
  expect(await workerSprites(page)).toEqual([]);

  await expect
    .poll(async () => {
      const worker = (await snap(page)).farm.workers[0];
      return {
        plotId: worker.plotId,
        nextActAt: worker.nextActAt,
      };
    }, { timeout: 10_000, intervals: [25, 50] })
    .toEqual({ plotId: -1, nextActAt: trip!.returnAt + 2_000 });
});

// --------------------------------------------------------- T93 / T94 / T103: birds bought one by one

type BirdTripSample = {
  at: number;
  bird: { x: number; y: number; frame: number; textureKey: string } | null;
  pest: boolean;
  stored: number;
};

const sampleBirdTrip = (page: Page, returnAt: number, waitForHidden = false, plotId = 3) => page.evaluate(
  async ({ species, returnAt, waitForHidden, plotId }) => {
    const game = window.__GAME__!;
    const farm = game.state.farm as { plots: ArrayLike<{ pest: boolean }>; pests: Map<string, number> };
    const samples: BirdTripSample[] = [];
    for (;;) {
      const at = Date.now();
      const bird = game.farmBird();
      samples.push({ at, bird, pest: farm.plots[plotId].pest, stored: farm.pests.get(species) ?? 0 });
      if (at >= returnAt + 250 && (!waitForHidden || bird === null)) return samples;
      await new Promise(requestAnimationFrame);
    }
  }, { species: aloe.id, returnAt, waitForHidden, plotId },
);

test("T93 T1: both players see the fire bird fly to plot 18 (land 3), catch once and return home", async ({ browser }) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.plots[18].owned = true;
  farm.plots[18].tilled = true;
  farm.plots[18].pot = { level: 1 };
  farm.plots[18].crop = { species: aloe.id, phase: "mature", phaseEndsAt: base + 60_000 };
  farm.plots[18].pest = true;
  farm.birds = [{ level: 1, nextActAt: base + 8_000 }];
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [], farm });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const pages = [host, guest];
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    let trip: Pick<BirdSnap, "plotId" | "departAt" | "workAt" | "returnAt"> | undefined;
    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        const first = states[0].farm.birds[0];
        const sameTrip =
          !!first &&
          states.every(
            ({ farm: state }) =>
              state.birds.length === 1 &&
              state.birds[0].plotId === 18 &&
              state.birds[0].departAt === first.departAt &&
              state.birds[0].workAt === first.workAt &&
              state.birds[0].returnAt === first.returnAt,
          );
        if (sameTrip && first.departAt > 0 && Date.now() < first.workAt - 500) {
          trip = {
            plotId: first.plotId,
            departAt: first.departAt,
            workAt: first.workAt,
            returnAt: first.returnAt,
          };
        }
        return !!trip;
      }, { timeout: 15_000, intervals: [25, 50] })
      .toBe(true);

    expect(trip!.workAt - trip!.departAt).toBe(2_000);
    expect(trip!.returnAt - trip!.workAt).toBe(3_300);
    for (const page of pages) {
      const before = await snap(page);
      expect(before.farm.plots[18].pest).toBe(true);
      expect(countOf(before.farm.pests, aloe.id)).toBe(0);
    }

    const samples = await Promise.all(
      pages.map((page) => sampleBirdTrip(page, trip!.returnAt, true, 18)),
    );

    const home = { x: FARM_BIRD_NEST.x, y: FARM_BIRD_NEST.y };
    // Over the pot: its centre minus BIRD_TARGET_LIFT (60).
    const target = { x: potCenter(18).x, y: potCenter(18).y - 60 };
    for (const pageSamples of samples) {
      const visible = pageSamples.filter((sample) => sample.bird !== null);
      expect(visible.length).toBeGreaterThan(0);
      expect(new Set(visible.map((sample) => sample.bird!.textureKey))).toEqual(new Set(["farm-bird-fire"]));
      expect(new Set(visible.map((sample) => sample.bird!.frame)).size).toBeGreaterThanOrEqual(2);

      const outbound = visible.filter(
        (sample) => sample.at >= trip!.departAt + 500 && sample.at <= trip!.workAt - 300,
      );
      expect(outbound.length).toBeGreaterThan(1);
      expect(outbound[0].bird!.x - outbound.at(-1)!.bird!.x).toBeGreaterThan(50);
      expect(outbound.at(-1)!.bird!.y - outbound[0].bird!.y).toBeGreaterThan(20);
      for (const sample of outbound) {
        const progress = (sample.bird!.x - home.x) / (target.x - home.x);
        const lineY = home.y + (target.y - home.y) * progress;
        expect(Math.abs(sample.bird!.y - lineY)).toBeLessThanOrEqual(3);
      }

      const hovering = visible.filter(
        (sample) => sample.at >= trip!.workAt && sample.at < trip!.workAt + 800,
      );
      expect(hovering.length).toBeGreaterThan(1);
      expect(hovering.every((sample) => Math.abs(sample.bird!.x - target.x) <= 2)).toBe(true);
      expect(hovering.every((sample) => Math.abs(sample.bird!.y - target.y) <= 2)).toBe(true);

      const returning = visible.filter(
        (sample) => sample.at >= trip!.workAt + 1_300 && sample.at <= trip!.returnAt - 300,
      );
      expect(returning.length).toBeGreaterThan(1);
      expect(returning.at(-1)!.bird!.x - returning[0].bird!.x).toBeGreaterThan(50);
      expect(returning[0].bird!.y - returning.at(-1)!.bird!.y).toBeGreaterThan(20);
      expect(pageSamples.some((sample) => sample.at < trip!.workAt && sample.pest && sample.stored === 0)).toBe(true);
      expect(
        pageSamples.some(
          (sample) => sample.at >= trip!.workAt && sample.at < trip!.workAt + 3_000 && !sample.pest && sample.stored === 1,
        ),
      ).toBe(true);
    }

    await expect
      .poll(async () => {
        const states = await Promise.all(pages.map((page) => snap(page)));
        return states.every(
          ({ farm: state }) =>
            state.birds[0]?.plotId === -1 &&
            state.birds[0].departAt === 0 &&
            state.birds[0].workAt === 0 &&
            state.birds[0].returnAt === 0 &&
            countOf(state.pests, aloe.id) === 1,
        );
      }, { timeout: 10_000, intervals: [25, 50] })
      .toBe(true);
    for (const page of pages) {
      expect(await page.evaluate(() => window.__GAME__!.farmBird())).toBeNull();
    }
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T94 T1: host buys the ice bird and it catches one pest on its round trip", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  Object.assign(farm.plots[3], {
    owned: true, tilled: true, pot: { level: 1 }, pest: true,
    crop: { species: aloe.id, phase: "mature", phaseEndsAt: base + 120_000 },
  });
  await writeShopSave(user, { version: 1, money: 900, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator('.farm-bird-pick[data-level="2"]').click();
  const buy = page.locator("#farm-buy-bird");
  await expect(buy).toHaveText(/Chim Băng.*\$900/);
  await buy.click();
  await expect
    .poll(async () => (await snap(page)).farm.birds.length, { timeout: 10_000, intervals: [50] })
    .toBe(1);
  expect(await snap(page)).toMatchObject({ me: { money: 0 }, farm: { birds: [{ level: 2 }] } });
  await expect(buy).toBeDisabled();

  await expect.poll(async () => (await snap(page)).farm.birds[0]?.plotId, { timeout: 15_000, intervals: [50] }).toBe(3);
  const bird = (await snap(page)).farm.birds[0];
  const { departAt: depart, workAt: work, returnAt: end } = bird;
  expect(work - depart).toBe(2_000);
  expect(end - work).toBe(3_300);
  const samples = await sampleBirdTrip(page, end);
  const visible = samples.filter(s => s.at < end && s.bird !== null);
  expect(new Set(visible.map(s => s.bird!.textureKey))).toEqual(new Set(["farm-bird-ice"]));
  expect(new Set(visible.map(s => s.bird!.frame)).size).toBeGreaterThanOrEqual(2);
  const home = { x: FARM_BIRD_NEST.x, y: FARM_BIRD_NEST.y };
  const target = { x: potCenter(3).x, y: potCenter(3).y - 60 };
  const hover = visible.filter(s => s.at > work + 100 && s.at < work + 700);
  expect(hover.length).toBeGreaterThan(0);
  for (const { at, bird: sprite } of visible) {
    const progress = at < work ? (at - depart) / 2_000 : Math.min(1, (end - at) / 2_500);
    expect(Math.abs(sprite!.x - (home.x + progress * (target.x - home.x)))).toBeLessThan(12);
    expect(Math.abs(sprite!.y - (home.y + progress * (target.y - home.y)))).toBeLessThan(12);
  }
  expect(visible.some(s => s.at < work - 1_000)).toBe(true);
  expect(visible.some(s => s.at > end - 500)).toBe(true);
  expect(samples.some(s => s.at < work && s.pest && s.stored === 0)).toBe(true);
  expect(samples.some(s => s.at >= work && s.at < end && !s.pest && s.stored === 1)).toBe(true);
  await expect.poll(async () => {
    const state = (await snap(page)).farm;
    return state.birds[0]?.departAt !== depart && countOf(state.pests, aloe.id) === 1;
  }).toBe(true);
});

test("T93 T2: an already-caught bird trip clears offline and reopening does not award the pest again", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const now = Date.now();
  const departAt = now - 14_000;
  const workAt = departAt + 4_000;
  const returnAt = workAt + 5_800;
  const farm = emptyFarmSave(workAt + 100);
  farm.plots[3].owned = true;
  farm.plots[3].tilled = true;
  farm.plots[3].pot = { level: 1 };
  farm.plots[3].crop = { species: aloe.id, phase: "mature", phaseEndsAt: workAt + 1_000 };
  farm.plots[3].pest = false;
  farm.plots[3].pestCooldownUntil = workAt + 4_000;
  farm.storage.pests = { [aloe.id]: 1 };
  farm.birds = [{ level: 1, nextActAt: returnAt, trip: { plotId: 3, departAt, workAt, returnAt } }];
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  await expect
    .poll(async () => {
      const state = (await snap(page)).farm;
      const bird = state.birds[0];
      return {
        count: state.birds.length,
        plotId: bird?.plotId,
        departAt: bird?.departAt,
        workAt: bird?.workAt,
        returnAt: bird?.returnAt,
        phase: state.plots[3].cropPhase,
        pest: state.plots[3].pest,
        stored: countOf(state.pests, aloe.id),
        processed: state.processedAt >= returnAt,
      };
    }, { timeout: 15_000 })
    .toEqual({ count: 1, plotId: -1, departAt: 0, workAt: 0, returnAt: 0, phase: "ripe", pest: false, stored: 1, processed: true });
  expect(await page.evaluate(() => window.__GAME__!.farmBird())).toBeNull();

  type SavedBirdFarm = {
    farm?: {
      processedAt: number;
      birds?: Array<{ trip?: unknown }>;
      storage: { pests: Record<string, number> };
      plots: Array<{ crop: { phase: string } | null; pest: boolean }>;
    };
  };
  const readSave = async (): Promise<SavedBirdFarm | undefined> => {
    try {
      return JSON.parse(await readFile(shopFile(user), "utf8")) as SavedBirdFarm;
    } catch {
      return undefined;
    }
  };
  await expect
    .poll(async () => {
      const saved = await readSave();
      return !!(
        saved?.farm &&
        saved.farm.processedAt >= returnAt &&
        saved.farm.birds?.[0]?.trip === undefined &&
        saved.farm.plots[3].crop?.phase === "ripe" &&
        !saved.farm.plots[3].pest &&
        (saved.farm.storage.pests[aloe.id] ?? 0) === 1
      );
    }, { timeout: 15_000 })
    .toBe(true);

  await page.locator("#leave-btn").click();
  await expect(page.locator("#create-btn")).toBeVisible();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterFarm(page);

  const reopened = await snap(page);
  expect(reopened.farm.birds).toHaveLength(1);
  expect(reopened.farm.birds[0].plotId).toBe(-1);
  expect(reopened.farm.birds[0].departAt).toBe(0);
  expect(reopened.farm.birds[0].workAt).toBe(0);
  expect(reopened.farm.birds[0].returnAt).toBe(0);
  expect(reopened.farm.plots[3].cropPhase).toBe("ripe");
  expect(reopened.farm.plots[3].pest).toBe(false);
  expect(countOf(reopened.farm.pests, aloe.id)).toBe(1);
  expect(await page.evaluate(() => window.__GAME__!.farmBird())).toBeNull();
  const reopenedSave = (await readSave())!;
  expect(reopenedSave.farm?.birds?.[0]?.trip).toBeUndefined();
  expect(reopenedSave.farm?.storage.pests[aloe.id]).toBe(1);
});

test("T103 T1: birds are bought one by one as staff: two looks, one price, the fourth bird is refused", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const base = Date.now();
  await writeShopSave(user, { version: 1, money: 3000, decorations: [], farm: emptyFarmSave(base) });
  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await expect(page.locator("#farm-bird-title")).toHaveText("Chim 0/3");

  // Two looks as staff pickers: no price or catch speed in the picker.
  const picks = page.locator(".farm-bird-pick");
  await expect(picks).toHaveCount(2);
  for (const pick of await picks.all()) {
    const text = await pick.innerText();
    expect(text).not.toContain("$");
    expect(text).not.toContain("bắt mỗi");
  }

  // A look that does not exist is refused and costs nothing (parseFarmAction rejects level 3 before the shop).
  await send(page, "farm_action", { action: "buy_bird", level: 3 });
  await expect(page.locator("#farm-msg")).toContainText("Không rõ thao tác vườn");
  const none = await snap(page);
  expect(none.me.money).toBe(3000);
  expect(none.farm.birds).toHaveLength(0);

  // Bird 1: Chim lửa ($900).
  await page.locator('.farm-bird-pick[data-level="1"]').click();
  const buy = page.locator("#farm-buy-bird");
  await expect(buy).toHaveText(/Chim lửa.*\$900/);
  await buy.click();
  await expect.poll(async () => (await snap(page)).farm.birds.length, { timeout: 10_000, intervals: [50] }).toBe(1);
  const afterFirst = await snap(page);
  expect(afterFirst.farm.birds[0].level).toBe(1);
  expect(afterFirst.me.money).toBe(2100);

  // Birds 2 and 3 (Chim Băng, then Chim lửa), same price each: three birds are the cap (FARM_BIRD_MAX = 3).
  await expect(buy).toBeEnabled();
  await page.locator('.farm-bird-pick[data-level="2"]').click();
  await expect(buy).toHaveText(/Chim Băng.*\$900/);
  await buy.click();
  await expect.poll(async () => (await snap(page)).farm.birds.length, { timeout: 10_000, intervals: [50] }).toBe(2);
  await page.locator('.farm-bird-pick[data-level="1"]').click();
  await buy.click();
  await expect.poll(async () => (await snap(page)).farm.birds.length, { timeout: 10_000, intervals: [50] }).toBe(3);
  const afterThird = await snap(page);
  expect(afterThird.farm.birds.map((b) => b.level)).toEqual([1, 2, 1]);
  expect(afterThird.me.money).toBe(300);

  // The garden is full: the button locks and a fourth bird sent directly is refused.
  await expect(buy).toHaveText("✓ Đã đủ 3 chim");
  await expect(buy).toBeDisabled();
  await send(page, "farm_action", { action: "buy_bird", level: 2 });
  await expect(page.locator("#farm-msg")).toContainText("Đã đủ 3 chim");
  const afterFourth = await snap(page);
  expect(afterFourth.farm.birds).toHaveLength(3);
  expect(afterFourth.me.money).toBe(300);

  // The garden tab lists the birds, named by their look.
  await page.locator('.farm-tab[data-tab="garden"]').click();
  const rows = page.locator("#farm-bird-status .farm-bird-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Chim lửa 1");
  await expect(rows.nth(1)).toContainText("Chim Băng 2");
});

test("T103 T3: an old one-bird save loads as one bird of the same look, keeps its trip, and never pays a trip twice", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const now = Date.now();
  const workAt = now + 2_000;
  const departAt = workAt - 4_000;
  const returnAt = workAt + 5_800;
  const farm = emptyFarmSave(departAt + 100);
  // "sprout" (not mature) so a caught pest does not regrow: the count stays deterministic.
  for (const plotId of [2, 3]) {
    Object.assign(farm.plots[plotId], {
      owned: true,
      tilled: true,
      pot: { level: 1 },
      crop: { species: aloe.id, phase: "sprout", phaseEndsAt: workAt + 600_000 },
      pest: true,
    });
  }
  // Pre-T103 shape: birdLevel / birdNextAt / birdTrip (with a second target that is now dropped).
  // birdLevel 2 (old Chim sáo) is not the ice look any more: it loads as look 1 (Chim lửa).
  const legacyFarm: Record<string, unknown> = {
    ...farm,
    birdLevel: 2,
    birdNextAt: workAt,
    birdTrip: { plotId: 2, secondPlotId: 3, departAt, workAt, returnAt },
  };
  delete legacyFarm.birds;
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm: legacyFarm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // The first catch lands on plot 2 only; plot 3 keeps its pest while the bird is still on its way home.
  await expect.poll(async () => countOf((await snap(page)).farm.pests, aloe.id), { timeout: 15_000, intervals: [25, 50] }).toBe(1);
  const midway = await snap(page);
  expect(midway.farm.birds).toHaveLength(1);
  expect(midway.farm.birds[0].level).toBe(1);
  expect(midway.farm.birds[0].plotId).toBe(2);
  expect(midway.farm.plots[2].pest).toBe(false);
  expect(midway.farm.plots[3].pest).toBe(true);

  // The bird then comes home and, plot 3 still being infested, flies one more trip: both pests end up stored.
  await expect
    .poll(async () => {
      const state = (await snap(page)).farm;
      return countOf(state.pests, aloe.id) === 2 && state.birds[0]?.plotId === -1;
    }, { timeout: 30_000, intervals: [50] })
    .toBe(true);

  type SavedMigratedFarm = {
    farm?: {
      birds?: Array<{ level: number; trip?: unknown }>;
      birdLevel?: unknown;
      birdTrip?: unknown;
      storage: { pests: Record<string, number> };
    };
  };
  const readSave = async (): Promise<SavedMigratedFarm | undefined> => {
    try {
      return JSON.parse(await readFile(shopFile(user), "utf8")) as SavedMigratedFarm;
    } catch {
      return undefined;
    }
  };
  await expect
    .poll(async () => {
      const saved = await readSave();
      return !!(
        saved?.farm?.birds?.length === 1 &&
        saved.farm.birds[0].level === 1 &&
        saved.farm.birds[0].trip === undefined &&
        saved.farm.birdLevel === undefined &&
        saved.farm.birdTrip === undefined &&
        saved.farm.storage.pests[aloe.id] === 2
      );
    }, { timeout: 15_000 })
    .toBe(true);

  // Reopen: the finished trips are not paid again.
  await page.locator("#leave-btn").click();
  await expect(page.locator("#create-btn")).toBeVisible();
  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterFarm(page);

  const reopened = await snap(page);
  expect(reopened.farm.birds.map((bird) => bird.level)).toEqual([1]);
  expect(reopened.farm.birds[0].plotId).toBe(-1);
  expect(reopened.farm.plots[2].pest).toBe(false);
  expect(reopened.farm.plots[3].pest).toBe(false);
  expect(countOf(reopened.farm.pests, aloe.id)).toBe(2);

  // Save A (new user): two birds stored with the pre-T110 looks 4 and 3 load as two birds (the cap is 3): look 2 and look 1,
  // both in the snapshot and in the file once the room saves it.
  const userA = uniqueUser();
  const nextA = Date.now() + 600_000;
  const farmA = emptyFarmSave(Date.now());
  farmA.birds = [
    { level: 4, nextActAt: nextA },
    { level: 3, nextActAt: nextA },
  ];
  await writeShopSave(userA, { version: 1, money: 200, decorations: [], farm: farmA });
  const ctxA = await browser.newContext();
  const pageA = await ctxA.newPage();
  try {
    await joinAsHost(pageA, userA);
    await enterFarm(pageA);
    expect((await snap(pageA)).farm.birds.map((bird) => bird.level)).toEqual([2, 1]);
    // The file is only rewritten after a change: buy the first land ($40) so the room saves the shop.
    await pageA.locator('.farm-tab[data-tab="shop"]').click();
    await pageA.locator("#farm-buy-plot").click();
    await expect.poll(async () => (await snap(pageA)).farm.plots[0].owned, { timeout: 10_000 }).toBe(true);
    await expect
      .poll(async () => {
        try {
          const saved = JSON.parse(await readFile(shopFile(userA), "utf8")) as {
            farm?: { birds?: Array<{ level: number }> };
          };
          return saved.farm?.birds?.map((bird) => bird.level) ?? null;
        } catch {
          return null;
        }
      }, { timeout: 15_000 })
      .toEqual([2, 1]);
  } finally {
    await ctxA.close();
  }
});

type T88Area = "shop" | "restaurant" | "yard" | "pond" | "farm";
type T88MapStats = { area: T88Area; pondUpdates: number; farmRenders: number };
type T88Measurement = {
  area: T88Area;
  sampleCount: number;
  p95Ms: number;
  maxMs: number;
  over50Ms: number;
  pondUpdates: number;
  farmRenders: number;
};

const t88MapStats = (page: Page): Promise<T88MapStats | null> =>
  page.evaluate(() =>
    (
      window as unknown as {
        __GAME__?: { mapFrameStats(): T88MapStats | null };
      }
    ).__GAME__?.mapFrameStats() ?? null,
  );

async function waitForT88Area(page: Page, area: T88Area): Promise<void> {
  await expect.poll(async () => (await t88MapStats(page))?.area, { timeout: 10_000 }).toBe(area);
  await page.waitForTimeout(150);
}

async function startT88FrameSampler(page: Page): Promise<void> {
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
        __T88_FRAME_SAMPLER__: { stop(): number[] };
      }
    ).__T88_FRAME_SAMPLER__ = {
      stop: () => {
        cancelAnimationFrame(frameId);
        return samples;
      },
    };
  });
}

const stopT88FrameSampler = (page: Page): Promise<number[]> =>
  page.evaluate(() =>
    (
      window as unknown as {
        __T88_FRAME_SAMPLER__: { stop(): number[] };
      }
    ).__T88_FRAME_SAMPLER__.stop(),
  );

async function measureT88Area(page: Page, area: T88Area): Promise<T88Measurement> {
  await waitForT88Area(page, area);
  const before = await t88MapStats(page);
  expect(before).not.toBeNull();
  let frames: number[] = [];
  await startT88FrameSampler(page);
  try {
    await page.waitForTimeout(2_000);
  } finally {
    frames = await stopT88FrameSampler(page);
  }
  const after = await t88MapStats(page);
  expect(after).not.toBeNull();
  const sorted = [...frames].sort((a, b) => a - b);
  return {
    area,
    sampleCount: frames.length,
    p95Ms: sorted.length === 0 ? 0 : sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxMs: sorted.length === 0 ? 0 : sorted[sorted.length - 1],
    over50Ms: frames.filter((duration) => duration > 50).length,
    pondUpdates: after!.pondUpdates - before!.pondUpdates,
    farmRenders: after!.farmRenders - before!.farmRenders,
  };
}

test("T88 T1: only the visible pond or farm animates while map changes stay responsive", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack ?? error.message));
  await joinAsHost(page, uniqueUser());
  await expect(page.locator("#farm-panel")).toBeHidden();

  const measurements: T88Measurement[] = [];
  const record = async (area: T88Area): Promise<void> => {
    const measurement = await measureT88Area(page, area);
    measurements.push(measurement);
    await testInfo.attach(`t88-${measurements.length}-${area}-measurements`, {
      body: Buffer.from(JSON.stringify(measurement, null, 2)),
      contentType: "application/json",
    });
  };

  await warp(page, SHOP_ENTRY_SPAWN.x, SHOP_ENTRY_SPAWN.y);
  await record("shop");

  await warp(page, RESTAURANT_ENTRY_SPAWN.x, RESTAURANT_ENTRY_SPAWN.y);
  await record("restaurant");

  await warp(page, POND_ENTRY_SPAWN.x, POND_ENTRY_SPAWN.y);
  await waitForT88Area(page, "pond");
  const pondStartX = (await snap(page)).me.x;
  await page.keyboard.down("ArrowRight");
  try {
    await expect.poll(async () => (await snap(page)).me.x - pondStartX, { timeout: 10_000 }).toBeGreaterThanOrEqual(30);
  } finally {
    await page.keyboard.up("ArrowRight");
  }
  await record("pond");

  await enterFarm(page);
  await record("farm");
  await exitFarm(page);
  await record("yard");
  await enterFarm(page);
  await record("farm");

  const expected = [
    { area: "shop", pondUpdates: 0, farmRenders: 0 },
    { area: "restaurant", pondUpdates: 0, farmRenders: 0 },
    { area: "pond", pondUpdates: "positive", farmRenders: 0 },
    { area: "farm", pondUpdates: 0, farmRenders: "positive" },
    { area: "yard", pondUpdates: 0, farmRenders: 0 },
    { area: "farm", pondUpdates: 0, farmRenders: "positive" },
  ] as const;
  expect(measurements.map(({ area }) => area)).toEqual(expected.map(({ area }) => area));
  for (let i = 0; i < measurements.length; i++) {
    const actual = measurements[i];
    const wanted = expected[i];
    if (wanted.pondUpdates === "positive") {
      expect.soft(actual.pondUpdates, `${actual.area} pond updates`).toBeGreaterThan(0);
    } else {
      expect.soft(actual.pondUpdates, `${actual.area} pond updates`).toBe(wanted.pondUpdates);
    }
    if (wanted.farmRenders === "positive") {
      expect.soft(actual.farmRenders, `${actual.area} farm renders`).toBeGreaterThan(0);
    } else {
      expect.soft(actual.farmRenders, `${actual.area} farm renders`).toBe(wanted.farmRenders);
    }
  }
  await expect(page.locator("#farm-panel")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

// --------------------------------------------------------- T104: slimmer garden panel

test("T104 T1: the shop's buy buttons take the next land and pot in order, with no plot picking; a guest gets disabled buttons", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const hostUser = uniqueUser();
  const guestUser = uniqueUser();
  await writeShopSave(hostUser, { version: 1, money: 200, decorations: [] });
  await writeShopSave(guestUser, { version: 1, money: 200, decorations: [] });

  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  try {
    await joinAsHost(host, hostUser);
    await joinAsGuest(guest, await roomIdOf(host), guestUser);
    await enterFarm(host);
    await enterFarm(guest);

    await host.locator('.farm-tab[data-tab="shop"]').click();
    // Each click on the one land button buys the next land in order; no "Ô đang chọn" line is shown.
    await host.locator("#farm-buy-plot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[0].owned).toBe(true);
    await host.locator("#farm-buy-plot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[6].owned).toBe(true);
    const afterPlots = 200 - FARM_LAND_PRICES[0] - FARM_LAND_PRICES[1];
    await expect.poll(async () => (await snap(host)).me.money).toBe(afterPlots);
    // Each land opens its six plots; the third land (plots 12..17) is still locked.
    expect((await snap(host)).farm.plots.slice(0, 12).every((plot) => plot.owned)).toBe(true);
    expect((await snap(host)).farm.plots[12].owned).toBe(false);
    await expect(host.locator("#farm-buy-plot")).toContainText(`Mua Ô 3 · $${FARM_LAND_PRICES[2]}`);
    await expect(host.locator(".farm-target")).toHaveCount(0);

    // The pot button goes to the first owned plot without a pot: plot 0, then plot 1.
    await host.locator("#farm-buy-pot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[0].potLevel).toBe(1);
    expect((await snap(host)).farm.plots[1].potLevel).toBe(0);
    const afterPot = afterPlots - FARM_POT_PRICE;
    await expect.poll(async () => (await snap(host)).me.money).toBe(afterPot);

    await host.locator("#farm-buy-pot").click();
    await expect.poll(async () => (await snap(host)).farm.plots[1].potLevel).toBe(1);
    await expect.poll(async () => (await snap(host)).me.money).toBe(afterPot - FARM_POT_PRICE);

    // The guest's shop buttons are disabled (host-only).
    await guest.locator('.farm-tab[data-tab="shop"]').click();
    await expect(guest.locator("#farm-buy-plot")).toBeDisabled();
    await expect(guest.locator("#farm-buy-pot")).toBeDisabled();
  } finally {
    await hostCtx.close();
    await guestCtx.close();
  }
});

test("T104 T2: the garden tab has no tending buttons or plot picking, and the shop's upgrade targets the first potted plot below the top level", async ({
  page,
}) => {
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  // Plot 0 already at the top pot level, plot 1 at level I: the upgrade must target Ô 2.
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: FARM_POT_MAX_LEVEL };
  farm.plots[1].owned = true;
  farm.plots[1].pot = { level: 1 };
  // Stock covers the level I -> II recipe (3 aloe + 2 small succulent) for the upgrade on Ô 2.
  farm.storage.pests = { [aloe.id]: 3, [smallSucculent.id]: 2 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);

  // Garden tab: plot cards only (view), plus the staff and bird sections.
  await page.locator('.farm-tab[data-tab="garden"]').click();
  await expect(
    page.locator("#farm-till, #farm-sow, #farm-water, #farm-catch, #farm-harvest, #farm-seed-select, .farm-actions"),
  ).toHaveCount(0);
  await expect(page.locator(".farm-land[data-land]")).toHaveCount(FARM_LAND_COUNT);
  await expect(page.locator(".farm-cell[data-plot]")).toHaveCount(FARM_PLOT_COUNT);
  await expect(page.locator("#farm-worker-status")).toBeVisible();
  await expect(page.locator("#farm-bird-status")).toBeVisible();

  // Clicking a plot card selects nothing.
  await page.locator('.farm-cell[data-plot="1"]').click();
  await expect(page.locator(".farm-plot.selected")).toHaveCount(0);

  // The upgrade button sits in the shop tab and opens on Ô 2, the first potted plot below the top level.
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator("#farm-upgrade").click();
  const popup = page.locator("#farm-upgrade-popup");
  await expect(popup).toBeVisible();
  await expect(popup).toContainText("Chậu #2 · cấp I");
  await page.locator("#farm-upgrade-cancel").click();
  await expect(popup).toBeHidden();

  // Cancelling spends nothing: the stored pests and the wallet stay as they were.
  const after = await snap(page);
  expect(countOf(after.farm.pests, aloe.id)).toBe(3);
  expect(countOf(after.farm.pests, smallSucculent.id)).toBe(2);
  expect(after.farm.plots[1].potLevel).toBe(1);
  expect(after.me.money).toBe(200);
});

// ------------------------------------------- T113: per-level pest recipe for the pot upgrade

test("T113 T1: the upgrade box lists each pest of the level I -> II recipe with its image and the stored count", async ({
  page,
}) => {
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: 1 };
  farm.storage.pests = { [aloe.id]: 3, [smallSucculent.id]: 2 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator("#farm-upgrade").click();
  const popup = page.locator("#farm-upgrade-popup");
  await expect(popup).toBeVisible();

  await expect(popup.locator(".farm-upgrade-ingredient")).toHaveCount(2);
  const aloeRow = popup.locator('.farm-upgrade-ingredient[data-species="aloe"]');
  await expect(aloeRow).toContainText("3 Sâu nha đam");
  await expect(aloeRow.locator(".farm-upgrade-ingredient-count")).toHaveText("3/3");
  const smallRow = popup.locator('.farm-upgrade-ingredient[data-species="small-succulent"]');
  await expect(smallRow).toContainText("2 Sâu sen đá nhỏ");
  await expect(smallRow.locator(".farm-upgrade-ingredient-count")).toHaveText("2/2");

  // Each ingredient shows its own pest sprite, loaded.
  const pestImages: [ReturnType<typeof aloeRow.locator>, RegExp][] = [
    [aloeRow.locator("img.farm-upgrade-ingredient-img"), /pest-yellow-bee\.png$/],
    [smallRow.locator("img.farm-upgrade-ingredient-img"), /pest-pink-butterfly\.png$/],
  ];
  for (const [img, src] of pestImages) {
    await expect(img).toHaveAttribute("src", src);
    await expect.poll(() => img.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }

  await expect(popup).toContainText("Tiền cần: $0");
  await expect(popup).toContainText("Tỉ lệ thành công: 65%");
});

test("T113 T2: a short recipe blocks the upgrade (button and server); a full recipe is spent whatever the roll", async ({
  browser,
  page,
}) => {
  const short = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: 1 };
  // Short by one small succulent pest.
  farm.storage.pests = { [aloe.id]: 3, [smallSucculent.id]: 1 };
  await writeShopSave(short, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, short);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await expect(page.locator("#farm-upgrade")).toBeDisabled();

  // The server refuses the upgrade too, and spends nothing.
  await send(page, "farm_action", { action: "upgrade_pot", plot: 0 });
  await expect(page.locator("#farm-msg")).toContainText("Chưa đủ sâu");
  const refused = await snap(page);
  expect(refused.farm.plots[0].potLevel).toBe(1);
  expect(countOf(refused.farm.pests, aloe.id)).toBe(3);
  expect(countOf(refused.farm.pests, smallSucculent.id)).toBe(1);
  expect(refused.me.money).toBe(200);

  // A full recipe in a fresh session (its own username): the button is enabled and confirming spends it all.
  const full = uniqueUser();
  await writeShopSave(full, {
    version: 1,
    money: 200,
    decorations: [],
    farm: { ...farm, storage: { ...farm.storage, pests: { [aloe.id]: 4, [smallSucculent.id]: 2 } } },
  });
  const fullCtx = await browser.newContext();
  const fullPage = await fullCtx.newPage();
  try {
    await joinAsHost(fullPage, full);
    await enterFarm(fullPage);
    await fullPage.locator('.farm-tab[data-tab="shop"]').click();
    await expect(fullPage.locator("#farm-upgrade")).toBeEnabled();
    await fullPage.locator("#farm-upgrade").click();
    await expect(fullPage.locator("#farm-upgrade-popup")).toBeVisible();
    await fullPage.locator("#farm-upgrade-confirm").click();
    await expect(fullPage.locator("#farm-upgrade-popup")).toBeHidden();
    await expect(fullPage.locator("#farm-msg")).toContainText(/lên cấp|thất bại/);
    await expect.poll(async () => countOf((await snap(fullPage)).farm.pests, smallSucculent.id)).toBe(0);
    const spent = await snap(fullPage);
    expect(countOf(spent.farm.pests, aloe.id)).toBe(1);
    expect(spent.me.money).toBe(200);
  } finally {
    await fullCtx.close();
  }
});

test("T113 T3: level II -> III asks for its own recipe (3 Echeveria, 2 barrel cactus, 1 jade) and never the aloe stock", async ({
  page,
}) => {
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  farm.plots[0].owned = true;
  farm.plots[0].pot = { level: 2 };
  farm.storage.pests = { [echeveria.id]: 3, [barrelCactus.id]: 2, [jadePlant.id]: 1, [aloe.id]: 5 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });

  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();
  await page.locator("#farm-upgrade").click();
  const popup = page.locator("#farm-upgrade-popup");
  await expect(popup).toBeVisible();

  await expect(popup.locator(".farm-upgrade-ingredient")).toHaveCount(3);
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="aloe"]')).toHaveCount(0);
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="echeveria"]')).toContainText("3 Sâu sen đá Echeveria");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="echeveria"] .farm-upgrade-ingredient-count')).toHaveText("3/3");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="barrel-cactus"]')).toContainText("2 Sâu xương rồng tròn");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="barrel-cactus"] .farm-upgrade-ingredient-count')).toHaveText("2/2");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="jade-plant"]')).toContainText("1 Sâu kim tiền");
  await expect(popup.locator('.farm-upgrade-ingredient[data-species="jade-plant"] .farm-upgrade-ingredient-count')).toHaveText("1/1");
  await expect(popup).toContainText("Tỉ lệ thành công: 35%");
  await expect(popup.locator(".farm-upgrade-level")).toHaveText(["II", "III"]);

  await page.locator("#farm-upgrade-confirm").click();
  await expect(popup).toBeHidden();
  await expect(page.locator("#farm-msg")).toContainText(/lên cấp|thất bại/);
  await expect.poll(async () => countOf((await snap(page)).farm.pests, echeveria.id)).toBe(0);
  const spent = await snap(page);
  expect(countOf(spent.farm.pests, barrelCactus.id)).toBe(0);
  expect(countOf(spent.farm.pests, jadePlant.id)).toBe(0);
  expect(countOf(spent.farm.pests, aloe.id)).toBe(5);
});

// ------------------------------------------------ T108: per-species price, growth time and EXP

test("T108 T1: thu hoạch cộng EXP theo loài — kiểm tra EXP khác nhau và dòng thông báo", async ({ page }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  // Two ripe plants in two plots sharing the same pot level: aloe (5 EXP) and saguaro (48 EXP).
  const farm = emptyFarmSave(base);
  const ripe: [number, string][] = [
    [0, aloe.id],
    [1, saguaro.id],
  ];
  for (const [index, species] of ripe) {
    const plot = farm.plots[index];
    plot.owned = true;
    plot.tilled = true;
    plot.pot = { level: 1 };
    plot.crop = { species, phase: "ripe", phaseEndsAt: base - 1_000 };
  }
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);
  await expect.poll(async () => (await readProgress(page)).xp).toBe(0);

  // Harvesting aloe credits its own EXP and says so in the outcome line.
  await send(page, "farm_action", { action: "harvest", plot: 0 });
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, aloe.id)).toBe(1);
  await expect.poll(async () => (await readProgress(page)).xp).toBe(getFarmCrop(aloe.id)!.exp);
  await expect(page.locator("#farm-msg")).toContainText(`+${getFarmCrop(aloe.id)!.exp} EXP`);

  // Saguaro gives a different amount: the total is the sum of both harvests.
  await send(page, "farm_action", { action: "harvest", plot: 1 });
  await expect.poll(async () => countOf((await snap(page)).farm.vegetables, saguaro.id)).toBe(1);
  const afterBoth = getFarmCrop(aloe.id)!.exp + getFarmCrop(saguaro.id)!.exp;
  expect(afterBoth).toBe(5 + 48);
  await expect.poll(async () => (await readProgress(page)).xp).toBe(afterBoth);
  await expect(page.locator("#farm-msg")).toContainText(`+${getFarmCrop(saguaro.id)!.exp} EXP`);
  expect((await readProgress(page)).harvests).toBe(2);
});

test("T108 T2: thời gian lớn khác nhau theo loài — nha đam lớn nhanh hơn xương rồng saguaro, nhãn hạt hiện giá trị mới", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  // Two bought plots with a pot each, both tilled; one seed of aloe and one of saguaro in storage.
  const farm = emptyFarmSave(base);
  for (const plot of [farm.plots[0], farm.plots[1]]) {
    plot.owned = true;
    plot.tilled = true;
    plot.pot = { level: 1 };
  }
  farm.storage.seeds = { [aloe.id]: 1, [saguaro.id]: 1 };
  await writeShopSave(user, { version: 1, money: 300, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);

  // The shop lists the price, the total grow time and the EXP of the cactus seed.
  await page.locator('.farm-tab[data-tab="shop"]').click();
  const label = page.locator(`.farm-buy-seeds[data-species="${saguaro.id}"] .farm-buy-label`);
  await expect(label).toContainText(`$${saguaro.seedPrice}`);
  await expect(label).toContainText(`+${saguaro.exp} EXP`);

  await page.locator('.farm-tab[data-tab="garden"]').click();
  await send(page, "farm_action", { action: "sow", plot: 0, species: aloe.id });
  await send(page, "farm_action", { action: "sow", plot: 1, species: saguaro.id });
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase).toBe("sown");
  await expect.poll(async () => (await snap(page)).farm.plots[1].cropPhase).toBe("sown");

  // Watering starts the seed phase on each plot's own clock (×1 for aloe, ×3.5 for saguaro).
  const t0 = Date.now();
  await send(page, "farm_action", { action: "water", plot: 0 });
  await send(page, "farm_action", { action: "water", plot: 1 });
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropPhase).toBe("seed");
  await expect.poll(async () => (await snap(page)).farm.plots[1].cropPhase).toBe("seed");
  const after = await snap(page);
  const aloeLeft = after.farm.plots[0].phaseEndsAt - t0;
  const saguaroLeft = after.farm.plots[1].phaseEndsAt - t0;
  expect(Math.abs(aloeLeft - farmGrowthSeconds(aloe.id, "seed") * 1000)).toBeLessThan(1500);
  expect(Math.abs(saguaroLeft - farmGrowthSeconds(saguaro.id, "seed") * 1000)).toBeLessThan(1500);
  expect(saguaroLeft).toBeGreaterThan(aloeLeft);
});

test("T111 T1: nhân viên thu hoạch cộng EXP cho chủ vườn — EXP và harvests tăng theo loài cây", async ({ page }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  // One ripe aloe plant, no saved progress and no worker yet.
  const farm = emptyFarmSave(base);
  const plot = farm.plots[0];
  plot.owned = true;
  plot.tilled = true;
  plot.pot = { level: 1 };
  plot.crop = { species: aloe.id, phase: "ripe", phaseEndsAt: base - 1_000 };
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);
  await expect.poll(async () => (await readProgress(page)).xp).toBe(0);

  // The host hires one worker; the first check comes after the 6 s start, then the harvest lands.
  await send(page, "farm_action", { action: "hire_worker", appearance: "mushroom" });
  await expect.poll(async () => (await snap(page)).farm.workers.length).toBe(1);
  await expect.poll(async () => (await snap(page)).farm.plots[0].cropSpecies, { timeout: 30_000 }).toBe("");

  // The staff harvest credits the host's EXP for the species and counts one harvest, exactly once.
  await expect.poll(async () => (await readProgress(page)).xp).toBe(getFarmCrop(aloe.id)!.exp);
  expect((await readProgress(page)).harvests).toBe(1);
  await page.waitForTimeout(3_000);
  expect((await readProgress(page)).xp).toBe(getFarmCrop(aloe.id)!.exp);
  expect((await readProgress(page)).harvests).toBe(1);
});

test("FARM4 T1: buying all 4 lands (24 plots) exhausts the garden and the server refuses a fifth", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  await writeShopSave(user, { version: 1, money: 1000, decorations: [] });
  await joinAsHost(page, user);
  await enterFarm(page);
  await page.locator('.farm-tab[data-tab="shop"]').click();

  const buy = page.locator("#farm-buy-plot");
  for (let id = 0; id < 4; id++) {
    await buy.click();
    await expect.poll(async () => (await snap(page)).farm.plots[id * 6].owned, { timeout: 10_000 }).toBe(true);
  }
  const state = await snap(page);
  expect(state.farm.plots).toHaveLength(24);
  expect(state.farm.plots.every((plot) => plot.owned)).toBe(true);
  expect(state.me.money).toBe(1000 - FARM_LAND_PRICES.slice(0, 4).reduce((a, b) => a + b, 0));
  expect(state.me.money).toBe(680);
  await expect(buy).toBeDisabled();
  await expect(buy).toContainText("✓ Đã mua đủ 4 ô");

  await send(page, "farm_action", { action: "buy_land", land: 4 });
  await page.waitForTimeout(500);
  const after = await snap(page);
  expect(after.me.money).toBe(680);
  expect(after.farm.plots).toHaveLength(24);
});

test("FARM4 T2: a 6-plot save is cut to 4 lands (24 plots) and refunded exactly once; 6 workers / 2 birds fit the new caps", async ({ page }) => {
  test.setTimeout(90_000);
  const user = uniqueUser();
  const now = Date.now();
  const farm = {
    plots: Array.from({ length: 6 }, (_, id) => ({
      id,
      owned: true,
      tilled: false,
      pest: false,
      pestCooldownUntil: 0,
      pot: id >= 4 ? { level: 1 } : null,
      crop: id === 5 ? { species: aloe.id, phase: "sown", phaseEndsAt: 0 } : null,
    })),
    workers: Array.from({ length: 6 }, () => ({ nextActAt: now + 600_000, appearance: "sunflower" })),
    birds: [
      { level: 1, nextActAt: now + 600_000 },
      { level: 1, nextActAt: now + 600_000 },
    ],
    storage: { seeds: {}, crops: {}, pests: {} },
    processedAt: now,
  };
  await writeShopSave(user, { version: 1, money: 100, decorations: [], farm } as never);
  // 100 + plots 4/5 (180 + 250) + their pots (2 * 20); 6 workers (max 8) and 2 birds (max 3) are kept.
  const expected = 100 + 180 + 250 + 2 * 20;

  await joinAsHost(page, user);
  await enterFarm(page);
  const state = await snap(page);
  expect(state.farm.plots).toHaveLength(24);
  expect(state.farm.workers).toHaveLength(6);
  expect(state.farm.birds).toHaveLength(2);
  expect(state.me.money).toBe(expected);
  // Old plot i is now plot i * 6 and its land's other cells are owned but empty.
  expect(state.farm.plots[6].owned).toBe(true);
  expect(state.farm.plots[7].owned).toBe(true);

  // The room only rewrites the file after a change: buy a pot on plot 0 ($20) so the cut garden is saved.
  await send(page, "farm_action", { action: "buy_pot", plot: 0 });
  await expect.poll(async () => (await snap(page)).me.money).toBe(expected - FARM_POT_PRICE);
  await page.locator("#leave-btn").click();
  await expect(page.locator("#create-btn")).toBeVisible();
  type Saved = { money: number; farm: { plots: unknown[]; workers: unknown[]; birds: unknown[] } };
  await expect
    .poll(async () => {
      try {
        const saved = JSON.parse(await readFile(shopFile(user), "utf8")) as Saved;
        return saved.farm.plots.length === 24
          ? { money: saved.money, plots: saved.farm.plots.length, workers: saved.farm.workers.length, birds: saved.farm.birds.length }
          : null;
      } catch {
        return null;
      }
    }, { timeout: 15_000 })
    .toEqual({ money: expected - FARM_POT_PRICE, plots: 24, workers: 6, birds: 2 });

  await page.locator("#create-btn").click();
  await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  await enterFarm(page);
  const reopened = await snap(page);
  expect(reopened.me.money).toBe(expected - FARM_POT_PRICE);
  expect(reopened.farm.plots).toHaveLength(24);
});

test("CELLS T3: a worker tends two different pots of land 0 in turn and stands on the land", async ({ page }) => {
  test.setTimeout(120_000);
  const user = uniqueUser();
  const base = Date.now();
  const farm = emptyFarmSave(base);
  for (let i = 0; i < 6; i++) farm.plots[i].owned = true;
  farm.plots[0].pot = { level: 1 };
  farm.plots[1].pot = { level: 1 };
  (farm as unknown as { workers: unknown }).workers = [{ appearance: "sunflower", nextActAt: base + 8_000 }];
  await writeShopSave(user, { version: 1, money: 200, decorations: [], farm });
  await joinAsHost(page, user);
  await enterFarm(page);

  const landX = FARM.x + 315;
  const landY = 235;
  const seen: number[] = [];
  let inLand = false;
  let standOk = false;
  await expect
    .poll(
      async () => {
        const s = await snap(page);
        const plotId = s.farm.workers[0]?.plotId ?? -1;
        if (plotId >= 0 && seen[seen.length - 1] !== plotId) seen.push(plotId);
        const sprite = spriteOf(await workerSprites(page), "till");
        if (sprite) {
          if (Math.abs(sprite.x - landX) <= 145 && Math.abs(sprite.y - landY) <= 75) inLand = true;
          if (sprite.tool && plotId >= 0 && Math.abs(sprite.x - workerStandX(plotId)) <= 3 && Math.abs(sprite.y - workerStandY(plotId)) <= 3) standOk = true;
        }
        return seen.length;
      },
      { timeout: 90_000, intervals: [50, 80] },
    )
    .toBeGreaterThanOrEqual(2);
  expect(seen.slice(0, 2).every((id) => id === 0 || id === 1)).toBe(true);
  expect(seen[0]).not.toBe(seen[1]);
  expect(inLand).toBe(true);
  expect(standOk).toBe(true);
});
