import {
  DECOR_GRID,
  ERASE_TOOL,
  PLAYER_RADIUS,
  buildRefund,
  areaOf,
  cellsForTool,
  emptyFarmSave,
  getBuildTile,
  isBlocking,
  isFarmCell,
  isFarmExitReachable,
  layerOf,
  normalizeTileRotation,
  planCellChange,
  planTileMove,
  planTileSell,
  canPlaceDecoration,
  footprintOf,
  getDecorationDef,
  getFarmCrop,
  getRod,
  houseBlocksTile,
  housePaid,
  houseDoorsReachable,
  houseSlotAt,
  fromSavedSpot,
  fromSmallRoom,
  toSavedSpot,
  decorRoomAt,
  MAX_HOUSES,
  planHouseAction,
  planHouseWalls,
  houseRoom,
  getHouseWall,
  houseWallsOutside,
  houseWallsOnFurniture,
  restoreHouseSpot,
  normalizeRotation,
  parseProgressSave,
  parseTileKey,
  refundFor,
  snapToGrid,
  tileKey,
  emptyLivestockSave,
  emptyWardrobe,
  encodeCaught,
  encodeLivestockSave,
  applyLivestockAction,
  isLivestockWorkEmpty,
  mergeLivestockWork,
  emptyLivestockWork,
  parseLivestockSave,
  farmCropExp,
  getFish,
  parseCaught,
  PROGRESS_FIELDS,
  type DecorRoom,
  sanitizeClimbBest,
  sanitizeGiftClaims,
  type EventGiftClaim,
  type ClimbBest,
  type ClimbLevelId,
  type EventGiftClaims,
  type EventGiftConfig,
  type EventId,
  type FarmAction,
  type FarmSave,
  type FarmStaffWorkEvent,
  type HouseAction,
  type LivestockAction,
  type LivestockActionResult,
  type LivestockSave,
  type LivestockWork,
  type LivestockWorkEvent,
  type HousePlan,
  type HouseSet,
  type SavedHouse,
  type PlacedDecoration,
  type PlacedHouse,
  type ProgressSave,
  type ShopSave,
  type Wardrobe,
  formatMoneyFull,
} from "@boba/shared";
import { GIFT_BOX_DAILY_LIMIT, sanitizeGiftBoxDay, vietnamDay, type GiftBoxDay } from "@boba/shared";
import { loadShop, mergeShopSave, saveShop, upsertUser } from "../persistence/ShopStore.js";
import { noteGiftClaims } from "../events/giftClaims.js";
import { advanceFarmAndLivestock, applyFarmAction, type FarmActionResult } from "./Farm.js";

/** Wait this long after the last change before writing the save (batches rapid edits). */
const SAVE_DEBOUNCE_MS = 1000;
/** ...but never longer than this after the first unsaved change (a busy garden changes every second). */
const SAVE_MAX_WAIT_MS = 15_000;
/** After a failed write: wait this long before the first retry, doubling per failure up to the maximum. */
const SAVE_RETRY_MS = 1000;
const SAVE_RETRY_MAX_MS = 30_000;
/** Restoring a save: how many grid steps a piece may be pushed down to fit the current layout. */
const RESTORE_NUDGE_STEPS = 12;

const NOT_SOLD = "Món này không còn bán";
const CELL_TAKEN = "Ô này đã có đồ, hãy chọn ô trống";
const HOUSE_IN_THE_WAY = "Không xây được lên nhà hay trước cửa nhà";
const HOUSE_DOOR_BLOCKED = "Chỗ này sẽ bịt mất lối vào nhà, hãy chừa một lối đi";
const NO_HOUSE = "Sân này chưa có nhà";
const FARM_EXIT_BLOCKED = "Chỗ này sẽ bịt mất lối ra cửa vườn, hãy chừa một lối đi";

export type Piece = Required<PlacedDecoration>;

/** A piece as shown in admin views: its catalog info plus which venue it stands in. */
export interface PieceInfo {
  id: string;
  kind: string;
  label: string;
  price: number;
  x: number;
  y: number;
  rotation: number;
  /**
   * Which venue the piece stands in. From areaOf, narrowed: placement rules (canPlaceDecoration)
   * only accept positions inside a decorable room, so never "yard" or "pond".
   */
  venue: "shop" | "restaurant" | "house";
}

/** How much money to give back for removed pieces: the full price, or nothing. */
export type RefundMode = "full" | "none";

/** A yard-tile kind as shown in admin views: its catalog info plus how many cells hold it. */
export interface TileKindInfo {
  kind: string;
  label: string;
  price: number;
  shape: string;
  count: number;
}

/** What changed in the shop; every open room mirrors these into its synced state. */
export type ShopEvent =
  | { type: "money"; money: number }
  | { type: "rodLevel"; level: number }
  /** The player's character or clothes changed. */
  | { type: "wardrobe"; wardrobe: Wardrobe }
  | { type: "added"; piece: Piece }
  | { type: "moved"; piece: Piece }
  | { type: "removed"; id: string }
  /** Yard tiles changed: [tileKey, kind] pairs, kind "" = removed. */
  | { type: "tiles"; changes: [string, string][] }
  /** Prop facings changed: [tileKey, rotation] pairs, null = no prop on the key anymore. */
  | { type: "tileRotations"; changes: [string, number | null][] }
  /** A house was bought, moved, swapped or sold: all of them, by slot (undefined = none there). */
  | { type: "houses"; houses: SharedShop["houses"] }
  /** Partition walls changed: [houseWallKey, kind] pairs, kind "" = removed. */
  | { type: "houseWalls"; changes: [string, string][] }
  /** The caught-species log changed (see encodeCaught / parseCaught). */
  | { type: "caught"; log: string }
  /**
   * The garden changed (catch-up, an action or a sparse tick). `farm` is the shop's live save: read it
   * synchronously (the next tick may mutate it further).
   */
  | { type: "farm"; farm: FarmSave }
  /** The livestock farm changed. `livestock` is the shop's live save too: read it synchronously. */
  | { type: "livestock"; livestock: LivestockSave }
  /** The player's progression changed (EXP, activity turns, earned money). */
  | { type: "progress"; progress: ProgressSave }
  /** A level of the rope climb was finished faster than ever in this player's rooms. */
  | { type: "climbBest"; best: ClimbBest };

/**
 * One player's shop (money + furniture), shared by every room that uses it: the room the player
 * opened (its furniture) and any room the player plays in (their money).
 * Rooms call buy/move/sell/earn and subscribe to changes, so two rooms never overwrite each other's save.
 * (In-process state: assumes a single server process, which is how the game is hosted.)
 */
