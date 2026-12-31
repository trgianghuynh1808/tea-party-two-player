/** At most `burst` messages in a row per player, `perSecond` of them coming back every second. */
export class RateLimit {
  private readonly bySession = new Map<string, { tokens: number; at: number }>();

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
  ) {}

  /** Count one message. False = too many, ignore it. */
  take(sessionId: string, now: number): boolean {
    const entry = this.bySession.get(sessionId) ?? { tokens: this.burst, at: now };
    entry.tokens = Math.min(this.burst, entry.tokens + (Math.max(0, now - entry.at) / 1000) * this.perSecond);
    entry.at = now;
    this.bySession.set(sessionId, entry);
    if (entry.tokens < 1) return false;
    entry.tokens--;
    return true;
  }

  forget(sessionId: string): void {
    this.bySession.delete(sessionId);
  }
}
