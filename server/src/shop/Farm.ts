// The garden's rules: pure functions over FarmSave — no I/O, no clock, no randomness except the
// injected rng. The room / SharedShop runs advanceFarm(now) for catch-up and ticking, then
// applyFarmAction for each client message (see shared/src/farm.ts for the catalog and types).

import {
  FARM_BIRDS,
  FARM_CROPS,
  FARM_GROWTH_SECONDS,
  FARM_MAX_EVENTS_PER_TICK,
  FARM_PEST_RESPAWN_SECONDS,
  FARM_PLOT_PRICES,
  FARM_POT_MAX_LEVEL,
  FARM_POT_PRICE,
  FARM_WORKER_ACT_SECONDS,
  FARM_WORKER_EXTRA_MAX,
  FARM_WORKER_HIRE_PRICE,
  farmExtraAppearance,
  farmExtraWorkerCount,
  FARM_WORKER_TASKS,
  FARM_WORKER_OUTBOUND_SECONDS,
  FARM_WORKER_WORK_SECONDS,
  FARM_WORKER_RETURN_SECONDS,
  FARM_WORKER_REST_SECONDS,
  canUseFarmShopCrop,
  farmPlotAt,
  farmPotFactor,
  farmPotUpgradeChance,
  farmUpgradePestSpecies,
  getFarmBird,
  getFarmCrop,
  isFarmSeedRetired,
  type FarmAction,
  type FarmPlotSave,
  type FarmSave,
  type FarmWorkerSave,
} from "@boba/shared";

/** Who is acting: the host's wallet (transactions charge through it) and their rights. */
export interface FarmActionContext {
  /** Host's wallet before the action; only the host may trade, hire or upgrade. */
  money: number;
  /** true = the sender opened the room (the garden belongs to them). */
  isHost: boolean;
}

export type FarmActionResult =
  | { ok: true; money: number; message?: string }
  | { ok: false; reason: string };

/** Transactions only the host may perform (tending is open to every player in the garden). */
const HOST_ONLY = new Set<FarmAction["action"]>([
  "buy_plot",
  "buy_pot",
  "buy_seed",
  "hire_worker",
  "buy_bird",
  "upgrade_pot",
  "sell",
]);

const fail = (reason: string): FarmActionResult => ({ ok: false, reason });
const ok = (money: number, message?: string): FarmActionResult => ({ ok: true, money, ...(message ? { message } : {}) });

/** Whether any pot still carries this legacy species' marker (its seeds stay purchasable). */
const hasPotOf = (save: FarmSave, species: string): boolean =>
  save.plots.some((p) => p.pot?.legacySeedSpecies === species);

/**
 * Apply one client action at `now`. Everything is validated before anything is mutated, so a refused
 * action leaves the save (and the wallet) untouched. The save is edited in place; the returned
 * `money` is the wallet after the action.
 */
