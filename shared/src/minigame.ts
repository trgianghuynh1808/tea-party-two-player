// The mini game gate: the list of games, and the rules of "Leo núi buộc dây", a side-view climb for exactly 2 players
// (its courses: minigameLevels.ts). Pure. Each client moves its own player with `stepClimber` at a fixed 1/60 s and tells about it
// (ClimbReport); the server checks and passes that on, and referees with `judgeClimb`. A step sees the friend as they
// were some 100-300 ms ago, so nothing here may need both players to agree on the same moment.
//
// Coordinates are local to the mini game area: x from its left edge, y down. A player's (x, y) is the middle of
// the soles, the body reaches CLIMB_BODY_HALF_WIDTH to each side and CLIMB_BODY_HEIGHT up.
//
// Platforms and saws move by the run's clock (the server's, `state.minigame.clock`). Every client runs its own
// copy of it, a little behind the server's, and says in its reports what it showed: touching a saw is judged by that, and
// somebody on a platform is drawn on that platform wherever it is on the friend's screen.
import {
  CLIMB_HEIGHT,
  CLIMB_LEVEL,
  climbCourse,
  climbMoverAt,
  isClimbGateOpen,
  isOnClimbButton,
  type ClimbLevel,
  type ClimbLevelId,
  type ClimbPoint,
  type ClimbRect,
} from "./minigameLevels";

export * from "./minigameLevels";

export type MiniGameId = "rope_climb";

/** Best times in the rope climb, by ClimbLevelId: milliseconds. Not in there = never finished. Saved with the host's shop. */
export type ClimbBest = Readonly<Record<string, number>>;

/** Of a save. Levels not known here stay: they can be from a newer version. */
export function sanitizeClimbBest(raw: unknown): ClimbBest {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const good = Object.entries(raw).filter(([id, ms]) => /^[a-z][a-z0-9_]{0,23}$/.test(id) && Number.isSafeInteger(ms) && ms > 0);
  return Object.fromEntries(good.slice(0, 64));
}

/** The better time of each level. */
export function mergeClimbBest(a: ClimbBest, b: ClimbBest): ClimbBest {
  const best: Record<string, number> = { ...a };
  for (const [id, ms] of Object.entries(b)) best[id] = Math.min(ms, best[id] ?? ms);
  return best;
}

export interface MiniGameDef {
  id: MiniGameId;
  name: string;
  description: string;
  /** Exactly this many people play. */
  players: number;
}

/** The MiniGameMessage that invites. Older servers ignore `to`; they have rooms of two. */
export interface MiniGameInvite {
  action: "invite";
  game: MiniGameId;
  level?: ClimbLevelId;
  /** Session id of the player asked. Needed from three people on; without it the only other one is asked. */
  to?: string;
}

/** The games offered at the gate, in order. */
export const MINI_GAMES: readonly MiniGameDef[] = [
  {
    id: "rope_climb",
    name: "Leo núi buộc dây",
    description: "Đứng lên đầu nhau, buộc dây kéo bạn lên vách và cùng chạm cúp đích.",
    players: 2,
  },
];

/**
 * How the two sides talk about a running game. Goes up when they could not play with the version before: client
 * (JoinOptions.minigame) and server (`state.minigame.protocol`) are deployed apart, and without the same number on
 * both sides there is no gate. 3 = levels, moving things, gates (2 = one course; 1, `true` = the server moved both players).
 */
export const MINIGAME_PROTOCOL = 3;

/** Whether the server behind `state.minigame` (undefined on servers from before it) has mini games this client can play. */
export function hasMiniGames(minigame: { protocol?: number } | undefined): boolean {
  return minigame?.protocol === MINIGAME_PROTOCOL;
}

export function getMiniGame(id: unknown): MiniGameDef | undefined {
  return MINI_GAMES.find((g) => g.id === id);
}

export const CLIMB_TICK_RATE = 60;
/** Seconds per `stepClimber`. */
export const CLIMB_STEP = 1 / CLIMB_TICK_RATE;

export const CLIMB_BODY_HALF_WIDTH = 12;
export const CLIMB_BODY_HEIGHT = 44;

