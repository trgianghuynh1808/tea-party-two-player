import { createHash, randomUUID } from "node:crypto";
import { encodeLivestockSave, getLegacyCharacter, mergeClimbBest, sanitizeClimbBest, parseLivestockSave, sanitizeGiftBoxDay, sanitizeWardrobe } from "@boba/shared";
import { link, mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getHouseWall, parseHouseWallKey, canBuildCell, houseSlotAt, MAX_HOUSES, type SavedHouse, getHouse, parseHousePaid, getBuildTile, getDecorationDef, getFarmCrop, getFish, isValidShopId, layerOf, parseTileKey, tileKey, emptyFarmSave, FARM_BIRD_MAX, FARM_BIRD_PRICE, FARM_PHASE_LABELS, FARM_CELLS_PER_LAND, FARM_PLOT_COUNT, FARM_WORKER_APPEARANCES, FARM_WORKER_HIRE_PRICE, FARM_WORKER_MAX, FARM_WORKER_TASKS, farmWorkerAppearanceFor, parseProgressSave, type DecorationDef, type FarmCropPhase, type FarmSave, type FarmWorkerAppearance, type FarmWorkerTripSave, type PlacedHouse, type ShopSave, sanitizeGiftClaims, type EventGiftClaim, type EventGiftClaims, type EventId, type EventsConfig } from "@boba/shared";
import type { PinStorage } from "../auth/PinService.js";

/**
 * The game's database: nine collections.
 * - users: one record per username (display name, timestamps, and the id of the user's shop).
 * - shops: money + furniture, linked from the user record by shopId.
 * - decor: portal-added custom furniture (definition + cut-out PNG), one record per kind.
 * - events: one record, the seasonal-event config set in the admin portal.
 * - social: friends and friend requests, one record per username (same id as in users); missing = none.
 * - chats: the last private messages between two friends, one record per pair; missing = none.
 * - pins: the hashed PIN of a player (server/src/auth/), one record per username (same id as in users); missing = none.
 * - pinTries: wrong PINs for a username, only while there are some.
 * - secrets: what this server signs and hashes PINs with, made on first use. Losing it makes every PIN and token invalid.
 *
 * Two backends:
 * - Upstash Redis (REST API) when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set
 *   (keys boba:user:<id>, boba:shop:<shopId>, boba:decor:<kind>, boba:events:config, boba:social:<id>, boba:chat:<id>, boba:pin:<id>, boba:pintries:<id> and boba:secret:<id>). Use this on hosts with an
 *   ephemeral disk (Render free wipes it on every restart/sleep/deploy).
 * - Otherwise JSON files: <DATA_DIR>/users/<id>.json, <DATA_DIR>/shops/<shopId>.json,
 *   <DATA_DIR>/decor/<kind>.json, <DATA_DIR>/events/config.json, <DATA_DIR>/social/<id>.json,
 *   <DATA_DIR>/chats/<id>.json, <DATA_DIR>/pins/<id>.json, <DATA_DIR>/pinTries/<id>.json and <DATA_DIR>/secrets/<id>.json (DATA_DIR defaults to server/data).
 */
type Collection = "users" | "shops" | "decor" | "events" | "social" | "chats" | "pins" | "pinTries" | "secrets";

interface Backend {
  name: string;
  read(collection: Collection, id: string): Promise<string | undefined>;
  write(collection: Collection, id: string, json: string): Promise<void>;
  /** Store a record only if there is none with this id, also against other servers. False = there is one, left as it is. */
  create(collection: Collection, id: string, json: string): Promise<boolean>;
  /** Several records at once (one Redis command), in the order of `ids`. */
  readMany(collection: Collection, ids: string[]): Promise<(string | undefined)[]>;
  /** Several records together: on Redis one command that stores all of them or none. */
  writeMany(collection: Collection, records: [id: string, json: string][]): Promise<void>;
  /** All record ids currently stored in a collection. */
  list(collection: Collection): Promise<string[]>;
  /** Remove one record; a record that isn't there is not an error. */
  delete(collection: Collection, id: string): Promise<void>;
}

// ---------------------------------------------------------------- File backend (local dev / own machine)

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data");

const fileBackend: Backend = {
  name: `files in ${DATA_DIR}`,
  async read(collection, id) {
    try {
      return await readFile(path.join(DATA_DIR, collection, `${id}.json`), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw err;
    }
  },
  /** Write atomically (temp file + rename) so a crash mid-write can't corrupt the save. */
  async write(collection, id, json) {
    const dir = path.join(DATA_DIR, collection);
    const file = path.join(dir, `${id}.json`);
    await mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, json, "utf8");
    await rename(tmp, file);
  },
  /** A hard link fails when the name is taken, and the file appears with its whole content. */
  async create(collection, id, json) {
    const dir = path.join(DATA_DIR, collection);
    const file = path.join(dir, `${id}.json`);
    await mkdir(dir, { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, json, { encoding: "utf8", mode: 0o600 });
      await link(tmp, file);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw err;
    } finally {
      await unlink(tmp).catch(() => {});
    }
  },
  readMany(collection, ids) {
    return Promise.all(ids.map((id) => fileBackend.read(collection, id)));
  },
  async writeMany(collection, records) {
    for (const [id, json] of records) await fileBackend.write(collection, id, json);
  },
  async list(collection) {
    try {
      const files = await readdir(path.join(DATA_DIR, collection));
      return files.filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -".json".length));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  },
  async delete(collection, id) {
    try {
      await unlink(path.join(DATA_DIR, collection, `${id}.json`));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
  },
};

