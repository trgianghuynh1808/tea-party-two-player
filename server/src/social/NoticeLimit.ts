/**
 * At most one notice per `quietMs` from one player to another (username keys), whatever happens between them meanwhile:
 * taking a request back, refusing it or ending the friendship doesn't bring the next one closer. Only in memory.
 */
export class NoticeLimit {
  /** "<from>\n<to>" -> until when `from` stays quiet for `to`. Oldest first, as every entry lasts equally long. */
  private readonly quiet = new Map<string, number>();

  constructor(private readonly quietMs: number) {}

  /** May `to` be told now? True starts the quiet time; a refused notice doesn't make it longer. */
  take(from: string, to: string, now: number): boolean {
    for (const [pair, until] of this.quiet) {
      if (until > now) break;
      this.quiet.delete(pair);
    }
    const pair = `${from}\n${to}`;
    if (this.quiet.has(pair)) return false;
    this.quiet.set(pair, now + this.quietMs);
    return true;
  }

  /** Pairs remembered. */
  get size(): number {
    return this.quiet.size;
  }
}
