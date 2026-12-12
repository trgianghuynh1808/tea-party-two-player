// The garden's rules: pure functions over FarmSave — no I/O, no clock, no randomness except the
// injected rng. The room / SharedShop runs advanceFarm(now) for catch-up and ticking, then
// applyFarmAction for each client message (see shared/src/farm.ts for the catalog and types).

import {
  FARM_BIRD_MAX,
  FARM_BIRD_CATCH_SECONDS,
  FARM_BIRD_PRICE,
  FARM_CROPS,
  FARM_MAX_EVENTS_PER_TICK,
  FARM_PEST_RESPAWN_SECONDS,
  FARM_LAND_COUNT,
  FARM_LAND_PRICES,
  FARM_POT_MAX_LEVEL,
  FARM_POT_PRICE,
  FARM_WORKER_ACT_SECONDS,
  FARM_WORKER_HIRE_PRICE,
  FARM_WORKER_JOB_ORDER,
  FARM_WORKER_MAX,
  FARM_WORKER_OUTBOUND_SECONDS,
  FARM_WORKER_WORK_SECONDS,
  FARM_WORKER_RETURN_SECONDS,
  FARM_WORKER_REST_SECONDS,
  FARM_BIRD_OUTBOUND_SECONDS,
  FARM_BIRD_RETURN_SECONDS,
  canUseFarmShopCrop,
  farmGrowthSeconds,
  farmLandPlots,
  farmPlotAt,
  farmPotFactor,
  farmPotUpgradeChance,
  farmPotUpgradeCost,
  getFarmBird,
  getFarmCrop,
  isFarmSeedRetired,
  type FarmAction,
  type FarmBirdSave,
  type FarmPlotSave,
  type FarmSave,
  type FarmWorkerSave,
  type FarmWorkerTask,
} from "@boba/shared";

/** Who is acting: the host's wallet (transactions charge through it) and their rights. */
export interface FarmActionContext {
  /** Host's wallet before the action; only the host may trade, hire or upgrade. */
  money: number;
  /** true = the sender opened the room (the garden belongs to them). */
  isHost: boolean;
}

export type FarmActionResult =
  | { ok: true; money: number; message?: string; /** Species of the plant a harvest just took. */ harvested?: string }
  | { ok: false; reason: string };

