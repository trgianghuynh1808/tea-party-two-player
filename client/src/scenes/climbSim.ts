// "Leo núi buộc dây" on this machine: our own player moves here, at once, by the rules in shared/src/minigame.ts; the
// friend is played back from their reports. The server referees (server/src/minigame): the rope, checkpoints, going back,
// the finish and the clock come from `state.minigame`, and a new Player.teleportSeq means the server put somebody somewhere.
import {
  CLIMB_BODY_HEIGHT,
  CLIMB_NO_INPUT,
  CLIMB_TICK_RATE,
  CLIMB_LEVEL,
  MINIGAME,
  climbDirection,
  climbMoverAt,
  climberAt,
  getClimbLevel,
  isClimberLost,
  stepClimber,
  type ClimbFriend,
  type ClimbInput,
  type ClimbLevel,
  type ClimbPlayer,
  type ClimbPoint,
  type ClimbReport,
} from "@boba/shared";
import { TickBuffer } from "./remoteMotion";

const STEP_MS = 1000 / CLIMB_TICK_RATE;
/** Steps between two reports: 30 a second. */
const REPORT_TICKS = 2;
/** Longer without a frame (hidden tab, a hiccup) and the time is lost instead of being played all at once. */
const MAX_FRAME_MS = 150;
/** The friend is shown this far off and glides back when they would jump: they left our head, or the network stalled. */
const JUMP_PX = 40;
const GLIDE = 0.85;
/** Our copy of the run's clock: judged by the news of this long, and this far off it leaps instead of hurrying. */
const CLOCK_WINDOW_MS = 5000;
const CLOCK_LEAP_MS = 500;
const [CLOCK_SLOWEST, CLOCK_FASTEST] = [0.85, 1.15];

/** The part of the room's state this reads. */
export interface ClimbRoomState {
  minigame: { game: string; first: string; second: string; rope: boolean; finished: boolean; paused: boolean; level: string; clock: number; gates: number };
  players: { get(sessionId: string): { x: number; y: number; direction: string; teleportSeq: number } | undefined };
}

/** Somebody as drawn, in the course's coordinates. */
export interface ClimbDrawn extends ClimbPoint {
  facing: "left" | "right";
  grounded: boolean;
  onHead: boolean;
}

/**
 * The run's clock here, which platforms and saws go by. The server tells its own now and then; what came through fastest
 * lately counts, so it runs as far behind as the network is slow, evenly.
 */
class CourseClock {
  now = 0;
  /** A step ago. */
  before = 0;
  private told = -1;
  /** Our time minus the server's clock, of the latest news. */
  private news: { at: number; offset: number }[] = [];

  hear(clock: number, now: number) {
    if (clock === this.told) return;
    const first = this.told < 0 || clock < this.told; // or a new run
    this.told = clock;
    const offset = now - clock;
    // Much later than before: the game stood still meanwhile.
    if (first || offset > this.quickest() + CLOCK_LEAP_MS) this.news = [];
    this.news.push({ at: now, offset });
    while (this.news[0].at < now - CLOCK_WINDOW_MS) this.news.shift();
    if (first) this.now = this.before = clock;
  }

  private quickest(): number {
    return Math.min(...this.news.map((n) => n.offset));
  }

  /** The game stands still, so does the server's clock: what was told before no longer says what it will be. */
  rest() {
    this.news = [];
  }

  step(now: number) {
    this.before = this.now;
    const behind = this.news.length ? now - this.quickest() - this.now - STEP_MS : 0;
    this.now += Math.abs(behind) > CLOCK_LEAP_MS ? behind + STEP_MS : STEP_MS * Math.min(CLOCK_FASTEST, Math.max(CLOCK_SLOWEST, 1 + behind / CLOCK_LEAP_MS));
  }
}

/** The other player as seen here. */
class Friend implements ClimbFriend {
  x = 0;
  y = 0;
  /** A step ago. */
  before: ClimbPoint = { x: 0, y: 0 };
  grounded = true;
  onHead = false;
  ride = -1;
  ledge = false;
  dir = 0;
  facing: "left" | "right" = "right";
  epoch = 0;
  /** Their step shown now, and ours they were shown at that step. */
  shown = 0;
  seen = 0;
  unaware = false;
  /** They stand on our head: shown there, wherever we have gone since the picture they saw. */
  onUs = false;
  private buffer = new TickBuffer<ClimbReport>();
  private target?: ClimbPoint;
  /** Shown minus where they should be. */
  private off: ClimbPoint = { x: 0, y: 0 };

