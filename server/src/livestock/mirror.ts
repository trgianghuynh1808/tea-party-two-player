// Copies a shop's livestock farm into a room's synced state. Only what changed is written (Colyseus sends a field
// again only when its value differs), and an idle farm sends nothing.
import type { MapSchema } from "@colyseus/schema";
import type { LivestockSave } from "@boba/shared";
import { LivestockAnimalState, LivestockWorkerState, type LivestockState } from "@boba/shared/schema";

/** Copy a {id: count} record into a synced number map (keys that vanished are removed). */
export function syncCounts(target: MapSchema<number>, counts: Record<string, number>): void {
  for (const id of [...target.keys()]) if (!(id in counts)) target.delete(id);
  for (const [id, count] of Object.entries(counts)) target.set(id, count);
}

export function mirrorLivestock(mirror: LivestockState, farm: LivestockSave): void {
  mirror.enabled = true;
  mirror.barns = farm.barns.join(",");

  const alive = new Set(farm.animals.map((a) => String(a.id)));
  for (const id of [...mirror.animals.keys()]) if (!alive.has(id)) mirror.animals.delete(id);
  for (const { id, species, level, meals, kg, eatUntil, trough, ready, readyValue, petUntil, paid } of farm.animals) {
    const fields = { id, species, level, meals, kg, eatUntil, trough, ready, readyValue, petUntil, paid };
    const row = mirror.animals.get(String(id));
    if (row) Object.assign(row, fields);
    else mirror.animals.set(String(id), Object.assign(new LivestockAnimalState(), fields));
  }

  // Workers are only ever added in play; an admin restore can bring fewer.
  while (mirror.workers.length > farm.workers.length) mirror.workers.pop();
  farm.workers.forEach(({ look, trip }, i) => {
    const fields = {
      look,
      task: trip?.task ?? "",
      tool: trip?.tool ?? "",
      animal: trip?.animal ?? 0,
      barn: trip?.barn ?? "",
      crop: trip?.crop ?? "",
      departAt: trip?.departAt ?? 0,
      done: trip?.done ?? false,
    };
    const row = mirror.workers[i];
    if (row) Object.assign(row, fields);
    else mirror.workers.push(Object.assign(new LivestockWorkerState(), fields));
  });

  mirror.hasMill = !!farm.mill;
  mirror.millCrop = farm.mill?.crop ?? "";
  mirror.millCount = farm.mill?.count ?? 0;
  mirror.millEndsAt = farm.mill?.endsAt ?? 0;
  syncCounts(mirror.feed, farm.feed);
  syncCounts(mirror.keep, farm.keep);
  const products = Object.entries(farm.products);
  syncCounts(mirror.productCounts, Object.fromEntries(products.map(([id, p]) => [id, p.count])));
  syncCounts(mirror.productValues, Object.fromEntries(products.map(([id, p]) => [id, p.value])));
}