export function applyFarmAction(
  save: FarmSave,
  action: FarmAction,
  now: number,
  ctx: FarmActionContext,
  rng: () => number = Math.random,
): FarmActionResult {
  if (HOST_ONLY.has(action.action) && !ctx.isHost) return fail("Chỉ chủ vườn mới được làm việc này");
  switch (action.action) {
    case "buy_plot": {
      const plot = farmPlotAt(save, action.plot);
      const price = FARM_PLOT_PRICES[action.plot];
      if (!plot || !(price > 0)) return fail("Không tìm thấy ô đất này");
      if (plot.owned) return fail("Ô đất này đã được mua rồi");
      if (ctx.money < price) return fail("Không đủ tiền");
      plot.owned = true;
      return ok(ctx.money - price);
    }
    case "buy_pot": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.owned) return fail("Phải mua ô đất trước");
      if (plot.pot) return fail("Ô này đã có chậu rồi");
      if (ctx.money < FARM_POT_PRICE) return fail("Không đủ tiền");
      // One shared pot: any crop grows in it, the sown seed decides the species.
      plot.pot = { level: 1 };
      return ok(ctx.money - FARM_POT_PRICE);
    }
    case "buy_seed": {
      const crop = getFarmCrop(action.species);
      if (!crop) return fail("Không có giống này");
      // Retired seeds are never sold again (T67); legacy ones keep selling only while a pot
      // carrying that species' marker still stands.
      if (!canUseFarmShopCrop(crop, hasPotOf(save, crop.id)))
        return fail(
          isFarmSeedRetired(crop)
            ? `Đã ngừng bán hạt ${crop.name}`
            : `Hạt ${crop.name} là giống cũ, chỉ bán khi vườn còn chậu ${crop.name}`,
        );
      const total = crop.seedPrice * action.count;
      if (ctx.money < total) return fail("Không đủ tiền");
      save.storage.seeds[crop.id] = (save.storage.seeds[crop.id] ?? 0) + action.count;
      return ok(ctx.money - total);
    }
    case "till": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.owned) return fail("Phải mua ô đất trước");
      if (plot.tilled) return fail("Ô này đã sới rồi");
      plot.tilled = true;
      return ok(ctx.money);
    }
    case "sow": {
      const plot = farmPlotAt(save, action.plot);
      const crop = getFarmCrop(action.species);
      if (!plot || !crop) return fail("Không tìm thấy ô đất này");
      if (!plot.owned) return fail("Phải mua ô đất trước");
      if (!plot.tilled) return fail("Phải sới đất trước đã");
      if (plot.crop) return fail("Ô này đang có cây");
      if (!plot.pot) return fail("Chưa có chậu trên ô này");
      // The chosen seed leaves the shared store; any pot grows any species.
      if ((save.storage.seeds[crop.id] ?? 0) < 1) return fail(`Hết hạt ${crop.name}`);
      save.storage.seeds[crop.id] -= 1;
      plot.crop = { species: crop.id, phase: "sown", phaseEndsAt: 0 };
      return ok(ctx.money);
    }
    case "water": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.crop) return fail("Ô này chưa gieo hạt");
      if (plot.crop.phase !== "sown") return fail("Cây không cần tưới lúc này");
      waterPlot(plot, now);
      return ok(ctx.money);
    }
    case "harvest": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.crop) return fail("Ô này chưa gieo hạt");
      if (plot.crop.phase !== "ripe") return fail("Cây chưa chín");
      harvestPlot(save, plot);
      return ok(ctx.money);
    }
    case "catch_pest": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.crop || !plot.pest) return fail("Không có sâu trên ô này");
      catchPlotPest(save, plot, now);
      return ok(ctx.money);
    }
    case "upgrade_pot": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.pot) return fail("Ô này chưa có chậu");
      if (plot.pot.level >= FARM_POT_MAX_LEVEL) return fail("Chậu đã cấp cao nhất");
      const chance = farmPotUpgradeChance(plot.pot.level + 1);
      if (chance === undefined) return fail("Không nâng được chậu này");
      // Any stored pest works: the planted crop's own first, then the first one stored (FARM_CROPS order).
      const pestCrop = getFarmCrop(farmUpgradePestSpecies(plot.crop?.species, save.storage.pests));
      if (!pestCrop) return fail("Chưa bắt được sâu nào để nâng chậu");
      // Spend the pest, then roll: a failure only loses the pest, the pot never drops a level.
      save.storage.pests[pestCrop.id] -= 1;
      const planted = getFarmCrop(plot.crop?.species);
      if (rng() < chance) {
        plot.pot.level += 1;
        return ok(ctx.money, `Nâng chậu${planted ? ` ${planted.name}` : ""} lên cấp ${plot.pot.level}!`);
      }
      return ok(ctx.money, `Nâng thất bại, mất 1 sâu ${pestCrop.pestName}.`);
    }
    case "hire_worker": {
      // No species pick (T70): the sower takes seeds from the shared store.
      if (!FARM_WORKER_TASKS.includes(action.task)) return fail("Không có việc này");
      // A task with nobody yet gets its main worker; a staffed task gets an extra one (T97), capped for the whole garden.
      const extraCount = farmExtraWorkerCount(save.workers);
      const isExtra = save.workers.some((w) => w.task === action.task);
      if (isExtra && extraCount >= FARM_WORKER_EXTRA_MAX) return fail(`Đã đủ ${FARM_WORKER_EXTRA_MAX} nhân viên thêm`);
      if (ctx.money < FARM_WORKER_HIRE_PRICE) return fail("Không đủ tiền");
      // A main worker rolls one of two looks evenly (T84); extras take theirs in order, repeating (sunflower, mushroom, ...).
      save.workers.push({
        task: action.task,
        nextActAt: now + FARM_WORKER_ACT_SECONDS * 1000,
        appearance: isExtra
          ? farmExtraAppearance(extraCount)
          : rng() < 0.5 ? "sunflower" : "mushroom",
      });
      return ok(ctx.money - FARM_WORKER_HIRE_PRICE);
    }
    case "buy_bird": {
      const bird = getFarmBird(save.birdLevel + 1);
      if (!bird) return fail("Chim đã cấp cao nhất");
      if (ctx.money < bird.price) return fail("Không đủ tiền");
      save.birdLevel = bird.level;
      if (!save.birdTrip) save.birdNextAt = now + bird.catchSeconds * 1000;
      return ok(ctx.money - bird.price);
    }
    case "sell": {
      const crop = getFarmCrop(action.species);
      if (!crop) return fail("Không có giống này");
      if ((save.storage.vegetables[crop.id] ?? 0) < action.count) return fail("Không đủ rau trong kho");
      save.storage.vegetables[crop.id] -= action.count;
      return ok(ctx.money + crop.sellPrice * action.count);
    }
  }
}

