import { PLAYER_SPEED } from "@boba/shared";

/**
 * Remote players are drawn this far in the past so there are always two snapshots to interpolate between,
 * which hides uneven packet arrival on high-latency connections.
 */
export const REMOTE_INTERP_DELAY_MS = 120;

/** Positions that arrive bunched up (the network stalled) are walked through at most this much faster than walking... */
const CATCH_UP = 1.25;
/** ...and at most this much later than usual, so a player is never drawn more than 200 ms behind what we know. */
const MAX_EXTRA_DELAY_MS = 80;

export interface PositionSample {
  t: number;
  x: number;
  y: number;
}

/** A position came in at `now`. */
export function pushSample(samples: PositionSample[], now: number, x: number, y: number) {
  const last = samples[samples.length - 1];
  if (last && last.x === x && last.y === y) return;
  // Already drawn at the old spot, standing or for want of news: go on from there, or the time since `last` would be skipped in one frame.
  if (last && last.t < now - REMOTE_INTERP_DELAY_MS) samples.push({ t: now - REMOTE_INTERP_DELAY_MS, x: last.x, y: last.y });
  const from = samples[samples.length - 1];
  const arrive = from ? Math.max(now, from.t + ((Math.hypot(x - from.x, y - from.y) / PLAYER_SPEED) * 1000) / CATCH_UP) : now;
  const latest = Math.max(from?.t ?? now, now + MAX_EXTRA_DELAY_MS);
  if (arrive > latest) {
    // Too much to catch up on: hurry evenly over everything not drawn yet instead of jumping at the end.
    const ahead = samples.filter((s) => s.t >= now - REMOTE_INTERP_DELAY_MS);
    const start = ahead[0]?.t ?? latest;
    for (const s of ahead) s.t = start + ((s.t - start) * (latest - start)) / (arrive - start);
  }
  samples.push({ t: Math.min(arrive, latest), x, y });
}

/** Where to draw the player at `renderAt`; forgets the samples it no longer needs. */
export function positionAt(samples: PositionSample[], renderAt: number): { x: number; y: number } | undefined {
  // Drop snapshots that are fully behind the render time, keeping one to interpolate from.
  while (samples.length >= 2 && samples[1].t <= renderAt) samples.shift();
  const [a, b] = samples;
  if (!b || renderAt <= a.t) return a;
  const k = (renderAt - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

// ---------------------------------------------------------------- Mini game
//
// There the server moves everybody at 60 steps a second and tells about it every ~33 ms, one's own player included. So
// the delay is shorter, and nothing is known of a top speed: somebody jumping or falling is far faster than walking.

export const MINIGAME_INTERP_DELAY_MS = 80;
/** The server sends positions this far apart; they arrive less evenly. */
const SNAPSHOT_MS = 1000 / 30;
/** How much of the difference between that rhythm and the real arrival is made up for with each position. */
const SNAPSHOT_CATCH_UP = 0.1;
/** Further off than this, the rhythm starts again. */
const SNAPSHOT_MAX_DRIFT_MS = 50;
/** Without news for longer than this, the player stood still until just before the news. */
const SNAPSHOT_GAP_MS = 90;

/** pushSample for the mini game: a position the server computed came in at `now`. */
export function pushSnapshot(samples: PositionSample[], now: number, x: number, y: number) {
  const last = samples[samples.length - 1];
  if (!last) return void samples.push({ t: now, x, y });
  if (last.x === x && last.y === y) return;
  if (now - last.t > SNAPSHOT_GAP_MS) samples.push({ t: now - SNAPSHOT_MS, x: last.x, y: last.y });
  const from = samples[samples.length - 1].t;
  const due = from + SNAPSHOT_MS;
  const late = now - due;
  const t = Math.abs(late) > SNAPSHOT_MAX_DRIFT_MS ? now : due + late * SNAPSHOT_CATCH_UP;
  samples.push({ t: Math.max(from + 1, t), x, y });
}