// ---------------------------------------------------------------- Upstash Redis backend (cloud)

const REDIS_TIMEOUT_MS = 10_000;
const REDIS_PREFIX: Record<Collection, string> = { users: "boba:user:", shops: "boba:shop:", decor: "boba:decor:", events: "boba:events:", social: "boba:social:", chats: "boba:chat:", pins: "boba:pin:", pinTries: "boba:pintries:", secrets: "boba:secret:" };

function upstashBackend(url: string, token: string): Backend {
  /** Run one Redis command through the Upstash REST API: POST ["CMD", ...args]. */
  async function command(args: string[]): Promise<unknown> {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(REDIS_TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!res.ok || body.error) {
      // Upstash repeats the command in its errors: a record (or the server's secret) must not end up in the log.
      const reason = (body.error ?? "").replace(/,?\s*command was:.*/is, "");
      throw new Error(`Upstash ${args[0]} failed: ${res.status} ${reason}`.trim());
    }
    // A record that isn't there is `result: null`. No result at all is a broken answer, not a missing record.
    if (body.result === undefined) throw new Error(`Upstash ${args[0]} gave an unreadable answer`);
    return body.result;
  }
  return {
    name: "Upstash Redis",
    async read(collection, id) {
      const result = await command(["GET", REDIS_PREFIX[collection] + id]);
      return typeof result === "string" ? result : undefined;
    },
    async write(collection, id, json) {
      await command(["SET", REDIS_PREFIX[collection] + id, json]);
    },
    async create(collection, id, json) {
      return (await command(["SET", REDIS_PREFIX[collection] + id, json, "NX"])) === "OK";
    },
    async readMany(collection, ids) {
      if (!ids.length) return [];
      const result = await command(["MGET", ...ids.map((id) => REDIS_PREFIX[collection] + id)]);
      if (!Array.isArray(result) || result.length !== ids.length) throw new Error("Upstash MGET gave an unexpected answer");
      return result.map((json) => (typeof json === "string" ? json : undefined));
    },
    async writeMany(collection, records) {
      if (records.length) await command(["MSET", ...records.flatMap(([id, json]) => [REDIS_PREFIX[collection] + id, json])]);
    },
    async list(collection) {
      const prefix = REDIS_PREFIX[collection];
      const ids: string[] = [];
      let cursor = "0";
      do {
        const result = await command(["SCAN", cursor, "MATCH", `${prefix}*`, "COUNT", "1000"]);
        const [next, keys] = Array.isArray(result) ? (result as [unknown, unknown]) : ["0", []];
        cursor = String(next);
        for (const key of Array.isArray(keys) ? keys : []) ids.push(String(key).slice(prefix.length));
      } while (cursor !== "0");
      // SCAN can come back empty on some setups even when matching keys exist; the database is
      // small, so one KEYS call is an acceptable fallback before concluding the collection is empty.
      if (!ids.length) {
        const keys = await command(["KEYS", `${prefix}*`]);
        if (Array.isArray(keys)) return keys.map((key) => String(key).slice(prefix.length));
      }
      return ids;
    },
    async delete(collection, id) {
      await command(["DEL", REDIS_PREFIX[collection] + id]);
    },
  };
}

const backend: Backend =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? upstashBackend(process.env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, ""), process.env.UPSTASH_REDIS_REST_TOKEN)
    : fileBackend;

export const storageName = backend.name;

// ---------------------------------------------------------------- Users

export interface UserRecord {
  version: 1;
  /** Display name as last typed (e.g. "Ngọc"). */
  name: string;
  /** usernameKey(name): names are unique ignoring case. */
  key: string;
  /** Link to the user's shop (money + furniture) in the shops collection. */
  shopId: string;
  characterId?: string;
  createdAt: string;
  lastSeenAt: string;
}

/** Told about every user and shop as it is in storage now (see server/src/social/PlayerIndex.ts). Must not throw. */
export interface RecordWatcher {
  user(user: UserRecord): void;
  /** Saved, or just read. */
  shop(shopId: string, save: ShopSave): void;
  deleted(user: UserRecord): void;
}
let watcher: RecordWatcher | undefined;
export function watchRecords(next: RecordWatcher): void {
  watcher = next;
}

/** Record id of a username key: a hash, since names may contain any letter (ids must be filename-safe). */
export const userIdOf = (usernameKey: string) => `u_${createHash("sha256").update(usernameKey).digest("hex").slice(0, 32)}`;

/** The user record, or undefined if this name never played. Throws if the storage can't be read. */
export async function loadUser(usernameKey: string): Promise<UserRecord | undefined> {
  const raw = await backend.read("users", userIdOf(usernameKey));
  if (raw === undefined) return undefined;
  const data = JSON.parse(raw) as Partial<UserRecord>;
  if (data.key !== usernameKey || !isValidShopId(data.shopId)) throw new Error(`Corrupt user record for ${usernameKey}`);
  if (data.characterId !== undefined && !getLegacyCharacter(data.characterId)) throw new Error("Unknown saved character");
  return data as UserRecord;
}

export async function saveUser(user: UserRecord): Promise<void> {
  await backend.write("users", userIdOf(user.key), JSON.stringify(user, null, 2));
  watcher?.user(user);
}

/**
 * Delete a user's whole footprint: their shop save first, then their PIN (the name is free again) and the user record. Shop first, so a
 * delete interrupted in between leaves a user record without a shop, and the game then recreates
 * an empty shop ($0) on the next join. Callers must first stop the shop from writing (forgetShop).
 */