// ---------------------------------------------------------------- Simulation (advanceFarm)

/** Kinds also set the tie-break priority when several events share a deadline. */
type FarmEventKind = "phase" | "pest" | "worker" | "bird";
const KIND_ORDER: Record<FarmEventKind, number> = { phase: 0, pest: 1, worker: 2, bird: 3 };

/** One due event: when it happens, and a stable tie-break (kind priority, then index). */
interface FarmEvent {
  at: number;
  kind: FarmEventKind;
  /** Stable tie-break within a kind: plot id, or the worker's task order. */
  index: number;
  run: () => void;
}

/**
 * Simulate the garden up to `now`: crop phases, pests, workers and the bird, event by event in
 * deadline order (absolute timestamps, stable tie-breaks). At most FARM_MAX_EVENTS_PER_TICK events
 * happen per call; the save's processedAt marker moves to the last processed moment, so offline time
 * is never lost (the next call continues) and never done twice (the same span is skipped).
 */
export function advanceFarm(save: FarmSave, now: number): void {
  // Nothing new since the marker (or clock skew): never re-process the same span.
  if (now <= save.processedAt) return;
  let events = 0;
  while (events < FARM_MAX_EVENTS_PER_TICK) {
    const next = earliestEvent(save, now);
    if (!next) {
      save.processedAt = now;
      return;
    }
    next.run();
    save.processedAt = next.at;
    events++;
  }
  // Cap reached: the marker stays at the last processed event; the rest keeps waiting for the next call.
}

/** The earliest event due at or before `now` (undefined = nothing to do). */
function earliestEvent(save: FarmSave, now: number): FarmEvent | undefined {
  let best: FarmEvent | undefined;
  const consider = (e: FarmEvent) => {
    if (e.at > now) return;
    if (
      !best ||
      e.at < best.at ||
      (e.at === best.at &&
        (KIND_ORDER[e.kind] < KIND_ORDER[best.kind] || (e.kind === best.kind && e.index < best.index)))
    ) {
      best = e;
    }
  };
  for (const plot of save.plots) {
    const crop = plot.crop;
    if (crop && (crop.phase === "seed" || crop.phase === "sprout" || crop.phase === "mature")) {
      consider({ at: crop.phaseEndsAt, kind: "phase", index: plot.id, run: () => advancePlotPhase(plot, crop.phaseEndsAt) });
    }
    // A mature plant with no pest grows a new one once its cooldown is over.
    if (crop?.phase === "mature" && !plot.pest) {
      consider({ at: plot.pestCooldownUntil, kind: "pest", index: plot.id, run: () => (plot.pest = true) });
    }
  }
  for (const worker of save.workers) {
    const at = worker.nextActAt;
    consider({
      at,
      kind: "worker",
      index: FARM_WORKER_TASKS.indexOf(worker.task),
      run: () => runWorker(save, worker, at),
    });
  }
  if (save.birdLevel > 0) {
    consider({ at: save.birdNextAt, kind: "bird", index: 0, run: () => runBird(save, save.birdNextAt) });
  }
  return best;
}

