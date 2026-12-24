// What client and server send each other about the livestock farm. The synced state is LivestockState (schema.ts).
//
// Both sides may be older than the other: the server only uses these messages with clients that joined with
// `JoinOptions.livestock`, and a client only sends LIVESTOCK_ACTION once it sees `state.livestock.enabled`.

import {
  LIVESTOCK_WORKER_LOOKS,
  emptyLivestockSave,
  getLivestockAnimal,
  getLivestockBarn,
  makeLivestockTrip,
  LIVESTOCK_PRODUCTS,
  LIVESTOCK_TASK_LABELS,
  LIVESTOCK_WORK_SECONDS,
  type LivestockAction,
  type LivestockSave,
  type LivestockSpecies,
  type LivestockTask,
  type LivestockTool,
  type LivestockWork,
  type LivestockWorkerLook,
} from "./livestock.js";

/** Client -> server: a LivestockAction, with an optional `requestId` that comes back in the answer. */
export const LIVESTOCK_ACTION = "livestock_action";
export type LivestockMessage = LivestockAction & { requestId?: number };

/** Server -> the sender: always one answer per LIVESTOCK_ACTION message. */
export const LIVESTOCK_RESULT = "livestock_result";
export interface LivestockResultEvent {
  requestId?: number;
  /** Missing when the message could not be read. */
  action?: LivestockAction["action"];
  ok: boolean;
  /** Why not (Vietnamese, ready to show). */
  reason?: string;
  /** Something to tell the player although it worked (sale totals, "hire more workers"). */
  message?: string;
  /** EXP the owner got on the way (a sold animal still had products). */
  exp?: number;
}

/** Server -> everyone in the room, the doer included: something to show in the farm. */
export const LIVESTOCK_SCENE = "livestock_scene";
export type LivestockSceneEvent =
  | { type: "petted"; /** sessionId of who did it. */ by: string; id: number }
  /** The animal is gone from the state already: a worker leads it to the truck. */
  | { type: "sold"; by: string; id: number; species: LivestockSpecies; level: number; kg: number; price: number };

/** Server -> everyone in the room: what the workers did since the last one, in batches (like FarmStaffWork). */
export const LIVESTOCK_WORK = "livestock_work";
export interface LivestockWorkEvent extends LivestockWork {
  /** Some of it was done while the owner was away: show it as the "while you were away" summary. */
  away: boolean;
}

/** The requestId of an untrusted message, if it has a usable one. */
export function livestockRequestId(payload: unknown): number | undefined {
  const id = (payload as { requestId?: unknown } | null | undefined)?.requestId;
  return Number.isSafeInteger(id) ? (id as number) : undefined;
}

/** A synced map, read-only (MapSchema on both sides, or a Map). */
interface Counts {
  forEach(each: (value: number, key: string) => void): void;
}
interface Rows<T> {
  forEach(each: (row: T) => void): void;
}

/** LivestockState as synced, seen without the schema library. */
export interface LivestockStateLike {
  barns: string;
  animals: Rows<{ id: number; species: string; level: number; meals: number; kg: number; eatUntil: number; trough: number; ready: number; readyValue: number; petUntil: number; paid: number }>;
  workers: Rows<{ look: string; task: string; tool: string; animal: number; barn: string; crop: string; departAt: number; done: boolean }>;
  hasMill: boolean;
  millCrop: string;
  millCount: number;
  millEndsAt: number;
  feed: Counts;
  keep: Counts;
  productCounts: Counts;
  productValues: Counts;
}

const toRecord = (counts: Counts): Record<string, number> => {
  const record: Record<string, number> = {};
  counts.forEach((n, id) => (record[id] = n));
  return record;
};

/**
 * The synced farm in the shape the rules read (livestockSteps, livestockWorkerViews, livestockSalePrice...). For showing
 * only: what no screen needs is not synced and stays 0 here (dirt, progress, unweighed, carry, freeAt, processedAt).
 */
export function livestockFromState(state: LivestockStateLike): LivestockSave {
  const save = emptyLivestockSave();
  for (const id of state.barns.split(",")) {
    const barn = getLivestockBarn(id);
    if (barn) save.barns.push(barn.id);
  }
  // Unknown species and jobs come from a newer server: this client has no picture for them.
  state.animals.forEach((a) => {
    const def = getLivestockAnimal(a.species);
    if (!def) return;
    const { id, level, meals, kg, eatUntil, trough, ready, readyValue, petUntil, paid } = a;
    save.animals.push({ id, species: def.id, level, meals, kg, eatUntil, trough, ready, readyValue, petUntil, paid, progress: 0, unweighed: 0 });
  });
  // Buying order, which is what decides who is looked after: ids only go up.
  save.animals.sort((a, b) => a.id - b.id);
  state.workers.forEach((w) => {
    const look: LivestockWorkerLook = LIVESTOCK_WORKER_LOOKS.find((l) => l === w.look) ?? LIVESTOCK_WORKER_LOOKS[0];
    const known = Object.hasOwn(LIVESTOCK_TASK_LABELS, w.task) && Object.hasOwn(LIVESTOCK_WORK_SECONDS, w.tool);
    if (!known || !w.departAt) {
      save.workers.push({ look, freeAt: 0 });
      return;
    }
    const barn = getLivestockBarn(w.barn)?.id;
    const trip = makeLivestockTrip(w.task as LivestockTask, w.tool as LivestockTool, w.departAt, {
      ...(w.animal ? { animal: w.animal } : {}),
      ...(barn ? { barn } : {}),
      ...(w.crop ? { crop: w.crop } : {}),
      done: w.done,
    });
    save.workers.push({ look, freeAt: 0, trip });
  });
  if (state.hasMill) save.mill = { crop: state.millCrop, count: state.millCount, endsAt: state.millEndsAt };
  save.feed = toRecord(state.feed);
  save.keep = toRecord(state.keep);
  const [counts, values] = [toRecord(state.productCounts), toRecord(state.productValues)];
  for (const { id } of LIVESTOCK_PRODUCTS) if (counts[id]) save.products[id] = { count: counts[id], value: values[id] ?? 0 };
  return save;
}