/**
 * Pixels per second. Sideways nobody is faster on their own or on the rope (200), only while also being carried
 * on a head (twice that); up and down it is up to about CLIMB_FALL_SPEED.
 */
export const CLIMB_RUN_SPEED = 190;
export const CLIMB_FALL_SPEED = 560;
const GRAVITY = 1400;
/** A full jump lifts the soles this far; letting go early makes it lower. */
export const CLIMB_JUMP_HEIGHT = 90;
const JUMP_SPEED = Math.sqrt(2 * GRAVITY * CLIMB_JUMP_HEIGHT);
/** Upward speed left once the jump key is let go. */
const JUMP_CUT_SPEED = 180;
const GROUND_ACCEL = 1800;
const AIR_ACCEL = 1100;
/** Sideways slowdown in the air without input: low, so that somebody on the rope swings. */
const AIR_DRAG = 250;
/** Still jumps this many ticks after walking off an edge / when pressed this many ticks before landing. */
const COYOTE_TICKS = 5;
const JUMP_BUFFER_TICKS = 6;

/** Whoever stands on the ground steps up onto a platform at most this much higher: under a lift nobody is left behind. */
const PLATFORM_STEP = 10;
/** A spring also throws somebody whose middle is this far beside it. */
const SPRING_SLACK = 4;

/** Between the two players' (x, y). */
export const CLIMB_ROPE_LENGTH = 160;
/**
 * How much further whoever pulls may get from the other. They see the other late: held at the rope's length, they
 * could never pull anybody. The pulled one goes back to CLIMB_ROPE_LENGTH.
 */
export const CLIMB_ROPE_STRETCH = 60;
/** The rope can only be tied within this distance. */
export const CLIMB_ROPE_TIE_RANGE = 150;
/** The rope lifts or drags somebody at most this far per tick; one tick's share of 200 px/s, a little more than running. */
const ROPE_PULL_STEP = 200 / CLIMB_TICK_RATE;
/**
 * Share of what is too much that is taken back per tick. Both act on an old picture of each other: once both have let
 * go of a rope they pulled at, and (slower, neither knows how far the other gives in) while both still pull.
 */
const ROPE_YIELD_EASE = 0.12;
const ROPE_TUG_EASE = 0.015;
/** Both together a little less than all of it: too long is made up for later, too short is not. */
const ROPE_YIELD_SHARE = 0.35;
/** Someone hanging with the soles at most this far below an edge climbs onto it by pressing towards it. */
export const CLIMB_LEDGE_REACH = 24;
const CLIMB_UP_STEP = 190 / CLIMB_TICK_RATE;

const EPS = 1e-6;

/** A gate stays open this long after the last button under it was let go: enough to hop over something. */
export const CLIMB_GATE_LINGER_MS = 900;
/** A bridge also stays while somebody is at most this far above it. */
const BRIDGE_HEADROOM = 140;

/** What of the course changes during a run, in one step. */
export interface ClimbMoment {
  /** The run's clock (ms) now and a step ago. */
  clock: number;
  before: number;
  /** Bit i = gate i is open. */
  gates: number;
}
const START: Readonly<ClimbMoment> = { clock: 0, before: 0, gates: 0 };

/** Half width / height of the zone around a checkpoint or the flag. */
const TOUCH_HALF_WIDTH = 30;
const TOUCH_HEIGHT = 80;
/** Players come back this far to either side of the checkpoint. */
const RESPAWN_OFFSET = 18;

export interface ClimbInput {
  left: boolean;
  right: boolean;
  /** Held. A new jump needs a new press. */
  jump: boolean;
}

export const CLIMB_NO_INPUT: Readonly<ClimbInput> = { left: false, right: false, jump: false };

