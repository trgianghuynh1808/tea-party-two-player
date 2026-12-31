// Two clients of the rope climb (client/src/scenes/climbSim.ts), each moving its own player, and the real referee
// (server/src/minigame) between them, over a slow and uneven network. No browser, no server, simulated time.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIMB_BODY_HEIGHT,
  CLIMB_LEVEL,
  CLIMB_NO_INPUT,
  CLIMB_ROPE_LENGTH,
  CLIMB_ROPE_STRETCH,
  climbRespawnPoint,
  isClimberPlace,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  type ClimbInput,
  type ClimbPoint,
  type ClimbReport,
} from "@boba/shared";
import { ClimbSim, type ClimbRoomState } from "../client/src/scenes/climbSim.ts";
import { MiniGames } from "../server/src/minigame/MiniGames.ts";

const FRAME = 1000 / 60;
const keys = (k: string): ClimbInput => ({ left: k.includes("L"), right: k.includes("R"), jump: k.includes("J") });

/** Each way takes `delay` ms and up to `jitter` more; messages stay in order, as on a WebSocket. */
class Wire {
  private readonly queue: { at: number; run: () => void }[] = [];
  private free = 0;
  constructor(private readonly delay: number, private readonly jitter: number, private readonly random: () => number) {}
  send(now: number, run: () => void) {
    this.free = Math.max(this.free, now + this.delay + this.random() * this.jitter);
    this.queue.push({ at: this.free, run });
  }
  /** Nothing gets through before `until`, then all of it at once. */
  hold(until: number) {
    this.free = Math.max(this.free, until);
    for (const message of this.queue) message.at = Math.max(message.at, until);
  }
  deliver(now: number) {
    while (this.queue.length && this.queue[0].at <= now) this.queue.shift()!.run();
  }
}

interface Net { delay?: number; jitter?: number; fps?: number }

class World {
  now = 1000;
  readonly server: { minigame: any; players: Map<string, any> };
  readonly games: MiniGames;
  readonly ids = ["a", "b"] as const;
  readonly sims: [ClimbSim, ClimbSim];
  /** The room's state as each client has it. */
  readonly states: (ClimbRoomState & { minigame: any; players: Map<string, any> })[];
  readonly hidden = [false, false];
  readonly held: ClimbInput[] = [CLIMB_NO_INPUT, CLIMB_NO_INPUT];
  private readonly up: Wire[];
  private readonly down: Wire[];
  private patchDue = 0;
  /** `delay` = from one player to the other. */
  constructor({ delay = 200, jitter = 60 }: Net = {}) {
    let seed = 11;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const wires = () => this.ids.map(() => new Wire(delay / 2, jitter / 2, random));
    this.up = wires();
    this.down = wires();
    const mat = { x: MINIGAME_ENTER_ZONE.left + 20, y: MINIGAME_ENTER_ZONE.top + 10 };
    this.server = {
      minigame: { game: "", first: "", second: "", inviter: "", rope: false, airborne: 0, finished: false, paused: false },
      players: new Map(this.ids.map((id) => [id, { ...mat, name: id, online: true, direction: "down", teleportSeq: 3 }])),
    };
    const index = (id: string) => this.ids.indexOf(id as "a");
    this.games = new MiniGames({
      state: this.server as any,
      tell: () => {},
      now: () => this.now,
      forward: (id, report) => {
        const copy = structuredClone(report);
        this.down[index(id)].send(this.now, () => this.sims[index(id)].receive(copy, this.now));
      },
      place: (_id, player, at) => Object.assign(player, at, { teleportSeq: player.teleportSeq + 1 }),
    });
    const sim = (i: number) =>
      new ClimbSim(this.ids[i], (report: ClimbReport) => {
        const copy = structuredClone(report);
        this.up[i].send(this.now, () => this.games.report(this.ids[i], copy));
      });
    this.sims = [sim(0), sim(1)];
    this.states = this.ids.map(() => structuredClone(this.server) as any);
    for (const id of this.ids) this.games.add(id);
    this.games.handle("a", { action: "invite", game: "rope_climb" });
    this.games.handle("b", { action: "accept" });
    assert.equal(this.server.minigame.game, "rope_climb");
    this.run(1, "", "");
  }

