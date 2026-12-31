// The mini game gate: the list of games, and the rules and course of "Leo núi buộc dây", a side-view climb
// for exactly 2 players. Pure: the server steps it at a fixed 1/60 s, the client only draws the result.
//
// Coordinates are local to the mini game area: x from its left edge, y down. A player's (x, y) is the middle of
// the soles, the body reaches CLIMB_BODY_HALF_WIDTH to each side and CLIMB_BODY_HEIGHT up.

export type MiniGameId = "rope_climb";

export interface MiniGameDef {
  id: MiniGameId;
  name: string;
  description: string;
  /** Exactly this many people play. */
  players: number;
}

/** The games offered at the gate, in order. */
export const MINI_GAMES: readonly MiniGameDef[] = [
  {
    id: "rope_climb",
    name: "Leo núi buộc dây",
    description: "Đứng lên đầu nhau, buộc dây kéo bạn lên vách và cùng chạm cờ đích.",
    players: 2,
  },
];

export function getMiniGame(id: unknown): MiniGameDef | undefined {
  return MINI_GAMES.find((g) => g.id === id);
}

export const CLIMB_WIDTH = 2400;
export const CLIMB_HEIGHT = 600;

export const CLIMB_TICK_RATE = 60;
/** Seconds per `stepClimb`. */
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

/** Between the two players' (x, y). */
export const CLIMB_ROPE_LENGTH = 160;
/** The rope can only be tied within this distance. */
export const CLIMB_ROPE_TIE_RANGE = 150;
/** The rope lifts or drags somebody at most this far per tick; whoever pulls harder is held back. */
const ROPE_PULL_STEP = 200 / CLIMB_TICK_RATE;
/** Someone hanging with the soles at most this far below an edge climbs onto it by pressing towards it. */
export const CLIMB_LEDGE_REACH = 24;
const CLIMB_UP_STEP = 190 / CLIMB_TICK_RATE;

const EPS = 1e-6;

export interface ClimbRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClimbPoint {
  x: number;
  y: number;
}

export interface ClimbLevel {
  solids: readonly ClimbRect[];
  spikes: readonly ClimbRect[];
  /** Where both start; the player at index 0 a little left of it, the other a little right. */
  spawn: ClimbPoint;
  /** Left to right. One counts once both players have touched it (not necessarily together). */
  checkpoints: readonly ClimbPoint[];
  /** Foot of the finish flag; both must be there at the same time. */
  flag: ClimbPoint;
}

const box = (x: number, y: number, width: number, height: number): ClimbRect => ({ x, y, width, height });
/** Ground from `left` to `right` with its surface at `top`, down to the bottom of the area. */
const ground = (left: number, right: number, top: number) => box(left, top, right - left, CLIMB_HEIGHT - top);

/** Both cliffs (x 560 and 1900) are 120 high: over one jump (90, or 114 with a ledge grab), under a jump from a head (134). */
export const CLIMB_LEVEL: ClimbLevel = {
  solids: [
    ground(0, 560, 520),
    box(280, 480, 80, 40),
    // First cliff.
    ground(560, 1000, 400),
    ground(1000, 1100, 580),
    ground(1100, 1340, 400),
    // Two hops over spikes, with a pillar in between.
    ground(1340, 1430, 580),
    ground(1430, 1510, 440),
    ground(1510, 1600, 580),
    ground(1600, 1900, 480),
    // Second cliff.
    ground(1900, 2140, 360),
    ground(2140, CLIMB_WIDTH, 400),
  ],
  spikes: [box(1000, 560, 100, 20), box(1340, 560, 90, 20), box(1510, 560, 90, 20), box(1700, 464, 40, 16)],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 1200, y: 400 }],
  flag: { x: 2320, y: 400 },
};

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
  /** Off the ground with the rope tight. */
  hanging: boolean;
  /** Climbing over an edge: where the soles will be. */
  ledge?: ClimbPoint;
  /** Internal: jump key last tick, and ticks left to still jump. */
  jumpHeld: boolean;
  coyote: number;
  jumpBuffer: number;
}

export type ClimbPair<T> = [T, T];

export interface ClimbState {
  players: ClimbPair<ClimbPlayer>;
  /** Tied together. */
  rope: boolean;
  /** 0 = the start, n = `checkpoints[n - 1]`. */
  checkpoint: number;
  /** Furthest checkpoint each player touched, same numbering. */
  reached: ClimbPair<number>;
  /** Times both were put back to the checkpoint (they jump there: do not interpolate when it changes). */
  respawns: number;
  /** Steps played; stops at the finish. */
  ticks: number;
  finished: boolean;
}