export interface ClimbPlayer {
  x: number;
  y: number;
  /** Pixels per second. */
  vx: number;
  vy: number;
  facing: "left" | "right";
  /** Standing on the ground or on the other player's head. */
  grounded: boolean;
  onHead: boolean;
  /** Standing on this one of the level's platforms, -1 = on none. */
  ride: number;
  /** On the way up from a spring: letting go of the jump key changes nothing. */
  sprung: boolean;
  /** Off the ground with the rope tight. */
  hanging: boolean;
  /** Climbing over an edge: where the soles will be. */
  ledge?: ClimbPoint;
  /** The friend walked away with the rope tight: keeps coming until it is slack again, even once they stop. */
  dragged: boolean;
  /** This tick's key leads away from the friend. */
  pulling: boolean;
  /**
   * Let go while the friend was seen pulling the other way, and they may have let go as well: where that was. Until it
   * is known, gives in by ROPE_YIELD_SHARE of what the rope is too long.
   */
  yieldFrom?: ClimbPoint;
  /** Both pulled: once both are seen to have stopped, player 2 takes up what is left. */
  tug: boolean;
  /** Internal: jump key last tick, and ticks left to still jump. */
  jumpHeld: boolean;
  coyote: number;
  jumpBuffer: number;
}

export type ClimbPair<T> = [T, T];

/** What a player's own step needs to know about the other one. */
export interface ClimbFriend extends ClimbPoint {
  grounded: boolean;
  onHead: boolean;
  /** The platform they stand on, -1 = none. */
  ride: number;
  /** Climbing over an edge. */
  ledge: boolean;
  /** Direction key held. */
  dir: number;
  /** What is seen of them is from before they saw us stop pulling. */
  unaware?: boolean;
}

/** What a client tells about its own player, some 30 times a second (Messages.MiniGameReport); passed on to the friend as it is. */
export interface ClimbReport extends Omit<ClimbFriend, "unaware"> {
  /** Steps the sender has made: spaces the reports evenly, however unevenly they arrive. */
  tick: number;
  /** The sender's Player.teleportSeq. The server ignores reports from before their last teleport (respawn, restart). */
  epoch: number;
  /** The run's clock (ms) as the sender showed it. */
  clock: number;
  vx: number;
  vy: number;
  facing: "left" | "right";
  /** On the friend's head: how far right of its middle. */
  headX: number;
  /** The friend's step (their `tick`) the sender was shown: tells the friend what this answers to. */
  seen?: number;
}

/** What the server keeps: where both are by their last reports, and how far they got. */
export interface ClimbState {
  players: ClimbPair<ClimbPoint>;
  /** The run's clock as each of them showed it there. */
  clocks: ClimbPair<number>;
  /** Bit i = gate i is open, and how long (ms) each still stays so. */
  gates: number;
  gateLeft: number[];
  /** Tied together. */
  rope: boolean;
  /** 0 = the start, n = `checkpoints[n - 1]`. */
  checkpoint: number;
  /** Furthest checkpoint each player touched, same numbering. */
  reached: ClimbPair<number>;
  /** Times both were put back to the checkpoint. */
  respawns: number;
  finished: boolean;
}

export function climbRespawnPoint(checkpoint: number, index: 0 | 1, level: ClimbLevel = CLIMB_LEVEL): ClimbPoint {
  const at = level.checkpoints[checkpoint - 1] ?? level.spawn;
  return { x: at.x + (index === 0 ? -RESPAWN_OFFSET : RESPAWN_OFFSET), y: at.y };
}

/** Standing still at `at`. With `jumpHeld` the jump key has to be let go first. */
export function climberAt(at: ClimbPoint, jumpHeld = false): ClimbPlayer {
  return {
    x: at.x,
    y: at.y,
    vx: 0,
    vy: 0,
    facing: "right",
    grounded: true,
    onHead: false,
    ride: -1,
    sprung: false,
    hanging: false,
    ledge: undefined,
    dragged: false,
    pulling: false,
    yieldFrom: undefined,
    tug: false,
    jumpHeld,
    coyote: 0,
    jumpBuffer: 0,
  };
}

export function newClimb(level: ClimbLevel = CLIMB_LEVEL): ClimbState {
  return {
    players: [climbRespawnPoint(0, 0, level), climbRespawnPoint(0, 1, level)],
    clocks: [0, 0],
    gates: 0,
    gateLeft: level.gates.map(() => 0),
    rope: false,
    checkpoint: 0,
    reached: [0, 0],
    respawns: 0,
    finished: false,
  };
}