  constructor(readonly sessionId: string) {}

  /** The server put them there, or a first report from there came. */
  place(at: ClimbPoint, epoch: number) {
    const { x, y } = at;
    Object.assign(this, { x, y, before: { x, y }, grounded: true, onHead: false, ride: -1, ledge: false, dir: 0, onUs: false, epoch, target: undefined, off: { x: 0, y: 0 } });
    this.buffer = new TickBuffer();
  }

  receive(report: ClimbReport, now: number) {
    if (report.epoch < this.epoch) return;
    if (report.epoch > this.epoch) this.place(report, report.epoch);
    this.buffer.push(report, now);
  }

  /** One step on. `us` = where our player is after this step, `clock` = the run's here. */
  step(now: number, us: ClimbPlayer, index: 0 | 1, level: ClimbLevel, clock: number) {
    this.before = { x: this.x, y: this.y };
    const at = this.buffer.next(now);
    if (!at) return;
    const { from, to, k } = at;
    this.grounded = from.grounded;
    this.onHead = from.onHead;
    this.ledge = from.ledge;
    this.dir = from.dir;
    this.facing = from.facing;
    this.shown = from.tick;
    this.seen = from.seen ?? Infinity;
    // Both on each other's head: player 1 is the one who stays up (stepClimber).
    const onUs = from.onHead && !(us.onHead && index === 0);
    const mix = (a: number, b: number) => a + (b - a) * k;
    // On a platform they are shown where it is here, which is not where it was when they stood there.
    const platform = level.platforms[from.ride];
    const shift = (then: number) => {
      if (!platform) return { x: 0, y: 0 };
      const [was, is] = [climbMoverAt(platform, then), climbMoverAt(platform, clock)];
      return { x: is.x - was.x, y: is.y - was.y };
    };
    const [a, b] = [shift(from.clock), shift(to.clock)];
    const ride = platform && !onUs ? from.ride : -1;
    const target = onUs
      ? { x: us.x + (to.onHead ? mix(from.headX, to.headX) : from.headX), y: us.y - CLIMB_BODY_HEIGHT }
      : { x: mix(from.x + a.x, to.x + b.x), y: mix(from.y + a.y, to.y + b.y) };
    if (this.target && (onUs !== this.onUs || ride !== this.ride || Math.hypot(target.x - this.target.x, target.y - this.target.y) > JUMP_PX)) {
      this.off = { x: this.x - target.x, y: this.y - target.y };
    }
    this.off = Math.hypot(this.off.x, this.off.y) < 0.2 ? { x: 0, y: 0 } : { x: this.off.x * GLIDE, y: this.off.y * GLIDE };
    this.onUs = onUs;
    this.ride = ride;
    this.target = target;
    this.x = target.x + this.off.x;
    this.y = target.y + this.off.y;
  }
}

export class ClimbSim {
  private self?: ClimbPlayer;
  private friend?: Friend;
  private index: 0 | 1 = 0;
  private epoch = 0;
  /** Our player a step ago. */
  private before: ClimbPoint = { x: 0, y: 0 };
  /** On spikes: nothing moves until the server puts us back. */
  private lost = false;
  private level: ClimbLevel = CLIMB_LEVEL;
  private readonly course = new CourseClock();
  private gates = 0;
  private tick = 0;
  /** Our last step with a key held that leads away from the friend. */
  private pulled = -1;
  private reported = 0;
  /** Milliseconds not stepped yet, as of `at`. */
  private due = 0;
  private at = 0;
  private input: Readonly<ClimbInput> = CLIMB_NO_INPUT;
  /** Jump was pressed since the last step: a tap shorter than a step still jumps. */
  private tapped = false;

  constructor(
    private readonly sessionId: string,
    private readonly report: (report: ClimbReport) => void,
  ) {}

  /** The keys held now. */
  hold({ left, right, jump }: Readonly<ClimbInput>) {
    if (jump && !this.input.jump) this.tapped = true;
    this.input = { left, right, jump };
  }

  /** ServerEvents.MiniGameFriend. */
  receive(report: ClimbReport, now: number) {
    this.friend?.receive(report, now);
  }