  frame(a: string, b: string) {
    this.now += FRAME;
    for (const wire of [...this.up, ...this.down]) wire.deliver(this.now);
    this.games.update(FRAME / 1000);
    if ((this.patchDue -= FRAME) <= 0) {
      this.patchDue += 1000 / 30;
      this.down.forEach((wire, i) => {
        const state = structuredClone(this.server);
        wire.send(this.now, () => Object.assign(this.states[i], state));
      });
    }
    [a, b].forEach((k, i) => {
      if (this.hidden[i]) return;
      this.held[i] = keys(k);
      this.sims[i].hold(this.held[i]);
      this.sims[i].update(this.now, this.states[i]);
    });
  }

  /** `seconds` of both holding these keys, or until `done`. */
  run(seconds: number, a: string, b: string, done?: () => boolean): boolean {
    for (let t = 0; t < seconds * 1000; t += FRAME) {
      if (done?.()) return true;
      this.frame(a, b);
      this.check();
    }
    return !done || done();
  }

  /** Where player `who` is on the screen of player `on`. */
  at(who: 0 | 1, on: 0 | 1 = who) {
    return this.sims[on].drawn(this.ids[who])!;
  }

  private check() {
    for (const i of [0, 1] as const) {
      const p = this.at(i);
      if (p) assert.ok(isClimberPlace(p), `player ${i + 1} inside the ground at ${p.x},${p.y}`);
    }
  }

  put(i: 0 | 1, at: ClimbPoint) {
    this.games.warp(this.ids[i], MINIGAME.x + at.x, MINIGAME.y + at.y);
  }

  /** What player `i` sends is held up for `seconds`; the connection stays. */
  jam(i: 0 | 1, seconds: number) {
    this.up[i].hold(this.now + seconds * 1000);
  }

  rope() {
    this.games.handle(this.ids[0], { action: "rope" });
  }
}

const NETS: [string, Net][] = [
  ["no delay", { delay: 0, jitter: 0 }],
  ["200 ms", { delay: 200, jitter: 60 }],
  ["300 ms, very uneven", { delay: 300, jitter: 200 }],
];
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

test("our own player moves on the first step after the key, whatever the network does", () => {
  const w = new World({ delay: 2000, jitter: 0 });
  w.run(3, "", "", () => !!w.at(0));
  w.run(0.2, "", "");
  const x = w.at(0).x;
  w.frame("R", "");
  w.frame("R", "");
  assert.ok(w.at(0).x > x, "ran within two frames");
  w.run(0.3, "", "");
  const { y } = w.at(0);
  w.frame("J", "");
  w.frame("", "");
  assert.ok(w.at(0).y < y, "a tap of one frame jumps");
  assert.ok(w.run(1, "", "", () => w.at(0).y === y));
});