export function climbRespawnPoint(checkpoint: number, index: 0 | 1, level: ClimbLevel = CLIMB_LEVEL): ClimbPoint {
  const at = level.checkpoints[checkpoint - 1] ?? level.spawn;
  return { x: at.x + (index === 0 ? -RESPAWN_OFFSET : RESPAWN_OFFSET), y: at.y };
}

function playerAt(at: ClimbPoint, jumpHeld = false): ClimbPlayer {
  return {
    x: at.x,
    y: at.y,
    vx: 0,
    vy: 0,
    facing: "right",
    grounded: true,
    onHead: false,
    hanging: false,
    ledge: undefined,
    jumpHeld,
    coyote: 0,
    jumpBuffer: 0,
  };
}

export function newClimb(level: ClimbLevel = CLIMB_LEVEL): ClimbState {
  return {
    players: [playerAt(climbRespawnPoint(0, 0, level)), playerAt(climbRespawnPoint(0, 1, level))],
    rope: false,
    checkpoint: 0,
    reached: [0, 0],
    respawns: 0,
    ticks: 0,
    finished: false,
  };
}

export function climbTimeMs(state: ClimbState): number {
  return Math.round((state.ticks * 1000) / CLIMB_TICK_RATE);
}

function distance(state: ClimbState): number {
  const [a, b] = state.players;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function canTieRope(state: ClimbState): boolean {
  return !state.finished && !state.rope && distance(state) <= CLIMB_ROPE_TIE_RANGE;
}

/** Either player ties or unties. Returns whether anything changed. */
export function toggleClimbRope(state: ClimbState): boolean {
  if (state.finished) return false;
  if (!state.rope && !canTieRope(state)) return false;
  state.rope = !state.rope;
  return true;
}

/** Advances the game by CLIMB_STEP, changing `state` in place. Does nothing once finished. */
export function stepClimb(state: ClimbState, inputs: Readonly<ClimbPair<Readonly<ClimbInput>>>, level: ClimbLevel = CLIMB_LEVEL): void {
  if (state.finished) return;
  state.ticks++;
  const before: ClimbPair<ClimbPoint> = [pointOf(state.players[0]), pointOf(state.players[1])];

  // Whoever is stood on moves first and takes the other along.
  const first = state.players[0].onHead ? 1 : 0;
  for (const i of [first, 1 - first] as const) {
    const p = state.players[i];
    const other = state.players[1 - i];
    if (p.onHead) {
      const from = before[1 - i];
      moveX(p, other.x - from.x, level);
      moveY(p, other.y - from.y, level);
    }
    movePlayer(p, inputs[i], other, before[1 - i].y, level);
  }

  for (const p of state.players) p.hanging = false;
  if (state.rope) {
    applyRope(state, inputs, before, level);
    const tight = distance(state) >= CLIMB_ROPE_LENGTH - 2;
    state.players.forEach((p, i) => {
      p.hanging = tight && !p.grounded && !p.ledge;
      if (p.hanging) grabLedge(p, inputs[i], state.players[1 - i], level);
    });
  }

  if (state.players.some((p) => p.y - CLIMB_BODY_HEIGHT > CLIMB_HEIGHT || level.spikes.some((s) => touchesSpikes(p, s)))) {
    respawn(state, level);
    return;
  }

  state.players.forEach((p, i) => {
    level.checkpoints.forEach((c, n) => {
      if (touchesPost(p, c)) state.reached[i] = Math.max(state.reached[i], n + 1);
    });
  });
  state.checkpoint = Math.min(...state.reached);
  state.finished = state.players.every((p) => touchesPost(p, level.flag));
}

const pointOf = (p: ClimbPoint): ClimbPoint => ({ x: p.x, y: p.y });

function directionOf(input: Readonly<ClimbInput>): number {
  return (input.right ? 1 : 0) - (input.left ? 1 : 0);
}

function approach(value: number, target: number, by: number): number {
  return value < target ? Math.min(target, value + by) : Math.max(target, value - by);
}

function movePlayer(p: ClimbPlayer, input: Readonly<ClimbInput>, other: ClimbPlayer, otherYBefore: number, level: ClimbLevel) {
  const dir = directionOf(input);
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
  } else if (!input.jump && p.vy < -JUMP_CUT_SPEED) {
    p.vy = -JUMP_CUT_SPEED;
  }
  const vyBefore = p.vy;
  p.vy = Math.min(CLIMB_FALL_SPEED, p.vy + GRAVITY * CLIMB_STEP);

  const dx = p.vx * CLIMB_STEP;
  if (Math.abs(moveX(p, dx, level) - dx) > EPS) p.vx = 0;

  const from = p.y;
  // The mean speed of the tick, so that a jump is exactly CLIMB_JUMP_HEIGHT high.
  const dy = ((vyBefore + p.vy) / 2) * CLIMB_STEP;
  const blocked = Math.abs(moveY(p, dy, level) - dy) > EPS;
  p.grounded = blocked && dy > 0;
  p.onHead = false;
  if (blocked) p.vy = 0;

  // The other's head only holds from above, so players can walk past and jump up through each other.
  const head = other.y - CLIMB_BODY_HEIGHT;
  const headBefore = Math.max(head, otherYBefore - CLIMB_BODY_HEIGHT);
  if (dy > 0 && !other.onHead && Math.abs(p.x - other.x) < 2 * CLIMB_BODY_HALF_WIDTH - 2 && from <= headBefore + EPS && p.y >= head) {
    p.y = head;
    p.vy = 0;
    p.grounded = true;
    p.onHead = true;
  }
}

