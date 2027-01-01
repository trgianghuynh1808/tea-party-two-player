// What stands in the levels of the rope climb: springs, platforms, saws, buttons with their gates, alone (pure rules) and
// with two clients and the referee over a slow network; choosing levels and the best times.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import {
  CLIMB_BODY_HEIGHT,
  CLIMB_GATE_LINGER_MS,
  CLIMB_LEVEL,
  CLIMB_LEVELS,
  CLIMB_SPRING_POWER,
  CLIMB_STEP,
  climbCourse,
  climberAt,
  climbMoverAt,
  climbRespawnPoint,
  getClimbLevel,
  isClimberLost,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  MINIGAME_GATE_DOOR_X,
  newClimb,
  nextClimbLevel,
  sanitizeClimbBest,
  stepClimber,
  updateClimbGates,
  type ClimbFriend,
  type ClimbLevel,
  type ClimbPlayer,
} from "@boba/shared";
import { keys, World } from "./climbWorld.ts";

const DATA = mkdtempSync(path.join(tmpdir(), "boba-climb-"));
process.env.DATA_DIR = DATA;
after(() => rmSync(DATA, { recursive: true, force: true }));

const STEP_MS = CLIMB_STEP * 1000;
const NOBODY: ClimbFriend = { x: -9999, y: 0, grounded: true, onHead: false, ride: -1, ledge: false, dir: 0 };
const [SPRINGS, GATES, RAFTS, SAWS, SUMMIT] = CLIMB_LEVELS.slice(1);

/** One player alone, `held` for `ticks` from `clock` on; returns the clock afterwards. */
function play(level: ClimbLevel, p: ClimbPlayer, held: string, ticks: number, clock = 0, each?: (clock: number) => void): number {
  for (let t = 0; t < ticks; t++) {
    const before = clock;
    clock += STEP_MS;
    stepClimber(p, keys(held), NOBODY, NOBODY, 0, false, level, { clock, before, gates: 0 });
    each?.(clock);
  }
  return clock;
}

test("a spring throws whoever steps on it, as high without the jump key as with it", () => {
  const [s] = SPRINGS.springs;
  for (const held of ["", "J"]) {
    const p = Object.assign(climberAt({ x: s.x + 20, y: s.y - 5 }), { grounded: false, jumpHeld: true });
    let top = s.y;
    play(SPRINGS, p, held, 55, 0, () => (top = Math.min(top, p.y)));
    assert.ok(Math.abs(s.y - top - CLIMB_SPRING_POWER) < 0.5, `${s.y - top}`);
  }
  // Running into it with the key held gets one up the first cliff.
  const p = climberAt({ x: 300, y: 520 });
  play(SPRINGS, p, "R", 130);
  assert.ok(p.grounded && p.y === 380 && p.x > 460);
  // Beside it nothing happens.
  const beside = climberAt({ x: s.x - 20, y: s.y });
  play(SPRINGS, beside, "", 20);
  assert.equal(beside.y, s.y);
});

test("a spring also takes the friend on the head along, on both screens", () => {
  for (const delay of [0, 300]) {
    const w = new World({ delay, jitter: delay / 3, level: "springs" });
    const wall = 1300;
    w.put(0, { x: wall - 80, y: 520 });
    w.put(1, { x: wall - 80, y: 520 });
    w.run(1, "", "");
    w.run(0.4, "", "J");
    w.run(1.2, "", "");
    assert.ok(w.at(1).onHead);
    let top = 520;
    w.run(2.5, "R", "", () => {
      top = Math.min(top, w.at(1).y);
      return false;
    });
    assert.ok(top < 520 - CLIMB_BODY_HEIGHT - CLIMB_SPRING_POWER + 15, `${delay} ms: ${top}`);
  }
});