for (const [name, net] of NETS) {
  test(`${name}: one gets onto the other's head, is carried, up the cliff, and pulls the friend up`, () => {
    const w = new World(net);
    w.put(0, { x: 440, y: 520 });
    w.put(1, { x: 440, y: 520 });
    w.run(1.5, "", "");
    // On the head, the same on both screens.
    w.run(0.5, "", "J");
    w.run(1.5, "", "");
    for (const on of [0, 1] as const) assert.deepEqual([w.at(1, on).y, w.at(1, on).onHead], [520 - CLIMB_BODY_HEIGHT, true]);

    // Carried along without a key; whoever is below sees them stay on the head all the way.
    let furthest = 0;
    let lag = 0;
    w.run(3, "R", "", () => {
      const [below, above] = [w.at(0, 0), w.at(1, 0)];
      furthest = Math.max(furthest, Math.abs(above.x - below.x), Math.abs(below.y - CLIMB_BODY_HEIGHT - above.y));
      lag = Math.max(lag, Math.abs(w.at(1, 1).x - w.at(0, 1).x));
      return w.at(0).x >= 548 && near(w.at(1).x, 548, 3);
    });
    assert.ok(furthest < 1, `off the head by ${furthest} on the screen of the one below`);
    assert.ok(lag < 3, `off the head by ${lag} on their own screen`);
    assert.ok(near(w.at(1).x, 548, 3) && w.at(1).onHead);

    // Up from there, back to the edge, tie.
    w.run(0.8, "", "RJ");
    assert.ok(w.run(1, "", "", () => w.at(1).grounded));
    assert.deepEqual([w.at(1).y, w.at(0).y], [400, 520]);
    w.run(1, "", "L", () => w.at(1).x <= 575);
    w.run(1, "", "");
    w.rope();
    assert.ok(w.run(1, "", "", () => w.states.every((s) => s.minigame.rope)));

    // Walking away pulls them up; pressing towards the cliff gets them over the edge.
    let longest = 0;
    const up = w.run(6, "R", "R", () => {
      longest = Math.max(longest, Math.hypot(w.at(0).x - w.at(1, 0).x, w.at(0).y - w.at(1, 0).y));
      return w.at(0).grounded && w.at(0).y === 400;
    });
    assert.ok(up, `still at ${JSON.stringify(w.at(0))}, friend at ${JSON.stringify(w.at(1))}`);
    assert.ok(longest <= CLIMB_ROPE_LENGTH + CLIMB_ROPE_STRETCH + 5, `rope ${longest}`);
    assert.equal(w.server.minigame.respawns, 0);
  });

  test(`${name}: spikes put both back to the checkpoint, once`, () => {
    const w = new World(net);
    for (const i of [0, 1] as const) w.put(i, { x: 1200, y: 400 });
    w.run(1.5, "", "");
    assert.equal(w.server.minigame.checkpoint, 1);
    const spikes = CLIMB_LEVEL.spikes[3];
    w.put(0, { x: spikes.x - 120, y: 480 });
    w.run(1, "", "");
    assert.ok(w.run(3, "R", "", () => w.states.every((s) => s.minigame.respawns === 1)));
    w.run(1.5, "", "");
    for (const who of [0, 1] as const) {
      for (const on of [0, 1] as const) {
        const { x, y } = w.at(who, on);
        assert.ok(near(x, climbRespawnPoint(1, who).x, 60) && y === 400, `player ${who + 1} on screen ${on + 1} at ${x},${y}`);
      }
    }
    assert.equal(w.server.minigame.respawns, 1);
  });

  test(`${name}: running through the finish together ends the game`, () => {
    const w = new World(net);
    const { flag } = CLIMB_LEVEL;
    w.put(0, { x: flag.x - 100, y: 400 });
    w.put(1, { x: flag.x - 140, y: 400 });
    w.run(1, "", "");
    assert.ok(w.run(2, "R", "", () => w.at(0).x >= flag.x));
    w.run(1, "", "");
    assert.equal(w.server.minigame.finished, false);
    assert.ok(w.run(3, "", "R", () => w.states.every((s) => s.minigame.finished) || w.at(1).x >= flag.x));
    assert.ok(w.run(1, "", "", () => w.states.every((s) => s.minigame.finished)));
    const { x } = w.at(0);
    w.run(0.5, "L", "L");
    assert.equal(w.at(0).x, x); // nothing moves any more
  });

  test(`${name}: the friend moves evenly on our screen, and stops where they are`, () => {
    const w = new World(net);
    w.put(0, { x: 600, y: 400 });
    w.put(1, { x: 600, y: 400 });
    w.run(2.5, "", "");
    w.run(0.8, "", "R");
    let last = w.at(1, 0).x;
    const moves: number[] = [];
    w.run(0.9, "", "R", () => {
      const { x } = w.at(1, 0);
      moves.push(x - last);
      last = x;
      return false;
    });
    const steps = moves.slice(1);
    assert.ok(Math.min(...steps) > 0, `stood still or went back: ${Math.min(...steps)}`);
    assert.ok(Math.max(...steps) < 5, `jumped ${Math.max(...steps)} px in a frame`); // 3.2 at an even run
    w.run(1.5, "", "");
    assert.ok(near(w.at(1, 0).x, w.at(1).x, 0.001));
  });
}

test("on flat ground a walker drags an idle friend, who comes to rest with the rope slack", () => {
  for (const [name, net] of NETS) {
    const w = new World(net);
    w.put(0, { x: 600, y: 400 });
    w.put(1, { x: 640, y: 400 });
    w.run(1, "", "");
    w.rope();
    w.run(1.5, "", "R");
    w.run(0.8, "", "R", () => w.at(1).x > 930);
    w.run(1.5, "", "");
    const gap = w.at(1).x - w.at(0).x;
    assert.ok(w.at(0).x > 700 && near(gap, CLIMB_ROPE_LENGTH, 1), `${name}: ${w.at(0).x}, gap ${gap}`);
  }
});