export async function deleteUserRecords(user: UserRecord): Promise<void> {
  checkId(user.shopId);
  await backend.delete("shops", user.shopId);
  await pinStorage.deletePin(user.key);
  await pinStorage.deleteTries(user.key);
  await backend.delete("users", userIdOf(user.key));
  watcher?.deleted(user);
}

/** Cap a skipped-record reason so it stays readable on one log line. */
const MAX_REASON_LENGTH = 200;

/**
 * The users listing plus storage diagnostics for the admin portal: the backend in use, how many
 * user/shop keys it sees, the user records that could be read, and every skipped record with a
 * short reason. Corrupt records are skipped (same rule as listUsers) so one bad record can't take
 * the whole listing down; only storage errors reject. Read-only.
 */
export async function inspectUsers(): Promise<{
  backend: string;
  userKeys: number;
  shopKeys: number;
  users: UserRecord[];
  skipped: { id: string; reason: string }[];
}> {
  const userIds = await backend.list("users");
  const shopIds = await backend.list("shops");
  const users: UserRecord[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of userIds) {
    let raw: string | undefined;
    try {
      raw = await backend.read("users", id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      skipped.push({ id, reason: `đọc lỗi: ${message}`.slice(0, MAX_REASON_LENGTH) });
      continue;
    }
    if (raw === undefined) {
      skipped.push({ id, reason: "bản ghi không tồn tại" });
      continue;
    }
    let data: Partial<UserRecord>;
    try {
      data = JSON.parse(raw) as Partial<UserRecord>;
    } catch {
      skipped.push({ id, reason: "json hỏng" });
      continue;
    }
    if (typeof data.name !== "string" || typeof data.key !== "string") {
      skipped.push({ id, reason: "thiếu name/key" });
      continue;
    }
    if (userIdOf(data.key) !== id) {
      skipped.push({ id, reason: "id không khớp hash của key" });
      continue;
    }
    if (!isValidShopId(data.shopId)) {
      skipped.push({ id, reason: "shopId không hợp lệ" });
      continue;
    }
    users.push(data as UserRecord);
  }
  const head = skipped.slice(0, 5).map((entry) => `${entry.id}: ${entry.reason}`);
  console.log(
    `[ShopStore] users: ${userIds.length} keys, ${users.length} read, ${skipped.length} skipped` +
      (head.length ? ` (${head.join("; ")})` : ""),
  );
  return { backend: backend.name, userKeys: userIds.length, shopKeys: shopIds.length, users, skipped };
}

/**
 * Every user record in storage. Corrupt records are skipped (see inspectUsers) so one bad file
 * can't take the whole admin listing down; only storage errors reject.
 */
export async function listUsers(): Promise<UserRecord[]> {
  return (await inspectUsers()).users;
}

/**
 * Find or create the user of a name. With seen = true (the player joins), the display name and lastSeenAt
 * are updated; with seen = false (admin tools), an existing record is left as is.
 * New users get the shop id derived from their name, which is also where shops were saved before user
 * records existed, so those saves stay linked.
 */
export function upsertUser(name: string, usernameKey: string, seen = true): Promise<UserRecord> {
  return updateUser(name, usernameKey, seen);
}

export async function confirmUserCharacter(name: string, key: string, characterId: string): Promise<string> {
  if (!getLegacyCharacter(characterId)) throw new Error("Unknown character");
  const user = await updateUser(name, key, false, characterId);
  return user.characterId!;
}

const userUpdates = new Map<string, Promise<UserRecord>>();
async function updateUser(name: string, key: string, seen: boolean, characterId?: string): Promise<UserRecord> {
  const previous = userUpdates.get(key);
  const next = (previous ?? Promise.resolve()).catch(() => {}).then(() => writeUserUpdate(name, key, seen, characterId));
  userUpdates.set(key, next);
  try {
    return await next;
  } finally {
    if (userUpdates.get(key) === next) userUpdates.delete(key);
  }
}

async function writeUserUpdate(name: string, usernameKey: string, seen: boolean, characterId?: string): Promise<UserRecord> {
  const now = new Date().toISOString();
  const existing = await loadUser(usernameKey);
  if (existing && !seen && (!characterId || existing.characterId)) return existing;
  const user: UserRecord = existing
    ? { ...existing, ...(seen ? { name, lastSeenAt: now } : {}) }
    : { version: 1, name, key: usernameKey, shopId: userIdOf(usernameKey), createdAt: now, lastSeenAt: now };
  if (characterId) user.characterId ??= characterId;
  await saveUser(user);
  if (!existing) console.log(`[ShopStore] new user ${name} -> shop ${user.shopId}`);
  return user;
}

// ---------------------------------------------------------------- Shops

const checkId = (shopId: string) => {
  if (!isValidShopId(shopId)) throw new Error(`Invalid shop id: ${shopId}`);
};

/** Validate a save (from storage or an uploaded backup). Invalid entries are dropped. */
export function parseShopSave(data: unknown): ShopSave {
  const save = (data && typeof data === "object" ? data : {}) as Partial<ShopSave>;
  // Garden parts over the current limits are dropped and refunded into this save's wallet.
  const { farm, refund: farmRefund } = parseFarmSave(save.farm);
  const { livestock, refund: livestockRefund } = parseLivestockSave(save.livestock, Date.now());
  const refund = farmRefund + livestockRefund;
  const money = Number.isFinite(save.money) ? Math.max(0, Math.floor(save.money!)) : 0;
  return {
    version: 1,
    money: Math.max(0, Math.floor(money + refund)),
    // Old saves have no rod: the starting rod (level 1). Clamped to the levels that exist.
    rodLevel: Number.isFinite(save.rodLevel) ? Math.min(5, Math.max(1, Math.floor(save.rodLevel!))) : 1,
    // Old saves have no wardrobe: no character created yet.
    wardrobe: sanitizeWardrobe(save.wardrobe),
    decorations: (Array.isArray(save.decorations) ? save.decorations : [])
      .filter((d) => d && getDecorationDef(d.kind) && Number.isFinite(d.x) && Number.isFinite(d.y))
      .map(({ kind, x, y, rotation }) => ({ kind, x, y, rotation: Number.isFinite(rotation) ? rotation : 0 })),
    // A restored backup never brings its own: mergeShopSave keeps the current day's count.
    giftBoxDay: sanitizeGiftBoxDay(save.giftBoxDay),
    tiles: parseTiles(save.tiles),
    tileRotations: parseTileRotations(save.tileRotations),
    // Old saves have no caught log: starts empty. Only species in FISH with integer counts >= 1 are kept.
    caught: parseCaughtLog(save.caught),
    // Old saves have no garden: starts empty. Ids, counts, levels and deadlines are re-filtered.
    farm,
    // Old saves have no livestock farm: starts empty. Kept as written (encoded), see ShopSave.livestock.
    livestock: encodeLivestockSave(livestock),
    // Old saves have no progression: starts at level 1 with zero stats.
    progress: parseProgressSave(save.progress),
    // Old saves have no house. Whether it still fits the yard is checked when the shop loads (SharedShop.apply).
    house: parseHouse(save.house) ?? null,
    houses: parseMoreHouses(save.houses),
    houseWalls: parseHouseWalls(save.houseWalls),
    eventGifts: sanitizeGiftClaims(save.eventGifts),
    climbBest: sanitizeClimbBest(save.climbBest),
  };
}

/** Does a save say where its house stands? */
const hasHouseCell = (data: Record<string, unknown>) => Number.isInteger(data.cx) && Number.isInteger(data.cy);

/**
 * The house from a save: undefined when there is none or its kind doesn't exist. An unreadable cell becomes (0, 0), on
 * the shop's lot: loading the shop then finds it another spot or refunds it (restoreHouseSpot), so nothing paid is lost.
 */
function parseHouse(data: unknown): PlacedHouse | undefined {
  if (!isRecord(data)) return undefined;
  const { kind, cx, cy } = data;
  if (typeof kind !== "string" || !getHouse(kind)) {
    console.warn(`[ShopStore] dropped an unreadable house (${String(kind)}) from a save`);
    return undefined;
  }
  const known = hasHouseCell(data);
  if (!known) console.warn(`[ShopStore] house ${kind} in a save has no readable cell, it gets a new spot`);
  const paid = parseHousePaid(data.paid);
  return { kind, cx: known ? (cx as number) : 0, cy: known ? (cy as number) : 0, ...(paid === undefined ? {} : { paid }) };
}

/** The houses beyond the first. One without a readable slot of its own takes a free one, so it isn't lost. */
function parseMoreHouses(data: unknown): SavedHouse[] {
  const bySlot = new Map<number, SavedHouse>();
  for (const entry of Array.isArray(data) ? data : []) {
    const house = parseHouse(entry);
    if (!house) continue;
    const free = (slot: unknown): slot is number => Number.isInteger(slot) && (slot as number) > 0 && (slot as number) < MAX_HOUSES && !bySlot.has(slot as number);
    const slot = [(entry as Record<string, unknown>).slot, ...Array.from({ length: MAX_HOUSES }, (_, i) => i)].find(free);
    if (slot === undefined) console.warn(`[ShopStore] dropped house ${house.kind}: a save holds more than ${MAX_HOUSES}`);
    else bySlot.set(slot, { slot, ...house });
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

/**
 * An uploaded save on top of the shop's current one (admin restore): parts that are missing or have the
 * wrong type keep their current value, so a body with only money never resets EXP, the rod or the garden.
 * Facings belong to the uploaded tiles: new tiles without facings start at the front.
 */
export function mergeShopSave(data: unknown, current: ShopSave): ShopSave {
  const given = isRecord(data) ? data : {};
  const merged: Record<string, unknown> = { ...current };
  for (const field of ["money", "rodLevel"]) if (Number.isFinite(given[field])) merged[field] = given[field];
  // A backup from before the character was created keeps the current one (and its gift stays taken).
  if (isRecord(given.wardrobe) && given.wardrobe.created === true) merged.wardrobe = given.wardrobe;
  if (Array.isArray(given.houses)) merged.houses = given.houses;
  if (Array.isArray(given.decorations)) {
    // A backup from before several houses keeps the current other houses, so what stands in them stays too.
    const inOthers = Array.isArray(given.houses) ? [] : current.decorations.filter((d) => (houseSlotAt(d) ?? 0) > 0);
    merged.decorations = [...given.decorations, ...inOthers];
  }
  if (isRecord(given.tiles)) merged.tileRotations = {};
  // A backup from before partition walls keeps the current ones where the furniture leaves room for them.
  if (isRecord(given.houseWalls)) merged.houseWalls = given.houseWalls;
  for (const field of ["tiles", "tileRotations", "caught", "farm"]) if (isRecord(given[field])) merged[field] = given[field];
  // A backup from before the livestock farm (or with an unreadable one) keeps the current farm.
  if (isRecord(given.livestock) && !Array.isArray(given.livestock)) merged.livestock = given.livestock;
  // null = explicitly no house (what a backup of a shop without one says); an unreadable house keeps the current one.
  if (given.house === null) merged.house = null;
  else if (isRecord(given.house) && hasHouseCell(given.house) && parseHouse(given.house)) merged.house = given.house;
  if (isRecord(given.progress)) {
    const numbers = Object.entries(given.progress).filter(([, value]) => Number.isFinite(value));
    merged.progress = { ...current.progress, ...Object.fromEntries(numbers) };
  }
  // Gifts already taken stay taken: an older backup must not let the player claim the same round again.
  const gifts: EventGiftClaims = { ...current.eventGifts };
  for (const [id, claim] of Object.entries(sanitizeGiftClaims(given.eventGifts)) as [EventId, EventGiftClaim][]) {
    if (claim.round > (gifts[id]?.round ?? 0)) gifts[id] = claim;
  }
  merged.eventGifts = gifts;
  merged.climbBest = mergeClimbBest(sanitizeClimbBest(current.climbBest), sanitizeClimbBest(given.climbBest));
  return parseShopSave(merged);
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";

/** Finite non-negative timestamp from a save (0 when unreadable). */
const validTime = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** Integer clamped into [min, max]; `fallback` when it isn't a finite number. */
const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(v)));
};

/** Garden phases in save order (the keys of FARM_PHASE_LABELS). */
const FARM_PHASES = Object.keys(FARM_PHASE_LABELS) as FarmCropPhase[];

/** Crop-keyed counts from a save: unknown crop ids and counts that are not integers >= 1 are dropped. */
function parseFarmCounts(data: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!isRecord(data)) return counts;
  for (const [id, count] of Object.entries(data)) {
    if (!getFarmCrop(id) || typeof count !== "number" || !Number.isInteger(count) || count < 1) continue;
    counts[id] = count;
  }
  return counts;
}

