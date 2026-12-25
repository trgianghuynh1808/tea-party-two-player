import { LIVESTOCK_ANIMALS, LIVESTOCK_BARNS, LIVESTOCK_WORKER_LOOKS, emptyLivestockSave, encodeLivestockSave, getLivestockAnimal, type LivestockAnimal, type LivestockSpecies } from "@boba/shared";

/** Species of a full farm in buying order: 24 animals, as many as every barn holds. */
const FULL_HERD: LivestockSpecies[] = (
  [["chicken", 6], ["duck", 4], ["goat", 3], ["sheep", 3], ["pig", 4], ["cow", 4]] as const
).flatMap(([species, count]) => Array.from({ length: count }, () => species));

export const makeAnimal = (id: number, species: LivestockSpecies, now: number, more: Partial<LivestockAnimal> = {}): LivestockAnimal => {
  const def = getLivestockAnimal(species)!;
  // Every age, at a different point of its meal.
  const level = [2, 5, 9, 15, 10, 12][id % 6];
  return {
    id, species, level, meals: 0, kg: species === "pig" ? [40, 70, 95, 130][id % 4] : 0,
    eatUntil: now + def.mealSeconds * 1000 * (0.35 + 0.06 * (id % 10)), trough: 3, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0, paid: def.price, ...more,
  };
};

/** A farm with everything bought: 24 animals, 3 workers, a running mill. `edit` changes it before it is encoded. */
export function fullLivestock(now = Date.now(), edit?: (animals: LivestockAnimal[]) => void): Record<string, unknown> {
  const save = emptyLivestockSave(now);
  save.barns = LIVESTOCK_BARNS.map((b) => b.id);
  save.animals = FULL_HERD.map((species, i) => makeAnimal(i + 1, species, now));
  edit?.(save.animals);
  save.nextId = 100;
  save.workers = LIVESTOCK_WORKER_LOOKS.map((look) => ({ look, freeAt: now + 3000 }));
  save.mill = { crop: "corn", count: 10, endsAt: now + 20_000 };
  for (const { crop } of LIVESTOCK_ANIMALS) save.feed[crop] = 500;
  save.feed.corn = 0;
  return encodeLivestockSave(save);
}