for (const [name, net] of [...NETS, ["300 ms, uneven", { delay: 300, jitter: 120 }] as [string, Net]]) {
  test(`${name}: both pull apart and let go: they come back to the rope's length, not closer`, () => {
    // How long both pull, and how much longer one of them does.
    for (const tug of [0.5, 1, 3]) {
      for (const later of [-0.3, -0.1, 0, 0.1, 0.3]) {
        const w = new World(net);
        w.put(0, { x: 750, y: 400 });
        w.put(1, { x: 810, y: 400 });
        w.run(1.5, "", "");
        w.rope();
        w.run(1, "", "");
        const gap = () => w.at(1).x - w.at(0).x;
        w.run(tug, "L", "R");
        assert.ok(gap() > CLIMB_ROPE_LENGTH + 15, `pulled to ${gap()}`);
        w.run(Math.abs(later), later > 0 ? "L" : "", later < 0 ? "R" : "");
        let closest = Infinity;
        w.run(2.5, "", "", () => {
          closest = Math.min(closest, gap());
          return false;
        });
        const what = `pulled ${tug} s, one ${later} s more`;
        assert.ok(closest >= CLIMB_ROPE_LENGTH - 15, `${what}: as close as ${closest}`);
        const { x } = w.at(0);
        w.run(1, "", "", () => !near(gap(), CLIMB_ROPE_LENGTH, 15));
        assert.ok(near(gap(), CLIMB_ROPE_LENGTH, 15), `${what}: ends at ${gap()}`);
        assert.equal(w.at(0).x, x, `${what}: still moving`);
      }
    }
  });

  test(`${name}: whoever goes on pulling after the friend let go gets them along`, () => {
    const w = new World(net);
    w.put(0, { x: 750, y: 400 });
    w.put(1, { x: 810, y: 400 });
    w.run(1.5, "", "");
    w.rope();
    w.run(1, "", "");
    w.run(1, "R", "R", () => w.at(0).x > 780);
    w.run(1, "L", "R");
    const { x } = w.at(1);
    assert.ok(w.run(3, "L", "", () => w.at(1).x < x - 80), `${x} to ${w.at(1).x}`);
  });
}

for (const seconds of [5, 15, 40]) {
  test(`held up for ${seconds} s with the connection alive: heard again right after, nobody is put back`, () => {
    const w = new World();
    w.put(0, { x: 600, y: 400 });
    w.run(1, "", "");
    const player = w.server.players.get("a");
    const { teleportSeq } = player;
    w.jam(0, seconds);
    w.run(1, "R", "");
    w.run(seconds - 1.5, "", "");
    assert.ok(player.x < MINIGAME.x + 650, "nothing came through");
    w.run(2, "", "");
    for (const key of ["R", "L"]) {
      w.run(0.5, key, "");
      w.run(1.5, "", "");
      assert.ok(near(player.x - MINIGAME.x, w.at(0).x, 0.01), `server ${player.x - MINIGAME.x}, own screen ${w.at(0).x}`);
      assert.ok(near(w.at(0, 1).x, w.at(0).x, 0.01), "the friend sees it");
    }
    assert.equal(player.teleportSeq, teleportSeq);
  });
}

test("time without reports is no more than time: steps beyond it stay refused, and are not saved up", () => {
  const w = new World({ delay: 0, jitter: 0 });
  w.run(0.5, "", "");
  const a = w.server.players.get("a");
  const sim = w.sims[0] as unknown as { tick: number };
  let { tick } = sim;
  const { y } = CLIMB_LEVEL.spawn;
  const accepted = (steps: number) => {
    const x = a.x === MINIGAME.x + 82 ? 83 : 82;
    w.games.report("a", { tick: tick + steps, epoch: a.teleportSeq, x, y, vx: 0, vy: 0, facing: "right", grounded: true, onHead: false, ledge: false, dir: 0, headX: 0, seen: 0 });
    if (a.x !== MINIGAME.x + x) return false;
    tick += steps;
    return true;
  };
  w.now += 20_000; // 1200 steps, and some for clocks that differ and what was saved before
  assert.ok(!accepted(2000));
  assert.ok(accepted(1200));
  // Three minutes of a player standing still, heard all the time, saves up 600 steps and no more.
  for (let i = 0; i < 5400; i++) {
    w.now += 1000 / 30;
    assert.ok(accepted(2));
  }
  assert.ok(!accepted(620));
  assert.ok(accepted(590));
  assert.ok(!accepted(60));
});