test("a platform takes along whoever stands on it and holds from above only", () => {
  const raft = RAFTS.platforms[0];
  const p = climberAt({ x: raft.from.x + 30, y: raft.from.y });
  let clock = play(RAFTS, p, "", 1);
  assert.equal(p.ride, 0);
  clock = play(RAFTS, p, "", 400, clock, (now) => assert.ok(Math.abs(p.x - climbMoverAt(raft, now).x - 30) < 1e-6 && p.y === raft.from.y && p.grounded));
  // A jump straight up lands on it again, even at full speed.
  const mid = (raft.wait + raft.travel / 2) | 0;
  const at = climbMoverAt(raft, mid);
  const q = climberAt({ x: at.x + 55, y: at.y });
  clock = play(RAFTS, q, "", 1, mid);
  clock = play(RAFTS, q, "J", 50, clock);
  play(RAFTS, q, "", 5, clock);
  assert.ok(q.ride === 0 && q.grounded, `${q.x}, platform ${climbMoverAt(raft, clock).x}`);
  // From below one jumps through it.
  const low = climberAt({ x: raft.from.x + 50, y: raft.from.y + 60 });
  low.grounded = false;
  low.vy = -450;
  let highest = 999;
  play({ ...RAFTS, spikes: [] }, low, "J", 60, 0, () => (highest = Math.min(highest, low.y)));
  assert.ok(highest < raft.from.y && low.y === raft.from.y && low.ride === 0);
});

test("a lift picks up whoever stands under it, and nothing moving ever squeezes anybody", () => {
  const lift = SUMMIT.platforms[0];
  for (const x of [493, 520, 550, 580, 607]) {
    const p = climberAt({ x, y: 548 }); // on the floor of the hollow
    let rode = false;
    play(SUMMIT, p, "", 1000, lift.wait + lift.travel, () => {
      rode ||= p.ride === 0;
      assert.ok(!SUMMIT.solids.some((s) => p.x + 11.9 > s.x && p.x - 11.9 < s.x + s.width && p.y > s.y + 0.01 && p.y - CLIMB_BODY_HEIGHT < s.y + s.height));
    });
    assert.ok(rode, `at ${x}`);
  }
});

test("both screens show the friend standing on the platform, wherever it is there", () => {
  for (const [delay, jitter] of [[0, 0], [200, 60], [300, 200]]) {
    const w = new World({ delay, jitter, level: "rafts" });
    const raft = RAFTS.platforms[1];
    const sims = w.sims as unknown as { clock: number }[];
    for (const i of [0, 1] as const) w.put(i, { x: raft.from.x + 30 + 50 * i, y: raft.from.y });
    w.run(1.5, "", "");
    let moved = 0;
    w.run(20, "", "", () => {
      for (const on of [0, 1] as const) {
        const { x } = climbMoverAt(raft, sims[on].clock);
        moved = Math.max(moved, x - raft.from.x);
        for (const who of [0, 1] as const) assert.ok(Math.abs(w.at(who, on).x - x - 30 - 50 * who) < 2, `${delay} ms: player ${who + 1} on screen ${on + 1}: ${w.at(who, on).x - x}`);
      }
      return false;
    });
    assert.ok(moved > 250);
    assert.ok(Math.abs(sims[0].clock - sims[1].clock) < 250);
    assert.equal(w.server.minigame.respawns, 0);
  }
});

test("a hidden tab and a pause don't throw anybody off a platform", () => {
  const w = new World({ level: "rafts" });
  const raft = RAFTS.platforms[1];
  for (const i of [0, 1] as const) w.put(i, { x: raft.from.x + 30 + 50 * i, y: raft.from.y });
  w.run(1.5, "", "");
  const seq = () => [...w.server.players.values()].map((p) => p.teleportSeq);
  const before = seq();
  w.hidden[1] = true;
  w.run(4.3, "", "");
  w.hidden[1] = false;
  w.run(2, "", "");
  w.server.players.get("a").online = false;
  w.run(3, "", "");
  const { clock } = w.server.minigame;
  w.run(2, "", "");
  assert.equal(w.server.minigame.clock, clock);
  w.server.players.get("a").online = true;
  w.run(8, "", "");
  assert.deepEqual(seq(), before);
  assert.equal(w.server.minigame.respawns, 0);
  const sims = w.sims as unknown as { clock: number; self: ClimbPlayer }[];
  for (const i of [0, 1] as const) {
    assert.equal(sims[i].self.ride, 1);
    assert.ok(Math.abs(w.at(i).x - climbMoverAt(raft, sims[i].clock).x - 30 - 50 * i) < 2);
  }
});