/** Transactions only the host may perform (tending is open to every player in the garden). */
const HOST_ONLY = new Set<FarmAction["action"]>([
  "buy_land",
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
    case "buy_land": {
      const price = FARM_LAND_PRICES[action.land];
      if (action.land < 0 || action.land >= FARM_LAND_COUNT || !(price > 0)) return fail("Không tìm thấy ô đất này");
      const cells = farmLandPlots(action.land).map((id) => farmPlotAt(save, id));
      if (cells.some((c) => !c)) return fail("Không tìm thấy ô đất này");
      if (cells.every((c) => c!.owned)) return fail("Ô đất này đã được mua rồi");
      // Lands are bought in order: every earlier land must already be owned.
      for (let l = 0; l < action.land; l++) {
        if (!farmLandPlots(l).every((id) => farmPlotAt(save, id)?.owned)) return fail("Hãy mua các ô đất trước đó trước");
      }
      if (ctx.money < price) return fail("Không đủ tiền");
      for (const c of cells) c!.owned = true;
      return ok(ctx.money - price);
    }
    case "buy_pot": {
      const plot = farmPlotAt(save, action.plot);
      if (!plot) return fail("Không tìm thấy ô đất này");
      if (!plot.owned) return fail("Phải mua ô đất trước");
      if (plot.pot) return fail("Ô này đã có chậu rồi");
      // Pots go into the first owned empty plot (lowest id) only.
      const first = save.plots.find((p) => p.owned && !p.pot);
      if (first && first.id !== plot.id) return fail("Hãy đặt chậu vào ô trống đầu tiên trước");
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
      const harvested = plot.crop.species;
      harvestPlot(save, plot);
      return { ...(ok(ctx.money) as { ok: true; money: number }), harvested };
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
      // Upgrades go in turn: the lowest level among upgradable pots first, the lowest id within that level.
      const upgradable = save.plots.filter((p) => p.pot && p.pot.level < FARM_POT_MAX_LEVEL);
      const lowest = Math.min(...upgradable.map((p) => p.pot!.level));
      const next = upgradable.find((p) => p.pot!.level === lowest);
      if (!next || next.id !== plot.id) return fail("Hãy nâng các chậu cấp thấp hơn trước");
      const chance = farmPotUpgradeChance(plot.pot.level + 1);
      if (chance === undefined) return fail("Không nâng được chậu này");
      const cost = farmPotUpgradeCost(plot.pot.level + 1);
      if (!cost) return fail("Không nâng được chậu này");
      // Validate every ingredient before spending anything.
      const missing = cost.filter((c) => (save.storage.pests[c.species] ?? 0) < c.count);
      if (missing.length > 0) {
        const need = missing
          .map((c) => `${c.count} ${getFarmCrop(c.species)?.pestName ?? c.species} (có ${save.storage.pests[c.species] ?? 0})`)
          .join(", ");
        return fail(`Chưa đủ sâu để nâng chậu: cần ${need}`);
      }
      // Spend the whole recipe, then roll: a failure still loses the pests, the pot never drops a level.
      for (const c of cost) save.storage.pests[c.species] -= c.count;
      const planted = getFarmCrop(plot.crop?.species);
      if (rng() < chance) {
        plot.pot.level += 1;
        return ok(ctx.money, `Nâng chậu${planted ? ` ${planted.name}` : ""} lên cấp ${plot.pot.level}!`);
      }
      return ok(ctx.money, "Nâng thất bại, mất các sâu đã dùng.");
    }
    case "hire_worker": {
      // Every worker does all four tasks; the host only picks the look. The sower takes seeds from the shared store.
      if (save.workers.length >= FARM_WORKER_MAX) return fail(`Đã đủ ${FARM_WORKER_MAX} nhân viên`);
      if (ctx.money < FARM_WORKER_HIRE_PRICE) return fail("Không đủ tiền");
      save.workers.push({
        nextActAt: now + FARM_WORKER_ACT_SECONDS * 1000,
        appearance: action.appearance,
      });
      return ok(ctx.money - FARM_WORKER_HIRE_PRICE);
    }
    case "buy_bird": {
      // Every bird has one look (level 1..FARM_BIRD_MAX_LEVEL), same price and speed; the garden holds at most FARM_BIRD_MAX of them.
      const bird = getFarmBird(action.level);
      if (!bird) return fail("Không có loại chim này");
      if (save.birds.length >= FARM_BIRD_MAX) return fail(`Đã đủ ${FARM_BIRD_MAX} chim`);
      if (ctx.money < FARM_BIRD_PRICE) return fail("Không đủ tiền");
      save.birds.push({ level: bird.level, nextActAt: now + FARM_BIRD_CATCH_SECONDS * 1000 });
      return ok(ctx.money - FARM_BIRD_PRICE);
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
export function advanceFarm(save: FarmSave, now: number): string[] {
  // Species harvested by hired workers during this call (one entry per harvest), for the caller's EXP.
  const harvested: string[] = [];
  // Nothing new since the marker (or clock skew): never re-process the same span.
  if (now <= save.processedAt) return harvested;
  let events = 0;
  while (events < FARM_MAX_EVENTS_PER_TICK) {
    const next = earliestEvent(save, now, harvested);
    if (!next) {
      save.processedAt = now;
      return harvested;
    }
    next.run();
    save.processedAt = next.at;
    events++;
  }
  // Cap reached: the marker stays at the last processed event; the rest keeps waiting for the next call.
  return harvested;
}

/** The earliest event due at or before `now` (undefined = nothing to do). */
function earliestEvent(save: FarmSave, now: number, harvested: string[]): FarmEvent | undefined {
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
  for (const [index, worker] of save.workers.entries()) {
    const at = worker.nextActAt;
    consider({
      at,
      kind: "worker",
      index,
      run: () => runWorker(save, worker, at, harvested),
    });
  }
  for (const [index, bird] of save.birds.entries()) {
    const at = bird.nextActAt;
    consider({ at, kind: "bird", index, run: () => runBird(save, bird, at) });
  }
  return best;
}

/** Whether the sower has anything to sow right now (any seed in the shared store, FARM_CROPS order). */
function hasSowSeed(save: FarmSave): boolean {
  return FARM_CROPS.some((c) => (save.storage.seeds[c.id] ?? 0) >= 1);
}

/**
 * The free worker's next job: walk FARM_WORKER_JOB_ORDER and, for the first task with a suitable plot,
 * take the first such plot (stable plot order). A plot another worker is already heading to is skipped
 * whatever that worker's task.
 */
function pickWorkerJob(save: FarmSave, worker: FarmWorkerSave): { plot: FarmPlotSave; task: FarmWorkerTask } | undefined {
  const taken = new Set<number>();
  for (const other of save.workers) {
    if (other !== worker && other.trip) taken.add(other.trip.plotId);
  }
  const free = (p: FarmPlotSave) => !taken.has(p.id);
  for (const task of FARM_WORKER_JOB_ORDER) {
    let plot: FarmPlotSave | undefined;
    switch (task) {
      case "till":
        plot = save.plots.find((p) => free(p) && p.owned && !p.tilled && !p.crop);
        break;
      case "sow":
        if (hasSowSeed(save)) plot = save.plots.find((p) => free(p) && p.owned && p.tilled && !p.crop && p.pot);
        break;
      case "water":
        plot = save.plots.find((p) => free(p) && p.crop?.phase === "sown");
        break;
      case "harvest":
        plot = save.plots.find((p) => free(p) && p.crop?.phase === "ripe");
        break;
    }
    if (plot) return { plot, task };
  }
  return undefined;
}

/** Apply one task to one exact plot at `at`, re-checking the plot and current storage (a skip does nothing). */
function doWorkerTask(
  save: FarmSave,
  task: FarmWorkerTask,
  plot: FarmPlotSave,
  at: number,
  harvested: string[],
): void {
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
      if (plot.crop?.phase === "ripe") {
        const species = harvestPlot(save, plot);
        if (species) harvested.push(species);
      }
      break;
  }
}

/**
 * One worker event at `at`. A free worker checks for work: with a job (see pickWorkerJob) it records
 * the trip's task and starts the trip, resting after returning home; with nothing to do it checks
 * again in 6s. A worker mid-trip does its task at `workAt` (re-checking the
 * exact plot and the store, skipping if no longer suitable, but still heading home) and clears the
 * trip at `returnAt` without repeating the work. `nextActAt` always names the next milestone, so
 * `earliestEvent` keeps scheduling the worker from it.
 */
function runWorker(save: FarmSave, worker: FarmWorkerSave, at: number, harvested: string[]): void {
  const trip = worker.trip;
  if (!trip) {
    const job = pickWorkerJob(save, worker);
    if (!job) {
      worker.nextActAt = at + FARM_WORKER_ACT_SECONDS * 1000;
      return;
    }
    worker.task = job.task;
    worker.trip = startFarmTrip(job.plot.id, at);
    worker.nextActAt = worker.trip.workAt;
    return;
  }
  if (at === trip.workAt) {
    const plot = farmPlotAt(save, trip.plotId);
    if (plot && worker.task) doWorkerTask(save, worker.task, plot, at, harvested);
    // Done or skipped: the next event is going home either way.
    worker.nextActAt = trip.returnAt;
    return;
  }
  worker.nextActAt = trip.returnAt + FARM_WORKER_REST_SECONDS * 1000;
  worker.trip = undefined;
  delete worker.task;
}

function startFarmTrip(
  plotId: number,
  departAt: number,
  outboundSeconds = FARM_WORKER_OUTBOUND_SECONDS,
  returnSeconds = FARM_WORKER_RETURN_SECONDS,
) {
  const workAt = departAt + outboundSeconds * 1000;
  return { plotId, departAt, workAt, returnAt: workAt + (FARM_WORKER_WORK_SECONDS + returnSeconds) * 1000 };
}

/**
 * One bird event at `at`. An idle bird picks the first plot with a crop and a pest that the other
 * bird is not already heading to and flies one trip (no retargeting); with no such plot it checks
 * again after its catch interval. Only the arrival milestone (`workAt`) can award a pest, and only
 * if the plot still has both a crop and a pest. Back home, the next check is at least one interval
 * after departure.
 */
function runBird(save: FarmSave, bird: FarmBirdSave, at: number): void {
  const interval = FARM_BIRD_CATCH_SECONDS * 1000;
  const trip = bird.trip;
  if (!trip) {
    const taken = new Set<number>();
    for (const other of save.birds) {
      if (other !== bird && other.trip) taken.add(other.trip.plotId);
    }
    const target = save.plots.find((p) => p.pest && p.crop && !taken.has(p.id));
    if (target) {
      bird.trip = startFarmTrip(target.id, at, FARM_BIRD_OUTBOUND_SECONDS, FARM_BIRD_RETURN_SECONDS);
      bird.nextActAt = bird.trip.workAt;
    } else {
      bird.nextActAt = at + interval;
    }
    return;
  }
  if (at === trip.workAt) {
    const plot = farmPlotAt(save, trip.plotId);
    if (plot) catchPlotPest(save, plot, at);
    bird.nextActAt = trip.returnAt;
    return;
  }
  delete bird.trip;
  bird.nextActAt = Math.max(trip.returnAt, trip.departAt + interval);
}

// ---------------------------------------------------------------- Shared rules

/** Water a sown plot: growth starts at `at`, each phase ending is scheduled from the previous one. */
function waterPlot(plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop || crop.phase !== "sown" || !plot.pot) return;
  crop.phase = "seed";
  crop.phaseEndsAt = at + farmGrowthSeconds(crop.species, "seed") * 1000 * farmPotFactor(plot.pot.level);
}

/** Move a growing crop to its next phase at the phase boundary `at` (deadlines chain absolutely). */
function advancePlotPhase(plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop) return;
  const factor = farmPotFactor(plot.pot?.level ?? 1);
  if (crop.phase === "seed") {
    crop.phase = "sprout";
    crop.phaseEndsAt += farmGrowthSeconds(crop.species, "sprout") * 1000 * factor;
  } else if (crop.phase === "sprout") {
    crop.phase = "mature";
    crop.phaseEndsAt += farmGrowthSeconds(crop.species, "mature") * 1000 * factor;
    // A pest may move in as soon as the plant is mature (one per plot at a time, cooldown respected).
    if (!plot.pest && plot.pestCooldownUntil <= at) plot.pest = true;
  } else if (crop.phase === "mature") {
    crop.phase = "ripe";
    // The phase is over: any pest still on the plant goes away uncaught.
    plot.pest = false;
  }
}

/** Harvest a ripe plot: one vegetable into the shared storage; the plot keeps its pot, loses its tilth. */
function harvestPlot(save: FarmSave, plot: FarmPlotSave): string | undefined {
  const crop = plot.crop;
  if (!crop || crop.phase !== "ripe") return undefined;
  save.storage.vegetables[crop.species] = (save.storage.vegetables[crop.species] ?? 0) + 1;
  plot.crop = null;
  plot.tilled = false;
  plot.pest = false;
  return crop.species;
}

/** Catch the pest on a plot into the shared storage (players and the bird use the same maths). */
function catchPlotPest(save: FarmSave, plot: FarmPlotSave, at: number): void {
  const crop = plot.crop;
  if (!crop || !plot.pest) return;
  save.storage.pests[crop.species] = (save.storage.pests[crop.species] ?? 0) + 1;
  plot.pest = false;
  plot.pestCooldownUntil = at + FARM_PEST_RESPAWN_SECONDS * 1000;
}
