// The livestock farm in the synced state (server/src/livestock/mirror.ts, shared/src/livestockNet.ts).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  applyLivestockAction,
  emptyFarmSave,
  emptyLivestockSave,
  livestockFromState,
  livestockProductsValue,
  livestockSteps,
  livestockWorkerViews,
  type LivestockAction,
  type LivestockSave,
} from "../shared/src/index.ts";
import { advanceFarmAndLivestock } from "../server/src/shop/Farm.ts";

// The schema classes need the server's tsconfig (experimental decorators), which only a new process can switch to.
const SERVER_TSCONFIG = path.join(import.meta.dirname, "../server/tsconfig.json");
const inChild = process.env.TSX_TSCONFIG_PATH === SERVER_TSCONFIG;
test("the synced state (in its own process)", { skip: inChild }, async () => {
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  const args = ["--import", "tsx", "--test", "--test-reporter=tap", fileURLToPath(import.meta.url)];
  const { stdout } = await promisify(execFile)(process.execPath, args, { env: { ...env, TSX_TSCONFIG_PATH: SERVER_TSCONFIG } });
  assert.match(stdout, /# pass 3/);
});
const load = async () => ({
  ...(await import("@boba/shared/schema")),
  ...(await import("../server/src/livestock/mirror.ts")),
  ...(await import("@colyseus/schema")),
});

const NOW = 1_800_000_000_000;
/** A small working farm: coop, one worker, mill, `hens` hens. */
function settle(hens: number): LivestockSave {
  const live = emptyLivestockSave(NOW);
  const actions: LivestockAction[] = [
    { action: "buy_barn", barn: "coop" },
    { action: "hire_worker", look: "braids" },
    { action: "buy_mill" },
    { action: "buy_animal", species: "chicken", count: hens },
  ];
  for (const action of actions) assert.ok(applyLivestockAction(live, action, NOW, { money: 1e6, isHost: true }).ok);
  return live;
}

test("the synced farm reads like the real one", { skip: !inChild }, async () => {
  const { LivestockState, mirrorLivestock } = await load();
  const farm = emptyFarmSave(NOW);
  farm.storage.vegetables = { corn: 50 };
  const live = settle(3);
  live.keep = { corn: 2 };
  live.products = { egg: { count: 3, value: 90 } };
  const state = new LivestockState();
  const check = (live: LivestockSave, now = NOW) => {
    const seen = livestockFromState(state);
    assert.deepEqual(livestockSteps(seen, { corn: 50 }), livestockSteps(live, { corn: 50 }));
    assert.deepEqual(livestockWorkerViews(seen.workers, now), livestockWorkerViews(live.workers, now));
    assert.equal(livestockProductsValue(seen), livestockProductsValue(live));
    assert.deepEqual(seen.animals.map((a) => ({ ...a, progress: 0, unweighed: 0 })), live.animals.map((a) => ({ ...a, progress: 0, unweighed: 0 })));
    assert.deepEqual([seen.barns, seen.mill, seen.feed, seen.keep, seen.products], [live.barns, live.mill, live.feed, live.keep, live.products]);
  };
  mirrorLivestock(state, live);
  assert.equal(state.enabled, true);
  check(live);
  for (let s = 4; s < 60; s += 7) {
    advanceFarmAndLivestock(farm, live, NOW + s * 1000);
    mirrorLivestock(state, live);
    check(live, NOW + s * 1000);
  }
  live.animals.splice(1, 1);
  mirrorLivestock(state, live);
  check(live);
  mirrorLivestock(state, emptyLivestockSave());
  check(emptyLivestockSave());
});

test("only changes are sent: nothing while idle, a few bytes for one meal", { skip: !inChild }, async () => {
  const { BobaShopState, Encoder, mirrorLivestock } = await load();
  const live = settle(6);
  const state = new BobaShopState();
  const encoder = new Encoder(state);
  mirrorLivestock(state.livestock, live);
  const full = encoder.encodeAll().length;
  encoder.encode();
  encoder.discardChanges();
  mirrorLivestock(state.livestock, live);
  assert.equal(encoder.hasChanges, false);
  live.animals[2].eatUntil = NOW + 1000;
  mirrorLivestock(state.livestock, live);
  const patch = encoder.encode().length;
  assert.ok(patch > 0 && patch < 20 && patch < full / 5, `${patch} of ${full}`);
});

test("newer fields of the state come last, in the order they were added, so older clients keep reading the rest", { skip: !inChild }, async () => {
  const { BobaShopState, Metadata } = await load();
  assert.deepEqual(Object.keys(Metadata.getFields(BobaShopState)).slice(-7), ["house", "livestock", "minigame", "houses", "tetParts", "mapTravel", "maxPlayers"]);
  assert.equal(new BobaShopState().livestock.enabled, false);
  assert.equal(new BobaShopState().mapTravel, false); // only a server that takes the message says so
  const { minigame } = new BobaShopState();
  assert.deepEqual([minigame.enabled, minigame.protocol], [false, 0]);
  assert.deepEqual(Object.keys(Metadata.getFields(minigame.constructor)).slice(-8), ["protocol", "inviteLevel", "level", "clock", "gates", "best", "newBest", "invitee"]);
});
