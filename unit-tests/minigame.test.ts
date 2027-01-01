// Rules and course of the rope climb (shared/src/minigame.ts). No browser, no server.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIMB_BODY_HEIGHT,
  CLIMB_FALL_SPEED,
  CLIMB_LEVEL,
  CLIMB_ROPE_LENGTH,
  CLIMB_ROPE_STRETCH,
  CLIMB_ROPE_TIE_RANGE,
  CLIMB_RUN_SPEED,
  CLIMB_TICK_RATE,
  MINI_GAMES,
  climbDirection,
  climberAt,
  climbRespawnPoint,
  getMiniGame,
  hasMiniGames,
  isClimberPlace,
  judgeClimb,
  MINIGAME_PROTOCOL,
  newClimb,
  parseClimbReport,
  stepClimber,
  toggleClimbRope,
  type ClimbFriend,
  type ClimbInput,
  type ClimbPlayer,
  type ClimbPoint,
  type ClimbState,
} from "@boba/shared";

/** "R" = right, "L" = left, "J" = jump, "" = nothing. */
const keys = (k: string): ClimbInput => ({ left: k.includes("L"), right: k.includes("R"), jump: k.includes("J") });

/** Both players in one place, each seeing the other as they are now. Over a network: minigame-net.test.ts. */
type Game = Omit<ClimbState, "players"> & { players: [ClimbPlayer, ClimbPlayer] };

function newGame(): Game {
  const state = newClimb();
  return { ...state, players: [climberAt(state.players[0]), climberAt(state.players[1])] };
}

function stepClimb(state: Game, inputs: [ClimbInput, ClimbInput]) {
  if (state.finished) return;
  const before = state.players.map(({ x, y }) => ({ x, y }));
  const seen = (i: number): ClimbFriend => ({ ...state.players[i], ledge: !!state.players[i].ledge, dir: climbDirection(inputs[i]) });
  // Whoever is stood on moves first and takes the other along.
  const first = state.players[0].onHead ? 1 : 0;
  for (const i of [first, 1 - first] as (0 | 1)[]) stepClimber(state.players[i], inputs[i], seen(1 - i), before[1 - i], i, state.rope);
  const { players } = state;
  if (!judgeClimb(state)) return;
  const [a, b] = state.players;
  state.players = players;
  [a, b].forEach((at, i) => Object.assign(players[i], climberAt(at, players[i].jumpHeld)));
}

/** Speed limits and the rope hold on every tick of every test. */
function step(state: Game, a: string, b: string) {
  const before = state.players.map((p) => ({ x: p.x, y: p.y }));
  const respawns = state.respawns;
  stepClimb(state, [keys(a), keys(b)]);
  if (state.respawns !== respawns) return;
  state.players.forEach((p, i) => {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
    for (const s of CLIMB_LEVEL.solids) {
      const inside = p.x + 12 > s.x + 0.01 && p.x - 12 < s.x + s.width - 0.01 && p.y > s.y + 0.01 && p.y - CLIMB_BODY_HEIGHT < s.y + s.height;
      assert.ok(!inside, `player ${i} inside the ground at ${p.x},${p.y}`);
    }
    assert.ok(Math.abs(p.y - before[i].y) * CLIMB_TICK_RATE <= 2 * CLIMB_FALL_SPEED, `player ${i} moved ${p.y - before[i].y} px down in a tick`);
    assert.ok(Math.abs(p.x - before[i].x) * CLIMB_TICK_RATE <= 2 * CLIMB_RUN_SPEED + 25, `player ${i} moved ${p.x - before[i].x} px sideways in a tick`);
  });
  if (state.rope) {
    const [a, b] = state.players;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) <= CLIMB_ROPE_LENGTH + CLIMB_ROPE_STRETCH + 1, "rope stretched");
  }
}

function hold(state: Game, ticks: number, a: string, b: string) {
  for (let i = 0; i < ticks; i++) step(state, a, b);
}

function put(state: Game, i: 0 | 1, at: ClimbPoint) {
  Object.assign(state.players[i], at, { vx: 0, vy: 0, grounded: true });
}

const CLIFF = { x: 560, top: 400, foot: 520 };

