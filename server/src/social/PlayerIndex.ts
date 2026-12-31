import {
  foldName,
  getFish,
  getLegacyCharacter,
  levelFromExp,
  parseProgressSave,
  sanitizeWardrobe,
  shownLook,
  type LeaderboardMetric,
  type Look,
  type PlayerCard,
  type PlayersResponse,
} from "@boba/shared";
import type { UserRecord } from "../persistence/ShopStore.js";
import { rankPlayers, type Rankings } from "./leaderboard.js";

/**
 * How old the index may get before a request reads storage again. This server is the only writer and reports each
 * write (noteUser / noteShop / forget), so a full read only picks up what changed behind its back.
 */
export const INDEX_TTL_MS = 6 * 60 * 60 * 1000;
/** After a failed read, answer from what is there (or fail) this long before asking storage again. */
export const INDEX_RETRY_MS = 5000;
/** Rankings are computed again at most this often. */
export const RANKINGS_MS = 2000;

/** A user record with its shop save as stored (undefined = no shop yet, or unreadable). */
export interface StoredPlayer {
  user: UserRecord;
  shop: unknown;
}

interface UserSummary {
  name: string;
  shopId: string;
  characterId?: string;
  lastSeenAt: number;
}
interface ShopSummary {
  values: Record<LeaderboardMetric, number>;
  /** Undefined until a character is created. */
  look?: Look;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** The few things the lists need from a shop save. Never throws, never changes the save. */
export function summarizeShop(raw: unknown): ShopSummary {
  const save = isRecord(raw) ? raw : {};
  const progress = parseProgressSave(save.progress);
  const caught = isRecord(save.caught) ? save.caught : {};
  const wardrobe = sanitizeWardrobe(save.wardrobe);
  return {
    values: {
      level: progress.xp,
      money: count(save.money),
      earned: progress.earnedMoney,
      shopShifts: progress.shopShifts,
      restaurantShifts: progress.restaurantShifts,
      fish: Object.entries(caught).reduce((sum, [id, n]) => (getFish(id) ? sum + count(n) : sum), 0),
      harvests: progress.harvests,
    },
    ...(wardrobe.created ? { look: wardrobe.look } : {}),
  };
}

const EMPTY_SHOP = summarizeShop(undefined);

const summarizeUser = (user: UserRecord): UserSummary => ({
  name: user.name,
  shopId: user.shopId,
  characterId: user.characterId,
  lastSeenAt: count(Date.parse(user.lastSeenAt)),
});

/** Every player in short, in memory: read from storage once, then kept up to date by the writes of this server. */
export class PlayerIndex {
  private users = new Map<string, UserSummary>();
  private shops = new Map<string, ShopSummary>();
  /** What changed while storage is being read: newer than what the read finds. Undefined = no read running. */
  private touched?: { users: Set<string>; shops: Set<string> };
  private loading?: Promise<void>;
  private loadedAt?: number;
  private failedAt?: number;
  /** Counts changes that matter to the rankings. */
  private version = 0;
  private ranked?: { rankings: Rankings; version: number; at: number };