const distance = (a: ClimbPoint, b: ClimbPoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function canTieRope(state: ClimbState): boolean {
  return !state.finished && !state.rope && distance(...state.players) <= CLIMB_ROPE_TIE_RANGE;
}

/** Either player ties or unties. Returns whether anything changed. */
export function toggleClimbRope(state: ClimbState): boolean {
  if (state.finished) return false;
  if (!state.rope && !canTieRope(state)) return false;
  state.rope = !state.rope;
  return true;
}

/**
 * Moves one player (number `index` + 1) by CLIMB_STEP, changing `p` in place. `friend` is where the other one is seen
 * now, `friendBefore` where they were seen a step ago: somebody on their head is taken along by the difference.
 * `moment` = the clock and the open gates.
 */
export function stepClimber(
  p: ClimbPlayer,
  input: Readonly<ClimbInput>,
  friend: Readonly<ClimbFriend>,
  friendBefore: Readonly<ClimbPoint>,
  index: 0 | 1,
  tied: boolean,
  level: ClimbLevel = CLIMB_LEVEL,
  moment: Readonly<ClimbMoment> = START,
): void {
  level = climbCourse(level, moment.gates);
  const before = pointOf(p);
  const carried = platformStep(p.ride, level, moment);
  if (p.ride >= 0) {
    moveX(p, carried.x, level);
    moveY(p, carried.y, level);
    if (p.yieldFrom) p.yieldFrom = { x: p.yieldFrom.x + carried.x, y: p.yieldFrom.y + carried.y };
  }
  if (p.onHead && friend.onHead && index === 1) {
    // Each landed on the other before hearing of it: player 1 stays up.
    p.onHead = false;
    p.grounded = false;
  }
  if (p.onHead) {
    moveX(p, friend.x - friendBefore.x, level);
    moveY(p, friend.y - friendBefore.y, level);
  }
  movePlayer(p, input, friend, friendBefore.y, level, moment, carried.x);

  p.hanging = false;
  p.pulling = climbDirection(input) * (p.x - friend.x) > 0;
  if (!tied) {
    p.dragged = false;
    p.yieldFrom = undefined;
    p.tug = false;
    return;
  }
  const onTheirs = platformStep(friend.ride, level, moment);
  const friendStill = friend.dir === 0 && Math.abs(friend.x - friendBefore.x - onTheirs.x) < 0.01;
  applyRope(p, friend, friendStill, index, before, level);
  p.hanging = !p.grounded && !p.ledge && distance(p, friend) >= CLIMB_ROPE_LENGTH - 2;
  if (p.hanging) grabLedge(p, input, friend, level);
}

/** How far platform `i` went in this step. */
function platformStep(i: number, { platforms }: ClimbLevel, { clock, before }: Readonly<ClimbMoment>): ClimbPoint {
  const platform = platforms[i];
  if (!platform) return { x: 0, y: 0 };
  const [from, to] = [climbMoverAt(platform, before), climbMoverAt(platform, clock)];
  return { x: to.x - from.x, y: to.y - from.y };
}

/** On spikes, at a saw (`clock` = the run's) or below the course: both have to go back. */
export function isClimberLost(p: ClimbPoint, level: ClimbLevel = CLIMB_LEVEL, clock = 0): boolean {
  if (p.y - CLIMB_BODY_HEIGHT > CLIMB_HEIGHT || level.spikes.some((s) => touchesSpikes(p, s))) return true;
  return level.saws.some((saw) => touchesSaw(p, climbMoverAt(saw, clock), saw.radius));
}

/** Somewhere a player can be: in the area and not inside the ground. Gates don't count (see climbCourse). */
export function isClimberPlace(p: ClimbPoint, level: ClimbLevel = CLIMB_LEVEL): boolean {
  if (p.x < CLIMB_BODY_HALF_WIDTH - 1 || p.x > level.width - CLIMB_BODY_HALF_WIDTH + 1) return false;
  if (p.y < -CLIMB_HEIGHT || p.y > CLIMB_HEIGHT + 2 * CLIMB_BODY_HEIGHT) return false;
  return !level.solids.some((s) => overlaps(p, s, 0.01));
}

/** The furthest a player gets in a tick: falling at full speed on the head of somebody who does the same, and some. */
export const CLIMB_MAX_STEP = (2.5 * CLIMB_FALL_SPEED) / CLIMB_TICK_RATE;

/**
 * After a player moved: sends both back when one is lost (true: `players` are their new places, the rope stays as it
 * is), counts checkpoints and sees them reach the flag.
 */
export function judgeClimb(state: ClimbState, level: ClimbLevel = CLIMB_LEVEL): boolean {
  if (state.finished) return false;
  if (state.players.some((p, i) => isClimberLost(p, level, state.clocks[i]))) {
    state.players = [climbRespawnPoint(state.checkpoint, 0, level), climbRespawnPoint(state.checkpoint, 1, level)];
    state.respawns++;
    return true;
  }
  state.players.forEach((p, i) => {
    level.checkpoints.forEach((c, n) => {
      if (touchesPost(p, c)) state.reached[i] = Math.max(state.reached[i], n + 1);
    });
  });
  state.checkpoint = Math.min(...state.reached);
  state.finished = state.players.every((p) => touchesPost(p, level.flag));
  return false;
}

/**
 * Opens and closes the gates by where the players stand, `ms` after the last call. A gate never closes on somebody: a door
 * waits until the doorway is free, a bridge until nobody is on it. Returns whether any changed.
 */
export function updateClimbGates(state: ClimbState, ms: number, level: ClimbLevel = CLIMB_LEVEL): boolean {
  let { gates } = state;
  level.gates.forEach((gate, i) => {
    const held = level.buttons.some((b, n) => b.gate === i && state.players.some((p) => isOnClimbButton(level, n, p)));
    state.gateLeft[i] = held ? CLIMB_GATE_LINGER_MS : Math.max(0, state.gateLeft[i] - ms);
    const room =
      gate.kind === "door"
        ? gate
        : { x: gate.x, y: gate.y - BRIDGE_HEADROOM, width: gate.width, height: BRIDGE_HEADROOM + gate.height };
    const open = state.gateLeft[i] > 0 || (isClimbGateOpen(gates, i) && state.players.some((p) => overlaps(p, room)));
    gates = open ? gates | (1 << i) : gates & ~(1 << i);
  });
  const changed = gates !== state.gates;
  state.gates = gates;
  return changed;
}

/** A client's report, checked for its form only; undefined = not one. */
export function parseClimbReport(raw: unknown): ClimbReport | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<keyof ClimbReport, unknown>;
  const { tick, epoch, clock, x, y, vx, vy, dir, headX, ride } = r;
  const numbers = { tick, epoch, clock, x, y, vx, vy, dir, headX } as Record<"tick" | "epoch" | "clock" | "x" | "y" | "vx" | "vy" | "dir" | "headX", number>;
  if (!Object.values(numbers).every(Number.isFinite) || !Number.isInteger(tick) || numbers.tick < 0) return undefined;
  return {
    ...numbers,
    dir: Math.sign(numbers.dir),
    headX: Math.min(2 * CLIMB_BODY_HALF_WIDTH, Math.max(-2 * CLIMB_BODY_HALF_WIDTH, numbers.headX)),
    facing: r.facing === "left" ? "left" : "right",
    grounded: r.grounded === true,
    onHead: r.onHead === true,
    ride: Number.isInteger(ride) && (ride as number) >= 0 ? (ride as number) : -1,
    ledge: r.ledge === true,
    ...(Number.isFinite(r.seen) ? { seen: r.seen as number } : {}),
  };
}

