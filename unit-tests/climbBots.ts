// Plays the levels of the rope climb in a ClimbWorld: for each of the two players a pilot that sees only what their own
// screen shows and holds keys, and the plan of every level, checkpoint by checkpoint.
import assert from "node:assert/strict";
import {
  CLIMB_STEP,
  climbCourse,
  climbMoverAt,
  isClimberLost,
  isClimbGateOpen,
  stepClimber,
  type ClimbFriend,
  type ClimbInput,
  type ClimbLevelId,
  type ClimbPlayer,
  type ClimbPoint,
} from "@boba/shared";
import { keys, type World } from "./climbWorld.ts";

type Who = 0 | 1;
/** The keys somebody would like to hold now. */
type Want = () => string;
const STEP_MS = CLIMB_STEP * 1000;
const JUMP = 88;

export class Pilots {
  constructor(readonly w: World) {}

  private sim(i: Who) {
    return this.w.sims[i] as unknown as { self: ClimbPlayer; friend: ClimbFriend & ClimbPoint; course: { now: number }; gates: number };
  }
  me = (i: Who) => this.sim(i).self;
  /** The friend as player `i` sees them. */
  friend = (i: Who) => this.sim(i).friend;
  clock = (i: Who) => this.sim(i).course.now;
  platform = (i: Who, n: number, later = 0) => climbMoverAt(this.w.level.platforms[n], this.clock(i) + later);

  /** What would become of player `i` holding these keys until they stand again. */
  private survives(i: Who, held: string): boolean {
    const { w } = this;
    const { self, friend, gates } = this.sim(i);
    const p = structuredClone(self);
    const input: ClimbInput = keys(held);
    let clock = this.clock(i);
    for (let t = 0; t < 90; t++) {
      const before = clock;
      clock += STEP_MS;
      const there = { ...friend, x: friend.x, y: friend.y };
      stepClimber(p, input, there, there, i, w.states[i].minigame.rope, w.level, { clock, before, gates });
      if (isClimberLost(p, w.level, clock)) return false;
      if (t >= 12 && p.grounded) return true;
    }
    return true;
  }

  /** As wanted if that is safe, else the next best thing. */
  private hold(i: Who, want: string): string {
    if (this.me(i).ledge) return want;
    const way = want.replace("J", "");
    const back = way === "R" ? "L" : way === "L" ? "R" : "R";
    const choices = [want, `${way}J`, "", "J", back, `${back}J`, ...(way ? [] : ["L", "LJ"])];
    return choices.find((k) => this.survives(i, k)) ?? want;
  }

  /** Both do what they want until `done`. */
  until(what: string, done: () => boolean, a: Want, b: Want, seconds = 20) {
    const { w } = this;
    const { respawns } = w.server.minigame;
    for (let t = 0; t < seconds * 60; t++) {
      if (done() || w.server.minigame.finished) return;
      const wants = [a, b].map((want, i) => this.hold(i as Who, want()));
      w.frame(wants[0], wants[1]);
      assert.equal(w.server.minigame.respawns, respawns, `${w.level.id}, ${what}: fell, at ${this.where()}`);
    }
    assert.fail(`${w.level.id}: not done: ${what}; at ${this.where()}`);
  }
  where = () => ([0, 1] as Who[]).map((i) => `${Math.round(this.me(i).x)},${Math.round(this.me(i).y)}${this.me(i).ride >= 0 ? " riding" : ""}`).join(" / ") + `, gates ${this.w.server.minigame.gates}, rope ${this.w.server.minigame.rope}`;

  /** `i` does it, the other one stands still (where they stand, also on a platform). */
  alone(i: Who, what: string, done: () => boolean, want: Want, other: Want = () => "", seconds?: number) {
    this.until(what, done, i === 0 ? want : other, i === 0 ? other : want, seconds);
  }

  // ---------------------------------------------------------------- Keys