test("a saw hurts where it is at that moment, and can be jumped over", () => {
  const saw = SAWS.saws[0];
  for (const clock of [0, 1000, 2500, 4000]) {
    const at = climbMoverAt(saw, clock);
    assert.ok(isClimberLost({ x: at.x, y: 520 }, SAWS, clock));
    assert.ok(!isClimberLost({ x: at.x, y: 520 - 30 }, SAWS, clock));
    assert.ok(!isClimberLost({ x: at.x + 40, y: 520 }, SAWS, clock) && !isClimberLost({ x: at.x - 40, y: 520 }, SAWS, clock));
  }
  // Over the network: whoever stands in its way sends both back.
  const w = new World({ delay: 300, jitter: 100, level: "saws" });
  w.put(0, { x: 560, y: 520 });
  assert.ok(w.run(6, "", "", () => w.server.minigame.respawns === 1));
  w.run(2, "", "");
  assert.equal(w.server.minigame.respawns, 1);
  for (const i of [0, 1] as const) assert.equal(Math.round(w.at(i).x), climbRespawnPoint(0, i, SAWS).x);
});

test("a door opens while its button is held and a moment longer, and never closes on somebody", () => {
  const state = newClimb(GATES);
  const [b] = GATES.buttons;
  const [door] = GATES.gates;
  const far = { x: 100, y: 520 };
  const tick = (ms: number) => updateClimbGates(state, ms, GATES);
  state.players = [{ x: b.x - 60, y: b.y }, far];
  assert.ok(!tick(50) && state.gates === 0);
  state.players = [{ x: b.x + 15, y: b.y - 50 }, far]; // jumping over it
  assert.ok(!tick(50));
  state.players = [{ x: b.x + 15, y: b.y }, far];
  assert.ok(tick(50) && state.gates === 1);
  state.players = [far, far];
  tick(CLIMB_GATE_LINGER_MS - 10);
  assert.equal(state.gates, 1);
  tick(20);
  assert.equal(state.gates, 0);
  // Held open by whoever is in the doorway.
  state.players = [b, { x: door.x, y: 520 }];
  tick(50);
  state.players = [far, { x: door.x + 10, y: 520 }];
  for (let i = 0; i < 100; i++) tick(50);
  assert.equal(state.gates, 1);
  state.players = [far, { x: door.x - 12, y: 520 }]; // right in front of it
  tick(50);
  assert.equal(state.gates, 0);
  // Should somebody be in it all the same, they get out on either side.
  for (const held of ["L", "R"]) {
    const p = climberAt({ x: door.x + 16, y: 520 });
    play(GATES, p, held, 30);
    assert.ok(Math.abs(p.x - door.x - 16) > 40);
  }
  const p = climberAt({ x: door.x - 100, y: 520 });
  play(GATES, p, "RJ", 200);
  assert.equal(p.x, door.x - 12);
});

test("a bridge is there while the button is held or somebody is on it", () => {
  const bridge = GATES.gates[1];
  assert.equal(climbCourse(GATES, 0).solids.includes(bridge), false);
  assert.equal(climbCourse(GATES, 2).solids.includes(bridge), true);
  const state = newClimb(GATES);
  const far = { x: 900, y: 520 };
  state.players = [GATES.buttons[2], far];
  updateClimbGates(state, 50, GATES);
  assert.equal(state.gates, 2);
  for (const y of [520, 430]) {
    state.players = [far, { x: bridge.x + 100, y }]; // on it, or jumping
    for (let i = 0; i < 100; i++) updateClimbGates(state, 50, GATES);
    assert.equal(state.gates, 2);
  }
  state.players = [far, { x: 1600, y: 520 }];
  updateClimbGates(state, 1000, GATES);
  assert.equal(state.gates, 0);
});