const pointOf = (p: ClimbPoint): ClimbPoint => ({ x: p.x, y: p.y });

export function climbDirection(input: Readonly<ClimbInput>): number {
  return (input.right ? 1 : 0) - (input.left ? 1 : 0);
}

function approach(value: number, target: number, by: number): number {
  return value < target ? Math.min(target, value + by) : Math.max(target, value - by);
}

function movePlayer(p: ClimbPlayer, input: Readonly<ClimbInput>, other: Readonly<ClimbFriend>, otherYBefore: number, level: ClimbLevel, moment: Readonly<ClimbMoment>, carriedX: number) {
  const dir = climbDirection(input);
  const { ride } = p;
  p.ride = -1;
  if (dir) p.facing = dir > 0 ? "right" : "left";
  p.jumpBuffer = input.jump && !p.jumpHeld ? JUMP_BUFFER_TICKS : Math.max(0, p.jumpBuffer - 1);
  p.jumpHeld = input.jump;

  if (p.ledge) {
    climbLedge(p, p.ledge);
    return;
  }

  p.vx = approach(p.vx, dir * CLIMB_RUN_SPEED, (p.grounded ? GROUND_ACCEL : dir ? AIR_ACCEL : AIR_DRAG) * CLIMB_STEP);
  p.coyote = p.grounded ? COYOTE_TICKS : Math.max(0, p.coyote - 1);
  if (p.jumpBuffer > 0 && p.coyote > 0) {
    p.vy = -JUMP_SPEED;
    p.jumpBuffer = 0;
    p.coyote = 0;
    // Off a moving platform with its speed, or it would be gone from below.
    p.vx = Math.min(CLIMB_RUN_SPEED, Math.max(-CLIMB_RUN_SPEED, p.vx + carriedX / CLIMB_STEP));
  } else if (!p.sprung && !input.jump && p.vy < -JUMP_CUT_SPEED) {
    p.vy = -JUMP_CUT_SPEED;
  }
  const vyBefore = p.vy;
  p.vy = Math.min(CLIMB_FALL_SPEED, p.vy + GRAVITY * CLIMB_STEP);
  if (p.vy >= 0) p.sprung = false;

  const dx = p.vx * CLIMB_STEP;
  if (Math.abs(moveX(p, dx, level) - dx) > EPS) p.vx = 0;

  const from = p.y;
  // The mean speed of the tick, so that a jump is exactly CLIMB_JUMP_HEIGHT high.
  const dy = ((vyBefore + p.vy) / 2) * CLIMB_STEP;
  const blocked = Math.abs(moveY(p, dy, level) - dy) > EPS;
  p.grounded = blocked && dy > 0;
  p.onHead = false;
  if (blocked) p.vy = 0;

  level.platforms.forEach((platform, i) => {
    const at = climbMoverAt(platform, moment.clock);
    // Like a head it only holds from above. Whoever stands on it has already been taken along.
    const top = ride === i ? at.y : climbMoverAt(platform, moment.before).y;
    const aside = Math.abs(p.x - at.x - platform.width / 2) - platform.width / 2;
    if (from > top + (p.grounded ? PLATFORM_STEP : EPS) || p.y < at.y || aside >= (p.grounded ? 0 : CLIMB_BODY_HALF_WIDTH)) return;
    p.y = at.y;
    p.vy = 0;
    p.grounded = true;
    p.ride = i;
  });

  const spring = p.grounded && p.ride < 0 && level.springs.find((s) => Math.abs(p.y - s.y) <= EPS && Math.abs(p.x - s.x - s.width / 2) <= s.width / 2 + SPRING_SLACK);
  if (spring) {
    p.vy = -Math.sqrt(2 * GRAVITY * spring.power);
    p.sprung = true;
    p.grounded = false;
    p.coyote = 0;
    p.jumpBuffer = 0;
    return;
  }

  // The other's head only holds from above, so players can walk past and jump up through each other.
  const head = other.y - CLIMB_BODY_HEIGHT;
  const headBefore = Math.max(head, otherYBefore - CLIMB_BODY_HEIGHT);
  if (dy > 0 && !other.onHead && Math.abs(p.x - other.x) < 2 * CLIMB_BODY_HALF_WIDTH - 2 && from <= headBefore + EPS && p.y >= head) {
    p.y = head;
    p.vy = 0;
    p.grounded = true;
    p.onHead = true;
    p.ride = -1;
  }
}

