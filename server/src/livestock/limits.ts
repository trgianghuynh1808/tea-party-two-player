// How often one player may send livestock messages.
import type { LivestockAction } from "@boba/shared";

/** Messages in a row before the limit bites, and how many come back per second. */
const BURST = 10;
const PER_SECOND = 5;
/** The same purchase again within this time is a double click, not a second purchase. */
const DOUBLE_CLICK_MS = 300;

/** Buying these twice in a row is allowed by the rules, so only the time between tells a double click. */
const isRepeatable = (action: LivestockAction): boolean => action.action === "buy_animal" || action.action === "hire_worker";

export class LivestockLimits {
  private readonly bySession = new Map<string, { tokens: number; at: number; last?: { what: string; at: number } }>();

  /** Count one message. False = too many, ignore what it asks. */
  take(sessionId: string, now: number): boolean {
    const entry = this.bySession.get(sessionId) ?? { tokens: BURST, at: now };
    entry.tokens = Math.min(BURST, entry.tokens + (Math.max(0, now - entry.at) / 1000) * PER_SECOND);
    entry.at = now;
    this.bySession.set(sessionId, entry);
    if (entry.tokens < 1) return false;
    entry.tokens--;
    return true;
  }

  isDoubleClick(sessionId: string, action: LivestockAction, now: number): boolean {
    const last = this.bySession.get(sessionId)?.last;
    return !!last && isRepeatable(action) && last.what === JSON.stringify(action) && Math.abs(now - last.at) < DOUBLE_CLICK_MS;
  }

  /** The action went through. */
  done(sessionId: string, action: LivestockAction, now: number): void {
    const entry = this.bySession.get(sessionId);
    if (entry) entry.last = { what: JSON.stringify(action), at: now };
  }

  forget(sessionId: string): void {
    this.bySession.delete(sessionId);
  }
}