/** Whether the sower has anything to sow right now (any seed in the shared store, FARM_CROPS order). */
function hasSowSeed(save: FarmSave): boolean {
  return FARM_CROPS.some((c) => (save.storage.seeds[c.id] ?? 0) >= 1);
}

/**
 * The first plot that needs this worker's task (stable plot order), or undefined when there is nothing
 * to do. A plot another worker of the same task is already heading to is skipped (T97).
 */
function pickWorkerPlot(save: FarmSave, worker: FarmWorkerSave): FarmPlotSave | undefined {
  const taken = new Set<number>();
  for (const other of save.workers) {
    if (other !== worker && other.task === worker.task && other.trip) taken.add(other.trip.plotId);
  }
  const free = (p: FarmPlotSave) => !taken.has(p.id);
  switch (worker.task) {
    case "till":
      return save.plots.find((p) => free(p) && p.owned && !p.tilled && !p.crop);
    case "sow":
      if (!hasSowSeed(save)) return undefined;
      return save.plots.find((p) => free(p) && p.owned && p.tilled && !p.crop && p.pot);
    case "water":
      return save.plots.find((p) => free(p) && p.crop?.phase === "sown");
    case "harvest":
      return save.plots.find((p) => free(p) && p.crop?.phase === "ripe");
  }
}

/** Apply one task to one exact plot at `at`, re-checking the plot and current storage (a skip does nothing). */
function doWorkerTask(save: FarmSave, task: FarmWorkerSave["task"], plot: FarmPlotSave, at: number): void {
  switch (task) {
    case "till":
      if (plot.owned && !plot.tilled && !plot.crop) plot.tilled = true;
      break;
    case "sow": {
      // Re-pick the seed from the current store (a player or another worker may have spent it).
      const species = FARM_CROPS.find((c) => (save.storage.seeds[c.id] ?? 0) >= 1)?.id;
      if (!species) break;
      if (!(plot.owned && plot.tilled && !plot.crop && plot.pot)) break;
      save.storage.seeds[species] -= 1;
      plot.crop = { species, phase: "sown", phaseEndsAt: 0 };
      break;
    }
    case "water":
      if (plot.crop?.phase === "sown") waterPlot(plot, at);
      break;
    case "harvest":
      if (plot.crop?.phase === "ripe") harvestPlot(save, plot);
      break;
  }
}

/**
 * One worker event at `at`. A free worker checks for work: with a suitable plot it starts a trip
 * and rests after returning home; with
 * nothing to do it checks again in 6s. A worker mid-trip does its task at `workAt` (re-checking the
 * exact plot and the store, skipping if no longer suitable, but still heading home) and clears the
 * trip at `returnAt` without repeating the work. `nextActAt` always names the next milestone, so
 * `earliestEvent` keeps scheduling the worker from it.
 */
function runWorker(save: FarmSave, worker: FarmWorkerSave, at: number): void {
  const trip = worker.trip;
  if (!trip) {
    const plot = pickWorkerPlot(save, worker);
    if (!plot) {
      worker.nextActAt = at + FARM_WORKER_ACT_SECONDS * 1000;
      return;
    }
    worker.trip = startFarmTrip(plot.id, at);
    worker.nextActAt = worker.trip.workAt;
    return;
  }
  if (at === trip.workAt) {
    const plot = farmPlotAt(save, trip.plotId);
    if (plot) doWorkerTask(save, worker.task, plot, at);
    // Done or skipped: the next event is going home either way.
    worker.nextActAt = trip.returnAt;
    return;
  }
  worker.nextActAt = trip.returnAt + FARM_WORKER_REST_SECONDS * 1000;
  worker.trip = undefined;
}