  /** Towards `x`, jumping onto what is in the way. */
  towards(i: Who, x: number, near = 4): string {
    const p = this.me(i);
    const dx = x - p.x;
    if (Math.abs(dx) <= near + Math.abs(p.vx) * 0.045 && p.grounded) return "";
    const dir = Math.sign(dx);
    const key = dir > 0 ? "R" : "L";
    const { solids } = climbCourse(this.w.level, this.sim(i).gates);
    const wall = solids.some((s) => {
      const gap = dir > 0 ? s.x - p.x - 12 : p.x - 12 - s.x - s.width;
      return gap > -30 && gap < 14 && p.y > s.y + 1 && p.y - 44 < s.y + s.height && p.y - s.y <= JUMP + (p.grounded ? 0 : 90);
    });
    return wall && (p.grounded || p.vy < 0) ? `${key}J` : key;
  }
  /** Stay on platform `n`, `off` beside its middle. */
  onPlatform(i: Who, n: number, off: number): string {
    return this.towards(i, this.platform(i, n).x + this.w.level.platforms[n].width / 2 + off, 6);
  }

  private at = (i: Who, x: number, by = 10) => {
    const p = this.me(i);
    return p.grounded && Math.abs(p.x - x) <= by;
  };

  // ---------------------------------------------------------------- Moves

  go(i: Who, x: number, by = 10) {
    this.alone(i, `player ${i + 1} walks to ${x}`, () => this.at(i, x, by), () => this.towards(i, x));
  }
  /** One after the other, as people would in a narrow place. */
  both(x: number, apart = 30) {
    const order: Who[] = this.me(0).x > this.me(1).x ? [0, 1] : [1, 0];
    order.forEach((i, n) => this.go(i, x + (n ? -apart / 2 : apart / 2)));
  }
  wait(seconds: number) {
    const until = this.w.now + seconds * 1000;
    this.until("wait", () => this.w.now >= until, () => "", () => "");
  }
  rope(tied: boolean) {
    if (this.w.server.minigame.rope !== tied) this.w.rope();
    this.until(tied ? "tie the rope" : "untie the rope", () => this.w.states.every((s) => s.minigame.rope === tied), () => "", () => "", 3);
  }

  /** `up` gets onto the other one's head; `stay` keeps that one in place. */
  mount(up: Who, stay: Want = () => "") {
    this.alone(up, "onto the head", () => this.me(up).onHead, () => {
      const [p, f] = [this.me(up), this.friend(up)];
      const dx = f.x - p.x;
      const key = dx > 0 ? "R" : "L";
      if (!p.grounded) return Math.abs(dx) < 6 ? "J" : `${key}J`;
      if (Math.abs(dx) > 46) return key;
      if (Math.abs(dx) < 26) return "L"; // the walls are on the right
      return p.jumpHeld ? key.slice(1) : `${key}J`;
    }, stay);
  }

  /** From the head up to `top` behind the wall at `wall`; then the rope pulls the other one up. */
  climb(up: Who, wall: number, top: number, stay: Want, when: () => boolean = () => true) {
    const low = (1 - up) as Who;
    this.alone(up, "up from the head", () => this.me(up).grounded && this.me(up).y === top && this.me(up).x > wall - 12, () => {
      const p = this.me(up);
      return p.grounded && p.onHead ? (!p.jumpHeld && when() ? "RJ" : "") : p.y > top ? "RJ" : "R";
    }, stay);
    this.haul(up, low, wall, top, stay);
  }
  private haul(up: Who, low: Who, wall: number, top: number, stay: Want) {
    if (!this.w.server.minigame.rope) {
      this.alone(up, "back to the edge", () => this.at(up, wall + 14, 8), () => this.towards(up, wall + 14), stay);
      // As people do: press the key until it holds (the other one may be on a raft or a spring).
      let pause = 0;
      this.alone(up, "tie from above", () => this.w.states.every((s) => s.minigame.rope), () => {
        if (!this.w.server.minigame.rope && --pause < 0) {
          this.w.rope();
          pause = 20;
        }
        return "";
      }, stay);
    }
    const isUp = () => this.me(low).grounded && this.me(low).y === top && this.me(low).x >= wall;
    this.alone(up, "pull the friend up", isUp, () => this.towards(up, wall + 190), () => "R");
    this.alone(low, "away from the edge", () => this.at(low, wall + 40, 12), () => this.towards(low, wall + 40));
    this.rope(false);
  }

