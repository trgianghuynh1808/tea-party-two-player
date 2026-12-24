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