function isFarmPlotId(id: unknown): id is number {
  return typeof id === "number" && Number.isInteger(id) && id >= 0 && id < FARM_PLOT_COUNT;
}

/**
 * A worker's in-progress trip from a save. Only trips with a real plot, positive finite milestones
 * that strictly increase (depart < work < return) and a `nextActAt` naming the next milestone (workAt
 * or returnAt) are kept. A trip already past its deadline by wall-clock time is still kept: catch-up
 * replays it from its milestones. Anything else is dropped (the worker reads as free at home).
 */
function parseWorkerTrip(data: unknown, nextActAt: number, legacy = false): FarmWorkerTripSave | undefined {
  if (!isRecord(data)) return undefined;
  let plotId = data.plotId;
  // Old saves had 4 plots (ids 0..3): plot i is now plot i * 6 (the first cell of land i).
  if (legacy) plotId = typeof plotId === "number" && Number.isInteger(plotId) && plotId >= 0 && plotId < LEGACY_LAND_COUNT ? plotId * FARM_CELLS_PER_LAND : undefined;
  const departAt = validTime(data.departAt);
  const workAt = validTime(data.workAt);
  const returnAt = validTime(data.returnAt);
  if (!isFarmPlotId(plotId)) return undefined;
  if (!(departAt > 0 && workAt > departAt && returnAt > workAt)) return undefined;
  if (nextActAt !== workAt && nextActAt !== returnAt) return undefined;
  return { plotId, departAt, workAt, returnAt };
}