  /** A cliff too high for one. */
  cliff(wall: number, top: number, up: Who = 1) {
    const low = (1 - up) as Who;
    this.go(low, wall - 14, 4);
    this.go(up, wall - 54);
    this.mount(up);
    this.climb(up, wall, top, () => "");
  }

  /** A cliff for a spring and two: tied, one on the other's head, bouncing until the upper one jumps off. */
  tower(wall: number, top: number, up: Who = 1) {
    const low = (1 - up) as Who;
    const floor = this.w.level.springs.find((s) => s.x < wall && s.x > wall - 60)!.y;
    this.go(low, wall - 72, 5);
    this.go(up, wall - 108);
    this.rope(true);
    this.mount(up);
    this.climb(up, wall, top, () => "R", () => this.me(up).y < floor - 44 - 130);
  }

  /** `first` passes while the other one holds the button at `near`, then holds the one at `far`. */
  gate(gate: number, near: number, far: number, first: Who = 1) {
    const last = (1 - first) as Who;
    const open = (i: Who) => isClimbGateOpen(this.sim(i).gates, gate);
    this.go(last, near, 12);
    const stay = (x: number) => () => this.towards(last, x, 10);
    this.alone(first, `gate ${gate} opens`, () => open(first), () => "", stay(near));
    this.alone(first, `through gate ${gate}`, () => this.at(first, far, 12), () => this.towards(first, far), stay(near));
    this.alone(last, `after them through gate ${gate}`, () => this.at(last, far - 30), () => this.towards(last, far - 30), () => this.towards(first, far, 10));
  }

  /** Onto platform `n` when it is at its start, from the left (below `high`: it stands still there). */
  board(i: Who, n: number, edge: number, off: number, other: Want = () => "") {
    const { width, from } = this.w.level.platforms[n];
    this.alone(i, "to the edge", () => this.at(i, edge), () => this.towards(i, edge), other);
    const here = (later: number) => Math.hypot(this.platform(i, n, later).x - from.x, this.platform(i, n, later).y - from.y) < 4;
    this.alone(i, "onto the platform", () => this.me(i).ride === n && Math.abs(this.me(i).x - this.platform(i, n).x - width / 2 - off) < 12,
      () => (this.me(i).ride === n || (here(0) && here(500)) ? this.onPlatform(i, n, off) : this.towards(i, edge)), other, 30);
  }
  /** Platform `n` is at its end and stays there for a while, as `i` sees it. */
  arrived(i: Who, n: number, ms = 500) {
    const { to } = this.w.level.platforms[n];
    return [0, ms].every((later) => Math.hypot(this.platform(i, n, later).x - to.x, this.platform(i, n, later).y - to.y) < 3);
  }
  /** One after the other over the water. */
  cross(i: Who, n: number, edge: number, x: number, other: Want = () => "") {
    this.board(i, n, edge, 0, other);
    this.alone(i, "ride", () => this.arrived(i, n, 300), () => this.onPlatform(i, n, 0), other);
    this.alone(i, "off the platform", () => this.at(i, x), () => this.towards(i, x), other);
  }
  /** Both on platform `n`, tied; at its end one climbs from the other's head up to `top`. */
  platformCliff(n: number, edge: number, wall: number, top: number, up: Who = 1) {
    const low = (1 - up) as Who;
    const { width, to } = this.w.level.platforms[n];
    const right = Math.min(width / 2 - 14, wall - 14 - to.x - width / 2);
    this.board(low, n, edge, right, () => "");
    this.board(up, n, edge, right - 50, () => this.onPlatform(low, n, right));
    this.until("both ride", () => this.arrived(up, n, 200), ...this.riding(n, low, right, right - 50), 30);
    this.rope(true);
    this.mount(up, () => this.onPlatform(low, n, right));
    this.climb(up, wall, top, () => this.onPlatform(low, n, right), () => this.arrived(up, n, 300));
  }
  private riding(n: number, low: Who, offLow: number, offUp: number): [Want, Want] {
    const wants = ([0, 1] as Who[]).map((i) => () => this.onPlatform(i, n, i === low ? offLow : offUp));
    return [wants[0], wants[1]];
  }
}