/** Moves sideways up to the first wall or the border of the area; returns how far it got. */
function moveX(p: ClimbPlayer, dx: number, level: ClimbLevel): number {
  const from = p.x;
  let to = Math.min(level.width - CLIMB_BODY_HALF_WIDTH, Math.max(CLIMB_BODY_HALF_WIDTH, from + dx));
  for (const s of level.solids) {
    if (p.y <= s.y + EPS || p.y - CLIMB_BODY_HEIGHT >= s.y + s.height - EPS) continue;
    const left = s.x - CLIMB_BODY_HALF_WIDTH;
    const right = s.x + s.width + CLIMB_BODY_HALF_WIDTH;
    if (dx > 0 && from <= left + EPS) to = Math.min(to, left);
    if (dx < 0 && from >= right - EPS) to = Math.max(to, right);
  }
  p.x = to;
  return to - from;
}

/** Moves up or down until the first floor or ceiling; returns how far it got. */
function moveY(p: ClimbPlayer, dy: number, level: ClimbLevel): number {
  const from = p.y;
  let to = from + dy;
  for (const s of level.solids) {
    if (p.x + CLIMB_BODY_HALF_WIDTH <= s.x + EPS || p.x - CLIMB_BODY_HALF_WIDTH >= s.x + s.width - EPS) continue;
    const under = s.y + s.height + CLIMB_BODY_HEIGHT;
    if (dy > 0 && from <= s.y + EPS) to = Math.min(to, s.y);
    if (dy < 0 && from >= under - EPS) to = Math.max(to, under);
  }
  p.y = to;
  return to - from;
}