  constructor(
    /** Every player in storage, in batches. */
    private readonly scan: () => AsyncIterable<StoredPlayer[]>,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Call before reading. Waits for storage only the first time; later an old index is refreshed in the background.
   * Rejects while nothing could be read yet.
   */
  async ready(): Promise<void> {
    const loaded = this.loadedAt !== undefined;
    if (loaded && this.now() - this.loadedAt! < INDEX_TTL_MS) return;
    if (!this.loading) {
      if (this.failedAt !== undefined && this.now() - this.failedAt < INDEX_RETRY_MS) {
        if (loaded) return;
        throw new Error("player index unavailable");
      }
      this.loading = this.refresh().finally(() => (this.loading = undefined));
      this.loading.catch((err) => console.error("[social] can't read the players", err));
    }
    if (!loaded) await this.loading;
  }

  private async refresh(): Promise<void> {
    const touched = (this.touched = { users: new Set<string>(), shops: new Set<string>() });
    const users = new Map<string, UserSummary>();
    const shops = new Map<string, ShopSummary>();
    try {
      for await (const batch of this.scan()) {
        for (const { user, shop } of batch) {
          users.set(user.key, summarizeUser(user));
          shops.set(user.shopId, summarizeShop(shop));
        }
      }
    } catch (err) {
      this.failedAt = this.now();
      throw err;
    } finally {
      this.touched = undefined;
    }
    keepNewer(users, this.users, touched.users);
    keepNewer(shops, this.shops, touched.shops);
    this.users = users;
    this.shops = shops;
    this.loadedAt = this.now();
    this.failedAt = undefined;
    this.ranked = undefined; // it may name players that are gone
  }

  noteUser(user: UserRecord): void {
    if (!this.users.has(user.key)) this.version++;
    this.users.set(user.key, summarizeUser(user));
    this.touched?.users.add(user.key);
  }

  noteShop(shopId: string, save: unknown): void {
    const summary = summarizeShop(save);
    // Gardens are saved all the time without changing anything here.
    if (JSON.stringify(summary.values) !== JSON.stringify(this.shops.get(shopId)?.values)) this.version++;
    this.shops.set(shopId, summary);
    this.touched?.shops.add(shopId);
  }

  /** The user's records were deleted. */
  forget(key: string, shopId: string): void {
    this.users.delete(key);
    this.shops.delete(shopId);
    this.touched?.users.add(key);
    this.touched?.shops.add(shopId);
    this.ranked = undefined; // it still names them
  }

  has(key: string): boolean {
    return this.users.has(key);
  }

  card(key: string): PlayerCard | undefined {
    const user = this.users.get(key);
    if (!user) return undefined;
    const { values, look } = this.shops.get(user.shopId) ?? EMPTY_SHOP;
    return {
      name: user.name,
      level: levelFromExp(values.level).level,
      look: look ?? shownLook(sanitizeWardrobe(undefined), getLegacyCharacter(user.characterId)?.gender ?? "female"),
    };
  }

  /** Last time they entered a room; 0 = unknown. */
  lastSeenAt(key: string): number {
    return this.users.get(key)?.lastSeenAt ?? 0;
  }

  rankings(): Rankings {
    const now = this.now();
    const fresh = this.ranked && (this.ranked.version === this.version || now - this.ranked.at < RANKINGS_MS);
    if (!fresh) {
      const players = [...this.users].map(([key, user]) => ({ key, values: (this.shops.get(user.shopId) ?? EMPTY_SHOP).values }));
      this.ranked = { rankings: rankPlayers(players), version: this.version, at: now };
    }
    return this.ranked!.rankings;
  }

  /** One page of the players whose name contains `search`: online first, then the latest seen. */
  page(query: { search: string; offset: number; limit: number; without?: string; isOnline: (key: string) => boolean }): PlayersResponse {
    const search = foldName(query.search.trim());
    const found = [...this.users]
      .filter(([key, user]) => key !== query.without && (!search || foldName(user.name).includes(search)))
      .map(([key, user]) => ({ key, online: query.isOnline(key), lastSeenAt: user.lastSeenAt }))
      .sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenAt - a.lastSeenAt || (a.key < b.key ? -1 : 1));
    return {
      players: found
        .slice(query.offset, query.offset + query.limit)
        .map(({ key, online, lastSeenAt }) => ({ ...this.card(key)!, online, lastSeenAt })),
      total: found.length,
      offset: query.offset,
    };
  }
}

/** Entries changed during a read win over what it found: also when they are gone now. */
function keepNewer<T>(found: Map<string, T>, current: Map<string, T>, touched: Set<string>): void {
  for (const id of touched) {
    const value = current.get(id);
    if (value === undefined) found.delete(id);
    else found.set(id, value);
  }
}