/**
 * Old saves had four bird species (1 sẻ, 2 sáo, 3 ưng, 4 Băng); now there are two looks
 * (1 = Chim lửa, 2 = Chim Băng). Species 4 becomes the ice look and the fire-drawn ones the fire look.
 * `inBirdsArray` saves may already hold new codes, so 2 must stay 2 there (re-reading a migrated save
 * must not turn ice birds into fire birds); the single-bird `birdLevel` format is always old.
 */
function birdLookFromSaved(level: number, inBirdsArray: boolean): number {
  if (level >= 4) return 2;
  return inBirdsArray && level === 2 ? 2 : 1;
}

/**
 * Prices plots 4 and 5 had when the garden had six plots. Used only to refund those plots when an old
 * save is read (the garden now has 4 lands of 6 plots each); never a price in the shop.
 */
const LEGACY_PLOT_PRICES: Readonly<Record<number, number>> = { 4: 180, 5: 250 };
/** Old saves (one pot per plot) had at most 6 plots, ids 0..5; the first 4 became lands 0..3. */
const LEGACY_MAX_PLOTS = 6;
const LEGACY_LAND_COUNT = 4;

/**
 * The garden from a save: unknown ids and unreadable counts / levels / deadlines are dropped, and the
 * plots are rebuilt 0..FARM_PLOT_COUNT-1 so the garden is always whole. A missing or unreadable garden
 * (saves from before the farm existed) comes back empty.
 *
 * Old saves can exceed the current limits (the legacy plots 4 and 5, workers past FARM_WORKER_MAX, birds
 * past FARM_BIRD_MAX). The excess is dropped and
 * `refund` is what it cost: each owned legacy plot (LEGACY_PLOT_PRICES; pots, crops and seeds are not refunded), each readable worker past FARM_WORKER_MAX
 * (FARM_WORKER_HIRE_PRICE) and each readable bird in `birds` past FARM_BIRD_MAX (FARM_BIRD_PRICE). The
 * single-bird `birdLevel` format is never over the limit. The refund comes from the save's own data,
 * so a save already within the limits refunds 0 and re-reading a migrated save never pays twice.
 */
