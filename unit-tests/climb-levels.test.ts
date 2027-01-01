// Every level of the rope climb: played to the end by two pilots (climbBots.ts) through the real clients and the referee,
// from the start and from each checkpoint; not to be done by one player; nothing in it to get stuck at.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIMB_BODY_HEIGHT,
  CLIMB_HEIGHT,
  CLIMB_LEVELS,
  CLIMB_STEP,
  CLIMB_WIDTH,
  climberAt,
  climbMoverAt,
  climbRespawnPoint,
  isClimberLost,
  isClimberPlace,
  newClimb,
  stepClimber,
  updateClimbGates,
  type ClimbFriend,
  type ClimbLevel,
  type ClimbLevelId,
  type ClimbPlayer,
} from "@boba/shared";
import { PLANS, Pilots } from "./climbBots.ts";
import { keys, World, type Net } from "./climbWorld.ts";

const NETS: [string, Net][] = [
  ["no delay", { delay: 0, jitter: 0 }],
  ["300 ms, uneven", { delay: 300, jitter: 120 }],
];

for (const level of CLIMB_LEVELS) {
  for (const [name, net] of NETS) {
    test(`${level.id}, ${name}: two players get to the end without falling`, () => {
      const w = new World({ ...net, level: level.id });
      const p = new Pilots(w);
      PLANS[level.id].forEach((part, n) => {
        part(p);
        if (n < level.checkpoints.length) {
          p.wait(0.8);
          assert.equal(w.server.minigame.checkpoint, n + 1);
        }
      });
      w.run(1, "", "");
      assert.ok(w.server.minigame.finished, p.where());
      assert.equal(w.server.minigame.respawns, 0);
      assert.deepEqual(w.records.map(([id]) => id), [level.id]);
      // People need a few times as long as this.
      assert.ok(w.server.minigame.timeMs > 25_000 && w.server.minigame.timeMs < 120_000, `${w.server.minigame.timeMs} ms`);
    });
  }

  test(`${level.id}: from every checkpoint on, whatever the platforms and saws are doing, after a fall at any moment`, () => {
    PLANS[level.id].forEach((part, n) => {
      for (let run = 0; run < 6; run++) {
        const w = new World({ delay: [0, 150, 300][run % 3], jitter: [0, 60, 200][run % 3], level: level.id, clock: 1 + run * 1730, seed: 5 + run });
        const at = level.checkpoints[n - 1] ?? level.spawn;
        for (const i of [0, 1] as const) w.put(i, at);
        w.run(1, "", "");
        // They get somewhere, or fall; then back with the button.
        let seed = 11 + run * 7 + n;
        const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        const pick = () => ["", "R", "RJ", "RJ", "L", "J"][Math.floor(random() * 6)];
        for (let k = 0; k < 12; k++) {
          if (random() < 0.2) w.rope();
          w.run(0.4, pick(), pick());
        }
        if (w.server.minigame.finished || w.server.minigame.checkpoint !== n) continue;
        w.games.handle("b", { action: "checkpoint" });
        w.run(1.2, "", "");
        assert.deepEqual([0, 1].map((i) => Math.round(w.at(i as 0 | 1).y)), [at.y, at.y]);
        const p = new Pilots(w);
        p.rope(false);
        part(p);
        w.run(1, "", "");
        assert.ok(w.server.minigame.finished || w.server.minigame.checkpoint === n + 1, `${level.id}, part ${n + 1}, run ${run}: ${p.where()}`);
      }
    });
  });
}

/** Parts (from one checkpoint to the next) that one player can do: they only show what is new, or lead to the next part. */
const FOR_ONE: Partial<Record<ClimbLevelId, number[]>> = { springs: [0], rafts: [0], saws: [0, 3], summit: [0] };