test("over a slow network the button lets the friend through; a door closed for long lets nobody pass", () => {
  const w = new World({ delay: 300, jitter: 150, level: "gates" });
  const [b] = GATES.buttons;
  const [door] = GATES.gates;
  w.put(0, { x: b.x, y: 520 });
  w.put(1, { x: door.x - 60, y: 520 });
  assert.ok(w.run(2, "", "", () => w.states.every((s) => s.minigame.gates === 1)));
  assert.ok(w.run(2, "", "R", () => w.at(1).x > door.x + 80));
  // Let go just as somebody walks in: they are let out on the other side, and not put back.
  w.put(1, { x: door.x - 40, y: 520 });
  w.run(1.5, "", "");
  const { teleportSeq } = w.server.players.get("b");
  w.run(0.9, "L", "");
  w.run(0.7, "L", "R");
  w.run(2, "", "");
  assert.equal(w.server.players.get("b").teleportSeq, teleportSeq);
  assert.ok(w.at(1).x < door.x || w.at(1).x > door.x + door.width);
  assert.equal(w.server.minigame.gates, 0);
  // A client that says it stands in the closed door is put back.
  const fast = new World({ delay: 0, jitter: 0, level: "gates" });
  fast.put(1, { x: door.x - 20, y: 520 });
  fast.run(1, "", "");
  const player = fast.server.players.get("b");
  const sim = fast.sims[1] as unknown as { tick: number };
  const seq = player.teleportSeq;
  fast.games.report("b", { tick: sim.tick + 2, epoch: seq, clock: 1000, x: door.x + 10, y: 520, vx: 0, vy: 0, facing: "right", grounded: true, onHead: false, ride: -1, ledge: false, dir: 1, headX: 0 });
  assert.deepEqual([player.teleportSeq, player.x], [seq + 1, MINIGAME.x + door.x - 20]);
});

test("levels: the one asked for, another or the next one after the finish, the best time told once it is beaten", () => {
  assert.equal(CLIMB_LEVELS[0], CLIMB_LEVEL);
  assert.equal(nextClimbLevel("meadow"), SPRINGS);
  for (const last of ["summit", "nowhere", undefined]) assert.equal(nextClimbLevel(last), undefined);
  for (const bad of ["", "toString", null, 3, {}]) assert.equal(getClimbLevel(bad), undefined);

  const w = new World({ delay: 0, jitter: 0, level: "saws" });
  const game = w.server.minigame;
  assert.equal(game.level, "saws");
  w.games.handle("a", { action: "play", level: "gates" }); // not before the finish
  assert.equal(game.level, "saws");
  for (const i of [0, 1] as const) w.put(i, SAWS.flag);
  w.run(0.5, "", "");
  assert.ok(game.finished && game.newBest);
  assert.deepEqual(w.records, [["saws", game.timeMs]]);
  w.now += 2000;
  w.games.handle("b", { action: "play", level: "nowhere" });
  assert.equal(game.level, "saws");
  w.games.handle("b", { action: "play", level: nextClimbLevel("saws")!.id });
  assert.deepEqual([game.level, game.finished, game.newBest, game.clock, game.timeMs], ["summit", false, false, 0, 0]);
  for (let i = 0; i < 5; i++) w.frame("", ""); // until the clients know
  w.run(2, "R", "R");
  assert.ok(w.at(0).x > 150);
  // Nobody has to wait for a fall to start over from the checkpoint.
  w.games.handle("a", { action: "checkpoint" });
  w.run(0.5, "", "");
  assert.equal(game.respawns, 1);
  for (const i of [0, 1] as const) assert.equal(w.at(i).x, climbRespawnPoint(0, i, SUMMIT).x);
  w.games.handle("a", { action: "leave" });
  assert.deepEqual([game.game, game.level, game.gates, game.clock, game.inviteLevel], ["", "", 0, 0, ""]);

  // Asking back for another level is no yes, for the same one it is. No level: the first one.
  const ask = (id: string, level?: string) => {
    Object.assign(w.server.players.get(id), { x: MINIGAME_GATE_DOOR_X, y: MINIGAME_ENTER_ZONE.top + 10 });
    w.games.handle(id, { action: "invite", game: "rope_climb", level });
  };
  ask("a", "nowhere");
  assert.equal(game.inviter, "");
  ask("a", "rafts");
  assert.deepEqual([game.inviter, game.inviteLevel], ["a", "rafts"]);
  ask("b", "gates");
  assert.equal(game.game, "");
  ask("b", "rafts");
  assert.deepEqual([game.game, game.level, game.inviteLevel], ["rope_climb", "rafts", ""]);
  w.games.handle("b", { action: "leave" });
  ask("b");
  assert.equal(game.inviteLevel, "meadow");
});