function parseFarmSave(data: unknown): { farm: FarmSave; refund: number } {
  const farm = emptyFarmSave();
  let refund = 0;
  if (!isRecord(data)) return { farm, refund };
  // Saves before the 28-crop, potless catalog have no flag. Their crop ids (carrot, lettuce) now mean
  // something else, so plants and warehouse are cleared; pots are simply ignored. Nothing is refunded.
  const isCropsV2 = data.cropsV2 === true;
  const refundedPlots = new Set<number>();
  const savedPlots: unknown[] = Array.isArray(data.plots) ? data.plots : [];
  // An old save (one big pot per plot) never has an id past LEGACY_MAX_PLOTS - 1; a current one holds 24 plots.
  const legacy = savedPlots.every((e) => !isRecord(e) || typeof e.id !== "number" || e.id < LEGACY_MAX_PLOTS) && savedPlots.length <= LEGACY_MAX_PLOTS;
  for (const entry of savedPlots) {
    if (!isRecord(entry) || typeof entry.id !== "number" || !Number.isInteger(entry.id)) continue;
    let id = entry.id;
    if (legacy) {
      const legacyPrice = LEGACY_PLOT_PRICES[id];
      if (legacyPrice !== undefined && entry.owned === true && !refundedPlots.has(id)) {
        refundedPlots.add(id);
        refund += legacyPrice;
      }
      if (id < 0 || id >= LEGACY_LAND_COUNT) continue;
      // Plot i becomes the first cell of land i; the land's other 5 cells are empty but owned with it.
      for (let c = 1; c < FARM_CELLS_PER_LAND; c++) farm.plots[id * FARM_CELLS_PER_LAND + c].owned = entry.owned === true;
      id *= FARM_CELLS_PER_LAND;
    }
    if (id < 0 || id >= FARM_PLOT_COUNT) continue;
    const plot = farm.plots[id];
    plot.owned = entry.owned === true;
    plot.tilled = entry.tilled === true;
    // Plants of a save without the cropsV2 flag are dropped: the catalog was replaced (no refund).
    if (isCropsV2 && isRecord(entry.crop)) {
      const cropRec = entry.crop;
      if (typeof cropRec.species === "string" && getFarmCrop(cropRec.species)) {
        const phase = FARM_PHASES.find((p) => p === cropRec.phase);
        // A growing crop without a readable phase end would never advance: it is dropped.
        const endsAt = validTime(cropRec.phaseEndsAt);
        if (phase && (phase === "sown" || endsAt > 0)) {
          plot.crop = { species: cropRec.species, phase, phaseEndsAt: phase === "sown" ? 0 : endsAt };
        }
      }
    }
    plot.pest = plot.crop !== null && entry.pest === true;
    plot.pestCooldownUntil = validTime(entry.pestCooldownUntil);
  }
  if (isCropsV2 && isRecord(data.storage)) {
    farm.storage.vegetables = parseFarmCounts(data.storage.vegetables);
    farm.storage.seeds = parseFarmCounts(data.storage.seeds);
    farm.storage.pests = parseFarmCounts(data.storage.pests);
  }
  if (Array.isArray(data.workers)) {
    for (const entry of data.workers) {
      if (!isRecord(entry)) continue;
      if (farm.workers.length >= FARM_WORKER_MAX) {
        refund += FARM_WORKER_HIRE_PRICE;
        continue;
      }
      // Workers do every task now: an old save's per-task worker becomes a general one, and `species` is ignored.
      const nextActAt = validTime(entry.nextActAt);
      const trip = parseWorkerTrip(entry.trip, nextActAt, legacy);
      // `task` is the task of the trip in progress: kept only with a valid trip, dropped for a free worker.
      const task = trip ? FARM_WORKER_TASKS.find((t) => t === entry.task) : undefined;
      // A worker saved without a look gets one from its old task if it had one, else the sunflower.
      const oldTask = FARM_WORKER_TASKS.find((t) => t === entry.task);
      const appearance: FarmWorkerAppearance =
        typeof entry.appearance === "string" && (FARM_WORKER_APPEARANCES as readonly string[]).includes(entry.appearance)
          ? (entry.appearance as FarmWorkerAppearance)
          : oldTask ? farmWorkerAppearanceFor(oldTask) : "sunflower";
      farm.workers.push({ ...(task ? { task } : {}), nextActAt, appearance, ...(trip ? { trip } : {}) });
    }
  }
  if (Array.isArray(data.birds)) {
    for (const entry of data.birds) {
      if (!isRecord(entry)) continue;
      if (farm.birds.length >= FARM_BIRD_MAX) {
        refund += FARM_BIRD_PRICE;
        continue;
      }
      const level = birdLookFromSaved(clampInt(entry.level, 1, 4, 1), true);
      const nextActAt = validTime(entry.nextActAt);
      const trip = parseWorkerTrip(entry.trip, nextActAt, legacy);
      farm.birds.push({ level, nextActAt, ...(trip ? { trip } : {}) });
    }
  } else {
    // Saves from before birds were bought one by one: one bird of the same species, keeping the
    // trip in flight (only its main target; the old second target is dropped).
    const saved = clampInt(data.birdLevel, 0, 4, 0);
    if (saved > 0) {
      const level = birdLookFromSaved(saved, false);
      const nextActAt = validTime(data.birdNextAt);
      const trip = parseWorkerTrip(data.birdTrip, nextActAt, legacy);
      farm.birds.push({ level, nextActAt, ...(trip ? { trip } : {}) });
    }
  }
  farm.processedAt = validTime(data.processedAt);
  return { farm, refund };
}

