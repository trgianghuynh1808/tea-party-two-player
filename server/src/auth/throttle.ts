/** Limits on wrong tries: a few are free, then each one locks for twice as long as the one before. */
export interface ThrottleRule {
  /** Wrong tries before the first lock; the last of them locks. */
  free: number;
  /** The first lock. */
  lockMs: number;
  /** No lock is longer. */
  maxLockMs: number;
  /** The count starts over after this long without a wrong try. */
  forgetMs: number;
}

export interface Tries {
  count: number;
  lastAt: number;
  /** No try before this time. */
  lockedUntil: number;
}

export const NO_TRIES: Tries = { count: 0, lastAt: 0, lockedUntil: 0 };

/** Tries from storage; unreadable ones count as none. */
export function parseTries(raw: unknown): Tries {
  const t = (raw && typeof raw === "object" ? raw : {}) as Partial<Tries>;
  const ok = [t.count, t.lastAt, t.lockedUntil].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);
  return ok ? { count: t.count!, lastAt: t.lastAt!, lockedUntil: t.lockedUntil! } : NO_TRIES;
}

/** How long to wait before the next try; never longer than the longest lock, whatever a clock did. */
export const waitMs = (tries: Tries, rule: ThrottleRule, now: number): number =>
  Math.min(rule.maxLockMs, Math.max(0, tries.lockedUntil - now));

export function countTry(tries: Tries, rule: ThrottleRule, now: number): Tries {
  const count = (now - tries.lastAt > rule.forgetMs ? 0 : tries.count) + 1;
  const over = count - rule.free;
  const lock = over < 0 ? 0 : Math.min(rule.maxLockMs, rule.lockMs * 2 ** Math.min(over, 30));
  return { count, lastAt: now, lockedUntil: lock ? now + lock : 0 };
}

/** Networks remembered; the ones quiet for longest are forgotten first. */
const MAX_TRACKED = 10_000;

/** Tries per network address, in memory. */
export class AddressThrottle {
  /** Least recently used first. */
  private readonly tries = new Map<string, Tries>();

  constructor(
    private readonly rule: ThrottleRule,
    private readonly now: () => number,
  ) {}

  /**
   * Count a try before it is made, so that many at once can't slip through. Call `undo` when it was not a wrong one.
   * `waitMs` > 0: refused, nothing counted.
   */
  take(address: string): { waitMs: number; undo: () => void } {
    const before = this.tries.get(address) ?? NO_TRIES;
    const wait = waitMs(before, this.rule, this.now());
    if (wait > 0) return { waitMs: wait, undo: () => {} };
    const mine = countTry(before, this.rule, this.now());
    this.store(address, mine);
    let undone = false;
    return {
      waitMs: 0,
      undo: () => {
        const current = this.tries.get(address);
        if (undone || !current) return;
        undone = true;
        // A lock set by this very try goes with it; one set by another stays.
        const lockedUntil = current.lockedUntil === mine.lockedUntil ? before.lockedUntil : current.lockedUntil;
        this.store(address, { ...current, count: Math.max(0, current.count - 1), lockedUntil });
      },
    };
  }

  private store(address: string, tries: Tries): void {
    this.tries.delete(address);
    if (tries.count) this.tries.set(address, tries);
    for (const oldest of this.tries.keys()) {
      if (this.tries.size <= MAX_TRACKED) return;
      this.tries.delete(oldest);
    }
  }
}