test("both landing on the other's head at once: player 1 stays up", () => {
  const w = new World();
  w.put(0, { x: 440, y: 400 });
  w.put(1, { x: 440, y: 520 });
  // Player 2's own screen has player 1 below at that moment.
  const [one, two] = w.sims as unknown as { self: any; friend: any }[];
  w.run(0.3, "", "");
  Object.assign(one.self, { y: 520 - CLIMB_BODY_HEIGHT, onHead: true, grounded: true, vy: 0 });
  Object.assign(two.self, { y: 520 - CLIMB_BODY_HEIGHT, onHead: true, grounded: true, vy: 0 });
  w.run(3, "", "");
  assert.ok(!w.at(0).onHead || !w.at(1).onHead);
  for (const on of [0, 1] as const) for (const who of [0, 1] as const) assert.ok(w.at(who, on).y <= 520);
  assert.deepEqual([w.at(0, 1).y, w.at(1, 0).y], [w.at(0).y, w.at(1).y]);
});

test("a hidden tab stands still and goes on from there, without a leap", () => {
  const w = new World();
  w.put(1, { x: 600, y: 400 });
  w.run(1, "", "");
  w.run(0.5, "", "R");
  const { x } = w.at(1);
  w.hidden[1] = true;
  w.run(20, "", "R");
  assert.equal(w.at(1).x, x);
  w.hidden[1] = false;
  w.frame("", "R");
  assert.ok(w.at(1).x - x < 35, `leapt ${w.at(1).x - x}`);
  const seq = w.server.players.get("b").teleportSeq;
  w.run(0.5, "", "R");
  w.run(1.5, "", "");
  assert.equal(w.server.players.get("b").teleportSeq, seq); // the server agrees with all of it
  assert.ok(near(w.at(1, 0).x, w.at(1).x, 0.001));
});

test("while one is offline nobody moves; the game goes on where it stopped", () => {
  const w = new World();
  w.run(1, "", "");
  w.server.players.get("b").online = false;
  w.run(0.5, "R", "");
  assert.ok(w.states[0].minigame.paused);
  const { x } = w.at(0);
  const { timeMs } = w.server.minigame;
  w.run(5, "R", "");
  assert.equal(w.at(0).x, x);
  assert.equal(w.server.minigame.timeMs, timeMs);
  w.server.players.get("b").online = true;
  const seq = w.server.players.get("a").teleportSeq;
  w.run(1, "R", "");
  w.run(1, "", "");
  assert.ok(w.at(0).x > x + 60);
  assert.equal(w.server.players.get("a").teleportSeq, seq);
  assert.ok(near(w.at(0, 1).x, w.at(0).x, 0.001));
});

test("the server refuses impossible places and reports from before a teleport", () => {
  const w = new World({ delay: 0, jitter: 0 });
  w.run(0.5, "", "");
  const a = w.server.players.get("a");
  const report = (more: Partial<ClimbReport>): ClimbReport => ({ tick: 1e4, epoch: a.teleportSeq, x: 82, y: 520, vx: 0, vy: 0, facing: "right", grounded: true, onHead: false, ledge: false, dir: 0, headX: 0, ...more });
  const { x, teleportSeq } = a;
  w.games.report("a", report({ epoch: teleportSeq - 1, x: 90 }));
  w.games.report("a", report({ tick: 1e9, x: 90 })); // steps from the future
  assert.deepEqual([a.x, a.teleportSeq], [x, teleportSeq]);
  const tick = (w.sims[0] as unknown as { tick: number }).tick;
  w.games.report("a", report({ tick: tick + 2, x: 1500, y: 440 })); // too far
  assert.deepEqual([a.x, a.teleportSeq], [x, teleportSeq + 1]);
  w.games.report("a", report({ epoch: a.teleportSeq, tick: tick + 4, y: 530 })); // in the ground
  assert.deepEqual([a.x, a.teleportSeq], [x, teleportSeq + 2]);
  w.games.report("c", report({}));
  // The client goes on from where it was put.
  w.run(0.5, "R", "");
  w.run(0.5, "", "");
  assert.ok(near(a.x - MINIGAME.x, w.at(0).x, 0.01) && a.x > x + 50);
});