/** Everywhere one player alone gets from checkpoint `n`, trying all keys; true = also to the next one. */
function aloneFrom(level: ClimbLevel, n: number): boolean {
  const TICKS = 10;
  // Nobody there.
  const nobody: ClimbFriend = { x: -9999, y: 0, grounded: true, onHead: false, ride: -1, ledge: false, dir: 0 };
  const course = { ...level, saws: [] }; // they only make it harder
  const goal = level.checkpoints[n] ?? level.flag;
  const first = (level.checkpoints[n - 1] ?? level.spawn).x - 300;
  // By the clock only where a platform leads on.
  const nearby = level.platforms.filter((m) => m.to.x > first + 300 && m.from.x < goal.x);
  const periods = nearby.map((m) => 2 * (m.travel + m.wait));
  interface Node { p: ClimbPlayer; clock: number; gates: number; left: number[] }
  const start: Node = { p: climberAt(climbRespawnPoint(n, 0, level)), clock: 0, gates: 0, left: level.gates.map(() => 0) };
  const keyOf = ({ p, clock, gates, left }: Node) =>
    [p.x / 14, p.y / 14, p.vx / 130, p.vy / 250, p.ride + 1, +p.grounded + +p.jumpHeld * 2, ...periods.map((t) => (clock % t) / 700), gates, ...left.map((ms) => ms / 450)].map(Math.round).join();
  const seen = new Set([keyOf(start)]);
  const queue = [start];
  for (let node = queue.pop(); node; node = queue.pop()) {
    for (const held of ["RJ", "R", "J", "", "L", "LJ"]) {
      const p = { ...node.p };
      const state = { ...newClimb(course), gates: node.gates, gateLeft: [...node.left] };
      let { clock } = node;
      let lost = false;
      for (let t = 0; t < TICKS && !lost; t++) {
        const before = clock;
        clock += CLIMB_STEP * 1000;
        stepClimber(p, keys(held), nobody, nobody, 0, false, course, { clock, before, gates: state.gates });
        state.players = [p, nobody];
        updateClimbGates(state, CLIMB_STEP * 1000, course);
        lost = isClimberLost(p, course, clock);
      }
      if (lost || p.x < first) continue; // nothing to find further back
      if (Math.abs(p.x - goal.x) <= 30 && Math.abs(p.y - goal.y) < 80) return true;
      const next = { p, clock, gates: state.gates, left: state.gateLeft };
      const key = keyOf(next);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(next);
      assert.ok(seen.size < 2_000_000, "too much to try");
    }
  }
  return false;
}

test("one player alone gets through no level, whatever they press: most parts need both", () => {
  for (const level of CLIMB_LEVELS) {
    const parts = PLANS[level.id].map((_, n) => n);
    const t = Date.now();
    const done = parts.filter((n) => aloneFrom(level, n));
    if (process.env.CLIMB_LOG) console.log(level.id, done, Date.now() - t, "ms");
    assert.deepEqual(done, FOR_ONE[level.id] ?? [], level.id);
    assert.ok(parts.length - done.length >= 2);
  }
});

test("the levels are well-formed: room at every checkpoint, platforms and saws clear of them, buttons on the ground", () => {
  assert.equal(new Set(CLIMB_LEVELS.map((l) => l.id)).size, 6);
  assert.equal(new Set(CLIMB_LEVELS.map((l) => l.theme)).size, 6);
  for (const level of CLIMB_LEVELS) {
    assert.ok(level.width >= CLIMB_LEVELS[0].width && level.width <= CLIMB_WIDTH);
    assert.ok(level.name && level.idea && level.signs.length);
    assert.ok(level.gates.length <= 16);
    const stands = (x: number, y: number) => level.solids.some((s) => s.y === y && x >= s.x && x <= s.x + s.width);
    const places = [0, ...level.checkpoints.map((_, n) => n + 1)].flatMap((n) => [climbRespawnPoint(n, 0, level), climbRespawnPoint(n, 1, level)]);
    for (const at of [...places, level.flag]) {
      assert.ok(isClimberPlace(at, level) && stands(at.x, at.y), `${level.id}: ${at.x},${at.y}`);
      for (let clock = 0; clock < 20_000; clock += 50) {
        for (const dx of [-20, 0, 20]) assert.ok(!isClimberLost({ x: at.x + dx, y: at.y }, level, clock), `${level.id}: ${at.x} at ${clock}`);
      }
      for (const s of level.springs) assert.ok(Math.abs(at.x - s.x) > 60 || at.y !== s.y);
    }
    level.gates.forEach((_, g) => assert.ok(level.buttons.filter((b) => b.gate === g).length === 2, `${level.id}: gate ${g}`));
    for (const b of level.buttons) assert.ok(stands(b.x - 20, b.y) && stands(b.x + 20, b.y));
    for (const s of level.springs) assert.ok(stands(s.x, s.y) && stands(s.x + s.width, s.y));
    // Nowhere does a platform go through the ground or out of sight.
    for (const m of level.platforms) {
      for (let clock = 0; clock < 2 * (m.travel + m.wait); clock += 50) {
        const at = climbMoverAt(m, clock);
        const inside = level.solids.some((s) => at.x + m.width > s.x && at.x < s.x + s.width && at.y > s.y && at.y < s.y + s.height);
        assert.ok(!inside && at.y > 2 * CLIMB_BODY_HEIGHT && at.y < CLIMB_HEIGHT, `${level.id}: platform at ${at.x},${at.y}`);
      }
    }
  }
});