/** From the start to the first checkpoint, from there to the next one, ..., to the flag. */
export const PLANS: Record<ClimbLevelId, ((p: Pilots) => void)[]> = {
  meadow: [
    (p) => { p.cliff(560, 400); p.both(1200); },
    (p) => { p.go(0, 1470); p.go(0, 1660); p.go(1, 1470); p.go(1, 1630); p.cliff(1900, 360); p.both(2320); },
  ],
  springs: [
    (p) => { p.go(0, 660); p.go(1, 630); },
    (p) => { p.tower(1300, 300); p.both(1460); },
    (p) => { p.both(2200); p.cliff(2300, 360); p.both(2400); },
    (p) => { p.both(2690); p.tower(2800, 240, 0); p.both(3200); },
  ],
  gates: [
    (p) => { p.gate(0, 270, 760); p.both(900); },
    (p) => { p.gate(1, 1040, 1640); p.both(1760); },
    (p) => {
      // One onto the ledge with the button, from the other's head.
      p.go(0, 1944, 4);
      p.go(1, 1900);
      p.mount(1);
      p.alone(1, "onto the ledge", () => p.me(1).grounded && p.me(1).y === 400, () => (p.me(1).jumpHeld && p.me(1).onHead ? "" : p.me(1).y > 400 ? "RJ" : "R"));
      p.gate(2, 2020, 2540, 0);
      p.both(2630);
    },
    (p) => { p.cliff(2720, 400, 0); p.both(2900); },
    (p) => { p.gate(3, 2780, 3350, 0); p.both(3520); },
  ],
  rafts: [
    (p) => { p.cross(0, 0, 545, 1090); p.cross(1, 0, 545, 1070); },
    (p) => { p.platformCliff(1, 1225, 1660, 400); p.both(1780); },
    (p) => {
      const hold = () => p.towards(0, 1900, 10);
      p.go(0, 1900);
      p.cross(1, 2, 2045, 2520, hold);
      p.alone(1, "through the door", () => Math.abs(p.me(1).x - 2740) < 10, () => p.towards(1, 2740), hold);
      p.cross(0, 2, 2045, 2700, () => p.towards(1, 2740, 10));
      p.both(2860);
    },
    (p) => { p.cross(0, 3, 2945, 3370); p.cross(1, 3, 2945, 3340); p.tower(3440, 240); p.both(3780); },
  ],
  saws: [
    (p) => p.both(770),
    (p) => { p.gate(0, 960, 1440); p.both(1560); },
    (p) => { p.cliff(1900, 400); p.both(2350); },
    (p) => { p.cross(0, 0, 2425, 2900); p.cross(1, 0, 2425, 2880); },
    (p) => { p.gate(1, 2970, 3550, 0); p.cliff(3700, 280); p.both(3880); },
  ],
  summit: [
    (p) => { p.cross(0, 0, 465, 730); p.cross(1, 0, 465, 700); },
    (p) => { p.both(1100); p.platformCliff(1, 1225, 1360, 240); p.both(1480); },
    (p) => { p.both(1810, 14); p.gate(0, 1930, 2370); p.both(2450); },
    (p) => { p.platformCliff(2, 2505, 2920, 300, 0); p.both(2990); },
    (p) => { p.gate(1, 3070, 3625); p.go(1, 3730); p.go(0, 3710); p.tower(3840, 200); p.both(3930); },
  ],
};