/** Caught-species log ("sổ cá") from a save: unknown ids and non-integer / < 1 counts are dropped. */
function parseCaughtLog(data: unknown): Record<string, number> {
  const caught: Record<string, number> = {};
  if (!data || typeof data !== "object") return caught;
  for (const [id, count] of Object.entries(data)) {
    if (!getFish(id) || !Number.isInteger(count) || (count as number) < 1) continue;
    caught[id] = count;
  }
  return caught;
}

/** Partition walls from a save: only known kinds on readable cells. Whether they still fit is checked in SharedShop.apply. */
function parseHouseWalls(data: unknown): Record<string, string> {
  const walls: Record<string, string> = {};
  if (!data || typeof data !== "object") return walls;
  let dropped = 0;
  for (const [key, kind] of Object.entries(data)) {
    if (parseHouseWallKey(key) && typeof kind === "string" && getHouseWall(kind)) walls[key] = kind;
    else dropped++;
  }
  if (dropped) console.warn(`[ShopStore] dropped ${dropped} unreadable partition wall(s) from a save`);
  return walls;
}

/** Prop facings from a save: only structure keys with an integer index are kept (missing in old saves). */
function parseTileRotations(data: unknown): Record<string, number> {
  const rotations: Record<string, number> = {};
  if (!data || typeof data !== "object") return rotations;
  for (const [key, rot] of Object.entries(data)) {
    const cell = parseTileKey(key);
    if (cell?.layer !== "structure" || !Number.isInteger(rot) || (rot as number) < 0) continue;
    rotations[key] = rot as number;
  }
  return rotations;
}

/** Saves from the first yard version keyed cells as "12,7" (one tile per cell, no layers). */
const LEGACY_TILE_KEY = /^(\d+),(\d+)$/;

function parseTiles(data: unknown): Record<string, string> {
  const tiles: Record<string, string> = {};
  if (!data || typeof data !== "object") return tiles;
  let dropped = 0;
  for (const [key, kind] of Object.entries(data)) {
    const def = typeof kind === "string" ? getBuildTile(kind) : undefined;
    const legacy = LEGACY_TILE_KEY.exec(key);
    // Old single-layer key: move the tile to the layer its kind belongs to (floor or structure).
    const cell = legacy && def ? { cx: Number(legacy[1]), cy: Number(legacy[2]), layer: layerOf(def) } : parseTileKey(key);
    // The kind must belong on that layer (a wall saved under a floor key is dropped).
    if (cell && def && layerOf(def) === cell.layer && canBuildCell(cell.cx, cell.cy)) {
      tiles[tileKey(cell.cx, cell.cy, cell.layer)] ??= def.kind;
    } else {
      dropped++;
    }
  }
  // Never silent: a format change that doesn't read old saves would wipe them on the next save.
  if (dropped) console.warn(`[ShopStore] dropped ${dropped} unreadable yard tile(s) from a save`);
  return tiles;
}

/**
 * Load a saved shop, or undefined if it doesn't exist yet.
 * Throws if the storage can't be read (callers must not overwrite the save in that case).
 */
export async function loadShop(shopId: string): Promise<ShopSave | undefined> {
  checkId(shopId);
  const raw = await backend.read("shops", shopId);
  if (raw === undefined) return undefined;
  const save = parseShopSave(JSON.parse(raw));
  watcher?.shop(shopId, save);
  return save;
}

export async function saveShop(shopId: string, save: ShopSave): Promise<void> {
  checkId(shopId);
  const json = JSON.stringify(save, null, 2);
  await backend.write("shops", shopId, json);
  watcher?.shop(shopId, save);
}

/** The event gifts taken in every saved shop, by shop id. Unreadable saves are skipped. */
export async function loadAllGiftClaims(): Promise<[string, EventGiftClaims][]> {
  const ids = await backend.list("shops");
  return Promise.all(
    ids.map(async (id): Promise<[string, EventGiftClaims]> => {
      const raw = await backend.read("shops", id);
      try {
        return [id, sanitizeGiftClaims((JSON.parse(raw ?? "{}") as Partial<ShopSave> | null)?.eventGifts)];
      } catch {
        return [id, {}];
      }
    }),
  );
}

// ---------------------------------------------------------------- All players in short, friends

const SCAN_USERS = 100;
/** Shop saves are some 5 to 50 KB each. */
const SCAN_SHOPS = 25;