function startFarmTrip(plotId: number, departAt: number) {
  const workAt = departAt + FARM_WORKER_OUTBOUND_SECONDS * 1000;
  return { plotId, departAt, workAt, returnAt: workAt + (FARM_WORKER_WORK_SECONDS + FARM_WORKER_RETURN_SECONDS) * 1000 };
}

/** Lock up to two targets on departure; only the arrival milestone can award pests. */
function runBird(save: FarmSave, at: number): void {
  const bird = getFarmBird(save.birdLevel) ?? FARM_BIRDS[0];
  const interval = bird.catchSeconds * 1000;
  const trip = save.birdTrip;
  if (!trip) {
    const [first, second] = save.plots.filter((p) => p.pest && p.crop);
    if (first) {
      save.birdTrip = startFarmTrip(first.id, at);
      if (second) save.birdTrip.secondPlotId = second.id;
    }
    save.birdNextAt = save.birdTrip?.workAt ?? at + interval;
    return;
  }
  if (at === trip.workAt) {
    for (const plotId of [trip.plotId, trip.secondPlotId]) {
      if (plotId === undefined) continue;
      const plot = farmPlotAt(save, plotId);
      if (plot) catchPlotPest(save, plot, at);
    }
    save.birdNextAt = trip.returnAt;
    return;
  }
  delete save.birdTrip;
  save.birdNextAt = Math.max(trip.returnAt, trip.departAt + interval);
}

// ---------------------------------------------------------------- Shared rules

/** Water a sown plot: growth starts at `at`, each phase ending is scheduled from the previous one. */
function waterPlot(plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop || crop.phase !== "sown" || !plot.pot) return;
  crop.phase = "seed";
  crop.phaseEndsAt = at + FARM_GROWTH_SECONDS.seed * 1000 * farmPotFactor(plot.pot.level);
}

/** Move a growing crop to its next phase at the phase boundary `at` (deadlines chain absolutely). */
function advancePlotPhase(plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop) return;
  const factor = farmPotFactor(plot.pot?.level ?? 1);
  if (crop.phase === "seed") {
    crop.phase = "sprout";
    crop.phaseEndsAt += FARM_GROWTH_SECONDS.sprout * 1000 * factor;
  } else if (crop.phase === "sprout") {
    crop.phase = "mature";
    crop.phaseEndsAt += FARM_GROWTH_SECONDS.mature * 1000 * factor;
    // A pest may move in as soon as the plant is mature (one per plot at a time, cooldown respected).
    if (!plot.pest && plot.pestCooldownUntil <= at) plot.pest = true;
  } else if (crop.phase === "mature") {
    crop.phase = "ripe";
    // The phase is over: any pest still on the plant goes away uncaught.
    plot.pest = false;
  }
}

/** Harvest a ripe plot: one vegetable into the shared storage; the plot keeps its pot, loses its tilth. */
function harvestPlot(save: FarmSave, plot: FarmPlotSave): void {
  const crop = plot.crop;
  if (!crop || crop.phase !== "ripe") return;
  save.storage.vegetables[crop.species] = (save.storage.vegetables[crop.species] ?? 0) + 1;
  plot.crop = null;
  plot.tilled = false;
  plot.pest = false;
}

/** Catch the pest on a plot into the shared storage (players and the bird use the same maths). */
function catchPlotPest(save: FarmSave, plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop || !plot.pest) return;
  save.storage.pests[crop.species] = (save.storage.pests[crop.species] ?? 0) + 1;
  plot.pest = false;
  plot.pestCooldownUntil = at + FARM_PEST_RESPAWN_SECONDS * 1000;
}
