// Two clients of the rope climb (client/src/scenes/climbSim.ts) and the real referee (server/src/minigame) between them,
// over a network as slow and uneven as asked for, in simulated time. For minigame-net.test.ts and climb-levels.test.ts.
import assert from "node:assert/strict";
import {
  CLIMB_NO_INPUT,
  getClimbLevel,
  isClimberPlace,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  type ClimbInput,
  type ClimbLevel,
  type ClimbLevelId,
  type ClimbPoint,
  type ClimbReport,
} from "@boba/shared";
import { ClimbSim, type ClimbRoomState } from "../client/src/scenes/climbSim.ts";
import { MiniGames } from "../server/src/minigame/MiniGames.ts";

export const FRAME = 1000 / 60;
export const keys = (k: string): ClimbInput => ({ left: k.includes("L"), right: k.includes("R"), jump: k.includes("J") });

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

export interface Net { delay?: number; jitter?: number; level?: ClimbLevelId; clock?: number; seed?: number }

export class World {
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
  get level(): ClimbLevel {
    return getClimbLevel(this.server.minigame.level)!;
  }
  /** Times `level`'s best was told to the shop. */
  readonly records: [string, number][] = [];
  /** `delay` = from one player to the other; `clock` = ms the run's clock is ahead at the start. */
  constructor({ delay = 200, jitter = 60, level, clock = 0, seed = 11 }: Net = {}) {
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const wires = () => this.ids.map(() => new Wire(delay / 2, jitter / 2, random));
    this.up = wires();
    this.down = wires();
    const mat = { x: MINIGAME_ENTER_ZONE.left + 20, y: MINIGAME_ENTER_ZONE.top + 10 };
    this.server = {
      minigame: { game: "", first: "", second: "", inviter: "", rope: false, airborne: 0, finished: false, paused: false, level: "", clock: 0, gates: 0 },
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
      record: (level, ms) => {
        this.records.push([level, ms]);
        return true;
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
    this.games.handle("a", { action: "invite", game: "rope_climb", level });
    this.games.handle("b", { action: "accept" });
    assert.equal(this.server.minigame.game, "rope_climb");
    if (clock) this.games.update(clock / 1000);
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
      if (p) assert.ok(isClimberPlace(p, this.level), `player ${i + 1} inside the ground at ${p.x},${p.y}`);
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