export class SharedShop {
  money = 0;
  /** Fishing rod level 1..5 (see RODS in @boba/shared), saved with the shop. */
  rodLevel = 1;
  /** The player's character and clothes, saved with the shop. Replaced, never mutated (see setWardrobe). */
  wardrobe: Wardrobe = emptyWardrobe();
  /** Caught-species log ("sổ cá"): species id -> times landed (see encodeCaught / parseCaught), saved with the shop. */
  caught: Record<string, number> = {};
  /**
   * The vegetable garden (see shared/src/farm.ts), saved with the shop. Open rooms advance it sparsely
   * with tickFarm and mirror it from "farm" events; actions go through runFarmAction.
   */
  farm: FarmSave = emptyFarmSave();
  /**
   * What the hired workers sowed and harvested since their employer was last told, whichever room (or load) advanced
   * the garden. A room the owner is in reports and clears it; only in memory, so a server restart drops it.
   */
  farmWork?: FarmStaffWorkEvent;
  /**
   * The livestock farm (see shared/src/livestock.ts), saved with the shop. It lives on the garden's harvest, so tickFarm
   * advances both on one timeline; actions go through runLivestockAction.
   */
  livestock: LivestockSave = emptyLivestockSave();
  /** What the livestock workers did since their employer was last told; reported and cleared like farmWork. */
  livestockWork?: LivestockWorkEvent;
  /**
   * The player's progression (see shared/src/progression.ts), saved with the shop and mirrored into
   * every room the player sits in ("progress" events); changed by recordProgress, and by setExp (admin).
   */
  progress: ProgressSave = parseProgressSave(undefined);
  /** Event gifts this player took, saved with the shop (see claimEventGift). */
  private eventGifts: EventGiftClaims = {};
  /** Best times in the rope climb, for games in this player's rooms. Replaced, never mutated (see recordClimb). */
  climbBest: ClimbBest = {};
  readonly pieces: Piece[] = [];
  /** Noel gift boxes this player opened today, saved with the shop (see openGiftBox). */
  private giftBoxDay?: GiftBoxDay;
  /** Yard buildings: tileKey -> tile kind. */
  readonly tiles = new Map<string, string>();
  /** Facings of yard props: structure tileKey -> rotation index (see buildRotationCount). */
  readonly tileRotations = new Map<string, number>();
  /**
   * The houses in the yard, by slot (undefined = none there). Their furniture is in `pieces`, always in the full-size
   * rooms (houseRoom), and outlives them. Replaced, never mutated.
   */
  houses: readonly (PlacedHouse | undefined)[] = [];

  /** Partition walls and doors in the houses: houseWallKey -> kind. Like the furniture, they outlive a sold house. */
  readonly houseWalls = new Map<string, string>();

  private seq = 0;
  private loading?: Promise<void>;
  /** The next write: the debounce after a change, or the backoff after a failed write. */
  private saveTimer?: ReturnType<typeof setTimeout>;
  /** Counts changes; the shop has unsaved changes while storage holds an older revision (savedRevision). */
  private revision = 0;
  private savedRevision = 0;
  /** When the oldest change no write has picked up yet was made (undefined = none). */
  private unsavedSince?: number;
  /** Failed writes in a row (0 = storage is fine). */
  private saveFailures = 0;
  /** Tail of this shop's storage queue: writes run one at a time, so an older one can't land on a newer one. */
  private storageQueue: Promise<unknown> = Promise.resolve();
  /** Set by discard(): a deleted user's shop must never be written back to storage. */
  private discarded = false;
  private readonly listeners = new Set<(event: ShopEvent) => void>();

  constructor(readonly shopId: string) {}

  /** The first house: the only one older clients and servers know. */
  get house(): PlacedHouse | undefined {
    return this.houses[0];
  }
  set house(house: PlacedHouse | undefined) {
    this.houses = this.housesWith(0, house);
  }

  private housesWith(slot: number, house: PlacedHouse | undefined): (PlacedHouse | undefined)[] {
    return Array.from({ length: MAX_HOUSES }, (_, i) => (i === slot ? house : this.houses[i]));
  }

  /** The houses as the shared rules take them. */
  private get houseSet(): HouseSet {
    return { list: this.houses, rooms: true, walls: this.houseWalls };
  }

  /**
   * Load the save once (later calls reuse it). Rejects when the storage can't be read; the next call
   * retries. Nothing is ever saved before a successful load, so an outage can't wipe the real save.
   */
  load(): Promise<void> {
    this.loading ??= this.restore().catch((err) => {
      this.loading = undefined;
      throw err;
    });
    return this.loading;
  }