test("best times are saved with the shop; old saves have none and a restored backup never makes them worse", async () => {
  const { SharedShop } = await import("../server/src/shop/SharedShop.ts");
  const { mergeShopSave, parseShopSave } = await import("../server/src/persistence/ShopStore.ts");
  const shop = new SharedShop("unit-climb-best");
  await shop.load();
  const told: unknown[] = [];
  shop.subscribe((event) => event.type === "climbBest" && told.push(event.best));
  assert.deepEqual(shop.climbBest, {});
  assert.equal(shop.recordClimb("gates", 90_000.4), true);
  assert.equal(shop.recordClimb("gates", 90_000), false);
  assert.equal(shop.recordClimb("gates", 80_000), true);
  assert.equal(shop.recordClimb("rafts", 120_000), true);
  assert.deepEqual(told.at(-1), { gates: 80_000, rafts: 120_000 });
  await shop.flush();
  const again = new SharedShop("unit-climb-best");
  await again.load();
  assert.deepEqual(again.climbBest, { gates: 80_000, rafts: 120_000 });

  const { climbBest: _none, ...old } = shop.snapshot();
  assert.deepEqual(parseShopSave(old).climbBest, {});
  assert.deepEqual(mergeShopSave(old, shop.snapshot()).climbBest, shop.climbBest);
  assert.deepEqual(mergeShopSave({ climbBest: { gates: 99_000, rafts: 5000, saws: 7000 } }, shop.snapshot()).climbBest, { gates: 80_000, rafts: 5000, saws: 7000 });
  assert.deepEqual(sanitizeClimbBest({ gates: 5, later_level: 9, "Bad Id": 1, saws: -1, rafts: "7", summit: NaN }), { gates: 5, later_level: 9 });
  for (const bad of [null, 3, [], "x"]) assert.deepEqual(sanitizeClimbBest(bad), {});
  await Promise.all([shop.discard(), again.discard()]);
});

test("restoring a backup tells the open room its best times; work on the farm does not", async () => {
  const { SharedShop } = await import("../server/src/shop/SharedShop.ts");
  const shop = new SharedShop("unit-climb-restore");
  await shop.load();
  shop.recordClimb("gates", 80_000);
  const told: unknown[] = [];
  shop.subscribe((event) => event.type === "climbBest" && told.push(event.best));
  await shop.replace({ ...shop.snapshot(), climbBest: { gates: 60_000, rafts: 70_000 } });
  assert.deepEqual(told, [{ gates: 60_000, rafts: 70_000 }]);
  shop.money = 1_000_000;
  assert.equal(shop.runLivestockAction({ action: "buy_mill" }, true).ok, true);
  assert.equal(told.length, 1);
  await shop.discard();
});
