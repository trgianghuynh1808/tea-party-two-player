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
// There every client tells what its own player did on which of its 60 steps a second. Played back on that rhythm the
// movement is as smooth as it was made, however unevenly the network brings it, at the price of a delay.

const TICK_MS = 1000 / 60;
/** The delay on top of the quickest way through the network, by how uneven the last reports were. */
export const MIN_BUFFER_MS = 80;
export const MAX_BUFFER_MS = 200;
/** Reports are up to this far apart (two steps, now and then three). */
const REPORT_GAP_MS = 50;
/** How uneven they are is judged by the reports of this long. */
const JITTER_WINDOW_MS = 2000;
/** This much later than the others: the sender stood still for a while (hidden tab, pause), their clock is a new one. */
const NEW_CLOCK_MS = 400;
/** Playback runs a little faster or slower to get where it should be; only this far behind it jumps. */
const MAX_BEHIND_TICKS = 30;
const [SLOWEST, FASTEST] = [0.7, 1.3];

/** Reports of the other player, played back by the sender's step count. */
export class TickBuffer<T extends { tick: number }> {
  private samples: T[] = [];
  /** Arrival time minus the sender's step time, of the latest reports. */
  private arrivals: { at: number; offset: number }[] = [];
  /** The sender's step shown now. */
  private play = 0;

  push(sample: T, now: number) {
    const last = this.samples[this.samples.length - 1];
    if (last && sample.tick <= last.tick) return;
    if (!last) this.play = sample.tick;
    this.samples.push(sample);
    const offset = now - sample.tick * TICK_MS;
    if (this.arrivals.length && offset > this.quickest() + NEW_CLOCK_MS) this.arrivals = [];
    this.arrivals.push({ at: now, offset });
    while (this.arrivals[0].at < now - JITTER_WINDOW_MS) this.arrivals.shift();
  }

  private quickest(): number {
    return Math.min(...this.arrivals.map((a) => a.offset));
  }

  get delayMs(): number {
    const uneven = Math.max(...this.arrivals.map((a) => a.offset)) - this.quickest();
    return Math.min(MAX_BUFFER_MS, Math.max(MIN_BUFFER_MS, uneven + REPORT_GAP_MS));
  }

  /**
   * One step later: between which two reports the sender is now, `k` of the way (0..1). Never goes back, and stays at
   * the last report when there is no newer one.
   */
  next(now: number): { from: T; to: T; k: number } | undefined {
    const { samples } = this;
    if (!samples.length) return undefined;
    const behind = (now - this.quickest() - this.delayMs) / TICK_MS - this.play;
    this.play += behind > MAX_BEHIND_TICKS ? behind : Math.min(FASTEST, Math.max(SLOWEST, 1 + behind * 0.05));
    this.play = Math.min(this.play, samples[samples.length - 1].tick);
    while (samples.length > 1 && samples[1].tick <= this.play) samples.shift();
    const [from, to = from] = samples;
    return { from, to, k: to === from ? 0 : Math.max(0, (this.play - from.tick) / (to.tick - from.tick)) };
  }
}