  /** Listen to changes; returns the unsubscribe function. */
  subscribe(listener: (event: ShopEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** True while at least one room listens to this shop (the player is in a game). */
  isInUse(): boolean {
    return this.listeners.size > 0;
  }

  /**
   * Retire this shop before its records are deleted: cancel any pending save and refuse all later
   * writes, so a late flush() can never write the just-deleted save back to storage. Resolves once a
   * write that was already on its way is over: only then is it safe to delete the records.
   */
  async discard(): Promise<void> {
    this.discarded = true;
    this.cancelSaveTimer();
    noteGiftClaims(this.shopId, {});
    await this.storageQueue;
  }

  /** Add (or take, if negative) money; never goes below zero. Returns the change actually applied. */
  earn(amount: number): number {
    const next = Math.max(0, this.money + Math.round(amount));
    const delta = next - this.money;
    if (delta === 0) return 0;
    this.money = next;
    this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return delta;
  }

  /**
   * Take an event gift: once per round, whatever rooms or tabs ask. The money and the claim are changed together
   * and written in the same save, so a crash keeps both or neither. Returns the claim while its card still has to
   * be shown (just paid, or not seen yet), undefined when there is nothing (more) to show for this round.
   */
  claimEventGift(id: EventId, gift: Pick<EventGiftConfig, "round" | "amount">): Readonly<EventGiftClaim> | undefined {
    const last = this.eventGifts[id];
    if (last && last.round >= gift.round) return last.round === gift.round && !last.seen ? last : undefined;
    const claim: EventGiftClaim = { round: gift.round, amount: gift.amount, seen: false };
    this.eventGifts = { ...this.eventGifts, [id]: claim };
    noteGiftClaims(this.shopId, this.eventGifts);
    this.scheduleSave();
    this.earn(gift.amount);
    return claim;
  }

  /** The player closed the card of this gift: don't show it again. */
  markEventGiftSeen(id: EventId, round: unknown): void {
    const last = this.eventGifts[id];
    if (!last || last.seen || last.round !== round) return;
    this.eventGifts = { ...this.eventGifts, [id]: { ...last, seen: true } };
    this.scheduleSave();
  }

  /** A level of the rope climb was finished in `ms`. Returns whether that is the best time (also the first one). */
  recordClimb(level: ClimbLevelId, ms: number): boolean {
    const time = Math.max(1, Math.round(ms));
    if (time >= (this.climbBest[level] ?? Infinity)) return false;
    this.climbBest = { ...this.climbBest, [level]: time };
    this.emit({ type: "climbBest", best: this.climbBest });
    this.scheduleSave();
    return true;
  }

  /**
   * Buy the next fishing rod level with this wallet's money (see RODS). Returns an error message,
   * or undefined on success; emits "money" + "rodLevel" so open rooms mirror both.
   */
  upgradeRod(): string | undefined {
    const next = getRod(this.rodLevel + 1);
    if (!next) return "Bạn đã có cần câu cao cấp nhất rồi";
    if (this.money < next.price) return `Không đủ tiền (cần ${formatMoneyFull(next.price)})`;
    this.money -= next.price;
    this.rodLevel = next.level;
    this.emit({ type: "money", money: this.money });
    this.emit({ type: "rodLevel", level: this.rodLevel });
    this.scheduleSave();
    return undefined;
  }

  /**
   * Replace the wardrobe and pay `cost` for the change, together in one save. The caller has checked both
   * (server/src/fashion/actions.ts).
   */
  setWardrobe(next: Wardrobe, cost = 0): void {
    this.wardrobe = next;
    this.money -= cost;
    this.emit({ type: "wardrobe", wardrobe: next });
    if (cost) this.emit({ type: "money", money: this.money });
    this.scheduleSave();
  }

  /**
   * Count a landed fish in the caught-species log ("sổ cá"); emits "caught" so open rooms mirror it
   * into their players' caughtLog. Unknown species ids are ignored.
   */
  recordCatch(id: string): void {
    if (!getFish(id)) return;
    this.caught[id] = (this.caught[id] ?? 0) + 1;
    this.emit({ type: "caught", log: encodeCaught(this.caught) });
    this.scheduleSave();
  }

  /**
   * Add to the player's saved progression (EXP, activity turns, earned money) and emit "progress"
   * so every room the player sits in mirrors it. Fractional or zero deltas are dropped; counters
   * never go below zero. Level and the xp bar are always derived from xp (levelFromExp).
   */
  recordProgress(delta: Partial<ProgressSave>): void {
    let changed = false;
    for (const field of PROGRESS_FIELDS) {
      const add = delta[field];
      if (typeof add !== "number" || !Number.isFinite(add) || Math.floor(add) === 0) continue;
      this.progress[field] = Math.max(0, this.progress[field] + Math.floor(add));
      changed = true;
    }
    if (!changed) return;
    this.emit({ type: "progress", progress: this.progress });
    this.scheduleSave();
  }

  /** Admin tool: set the xp total (a non-negative integer); the other progression counters stay. Emits "progress". */
  setExp(xp: number): void {
    if (xp === this.progress.xp) return;
    this.progress.xp = xp;
    this.emit({ type: "progress", progress: this.progress });
    this.scheduleSave();
  }

  /**
   * Validate and apply one garden action (see applyFarmAction). The garden is advanced to now first
   * (catch-up); while it is still behind (a capped catch-up) the action is refused, so nothing is ever
   * bought or planted at a past moment. Then the wallet and the garden change together as one save; a refused action changes
   * nothing. Returns the action's result: ok carries the new wallet and an optional player-facing
   * message, a failure carries the reason.
   */
  runFarmAction(action: FarmAction, isHost: boolean): FarmActionResult {
    const before = this.money;
    const now = Date.now();
    this.tickFarm(now);
    if (this.farm.processedAt < now) return { ok: false, reason: "Vườn đang cập nhật, thử lại sau giây lát" };
    const result = applyFarmAction(this.farm, action, now, { money: this.money, isHost });
    if (!result.ok) return result;
    if (result.money !== this.money) {
      this.money = result.money;
      this.emit({ type: "money", money: this.money });
    }
    // A valid vegetable sale credits the host's lifetime earnings (money gained, before any spend).
    const gain = result.money - before;
    if (action.action === "sell_all" && gain > 0) this.recordProgress({ earnedMoney: gain });
    this.emit({ type: "farm", farm: this.farm });
    this.scheduleSave();
    return result;
  }

  /**
   * Validate and apply one livestock action (see applyLivestockAction), like runFarmAction: caught up first, then the
   * wallet and the farm change together, in one save. `message` is ready to show the player.
   */
  runLivestockAction(action: LivestockAction, isHost: boolean): LivestockActionResult {
    const now = Date.now();
    this.tickFarm(now);
    if (this.farm.processedAt < now) return { ok: false, reason: "Trại đang cập nhật, thử lại sau giây lát" };
    const result = applyLivestockAction(this.livestock, action, now, { money: this.money, isHost });
    if (!result.ok) return result;
    if (result.money !== this.money) {
      this.money = result.money;
      this.emit({ type: "money", money: this.money });
    }
    if (result.earned || result.exp) this.recordProgress({ earnedMoney: result.earned ?? 0, xp: result.exp ?? 0 });
    this.emit({ type: "livestock", livestock: this.livestock });
    this.scheduleSave();
    return result;
  }

  /**
   * Advance the garden and the livestock farm to `now`: offline catch-up and the sparse tick open rooms run. Two rooms
   * ticking the same shop never double the garden's progress: they share this one instance, and
   * a span is never processed twice (the processedAt markers only ever move forward).
   */
  tickFarm(now: number = Date.now()): void {
    const before = fingerprint(this.farm);
    const livestockBefore = fingerprint(this.livestock);
    const seeds = { ...this.farm.storage.seeds };
    const { harvested, livestock: work } = advanceFarmAndLivestock(this.farm, this.livestock, now);
    this.noteFarmWork(seeds, harvested);
    this.noteLivestockWork(work);
    // Hired workers harvest for the garden's owner: credit this shop's progression (also on offline catch-up).
    if (harvested.length > 0) {
      this.recordProgress({
        harvests: harvested.length,
        xp: harvested.reduce((sum, species) => sum + farmCropExp(species), 0),
      });
    }
    // Collecting gives the owner EXP too, whoever is around.
    if (work.exp) this.recordProgress({ xp: work.exp });
    const farmChanged = fingerprint(this.farm) !== before;
    const livestockChanged = fingerprint(this.livestock) !== livestockBefore;
    if (farmChanged) this.emit({ type: "farm", farm: this.farm });
    if (livestockChanged) this.emit({ type: "livestock", livestock: this.livestock });
    if (farmChanged || livestockChanged) this.scheduleSave();
  }

  private noteLivestockWork(work: LivestockWork): void {
    if (isLivestockWorkEmpty(work)) return;
    mergeLivestockWork((this.livestockWork ??= { ...emptyLivestockWork(), away: false }), work);
  }

  /** Add one advance of the garden to farmWork: only workers sow there, so the seeds gone since `seedsBefore` are theirs. */
  private noteFarmWork(seedsBefore: Record<string, number>, harvested: string[]): void {
    const sown = Object.entries(seedsBefore)
      .map(([id, n]): [string, number] => [id, n - (this.farm.storage.seeds[id] ?? 0)])
      .filter(([, n]) => n > 0);
    if (!sown.length && !harvested.length) return;
    const work = (this.farmWork ??= { sown: {}, harvested: {}, exp: 0, away: false });
    for (const [id, n] of sown) work.sown[id] = (work.sown[id] ?? 0) + n;
    for (const id of harvested) {
      work.harvested[id] = (work.harvested[id] ?? 0) + 1;
      work.exp += farmCropExp(id);
    }
  }

  /**
   * Buy, move, swap or sell a house, with this shop's own wallet. Everything is checked first (planHouseAction), then the
   * house, the furniture it has no room for and the money change together, in one save: a refused or repeated action
   * changes nothing. `people` = where
   * players stand (see HouseSite). Returns the plan that was carried out, or why it wasn't.
   */
  runHouseAction(action: HouseAction, isHost: boolean, people: Iterable<{ x: number; y: number }>): HousePlan {
    if (!isHost) return { ok: false, reason: "Chỉ chủ phòng mới mua, dời, đổi hay bán nhà được" };
    const plan = planHouseAction(action, { tiles: this.tiles, people, radius: PLAYER_RADIUS, house: this.houseSet, money: this.money, pieces: this.pieces });
    if (!plan.ok) return plan;
    for (const id of plan.furniture.ids) {
      this.pieces.splice(this.pieces.findIndex((p) => p.id === id), 1);
      this.emit({ type: "removed", id });
    }
    for (const key of plan.walls.keys) this.houseWalls.delete(key);
    if (plan.walls.keys.length) this.emit({ type: "houseWalls", changes: plan.walls.keys.map((key): [string, string] => [key, ""]) });
    this.houses = this.housesWith(plan.slot, plan.house);
    this.money += plan.amount;
    this.emit({ type: "houses", houses: this.houses });
    if (plan.amount) this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return plan;
  }

  /**
   * Build (or erase) partition walls in the house in `slot` over a drag of cells (see planHouseWalls). `people` = where players
   * stand or will get up, `payer` as in build(): a guest pays for new pieces on empty cells and erases nothing; what is taken
   * down is refunded to whoever pays. Returns a message for the player (refused, or some cells left out), or undefined.
   */
  buildHouseWalls(slot: number, tool: unknown, x0: unknown, y0: unknown, x1: unknown, y1: unknown, people: Iterable<{ x: number; y: number }>, payer: SharedShop = this): string | undefined {
    const house = this.houses[slot];
    if (!house) return NO_HOUSE;
    const guest = payer !== this;
    const plan = planHouseWalls(String(tool), Number(x0), Number(y0), Number(x1), Number(y1), {
      walls: this.houseWalls,
      room: houseRoom(slot, house.kind),
      furniture: this.pieces,
      people,
      radius: PLAYER_RADIUS,
      onlyEmpty: guest,
    });
    if (!plan.changes.length) return plan.reason;
    if (plan.cost > payer.money) return `Không đủ tiền (cần ${formatMoneyFull(plan.cost)})`;
    for (const [key, kind] of plan.changes) {
      if (kind) this.houseWalls.set(key, kind);
      else this.houseWalls.delete(key);
    }
    payer.money -= plan.cost;
    this.emit({ type: "houseWalls", changes: plan.changes });
    payer.emit({ type: "money", money: payer.money });
    this.scheduleSave();
    if (guest) payer.scheduleSave();
    return plan.reason;
  }

  /** Would these tile changes shut a house's door off from the rest of the yard? (Already shut off = left alone.) */
  private closesHouseDoor(changes: [string, string][]): boolean {
    const walls = changes.some(([key, kind]) => {
      const cell = parseTileKey(key);
      const def = getBuildTile(kind);
      return !!cell && !!def && isBlocking(def) && !isFarmCell(cell.cx, cell.cy);
    });
    if (!walls || !this.houses.some(Boolean)) return false;
    const after = new Map(this.tiles);
    for (const [key, kind] of changes) {
      if (kind) after.set(key, kind);
      else after.delete(key);
    }
    const open = houseDoorsReachable(after, this.houseSet, PLAYER_RADIUS);
    if (open.every(Boolean)) return false;
    return houseDoorsReachable(this.tiles, this.houseSet, PLAYER_RADIUS).some((wasOpen, slot) => wasOpen && !open[slot]);
  }

  /** A room can't be furnished while there is no house around it. */
  private noHouseAt(x: number, y: number): boolean {
    const slot = houseSlotAt({ x, y });
    return slot !== undefined && !this.houses[slot];
  }

  /** Where a client wants a piece: on the grid, and in the full-size room when they gave a spot in the small one. */
  private spotFrom(x: unknown, y: unknown): { x: number; y: number } {
    return fromSmallRoom({ x: snapToGrid(Number(x)), y: snapToGrid(Number(y)) });
  }

  /**
   * Buy and place a piece. `payer` is whose wallet pays (default: this shop's owner); another player's
   * wallet = a guest helping decorate this shop. Returns an error message, or undefined on success.
   */
  buy(kind: unknown, x: unknown, y: unknown, rotation: unknown, payer: SharedShop = this): string | undefined {
    const def = getDecorationDef(String(kind));
    if (!def) return "Món này không có";
    if (def.retired) return NOT_SOLD;
    const { x: px, y: py } = this.spotFrom(x, y);
    const rot = normalizeRotation(def, rotation);
    if (this.noHouseAt(px, py)) return NO_HOUSE;
    if (payer.money < def.price) return `Không đủ tiền (cần ${formatMoneyFull(def.price)})`;
    if (!canPlaceDecoration(def.kind, px, py, this.pieces, undefined, rot, false, this.houseSet)) return "Không đặt được ở đây";

    const guest = payer !== this;
    payer.money -= def.price;
    const piece = this.place(def.kind, px, py, rot);
    this.emit({ type: "added", piece });
    payer.emit({ type: "money", money: payer.money });
    this.scheduleSave();
    if (guest) payer.scheduleSave();
    return undefined;
  }

  /** Move and/or turn a piece (rotation undefined = keep it). Returns an error message, or undefined. */
  move(id: unknown, x: unknown, y: unknown, rotation: unknown): string | undefined {
    const piece = this.pieces.find((p) => p.id === id);
    const def = piece && getDecorationDef(piece.kind);
    if (!piece || !def) return "Món này đã bị bán";
    const { x: px, y: py } = this.spotFrom(x, y);
    const rot = rotation === undefined ? piece.rotation : normalizeRotation(def, rotation);
    if (this.noHouseAt(piece.x, piece.y) || this.noHouseAt(px, py)) return NO_HOUSE;
    if (!canPlaceDecoration(piece.kind, px, py, this.pieces, piece.id, rot, false, this.houseSet)) return "Không đặt được ở đây";

    piece.x = px;
    piece.y = py;
    piece.rotation = rot;
    this.emit({ type: "moved", piece });
    this.scheduleSave();
    return undefined;
  }

  /** Sell a piece back (partial refund). Returns an error message, or undefined (also when it is already gone). */
  sell(id: unknown): string | undefined {
    const index = this.pieces.findIndex((p) => p.id === id);
    if (index < 0) return undefined;
    // Kept for the next house, also from a message that was on its way when the house was sold.
    if (this.noHouseAt(this.pieces[index].x, this.pieces[index].y)) return NO_HOUSE;
    const [piece] = this.pieces.splice(index, 1);
    const def = getDecorationDef(piece.kind);
    if (def) this.money += refundFor(def);
    this.emit({ type: "removed", id: piece.id });
    this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return undefined;
  }

  /**
   * All furniture with catalog info and its venue (tea shop / restaurant / house), for admin views.
   * A piece with an unknown kind (catalog changed) keeps its raw kind as the label at price 0.
   */
  piecesByVenue(): PieceInfo[] {
    return this.pieces.map((piece) => {
      const def = getDecorationDef(piece.kind);
      return {
        id: piece.id,
        kind: piece.kind,
        label: def?.label ?? piece.kind,
        price: def?.price ?? 0,
        x: piece.x,
        y: piece.y,
        rotation: piece.rotation,
        venue: areaOf({ x: piece.x, y: piece.y }) as PieceInfo["venue"],
      };
    });
  }

  /** Add (or take, when negative) money; never below zero. Returns the change actually applied. */
  adjustMoney(delta: number): number {
    return this.earn(delta);
  }

  /**
   * Remove pieces picked by id list or predicate (admin tool; unlike sell, this can refund the FULL
   * price). Emits "removed" per piece, then one "money" event when money changed. Returns totals.
   */
  removePieces(selector: string[] | ((piece: Piece) => boolean), refund: RefundMode): { removed: number; refunded: number } {
    let matches: (piece: Piece) => boolean;
    if (Array.isArray(selector)) {
      const ids = new Set(selector);
      matches = (piece) => ids.has(piece.id);
    } else {
      matches = selector;
    }
    let removed = 0;
    let refunded = 0;
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const piece = this.pieces[i];
      if (!matches(piece)) continue;
      this.pieces.splice(i, 1);
      const def = getDecorationDef(piece.kind);
      if (refund === "full" && def) refunded += def.price;
      this.emit({ type: "removed", id: piece.id });
      removed++;
    }
    if (!removed) return { removed, refunded };
    if (refunded) this.money += refunded;
    this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return { removed, refunded };
  }

  /**
   * Yard tiles grouped by kind (admin views). A kind no longer in the catalog keeps its raw kind as
   * the label, at price 0, with shape "unknown". Sorted by descending count.
   */
  tilesByKind(): TileKindInfo[] {
    const counts = new Map<string, number>();
    for (const kind of this.tiles.values()) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    return [...counts.entries()]
      .map(([kind, count]) => {
        const def = getBuildTile(kind);
        return { kind, label: def?.label ?? kind, price: def?.price ?? 0, shape: def?.shape ?? "unknown", count };
      })
      .sort((a, b) => b.count - a.count);
  }

  /**
   * Remove yard tiles picked by kind list, or all of them (admin tool; refunds the FULL price per
   * cell, unknown kinds are worth $0). Emits one "tiles" event with every removed cell, then a
   * "money" event. Returns totals; nothing is emitted when no tile matched.
   */
  removeTiles(selector: string[] | "all", refund: RefundMode): { removed: number; refunded: number } {
    const kinds = selector === "all" ? undefined : new Set(selector);
    const changes: [string, string][] = [];
    const rotationChanges: [string, number | null][] = [];
    let refunded = 0;
    for (const [key, kind] of this.tiles) {
      if (kinds && !kinds.has(kind)) continue;
      this.tiles.delete(key);
      changes.push([key, ""]);
      if (this.tileRotations.delete(key)) rotationChanges.push([key, null]);
      if (refund === "full") refunded += getBuildTile(kind)?.price ?? 0;
    }
    if (!changes.length) return { removed: 0, refunded: 0 };
    if (refunded) this.money += refunded;
    this.emit({ type: "tiles", changes });
    if (rotationChanges.length) this.emit({ type: "tileRotations", changes: rotationChanges });
    this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return { removed: changes.length, refunded };
  }

  /**
   * Build (or erase) yard tiles over a dragged rectangle of cells (see cellsForTool). Cells already holding that
   * tile are skipped; replacing or erasing a tile refunds part of its price. `rotation` is which way a new prop
   * faces (other shapes can't turn). `blocked` cells (a player stands there) don't get walls. `payer` is whose
   * wallet pays (default: this shop's owner); another player's wallet = a guest building on this land, who may
   * only build on empty cells (see planCellChange's onlyEmpty). Garden cells that would cut the way from the entry
   * point to the exit are left out, like the blocked ones. Returns a message for the player (nothing could be built,
   * or some cells were left out to keep the garden's exit open), or undefined on success.
   */
  build(
    tool: unknown,
    x0: unknown,
    y0: unknown,
    x1: unknown,
    y1: unknown,
    rotation: unknown,
    blocked: (cx: number, cy: number) => boolean,
    payer: SharedShop = this,
  ): string | undefined {
    const kind = String(tool);
    const def = getBuildTile(kind);
    const guest = payer !== this;
    if (!def && kind !== ERASE_TOOL) return "Không có loại này";
    if (def?.retired) return NOT_SOLD;
    if (guest && !def) return "Chỉ chủ phòng mới dỡ được";
    const solid = !!def && isBlocking(def);
    let changes: [string, string][] = [];
    let occupied = false;
    let onHouse = false;
    for (const { cx, cy } of cellsForTool(kind, Number(x0), Number(y0), Number(x1), Number(y1))) {
      const change = planCellChange(this.tiles, kind, cx, cy, guest);
      if (!change && def?.decor && this.tiles.has(tileKey(cx, cy, "structure"))) occupied = true;
      if (!change || (solid && blocked(cx, cy))) continue;
      if (def && houseBlocksTile(this.houseSet, cx, cy, layerOf(def))) {
        onHouse = true;
        continue;
      }
      changes.push([change.key, change.kind]);
    }
    if (occupied) return CELL_TAKEN;
    const wanted = changes.length;
    changes = this.keepFarmExit(changes);
    const notice = changes.length < wanted ? FARM_EXIT_BLOCKED : undefined;
    if (notice && !changes.length) return notice;
    if (onHouse && !changes.length) return HOUSE_IN_THE_WAY;
    if (this.closesHouseDoor(changes)) return HOUSE_DOOR_BLOCKED;
    let cost = 0;
    for (const [key] of changes) {
      const oldDef = getBuildTile(this.tiles.get(key));
      cost += (def?.price ?? 0) - (oldDef ? buildRefund(oldDef) : 0);
    }
    if (!changes.length) return def ? (guest ? "Chỉ xây được trên ô trống" : "Không xây được ở đây") : undefined;
    if (cost > payer.money) return `Không đủ tiền (cần ${formatMoneyFull(cost)})`;

    const rotationChanges: [string, number | null][] = [];
    for (const [key, k] of changes) {
      if (k) this.tiles.set(key, k);
      else this.tiles.delete(key);
      const newDef = getBuildTile(k);
      if (newDef?.shape === "prop") {
        const rot = normalizeTileRotation(newDef, rotation);
        this.tileRotations.set(key, rot);
        rotationChanges.push([key, rot]);
      } else if (this.tileRotations.delete(key)) {
        rotationChanges.push([key, null]);
      }
    }
    payer.money -= cost;
    this.emit({ type: "tiles", changes });
    if (rotationChanges.length) this.emit({ type: "tileRotations", changes: rotationChanges });
    payer.emit({ type: "money", money: payer.money });
    this.scheduleSave();
    if (guest) payer.scheduleSave();
    return notice;
  }

  /**
   * The given tile changes without the ones that would cut the garden's entry point off from its exit. Removals are
   * never refused, and a garden that is already cut off (an old save) is left alone so it can be taken apart.
   */
  private keepFarmExit(changes: [string, string][]): [string, string][] {
    const inFarm = ([key, kind]: [string, string]) => {
      const cell = parseTileKey(key);
      return !!kind && cell?.layer === "structure" && isFarmCell(cell.cx, cell.cy);
    };
    if (!changes.some(inFarm) || !isFarmExitReachable(this.tiles, PLAYER_RADIUS)) return changes;
    const after = new Map(this.tiles);
    const apply = ([key, kind]: [string, string]) => (kind ? after.set(key, kind) : after.delete(key));
    changes.forEach(apply);
    if (isFarmExitReachable(after, PLAYER_RADIUS)) return changes;
    // Add them back one by one, in drawing order, and drop each one that closes the last way out.
    after.clear();
    for (const [key, kind] of this.tiles) after.set(key, kind);
    return changes.filter((change) => {
      const [key] = change;
      const old = after.get(key);
      apply(change);
      if (!inFarm(change) || isFarmExitReachable(after, PLAYER_RADIUS)) return true;
      apply([key, old ?? ""]);
      return false;
    });
  }

  /**
   * Move and/or turn a placed prop (host only; the room validates). Moving onto the same cell = turning in
   * place. `rotation` omitted = keep the current facing. `blocked` cells (a player stands there) refuse the
   * move of a blocking prop. Returns an error message, or undefined on success.
   */
  moveTile(
    cx: unknown,
    cy: unknown,
    toCx: unknown,
    toCy: unknown,
    rotation: unknown,
    blocked: (cx: number, cy: number) => boolean,
  ): string | undefined {
    const from = tileKey(Number(cx), Number(cy), "structure");
    const plan = planTileMove(this.tiles, from, Number(toCx), Number(toCy));
    if (!plan) {
      if (!planTileSell(this.tiles, from)) return "Không di chuyển được ô này"; // no prop there (sold meanwhile)
      return this.tiles.has(tileKey(Number(toCx), Number(toCy), "structure")) ? CELL_TAKEN : "Không đặt được ở đây";
    }
    const def = getBuildTile(plan.kind);
    if (!def) return "Không có loại này";
    const current = this.tileRotations.get(from) ?? 0;
    const rot = rotation === undefined ? current : normalizeTileRotation(def, rotation);
    if (plan.rotateOnly) {
      if (rot === current) return undefined;
      this.tileRotations.set(from, rot);
      this.emit({ type: "tileRotations", changes: [[from, rot]] });
      this.scheduleSave();
      return undefined;
    }
    if (houseBlocksTile(this.houseSet, Number(toCx), Number(toCy), "structure")) return HOUSE_IN_THE_WAY;
    if (isBlocking(def) && blocked(Number(toCx), Number(toCy))) return "Có người đứng trên ô đó";
    const moved: [string, string][] = [[from, ""], [plan.to, plan.kind]];
    if (this.keepFarmExit(moved).length < moved.length) return FARM_EXIT_BLOCKED;
    if (this.closesHouseDoor(moved)) return HOUSE_DOOR_BLOCKED;
    this.tiles.delete(from);
    this.tiles.set(plan.to, plan.kind);
    this.tileRotations.delete(from);
    this.tileRotations.set(plan.to, rot);
    this.emit({ type: "tiles", changes: moved });
    this.emit({ type: "tileRotations", changes: [[from, null], [plan.to, rot]] });
    this.scheduleSave();
    return undefined;
  }

  /**
   * Sell a placed prop back (host only; the room validates): refunds BUILD_REFUND_RATE of its price to this
   * shop's owner. Returns an error message, or undefined on success.
   */
  sellTile(cx: unknown, cy: unknown): string | undefined {
    const key = tileKey(Number(cx), Number(cy), "structure");
    const plan = planTileSell(this.tiles, key);
    if (!plan) return "Không bán được ô này";
    const def = getBuildTile(plan.kind);
    if (!def) return "Không có loại này";
    this.tiles.delete(key);
    this.tileRotations.delete(key);
    this.money += buildRefund(def);
    this.emit({ type: "tiles", changes: [[key, ""]] });
    this.emit({ type: "tileRotations", changes: [[key, null]] });
    this.emit({ type: "money", money: this.money });
    this.scheduleSave();
    return undefined;
  }

  /**
   * Open a Noel gift box: `amount` goes into this wallet unless the player had their boxes for today. Rooms and tabs
   * share this one instance, and the money and the count are written in the same save. Returns how many boxes they
   * opened today, this one included, or undefined when nothing was paid.
   */
  openGiftBox(amount: number, now: number = Date.now()): number | undefined {
    const day = vietnamDay(now);
    const count = this.giftBoxDay?.day === day ? this.giftBoxDay.count : 0;
    if (count >= GIFT_BOX_DAILY_LIMIT) return undefined;
    this.giftBoxDay = { day, count: count + 1 };
    this.scheduleSave();
    this.earn(amount);
    return count + 1;
  }

  /** Current money + furniture + garden + progression, in the save format (e.g. for a backup). */
  snapshot(): ShopSave {
    return {
      version: 1,
      money: this.money,
      rodLevel: this.rodLevel,
      wardrobe: this.wardrobe,
      decorations: this.pieces.map(({ kind, x, y, rotation }) => ({ kind, ...toSavedSpot({ x, y }), rotation })),
      tiles: Object.fromEntries(this.tiles),
      tileRotations: Object.fromEntries(this.tileRotations),
      giftBoxDay: this.giftBoxDay,
      caught: { ...this.caught },
      farm: this.farm,
      livestock: encodeLivestockSave(this.livestock),
      progress: { ...this.progress },
      house: this.house ? { ...this.house } : null,
      houses: this.houses.flatMap((h, slot): SavedHouse[] => (h && slot > 0 ? [{ slot, ...h }] : [])),
      houseWalls: Object.fromEntries(this.houseWalls),
      eventGifts: this.eventGifts,
      climbBest: this.climbBest,
    };
  }

  /**
   * Replace the shop with an untrusted save (e.g. restoring a backup) and write it right away. Parts the
   * save doesn't have keep their current value (see mergeShopSave). Open rooms update live.
   * Returns how many pieces were dropped because they no longer fit the layout.
   */
  async replace(data: unknown): Promise<number> {
    await this.load(); // a load finishing later must not overwrite the restored state
    const save = mergeShopSave(data, this.snapshot());
    for (const piece of this.pieces.splice(0)) this.emit({ type: "removed", id: piece.id });
    const removedTiles = [...this.tiles.keys()].map((key): [string, string] => [key, ""]);
    this.tiles.clear();
    const removedRotations = [...this.tileRotations.keys()].map((key): [string, number | null] => [key, null]);
    this.tileRotations.clear();
    const removedWalls = [...this.houseWalls.keys()].map((key): [string, string] => [key, ""]);
    this.houseWalls.clear();
    const dropped = this.apply(save);
    for (const piece of this.pieces) this.emit({ type: "added", piece });
    this.emit({ type: "tiles", changes: [...removedTiles, ...this.tiles] });
    this.emit({ type: "tileRotations", changes: [...removedRotations, ...this.tileRotations] });
    this.emit({ type: "houseWalls", changes: [...removedWalls, ...this.houseWalls] });
    this.emit({ type: "houses", houses: this.houses });
    this.emit({ type: "money", money: this.money });
    this.emit({ type: "rodLevel", level: this.rodLevel });
    this.emit({ type: "wardrobe", wardrobe: this.wardrobe });
    this.emit({ type: "caught", log: encodeCaught(this.caught) });
    this.emit({ type: "progress", progress: this.progress });
    this.emit({ type: "farm", farm: this.farm });
    this.emit({ type: "livestock", livestock: this.livestock });
    this.emit({ type: "climbBest", best: this.climbBest });
    this.scheduleSave();
    await this.flush();
    return dropped;
  }

  /**
   * Write unsaved changes now, after any write already running. A failed write keeps the changes marked
   * unsaved and retries in the background. Never throws, never writes a discarded shop.
   */
  async flush(): Promise<void> {
    if (this.discarded) return;
    this.cancelSaveTimer();
    try {
      await this.enqueue(async () => {
        if (!this.discarded && this.hasUnsavedChanges()) await this.writeSnapshot();
      });
    } catch (err) {
      console.error(`[SharedShop] failed to save shop ${this.shopId} (${this.saveFailures} in a row), will retry`, err);
    }
  }

  /**
   * Wait until everything changed so far is in storage, retrying failed writes, for at most `timeoutMs`
   * (a room closing, the server stopping). Returns false when the time ran out; background retries go on.
   */
  async flushWithin(timeoutMs: number): Promise<boolean> {
    const target = this.revision;
    const deadline = Date.now() + timeoutMs;
    const pending = () => !this.discarded && this.savedRevision < target;
    while (pending()) {
      await waitAtMost(this.flush(), deadline - Date.now());
      if (!pending()) break;
      const left = deadline - Date.now();
      if (left <= 0) {
        console.error(`[SharedShop] shop ${this.shopId} still has unsaved changes after ${timeoutMs} ms`);
        return false;
      }
      await waitAtMost(undefined, Math.min(left, this.retryDelay()));
    }
    return true;
  }

  /**
   * Admin tool: write the current state now and read it back from storage. Unlike flush() this throws
   * when the write or the read fails or the stored money or xp differs from what was written.
   */
  async persistAndVerify(): Promise<{ shopId: string; money: number; xp: number }> {
    if (this.discarded) throw new Error("shop was deleted");
    this.cancelSaveTimer();
    return this.enqueue(async () => {
      if (this.discarded) throw new Error("shop was deleted");
      const { money, progress } = await this.writeSnapshot();
      const { xp } = parseProgressSave(progress);
      const stored = await loadShop(this.shopId);
      if (!stored) throw new Error(`shop ${this.shopId} not found in storage after writing`);
      if (stored.money !== money) {
        throw new Error(`storage holds $${stored.money} for ${this.shopId}, expected $${money}`);
      }
      const storedXp = parseProgressSave(stored.progress).xp;
      if (storedXp !== xp) {
        throw new Error(`storage holds ${storedXp} xp for ${this.shopId}, expected ${xp}`);
      }
      return { shopId: this.shopId, money, xp };
    });
  }

  /** True while storage holds an older state than this one (a write is pending, running or being retried). */
  hasUnsavedChanges(): boolean {
    return this.savedRevision < this.revision;
  }

  /** Run a storage task after the ones already queued (a failed task doesn't block the next). */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.storageQueue.then(task);
    this.storageQueue = run.catch(() => {});
    return run;
  }