/** Straight up the wall, then onto the edge. */
function climbLedge(p: ClimbPlayer, ledge: ClimbPoint) {
  p.vx = 0;
  p.vy = 0;
  p.grounded = false;
  p.onHead = false;
  if (p.y > ledge.y) {
    p.y = Math.max(ledge.y, p.y - CLIMB_UP_STEP);
    return;
  }
  p.x = approach(p.x, ledge.x, CLIMB_UP_STEP);
  if (p.x !== ledge.x) return;
  p.ledge = undefined;
  p.grounded = true;
}

function grabLedge(p: ClimbPlayer, input: Readonly<ClimbInput>, other: ClimbPoint, level: ClimbLevel) {
  const dir = climbDirection(input);
  if (!dir || other.y > p.y) return;
  for (const s of level.solids) {
    const below = p.y - s.y;
    const wall = dir > 0 ? s.x : s.x + s.width;
    if (below <= 0 || below > CLIMB_LEDGE_REACH || Math.abs(p.x + dir * CLIMB_BODY_HALF_WIDTH - wall) > 2) continue;
    // Half on the edge is enough to stand.
    const ledge = { x: wall, y: s.y };
    if (level.solids.some((o) => overlaps(ledge, o))) continue;
    p.ledge = ledge;
    p.vx = 0;
    p.vy = 0;
    p.hanging = false;
    return;
  }
}

/**
 * The rope's hold on `p`; the friend's client does the same for them. Whoever hangs or is dragged comes within
 * CLIMB_ROPE_LENGTH, whoever stands or pulls may get CLIMB_ROPE_STRETCH further: it takes a while until they see the
 * friend follow. With both in the air each takes half.
 *
 * After both pulled and let go, each still sees the other pull. Following all the way would bring them far too close,
 * so each first gives in by a part (`yieldFrom`). Once the friend is seen to know: still pulling = follow; else player
 * 2 takes up what is left, alone.
 */
function applyRope(p: ClimbPlayer, friend: Readonly<ClimbFriend>, friendStill: boolean, index: 0 | 1, before: ClimbPoint, level: ClimbLevel) {
  const excess = distance(p, friend) - CLIMB_ROPE_LENGTH;
  const friendPulls = !friend.ledge && friend.grounded && friend.dir * (friend.x - p.x) > 0;
  if (!p.grounded || !friend.grounded) {
    p.tug = false;
    p.yieldFrom = undefined;
  } else if (p.pulling) {
    p.yieldFrom = undefined;
    if (friendPulls && excess > 0) p.tug = true;
  } else if (friend.unaware) {
    if (friendPulls && !p.dragged && !p.yieldFrom) {
      p.yieldFrom = before;
      p.tug = true;
    }
  } else if (friendPulls) {
    p.yieldFrom = undefined;
  } else if (p.tug && friendStill) {
    p.tug = false;
    p.yieldFrom = undefined;
    if (index === 1) p.dragged = true;
  }
  if (excess <= 0.01 || p.pulling) p.dragged = false;
  else if (friendPulls && !p.yieldFrom) p.dragged = true;
  if (excess <= EPS || p.ledge) return;

  const friendHolds = friend.grounded || friend.ledge;
  let length = CLIMB_ROPE_LENGTH;
  if (p.yieldFrom) {
    length += Math.max(0, distance(p.yieldFrom, friend) - CLIMB_ROPE_LENGTH) * (1 - ROPE_YIELD_SHARE);
    length += Math.max(0, distance(p, friend) - length) * (1 - ROPE_YIELD_EASE);
  } else if (p.grounded && p.pulling && friendPulls) {
    length += CLIMB_ROPE_STRETCH;
    length += Math.max(0, distance(before, friend) - length) * (1 - ROPE_TUG_EASE);
  } else if (p.grounded && !(p.dragged && friendHolds)) length += CLIMB_ROPE_STRETCH;
  else if (!p.grounded && !friendHolds) length += excess / 2;
  pull(p, before, friend, length, level);
}