/** Both at the foot of the first cliff: A (index 0) against the wall, B behind. */
function atCliff(): Game {
  const state = newGame();
  put(state, 0, { x: 548, y: CLIFF.foot });
  put(state, 1, { x: 500, y: CLIFF.foot });
  return state;
}

/** B jumps on A's head, then from there onto the cliff. */
function boost(state: Game) {
  hold(state, 30, "", "RJ");
  hold(state, 15, "", "");
  assert.equal(state.players[1].onHead, true);
  assert.equal(state.players[1].y, CLIFF.foot - CLIMB_BODY_HEIGHT);
  hold(state, 40, "", "RJ");
}

test("the list of games", () => {
  assert.deepEqual(MINI_GAMES.map((g) => [g.id, g.name, g.players]), [["rope_climb", "Leo núi buộc dây", 2]]);
  assert.equal(getMiniGame("rope_climb"), MINI_GAMES[0]);
  for (const bad of ["", "toString", undefined, null, 0, {}]) assert.equal(getMiniGame(bad), undefined);
});

test("T1: the cliff needs both players: head, rope, pull", () => {
  // Alone: jump at the wall in every rhythm, with and without a run-up; the rope to a friend below does not help.
  for (const rope of [false, true]) {
    for (let pause = 1; pause < 30; pause += 4) {
      const state = atCliff();
      put(state, 0, { x: 430, y: CLIFF.foot });
      if (rope) assert.ok(toggleClimbRope(state));
      for (let i = 0; i < 600; i++) {
        step(state, "", i % (45 + pause) < 45 ? "RJ" : "R");
        assert.ok(state.players[1].y > CLIFF.top, "one player got up alone");
        assert.ok(state.players[1].x <= CLIFF.x - 12);
      }
    }
  }

  const state = atCliff();
  boost(state);
  const [a, b] = state.players;
  assert.ok(b.grounded && b.y === CLIFF.top && b.x > CLIFF.x - 12, "B stands on the cliff");
  assert.equal(a.y, CLIFF.foot);

  // Too far to tie: B comes back to the edge first.
  hold(state, 20, "", "R");
  if (Math.hypot(a.x - b.x, a.y - b.y) > CLIMB_ROPE_TIE_RANGE) assert.equal(toggleClimbRope(state), false);
  while (b.x > 580) step(state, "", "L");
  assert.equal(toggleClimbRope(state), true);

  let hung = false;
  let climbed = false;
  for (let i = 0; i < 120; i++) {
    step(state, "R", "R");
    hung ||= a.hanging;
    climbed ||= !!a.ledge;
  }
  assert.ok(hung, "A hung on the rope");
  assert.ok(climbed, "A climbed over the edge");
  hold(state, 20, "", "");
  for (const p of state.players) assert.ok(p.grounded && p.y === CLIFF.top && p.x > CLIFF.x, `at ${p.x},${p.y}`);
});

test("T1: whoever hangs is also pulled up without pressing anything, and only as fast as the rope pulls", () => {
  const state = atCliff();
  boost(state);
  const [a, b] = state.players;
  while (b.x > 580) step(state, "", "L");
  toggleClimbRope(state);
  for (let i = 0; i < 150; i++) {
    const y = a.y;
    step(state, "", "R");
    assert.ok(y - a.y <= 200 / CLIMB_TICK_RATE + 0.01, `lifted ${y - a.y}`);
  }
  assert.equal(a.y, CLIFF.top);
  assert.ok(a.x > CLIFF.x);
});

test("the rope ties only close by, and holds someone who falls into the pit", () => {
  const state = newGame();
  put(state, 0, { x: 860, y: 400 });
  put(state, 1, { x: 860 + CLIMB_ROPE_TIE_RANGE + 1, y: 400 });
  assert.equal(toggleClimbRope(state), false);
  put(state, 1, { x: 980, y: 400 });
  assert.equal(toggleClimbRope(state), true);
  const [a, b] = state.players;
  hold(state, 90, "", "R");
  assert.equal(state.respawns, 0);
  assert.ok(b.hanging && b.y > 440, "B hangs in the pit");
  assert.equal(a.x, 860);
  // A walks away and B climbs back out.
  hold(state, 90, "L", "L");
  assert.ok(b.grounded && b.y === 400 && b.x < 1000);
  // Untied, it is possible from any distance.
  assert.equal(toggleClimbRope(state), true);
  assert.equal(state.rope, false);
});