  /** Write the state as it is right now (call inside enqueue). A failure schedules the next retry and rethrows. */
  private async writeSnapshot(): Promise<ShopSave> {
    const revision = this.revision;
    const snapshot = this.snapshot();
    this.unsavedSince = undefined; // changes from here on wait for the next write
    try {
      await saveShop(this.shopId, snapshot);
    } catch (err) {
      this.saveFailures++;
      this.cancelSaveTimer();
      this.armSaveTimer();
      throw err;
    }
    this.savedRevision = revision;
    if (this.saveFailures > 0) {
      // Storage is back: changes made meanwhile leave the backoff and use the normal debounce again.
      this.saveFailures = 0;
      this.cancelSaveTimer();
      if (this.hasUnsavedChanges()) this.armSaveTimer();
    }
    return snapshot;
  }

  private scheduleSave() {
    this.revision++;
    this.unsavedSince ??= Date.now();
    // While storage fails, new changes wait for the pending retry instead of hammering it.
    if (this.saveFailures > 0 && this.saveTimer) return;
    this.cancelSaveTimer();
    this.armSaveTimer();
  }

  private armSaveTimer() {
    if (this.discarded) return;
    const maxWait = (this.unsavedSince ?? Date.now()) + SAVE_MAX_WAIT_MS - Date.now();
    const delay = this.saveFailures > 0 ? this.retryDelay() : Math.max(0, Math.min(SAVE_DEBOUNCE_MS, maxWait));
    this.saveTimer = setTimeout(() => void this.flush(), delay);
  }