const parseJson = (raw: string | undefined): unknown => {
  try {
    return raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/**
 * Every user with their shop save as stored (not validated), in batches: few commands and little memory. Unreadable
 * users are skipped, an unreadable shop is undefined; only storage errors reject.
 */
export async function* scanPlayers(): AsyncGenerator<{ user: UserRecord; shop: unknown }[]> {
  const ids = [...new Set(await backend.list("users"))]; // SCAN may repeat a key
  for (let i = 0; i < ids.length; i += SCAN_USERS) {
    const batch = ids.slice(i, i + SCAN_USERS);
    const raw = await backend.readMany("users", batch);
    const users = raw.flatMap((json, n) => {
      const user = parseJson(json) as Partial<UserRecord> | null | undefined;
      const valid = typeof user?.name === "string" && typeof user.key === "string" && userIdOf(user.key) === batch[n] && isValidShopId(user.shopId);
      return valid ? [user as UserRecord] : [];
    });
    for (let j = 0; j < users.length; j += SCAN_SHOPS) {
      const owners = users.slice(j, j + SCAN_SHOPS);
      const shops = await backend.readMany("shops", owners.map((user) => user.shopId));
      yield owners.map((user, n) => ({ user, shop: parseJson(shops[n]) }));
    }
  }
}

/** The saved friends of these username keys, not validated (see parseSocial); undefined = none saved. */
export async function readSocial(keys: string[]): Promise<unknown[]> {
  const raw = await backend.readMany("social", keys.map(userIdOf));
  return raw.map((json, i) => {
    const data = parseJson(json);
    if (json !== undefined && data === undefined) console.warn(`[ShopStore] ignored a corrupt friends record of ${keys[i]}`);
    return data;
  });
}

export async function writeSocial(records: { key: string }[]): Promise<void> {
  await backend.writeMany("social", records.map((record) => [userIdOf(record.key), JSON.stringify(record)]));
}

export async function deleteSocial(key: string): Promise<void> {
  await backend.delete("social", userIdOf(key));
}

// ---------------------------------------------------------------- Private messages

/** Record id of two username keys (sorted). Names never contain a line break, so no two pairs share one. */
const chatIdOf = (players: readonly [string, string]) => `c_${createHash("sha256").update(players.join("\n")).digest("hex").slice(0, 32)}`;

/** The saved conversations of these pairs, not validated (see parseConversation); undefined = none saved. */
export async function readChats(pairs: (readonly [string, string])[]): Promise<unknown[]> {
  const raw = await backend.readMany("chats", pairs.map(chatIdOf));
  return raw.map((json, i) => {
    const data = parseJson(json);
    if (json !== undefined && data === undefined) console.warn(`[ShopStore] ignored a corrupt chat record ${chatIdOf(pairs[i])}`);
    return data;
  });
}

export async function writeChats(records: { players: readonly [string, string] }[]): Promise<void> {
  await backend.writeMany("chats", records.map((record) => [chatIdOf(record.players), JSON.stringify(record)]));
}

export async function deleteChat(players: readonly [string, string]): Promise<void> {
  await backend.delete("chats", chatIdOf(players));
}

// ---------------------------------------------------------------- Player PINs

const PIN_SECRET_ID = "pin";

/** Parsed record. The JSON error is replaced: it quotes the text. */
async function readPrivate(collection: Collection, id: string): Promise<unknown> {
  const raw = await backend.read(collection, id);
  const data = parseJson(raw);
  if (raw !== undefined && data === undefined) throw new Error(`Corrupt record in ${collection}`);
  return data;
}

async function readPinSecret(): Promise<string | undefined> {
  const data = (await readPrivate("secrets", PIN_SECRET_ID)) as { value?: unknown } | null | undefined;
  if (data === undefined) return undefined;
  if (typeof data?.value !== "string" || data.value.length < 32) throw new Error("Corrupt PIN secret");
  return data.value;
}

/** See PinStorage: everything rejects when storage can't be read, nothing unreadable passes for missing. */
export const pinStorage: PinStorage = {
  readPin: (key) => readPrivate("pins", userIdOf(key)),
  createPin: (key, record) => backend.create("pins", userIdOf(key), JSON.stringify(record)),
  deletePin: (key) => backend.delete("pins", userIdOf(key)),
  // Tries that can't be parsed count as none: they must not keep anyone out for good.
  readTries: async (key) => parseJson(await backend.read("pinTries", userIdOf(key))),
  writeTries: (key, tries) => backend.write("pinTries", userIdOf(key), JSON.stringify(tries)),
  deleteTries: (key) => backend.delete("pinTries", userIdOf(key)),
  async secret(fresh) {
    const saved = await readPinSecret();
    if (saved) return saved;
    if (await backend.create("secrets", PIN_SECRET_ID, JSON.stringify({ version: 1, value: fresh }))) return fresh;
    const first = await readPinSecret(); // another server was faster
    if (!first) throw new Error("The PIN secret is not readable yet");
    return first;
  },
};

// ---------------------------------------------------------------- Custom furniture (admin portal)

/** A portal-added furniture piece as stored: its catalog definition plus the cut-out PNG (base64). */
export interface CustomDecorRecord {
  version: 1;
  def: DecorationDef;
  /** Served at GET /custom-decor/<kind>.png. */
  imagePng: string;
}

export async function saveCustomDecor(kind: string, record: CustomDecorRecord): Promise<void> {
  await backend.write("decor", kind, JSON.stringify(record, null, 2));
}

/** Every stored custom piece. Corrupt records are skipped with a warning so one bad record can't stop the server. */
export async function loadCustomDecors(): Promise<CustomDecorRecord[]> {
  const records: CustomDecorRecord[] = [];
  for (const id of await backend.list("decor")) {
    const raw = await backend.read("decor", id);
    if (raw === undefined) continue;
    try {
      records.push(JSON.parse(raw) as CustomDecorRecord);
    } catch {
      console.warn(`[ShopStore] skipped corrupt custom decor record ${id}`);
    }
  }
  return records;
}

export async function deleteCustomDecor(kind: string): Promise<void> {
  await backend.delete("decor", kind);
}

// ---------------------------------------------------------------- Seasonal events (admin portal)

/** Record id; EVENTS_RECORD gives the e2e server its own, so tests never touch a dev server's config. */
const EVENTS_RECORD = /^[\w-]+$/.test(process.env.EVENTS_RECORD ?? "") ? process.env.EVENTS_RECORD! : "config";

/** The saved event config, not validated; undefined when nothing (or nothing readable as JSON) is saved. */
export async function loadEventsRecord(): Promise<unknown> {
  const raw = await backend.read("events", EVENTS_RECORD);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    console.warn("[ShopStore] ignored a corrupt event config record");
    return undefined;
  }
}

export async function saveEventsRecord(events: EventsConfig): Promise<void> {
  await backend.write("events", EVENTS_RECORD, JSON.stringify(events, null, 2));
}