  /** Play up to `now` (ms). `connected` = our own connection is up. Call every frame, before drawing. */
  update(now: number, state: ClimbRoomState, connected = true) {
    const elapsed = Math.min(MAX_FRAME_MS, Math.max(0, now - this.at));
    this.at = now;
    const { game, first, second, rope, finished, paused, level, clock, gates } = state.minigame;
    const me = state.players.get(this.sessionId);
    if (!game || !me || (this.sessionId !== first && this.sessionId !== second)) {
      this.self = this.friend = undefined;
      return;
    }
    this.index = this.sessionId === first ? 0 : 1;
    this.level = getClimbLevel(level) ?? CLIMB_LEVEL;
    this.gates = gates;
    this.course.hear(clock, now);
    if (!this.self || me.teleportSeq !== this.epoch) this.place(me);
    this.syncFriend(this.index === 0 ? second : first, state);
    if (paused) this.course.rest();
    if (paused || !connected) return;

    this.due += elapsed;
    while (this.due >= STEP_MS) {
      this.due -= STEP_MS;
      this.step(now - this.due, rope, finished);
    }
    // Also while standing still or on spikes: the friend's playback needs an even stream, the server the last place.
    if (!finished && this.tick - this.reported >= REPORT_TICKS) this.send();
  }

  private place(me: { x: number; y: number; direction: string; teleportSeq: number }) {
    const at = local(me);
    this.self = climberAt(at, this.input.jump);
    this.self.facing = me.direction === "left" ? "left" : "right";
    this.before = at;
    this.epoch = me.teleportSeq;
    this.lost = this.tapped = false;
  }

  private syncFriend(sessionId: string, { players }: ClimbRoomState) {
    const player = players.get(sessionId);
    const known = this.friend?.sessionId === sessionId;
    if (!known) this.friend = new Friend(sessionId);
    if (player && (!known || player.teleportSeq > this.friend!.epoch)) this.friend!.place(local(player), player.teleportSeq);
  }

  private step(now: number, rope: boolean, finished: boolean) {
    const self = this.self!;
    const friend = this.friend!;
    this.tick++;
    this.course.step(now);
    const { now: clock, before } = this.course;
    this.before = { x: self.x, y: self.y };
    const still = finished || this.lost;
    // Whoever is stood on moves first.
    const ridden = friend.onUs;
    if (!ridden) friend.step(now, self, this.index, this.level, clock);
    if (!still) {
      const input = this.tapped ? { ...this.input, jump: true } : this.input;
      this.tapped = false;
      friend.unaware = friend.seen <= this.pulled;
      stepClimber(self, input, friend, ridden ? friend : friend.before, this.index, rope, this.level, { clock, before, gates: this.gates });
      if (self.pulling) this.pulled = this.tick;
      this.lost = isClimberLost(self, this.level, clock);
    }
    if (ridden) friend.step(now, self, this.index, this.level, clock);
  }

  private send() {
    const { x, y, vx, vy, facing, grounded, onHead, ride, ledge } = this.self!;
    this.reported = this.tick;
    this.report({
      tick: this.tick,
      epoch: this.epoch,
      clock: this.course.now,
      x,
      y,
      vx,
      vy,
      facing,
      grounded,
      onHead,
      ride,
      ledge: !!ledge,
      dir: climbDirection(this.input),
      headX: onHead ? x - this.friend!.x : 0,
      seen: this.friend!.shown,
    });
  }

  /** The run's clock between the last two steps: draw platforms and saws by it (climbMoverAt). */
  get clock(): number {
    const { now, before } = this.course;
    return before + (now - before) * (this.due / STEP_MS);
  }

  /** Somebody between the last two steps; undefined = not in the game. */
  drawn(sessionId: string): ClimbDrawn | undefined {
    const { self, friend } = this;
    if (!self || !friend) return undefined;
    const ours = sessionId === this.sessionId;
    if (!ours && sessionId !== friend.sessionId) return undefined;
    const [who, before] = ours ? [self, this.before] : [friend, friend.before];
    const k = this.due / STEP_MS;
    const { facing, grounded, onHead } = who;
    return { x: before.x + (who.x - before.x) * k, y: before.y + (who.y - before.y) * k, facing, grounded, onHead };
  }
}

const local = ({ x, y }: ClimbPoint): ClimbPoint => ({ x: x - MINIGAME.x, y: y - MINIGAME.y });