  private cancelSaveTimer() {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
  }

  private retryDelay(): number {
    return Math.min(SAVE_RETRY_MAX_MS, SAVE_RETRY_MS * 2 ** Math.max(0, this.saveFailures - 1));
  }

  private emit(event: ShopEvent) {
    for (const listener of this.listeners) listener(event);
  }

  private place(kind: string, x: number, y: number, rotation: number): Piece {
    const piece: Piece = { id: `deco_${++this.seq}`, kind, x, y, rotation };
    this.pieces.push(piece);
    return piece;
  }

  private async restore() {
    const save = await loadShop(this.shopId);
    if (!save) return;
    this.apply(save);
    // The garden kept growing while nobody was around: catch it up as the shop opens.
    this.tickFarm();
    console.log(`[SharedShop] restored ${this.shopId}: $${this.money}, ${this.pieces.length} decorations`);
  }

  /** The free grid spot in `room` nearest to `from` for a piece that doesn't fit where it was saved. */
  private freeSpotIn(room: DecorRoom, kind: string, from: { x: number; y: number }, rotation: number): { x: number; y: number } | undefined {
    const spots: { x: number; y: number; d: number }[] = [];
    const top = Math.min(room.wall.minY, room.floor.minY);
    for (let y = snapToGrid(top); y <= room.floor.maxY; y += DECOR_GRID) {
      for (let x = snapToGrid(room.floor.minX); x <= room.floor.maxX; x += DECOR_GRID) spots.push({ x, y, d: Math.hypot(x - from.x, y - from.y) });
    }
    return spots.sort((a, b) => a.d - b.d).find(({ x, y }) => canPlaceDecoration(kind, x, y, this.pieces, undefined, rotation, false, this.houseSet));
  }