/** Moves sideways up to the first wall or the border of the area; returns how far it got. */
function moveX(p: ClimbPlayer, dx: number, level: ClimbLevel): number {
  const from = p.x;
  let to = Math.min(CLIMB_WIDTH - CLIMB_BODY_HALF_WIDTH, Math.max(CLIMB_BODY_HALF_WIDTH, from + dx));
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

function grabLedge(p: ClimbPlayer, input: Readonly<ClimbInput>, other: ClimbPlayer, level: ClimbLevel) {
  const dir = directionOf(input);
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

/** Keeps the two within CLIMB_ROPE_LENGTH: whoever stands holds, whoever hangs follows. */
function applyRope(state: ClimbState, inputs: Readonly<ClimbPair<Readonly<ClimbInput>>>, before: ClimbPair<ClimbPoint>, level: ClimbLevel) {
  const excess = distance(state) - CLIMB_ROPE_LENGTH;
  if (excess <= EPS) return;
  const { players } = state;

  /** The player the rope moves, or undefined for both alike. */
  let moved: 0 | 1 | undefined;
  const holds = players.map((p) => p.grounded || !!p.ledge);
  if (holds[0] !== holds[1]) {
    moved = holds[0] ? 1 : 0;
  } else if (holds[0]) {
    // Both stand: the one walking away drags the other, unless that one walks away as well.
    const away = players.map((p, i) => !p.ledge && directionOf(inputs[i]) * (p.x - players[1 - i].x) > 0);
    if (away[0] !== away[1]) moved = away[0] ? 1 : 0;
    if (players[0].ledge && !players[1].ledge) moved = 1;
    if (players[1].ledge && !players[0].ledge) moved = 0;
  }

  if (moved === undefined) {
    pull(players[0], before[0], players[1], CLIMB_ROPE_LENGTH + excess / 2, level);
    pull(players[1], before[1], players[0], CLIMB_ROPE_LENGTH, level);
    pull(players[0], before[0], players[1], CLIMB_ROPE_LENGTH, level);
    return;
  }
  const holder = moved === 0 ? 1 : 0;
  pull(players[moved], before[moved], players[holder], CLIMB_ROPE_LENGTH, level);
  // What the other could not follow, the holder has to give back.
  if (!players[holder].ledge) pull(players[holder], before[holder], players[moved], CLIMB_ROPE_LENGTH, level);
}

/** Brings `p` within `length` of `to`: along the ground when standing, else straight towards it; up a wall that is in the way. */
function pull(p: ClimbPlayer, before: ClimbPoint, to: ClimbPlayer, length: number, level: ClimbLevel) {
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

function touchesPost(p: ClimbPoint, post: ClimbPoint): boolean {
  return Math.abs(p.x - post.x) <= TOUCH_HALF_WIDTH && p.y <= post.y + EPS && p.y >= post.y - TOUCH_HEIGHT;
}

/** Both go back to the checkpoint; the rope stays as it is. */
function respawn(state: ClimbState, level: ClimbLevel) {
  state.players.forEach((p, i) => {
    Object.assign(p, playerAt(climbRespawnPoint(state.checkpoint, i as 0 | 1, level), p.jumpHeld));
  });
  state.respawns++;
}