/** Brings `p` within `length` of `to`: along the ground when standing, else straight towards it; up a wall that is in the way. */
function pull(p: ClimbPlayer, before: ClimbPoint, to: ClimbPoint, length: number, level: ClimbLevel) {
  const dx = p.x - to.x;
  const dy = p.y - to.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= length + EPS) return;
  const standing = p.grounded;
  // Never faster than a pull step, unless the player's own movement this tick was.
  const maxX = Math.max(ROPE_PULL_STEP, Math.abs(p.x - before.x));
  const minY = Math.min(p.y, before.y - ROPE_PULL_STEP);
  const toX = (x: number) => moveX(p, Math.min(before.x + maxX, Math.max(before.x - maxX, x)) - p.x, level);
  const toY = (y: number) => {
    const step = Math.max(minY, y) - p.y;
    if (Math.abs(step) <= EPS) return;
    moveY(p, step, level);
    p.grounded = false;
    p.onHead = false;
    p.ride = -1;
  };

  if (standing && Math.abs(dy) < length) {
    toX(to.x + Math.sign(dx) * Math.sqrt(length * length - dy * dy));
  } else {
    toX(to.x + (dx / dist) * length);
    toY(to.y + (dy / dist) * length);
  }

  // A wall is in the way and the other is higher: up along it.
  const restX = p.x - to.x;
  if (Math.hypot(restX, p.y - to.y) > length + EPS && p.y > to.y) {
    toY(to.y + Math.sqrt(Math.max(0, length * length - restX * restX)));
  }

  if (p.grounded) return;
  // The rope stops movement away from the other, the rest stays as swing.
  const nx = dx / dist;
  const ny = dy / dist;
  const outward = p.vx * nx + p.vy * ny;
  if (outward > 0) {
    p.vx = Math.min(CLIMB_RUN_SPEED, Math.max(-CLIMB_RUN_SPEED, p.vx - outward * nx));
    p.vy -= outward * ny;
  }
}

function overlaps(p: ClimbPoint, r: ClimbRect, inset = EPS): boolean {
  return (
    p.x + CLIMB_BODY_HALF_WIDTH - inset > r.x &&
    p.x - CLIMB_BODY_HALF_WIDTH + inset < r.x + r.width &&
    p.y > r.y + EPS &&
    p.y - CLIMB_BODY_HEIGHT + inset < r.y + r.height
  );
}

/** A little forgiving at the sides. */
function touchesSpikes(p: ClimbPoint, spikes: ClimbRect): boolean {
  return overlaps(p, spikes, 4);
}

/** The nearest point of the body, a little forgiving as well. */
function touchesSaw(p: ClimbPoint, at: ClimbPoint, radius: number): boolean {
  const dx = Math.max(0, Math.abs(p.x - at.x) - CLIMB_BODY_HALF_WIDTH);
  const dy = Math.max(0, at.y - p.y, p.y - CLIMB_BODY_HEIGHT - at.y);
  return Math.hypot(dx, dy) < radius - 4;
}

function touchesPost(p: ClimbPoint, post: ClimbPoint): boolean {
  return Math.abs(p.x - post.x) <= TOUCH_HALF_WIDTH && p.y <= post.y + EPS && p.y >= post.y - TOUCH_HEIGHT;
}