  /** After the furniture, which goes first: walls that can't stand any more are given back at full price. */
  private restoreHouseWalls(saved: Record<string, string>) {
    for (const [key, kind] of Object.entries(saved)) this.houseWalls.set(key, kind);
    const roomOf = (slot: number) => houseRoom(slot, this.houses[slot]?.kind);
    const gone = new Set([
      ...Array.from({ length: MAX_HOUSES }, (_, slot) => houseWallsOutside(this.houseWalls, roomOf(slot)).map(({ key }) => key)).flat(),
      ...houseWallsOnFurniture(this.houseWalls, this.pieces, roomOf),
    ]);
    for (const key of gone) {
      this.money += getHouseWall(this.houseWalls.get(key))?.price ?? 0;
      this.houseWalls.delete(key);
    }
    if (gone.size) console.warn(`[SharedShop] ${this.shopId}: ${gone.size} partition wall(s) no longer fit and were refunded`);
  }

  /** Load a save's money + rod + furniture + garden into memory (pieces must be empty). Returns how many pieces were dropped. */
  private apply(save: ShopSave): number {
    this.money = save.money;
    this.giftBoxDay = sanitizeGiftBoxDay(save.giftBoxDay);
    // Old saves have no rod level: the starting rod (level 1).
    this.rodLevel = save.rodLevel ?? 1;
    this.wardrobe = save.wardrobe ?? emptyWardrobe();
    // Old saves have no garden: starts empty (parseShopSave already rebuilt and filtered it).
    this.farm = save.farm ?? emptyFarmSave();
    // Old saves have no livestock farm. parseShopSave already paid back what no longer fits.
    this.livestock = parseLivestockSave(save.livestock).livestock;
    // Old saves have no progression: starts at level 1 with zero stats (fields re-clamped here
    // to guard saves that bypassed parseShopSave).
    this.progress = parseProgressSave(save.progress);
    this.eventGifts = sanitizeGiftClaims(save.eventGifts);
    this.climbBest = sanitizeClimbBest(save.climbBest);
    noteGiftClaims(this.shopId, this.eventGifts);
    for (const [key, kind] of Object.entries(save.tiles ?? {})) this.tiles.set(key, kind);
    // Old saves have no facings: props keep facing front (rotation 0).
    for (const [key, rot] of Object.entries(save.tileRotations ?? {})) {
      const def = getBuildTile(this.tiles.get(key));
      if (def?.shape === "prop") this.tileRotations.set(key, normalizeTileRotation(def, rot));
    }
    // Old saves have no house. One that no longer fits (its footprint changed) moves to the nearest free spot;
    // with no room left what was paid for it is given back.
    const houses: (PlacedHouse | undefined)[] = Array.from({ length: MAX_HOUSES }, () => undefined);
    houses[0] = save.house ?? undefined;
    for (const { slot, ...house } of save.houses ?? []) houses[slot] = house;
    houses.forEach((saved, slot) => {
      if (!saved) return;
      const others = houses.map((h, i) => (i === slot ? undefined : h));
      houses[slot] = restoreHouseSpot(saved, this.tiles, PLAYER_RADIUS, { list: others, rooms: true });
      if (houses[slot]) return;
      this.money += housePaid(saved);
      console.warn(`[SharedShop] ${this.shopId}: house ${saved.kind} no longer fits the yard and was refunded`);
    });
    this.houses = houses;
    // Old saves have no caught log: starts empty. Unknown ids and counts that are not integers >= 1
    // are dropped (parseShopSave already filters saves from storage; this guards the rest).
    this.caught = parseCaught(encodeCaught(save.caught ?? {}));
    let dropped = 0;
    /** Pieces no free spot was found for: the room only gets fuller, so their kind isn't tried there again. */
    const full = new Set<string>();
    for (const d of save.decorations) {
      // Re-validate in case the layout or catalog changed since the save. Pieces that no longer fit
      // (e.g. under the back wall / machines added later) are nudged down a few grid steps instead of dropped.
      const def = getDecorationDef(d.kind);
      const rotation = def ? normalizeRotation(def, d.rotation) : 0;
      let { x, y } = fromSavedSpot({ x: d.x, y: d.y });
      // A room may have shrunk since the save: pull old restaurant and house pieces back inside its floor (or wall) box
      // (clamped with their footprint) before nudging, so they move into the smaller room instead of being dropped.
      const area = areaOf({ x, y });
      const room = area === "restaurant" || area === "house" ? decorRoomAt({ x, y }, this.houseSet) : undefined;
      if (def && room) {
        const box = def.layer === "wall" ? room.wall : room.floor;
        const size = def.savedSize ?? footprintOf(def, rotation);
        x = Math.min(Math.max(x, box.minX + size.width / 2), box.maxX - size.width / 2);
        y = Math.min(Math.max(y, box.minY + size.height / 2), box.maxY - size.height / 2);
      }
      for (let step = 0; step < RESTORE_NUDGE_STEPS && !canPlaceDecoration(d.kind, x, y, this.pieces, undefined, rotation, true, this.houseSet); step++) {
        y += DECOR_GRID;
      }
      if (canPlaceDecoration(d.kind, x, y, this.pieces, undefined, rotation, true, this.houseSet)) {
        this.place(d.kind, x, y, rotation);
        continue;
      }
      // Furniture in the house is never lost: any free spot in the room will do, else its price is given back.
      const search = `${room?.house} ${d.kind} ${rotation}`;
      const spot = def && room?.area === "house" && !full.has(search) ? this.freeSpotIn(room, def.kind, { x, y }, rotation) : undefined;
      if (!spot) full.add(search);
      if (spot) {
        this.place(d.kind, spot.x, spot.y, rotation);
        continue;
      }
      if (def && room?.area === "house") this.money += def.price;
      dropped++;
    }
    this.restoreHouseWalls(save.houseWalls ?? {});
    if (dropped) console.warn(`[SharedShop] ${this.shopId}: ${dropped} decoration(s) no longer fit and were dropped`);
    return dropped;
  }
}