test("on level ground a walker drags an idle friend; pulling both ways goes nowhere", () => {
  const state = newGame();
  put(state, 0, { x: 600, y: 400 });
  put(state, 1, { x: 640, y: 400 });
  toggleClimbRope(state);
  hold(state, 90, "", "R");
  const [a, b] = state.players;
  assert.ok(a.x > 700 && a.grounded);
  // The dragged one sees the walker's last step a step later.
  assert.ok(Math.abs(b.x - a.x - CLIMB_ROPE_LENGTH) <= CLIMB_RUN_SPEED / CLIMB_TICK_RATE + 0.1);
  hold(state, 60, "L", "R");
  assert.ok(Math.abs(b.x - a.x - CLIMB_ROPE_LENGTH - CLIMB_ROPE_STRETCH) < 0.1);
  // Neither comes back by themselves; the one who is pulled then does, all the way.
  hold(state, 30, "", "");
  hold(state, 2, "", "R");
  hold(state, 60, "", "");
  assert.ok(Math.abs(b.x - a.x - CLIMB_ROPE_LENGTH) < 0.1);
});

test("a rider on the head is carried along, sideways and up", () => {
  const state = newGame();
  put(state, 0, { x: 420, y: 520 });
  put(state, 1, { x: 420, y: 520 - CLIMB_BODY_HEIGHT });
  hold(state, 2, "", "");
  hold(state, 20, "R", "");
  const [a, b] = state.players;
  assert.ok(a.x > 460);
  assert.equal(b.onHead, true);
  assert.ok(Math.abs(b.x - a.x) < 1);
  let highest = b.y;
  for (let i = 0; i < 60; i++) {
    step(state, i < 30 ? "J" : "", "");
    highest = Math.min(highest, b.y);
  }
  assert.ok(highest < 520 - CLIMB_BODY_HEIGHT - 80);
  assert.equal(b.y, 520 - CLIMB_BODY_HEIGHT);
});

test("a held key jumps once, a short tap jumps lower", () => {
  const height = (ticks: number) => {
    const state = newGame();
    let top = 520;
    let landed = 0;
    for (let i = 0; i < 120; i++) {
      const was = state.players[0].grounded;
      step(state, i < ticks ? "J" : "", "");
      top = Math.min(top, state.players[0].y);
      if (!was && state.players[0].grounded) landed++;
    }
    assert.equal(landed, 1);
    return 520 - top;
  };
  assert.ok(height(120) > 80 && height(120) <= 90.01);
  assert.ok(height(3) < 50);
});

test("T2: spikes send both to the latest checkpoint, the rope stays as it is", () => {
  for (const rope of [false, true]) {
    const state = newGame();
    // Before the checkpoint: back to the start.
    put(state, 0, { x: 900, y: 400 });
    put(state, 1, { x: 985, y: 400 });
    if (rope) toggleClimbRope(state);
    hold(state, 100, "R", "R");
    assert.equal(state.respawns, 1);
    assert.ok(state.players.every((p) => p.y === 520 && p.x < 560));
    assert.equal(state.rope, rope);

    // One player alone does not move the checkpoint.
    put(state, 0, { x: 1150, y: 400 });
    put(state, 1, { x: 1200, y: 400 });
    step(state, "", "");
    assert.equal(state.checkpoint, 0);
    hold(state, 20, "R", "");
    assert.equal(state.checkpoint, 1);

    // Only one touches the spikes, both go back.
    put(state, 0, { x: 1620, y: 480 });
    put(state, 1, { x: 1680, y: 480 });
    for (let i = 0; i < 60 && state.respawns === 1; i++) step(state, "", "R");
    assert.equal(state.respawns, 2);
    assert.equal(state.rope, rope);
    assert.deepEqual(
      state.players.map((p) => ({ x: p.x, y: p.y })),
      [climbRespawnPoint(1, 0), climbRespawnPoint(1, 1)],
    );
    assert.deepEqual(state.players.map((p) => [p.vx, p.vy]), [[0, 0], [0, 0]]);
  }
});