/** A garden or livestock farm minus its processed marker: two equal fingerprints mean nothing observable changed. */
const fingerprint = (farm: FarmSave | LivestockSave): string => JSON.stringify({ ...farm, processedAt: undefined });

/** Wait for `work` (or just for the time when there is none), but never longer than `ms`. */
async function waitAtMost(work: Promise<void> | undefined, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, Math.max(0, ms))));
  await Promise.race(work ? [work, timeout] : [timeout]);
  clearTimeout(timer);
}

/** Shops opened on this server, by username key: one instance each, so every room sees the same state. */
const shops = new Map<string, SharedShop>();
const opening = new Map<string, Promise<SharedShop>>();

/**
 * Open the shop of a player: find or create their user record (users collection), then load the shop it
 * links to. Rejects when the storage can't be read; the next call retries.
 */
export function openShop(name: string, key: string, seen = true): Promise<SharedShop> {
  let pending = opening.get(key);
  if (!pending) {
    pending = (async () => {
      const user = await upsertUser(name, key, seen);
      let shop = shops.get(key);
      if (!shop) {
        shop = new SharedShop(user.shopId);
        shops.set(key, shop);
      }
      await shop.load();
      return shop;
    })().finally(() => opening.delete(key));
    opening.set(key, pending);
  }
  return pending;
}

/** The shop of a player already opened with openShop (by username key). */
export function shopOf(key: string): SharedShop {
  const shop = shops.get(key);
  if (!shop) throw new Error(`Shop of ${key} was not opened`);
  return shop;
}

/**
 * Drop the cached shop of a player (by username key) before deleting their records: the instance is
 * discarded (no more writes) and removed from the cache, so the next openShop starts fresh ($0).
 * Await it before deleting: a write already on its way must land first.
 */
export async function forgetShop(key: string): Promise<void> {
  const shop = shops.get(key);
  shops.delete(key);
  await shop?.discard();
}

/** The server is stopping: write every shop's unsaved changes, waiting at most `timeoutMs` in total. */
export async function flushAllShops(timeoutMs: number): Promise<void> {
  await Promise.all([...shops.values()].map((shop) => shop.flushWithin(timeoutMs)));
}