/** Recorded run from the start to the flag: "<ticks>:<keys of A>/<keys of B>", or "rope" to tie / untie. */
const FULL_RUN = `
  53:R/ 32:RJ/ 19:R/ 42:/R 31:/RJ 19:/R
  42:R/ 5:/ 25:/R 10:/ 30:/RJ 10:/ 40:/RJ 5:/ 20:/L rope 78:R/R 10:/ rope
  125:R/ 31:RJ/ 18:R/ 63:/R 32:/RJ 17:/R
  61:R/ 32:RJ/ 1:R/ 15:/ 7:R/ 32:RJ/ 25:R/ 28:RJ/ 16:R/
  62:/R 31:/RJ 2:/R 15:/ 7:/R 31:/RJ 25:/R 29:/RJ 15:/R
  25:R/ 5:/ 7:/R 10:/ 30:/RJ 10:/ 40:/RJ 5:/ 20:/L rope 78:R/R 10:/ rope
  70:R/R 55:R/`;

test("T3: a recorded run plays the whole course", () => {
  const state = newGame();
  let steps = 0;
  for (const part of FULL_RUN.trim().split(/\s+/)) {
    assert.equal(state.finished, false);
    if (part === "rope") {
      assert.equal(toggleClimbRope(state), true);
      continue;
    }
    const [ticks, both] = part.split(":");
    const [a, b] = both.split("/");
    for (let i = 0; i < Number(ticks) && !state.finished; i++, steps++) step(state, a, b);
  }
  assert.equal(state.finished, true);
  assert.equal(state.respawns, 0);
  assert.equal(state.checkpoint, 1);
  const time = (steps * 1000) / CLIMB_TICK_RATE;
  assert.ok(time > 20_000 && time < 40_000);
  // Nothing moves afterwards.
  const end = structuredClone(state);
  hold(state, 10, "L", "J");
  assert.equal(toggleClimbRope(state), false);
  assert.deepEqual(state, end);
});

test("what a client reports is checked: form, place, version", () => {
  const good = { tick: 4, epoch: 2, clock: 50, ride: -1, x: 100, y: 520, vx: 0, vy: 0, dir: 1, headX: 0, facing: "left", grounded: true, onHead: false, ledge: false } as const;
  assert.deepEqual(parseClimbReport(good), good);
  for (const bad of [null, 5, "x", [], {}, { ...good, x: "100" }, { ...good, y: NaN }, { ...good, vx: Infinity }, { ...good, tick: 1.5 }, { ...good, tick: -1 }, { ...good, epoch: undefined }]) {
    assert.equal(parseClimbReport(bad), undefined);
  }
  const odd = parseClimbReport({ ...good, dir: 7, headX: 900, facing: 3, grounded: 1, ledge: { x: 1 } })!;
  assert.deepEqual([odd.dir, odd.headX, odd.facing, odd.grounded, odd.ledge], [1, 24, "right", false, false]);

  for (const p of [climbRespawnPoint(0, 0), climbRespawnPoint(1, 1), CLIMB_LEVEL.flag, { x: 548, y: 520 }, { x: 560, y: 400 }]) assert.ok(isClimberPlace(p));
  for (const p of [{ x: 600, y: 450 }, { x: -50, y: 300 }, { x: 5000, y: 300 }, { x: 100, y: -5000 }, { x: 550, y: 520 }]) assert.ok(!isClimberPlace(p), JSON.stringify(p));

  assert.ok(hasMiniGames({ protocol: MINIGAME_PROTOCOL }));
  for (const other of [undefined, {}, { protocol: 0 }, { protocol: MINIGAME_PROTOCOL + 1 }]) assert.ok(!hasMiniGames(other));
});

test("random input never breaks the rules", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = () => ["", "R", "R", "L", "J", "RJ", "RJ", "LJ"][Math.floor(random() * 8)];
  const starts = [100, 500, 800, 960, 1200, 1470, 1650, 1850, 2000];
  for (let run = 0; run < 90; run++) {
    const state = newGame();
    const x = starts[run % starts.length];
    const top = Math.min(...CLIMB_LEVEL.solids.filter((s) => x >= s.x && x < s.x + s.width).map((s) => s.y));
    put(state, 0, { x: x - 10, y: top });
    put(state, 1, { x: x + 10, y: top });
    for (let i = 0; i < 60; i++) {
      if (random() < 0.2) toggleClimbRope(state);
      hold(state, 5 + Math.floor(random() * 30), pick(), pick());
    }
  }
});
