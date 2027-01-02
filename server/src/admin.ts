import { timingSafeEqual } from "node:crypto";
import express, { type Application, type NextFunction, type Request, type Response } from "express";
import {
  ADMIN_MAX_LEVEL,
  CUSTOM_DECOR_MAX_IMAGE_BYTES,
  CUSTOM_DECOR_MAX_ITEMS,
  CUSTOM_DECOR_PREFIX,
  DECORATION_CATALOG,
  EVENT_IDS,
  hasMoneyGift,
  EVENT_PARTS,
  MAX_GIFT_AMOUNT,
  MAX_GIFT_MESSAGE_LENGTH,
  addCustomDecoration,
  areaOf,
  getLivestockBarn,
  LIVESTOCK_ANIMALS,
  livestockProductsValue,
  decorPropKind,
  getHouse,
  isCustomDecoration,
  levelFromExp,
  minExpForLevel,
  normalizeUsername,
  parseCustomDecoration,
  removeCustomDecoration,
  usernameKey,
  type EventId,
} from "@boba/shared";
import { deleteCustomDecor, deleteUserRecords, listUsers, loadUser, saveCustomDecor, storageName, type CustomDecorRecord } from "./persistence/ShopStore.js";
import { forgetShop, openShop, type Piece, type RefundMode, type SharedShop } from "./shop/SharedShop.js";
import { eventConfig, hasUnsavedEvents, isEventRunning, replayGift, selectEvent, updateEvent } from "./events/EventStore.js";
import { countGiftClaims } from "./events/giftClaims.js";
import { chat } from "./chat/service.js";
import { forgetFriendsOf, friendKeys, friendsBackup, restoreFriends } from "./social/service.js";
import { pushFriendStates } from "./rooms/PresenceRoom.js";
import { forgetRefusal } from "./rooms/playerAccess.js";
import { deleteCustomDecorImage, getCustomDecorImage, setCustomDecorImage } from "./customDecor.js";

/**
 * Admin API (backups / restores / the /portal admin page), enabled only when ADMIN_TOKEN is set.
 * Send the token as "Authorization: Bearer <ADMIN_TOKEN>"; the token is never logged or put in URLs.
 * - GET    /admin/users                     -> all users with money, level, xp, furniture counts per venue (tea shop,
 *   restaurant, house) and the house they own
 * - GET    /admin/users/:name               -> the user record + their shop (money + furniture), live from the server
 *   and everything else in the save, the garden and the livestock farm included: keep it as the backup. `shop.social`
 *   holds their friends and friend requests; restoring it links both sides again, only while the user has none.
 *   Private messages are not in the answer
 * - PUT    /admin/users/:name/shop          -> body = a shop save ({ money, decorations }): replaces that user's shop
 *   (creates the user if they never played); fields missing from the body keep their current value
 *   (`house: null` removes the house, without a refund). A backup from before the livestock farm keeps the current farm;
 *   { livestock } alone brings back only the farm.
 *   `saved: false` = applied, but the storage write failed and is being retried. Works while the server runs: open rooms update right away.
 * - DELETE /admin/users/:name               -> body { confirm: true }: deletes the user's record, shop save
 *   (money + furniture), PIN, friends and private messages from storage, no backup. 409 while the user is in a room; the shop's late
 *   saves are blocked, so a deleted user can't be written back.
 * - GET    /admin/users/:name/decorations   -> that user's furniture with venue (tea shop / restaurant / house), plus
 *   the house they own ({ kind, label, price, cx, cy } or null), their money and level (level, xp, xp inside the level `into` / `needed`, and the settable `maxLevel`)
 * - PATCH  /admin/users/:name/money        -> body { set } (new total, >= 0) or { delta } (add/remove)
 * - PATCH  /admin/users/:name/level        -> body { set } (level, 1..ADMIN_MAX_LEVEL): sets xp to that level's
 *   minimum, so the xp bar restarts at 0; money and the other stats stay
 * - GET    /admin/users/:name/pin          -> whether the name has a PIN, and DELETE the same to reset it: both are in
 *   auth/routes.ts (registerPinAdminRoutes), behind the token check of this file
 * - DELETE /admin/users/:name/decorations -> body { ids } or { venue } ("shop" | "restaurant" | "house"),
 *   optional { refund: "full" | "none" } (default full): removed pieces refund their FULL price
 * - GET    /admin/users/:name/tiles     -> that user's yard tiles grouped by kind (label, shape, price, count)
 * - DELETE /admin/users/:name/tiles     -> body { kinds } (tile kind array) or { all: true }, optional
 *   { refund: "full" | "none" } (default full): removed tiles refund their FULL price per cell
 * - POST   /admin/decorations/reset         -> body { venue: "restaurant", refund: "full", dryRun? }:
 *   removes every user's restaurant furniture (dryRun previews the totals without changing anything)
 * - GET    /admin/custom-decor              -> the portal-added custom furniture (catalog definitions)
 * - POST   /admin/custom-decor              -> body { def, imageBase64? }: add a custom piece, or replace
 *   one by posting the same kind (the artwork is kept when imageBase64 is omitted; a new piece needs
 *   a PNG, signature-checked and <= CUSTOM_DECOR_MAX_IMAGE_BYTES; 409 over CUSTOM_DECOR_MAX_ITEMS)
 * - DELETE /admin/custom-decor/:kind        -> removes the piece; 404 if unknown, 409 while any user's
 *   furniture or yard still uses it
 * - GET    /admin/events                    -> { events: { <id>: { config, running, claimed, parts, moneyGift } }, now, saved, storage,
 *   maxGiftAmount, maxGiftMessageLength }; `claimed` = players who took the current gift round
 *   (null = could not be counted right now), `parts` = the switches this event has (EVENT_PARTS)
 * - PUT    /admin/events                    -> body { on: <id> | null }: the one event switched on, null = all off
 * - PUT    /admin/events/:id                -> body = any part of an EventConfig; missing or invalid fields keep their
 *   value, numbers are clamped, startAt / endAt: null clears the date, gift.round is ignored. 400 if it would end
 *   before it starts. Switching an event on switches the others off. Applies at once; `saved: false` = the storage write failed and is being retried.
 * - POST   /admin/events/:id/replay-gift    -> body { round } (the current one): starts the next gift round; 409 if it moved on
 *   (all three answer like GET)
 */
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";
const JSON_BODY = express.json({ limit: "100kb" });

function isAdmin(header: string | undefined): boolean {
  if (!ADMIN_TOKEN) return false;
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(ADMIN_TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A refund mode from a request body: default "full", 400 on anything else. */
function parseRefundMode(value: unknown): RefundMode | undefined {
  return value === undefined ? "full" : value === "full" || value === "none" ? value : undefined;
}

/** The open shop of a user by display name, or a 404 response if they never played. */
async function shopOfUser(name: string) {
  const user = await loadUser(usernameKey(name));
  if (!user) return { error: 404 as const };
  return { shop: await openShop(user.name, user.key, false) };
}

/** One of a user's houses, with its catalog name and price; null = none. */
function houseInfo(house: SharedShop["house"]) {
  if (!house) return null;
  const def = getHouse(house.kind);
  return { kind: house.kind, label: def?.label ?? house.kind, price: def?.price ?? 0, cx: house.cx, cy: house.cy };
}

/** Every house a user owns, with its slot. */
const housesInfo = (shop: SharedShop) => shop.houses.flatMap((h, slot) => (h ? [{ slot, ...houseInfo(h)! }] : []));

/** What stands in the livestock farm, for the user list and the user's page. */
function livestockInfo({ livestock }: SharedShop) {
  const products = Object.values(livestock.products).reduce((sum, p) => sum + p.count, 0);
  const { barns, workers, mill } = livestock;
  return {
    animals: livestock.animals.length,
    species: LIVESTOCK_ANIMALS.flatMap(({ id, name }) => {
      const count = livestock.animals.filter((a) => a.species === id).length;
      return count ? [{ id, name, count }] : [];
    }),
    barns: barns.map((id) => getLivestockBarn(id)?.name ?? id),
    workers: workers.length,
    mill: !!mill,
    products,
    productsValue: livestockProductsValue(livestock),
  };
}

/** Kind for a new custom piece: custom_<slug from the label>, with a random suffix while the slug is taken. */
function generateCustomKind(label: string): string {
  const slug =
    label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "item";
  if (!getCustomDecorImage(`${CUSTOM_DECOR_PREFIX}${slug}`)) return `${CUSTOM_DECOR_PREFIX}${slug}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const kind = `${CUSTOM_DECOR_PREFIX}${slug.slice(0, 35)}_${Math.random().toString(36).slice(2, 6)}`;
    if (!getCustomDecorImage(kind)) return kind;
  }
  return `${CUSTOM_DECOR_PREFIX}${slug.slice(0, 30)}_${Date.now().toString(36)}`;
}

/** The 8 bytes every PNG file starts with. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IMAGE_TOO_BIG = `Ảnh quá lớn: mỗi món tối đa ${CUSTOM_DECOR_MAX_IMAGE_BYTES / 1000} KB, hãy thu nhỏ ảnh rồi thử lại`;

/** Decode an uploaded artwork: must be a PNG (full 8-byte signature) within the size limit. */
function parseImagePng(imageBase64: unknown): { png?: Buffer; error?: string } {
  if (typeof imageBase64 !== "string" || !imageBase64.trim()) return { error: "món mới cần kèm ảnh PNG (imageBase64)" };
  const png = Buffer.from(imageBase64.replace(/^data:image\/png;base64,/, ""), "base64");
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return { error: "imageBase64 không phải file PNG hợp lệ" };
  }
  if (png.length > CUSTOM_DECOR_MAX_IMAGE_BYTES) {
    return { error: IMAGE_TOO_BIG };
  }
  return { png };
}

export function registerAdminRoutes(app: Application): void {
  app.use("/admin", (req, res, next) => {
    if (isAdmin(req.get("authorization"))) return next();
    res.status(ADMIN_TOKEN ? 401 : 404).json({ error: ADMIN_TOKEN ? "unauthorized" : "admin API disabled" });
  });

  app.get("/admin/users", async (_req, res) => {
    try {
      const rows = await Promise.all(
        (await listUsers()).map(async (user) => {
          const shop = await openShop(user.name, user.key, false);
          const pieces = shop.piecesByVenue();
          return {
            name: user.name,
            key: user.key,
            money: shop.money,
            level: levelFromExp(shop.progress.xp).level,
            xp: shop.progress.xp,
            lastSeenAt: user.lastSeenAt,
            counts: {
              shop: pieces.filter((p) => p.venue === "shop").length,
              restaurant: pieces.filter((p) => p.venue === "restaurant").length,
              house: pieces.filter((p) => p.venue === "house").length,
              tiles: shop.tiles.size,
            },
            house: houseInfo(shop.house),
            houses: housesInfo(shop),
            livestock: livestockInfo(shop),
          };
        }),
      );
      res.json(rows);
    } catch (err) {
      console.error("[admin] list users failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/admin/users/:name", async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      const user = await loadUser(usernameKey(name));
      if (!user) return void res.status(404).json({ error: "user not found" });
      const shop = await openShop(user.name, user.key, false);
      // Inside `shop`, the part of the backup that is sent back to restore it; a shop save itself has no `social`.
      res.json({ user, shop: { ...shop.snapshot(), social: await friendsBackup(user.key) } });
    } catch (err) {
      console.error("[admin] read failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.put("/admin/users/:name/shop", express.json({ limit: "1mb" }), async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      const shop = await openShop(name, usernameKey(name), false);
      const dropped = await shop.replace(req.body);
      const friends = await restoreFriends(usernameKey(name), req.body?.social);
      if (friends.length) pushFriendStates([usernameKey(name), ...friends]);
      console.log(`[admin] restored shop of ${name}: $${shop.money}, ${shop.pieces.length} decorations (${dropped} dropped)`);
      res.json({ ok: true, shopId: shop.shopId, money: shop.money, decorations: shop.pieces.length, dropped, friends: friends.length, livestock: livestockInfo(shop), saved: !shop.hasUnsavedChanges(), storage: storageName });
    } catch (err) {
      console.error("[admin] restore failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.delete("/admin/users/:name", JSON_BODY, async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    if ((req.body ?? {}).confirm !== true) {
      return void res.status(400).json({ error: "body must be { confirm: true }" });
    }
    try {
      const user = await loadUser(usernameKey(name));
      if (!user) return void res.status(404).json({ error: "user not found" });
      const shop = await openShop(user.name, user.key, false);
      if (shop.isInUse()) return void res.status(409).json({ error: "user is in a room" });
      // Report the values that are about to be lost, then stop the shop's late saves before deleting.
      const money = shop.money;
      const decorations = shop.pieces.length;
      await forgetShop(user.key);
      // Before the records: if this fails, the user is still there and deleting can be repeated.
      const talkedTo = await friendKeys(user.key);
      const friends = await forgetFriendsOf(user.key);
      await chat.forgetPlayer(user.key, talkedTo);
      await deleteUserRecords(user);
      forgetRefusal(user.key); // the PIN went with the records
      // Requests that slipped in meanwhile; normally there are none and storage isn't asked.
      const late = await forgetFriendsOf(user.key).catch(() => []);
      pushFriendStates([user.key, ...friends, ...late]);
      console.log(`[admin] deleted user ${name} ($${money}, ${decorations} decoration(s))`);
      res.json({ ok: true, name, money, decorations });
    } catch (err) {
      console.error("[admin] delete user failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/admin/users/:name/decorations", async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const { money, progress } = found.shop;
      res.json({ name, money, xp: progress.xp, ...levelFromExp(progress.xp), maxLevel: ADMIN_MAX_LEVEL, house: houseInfo(found.shop.house), houses: housesInfo(found.shop), livestock: livestockInfo(found.shop), pieces: found.shop.piecesByVenue() });
    } catch (err) {
      console.error("[admin] read decorations failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.patch("/admin/users/:name/money", JSON_BODY, async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    const body = (req.body ?? {}) as { set?: unknown; delta?: unknown };
    const hasSet = body.set !== undefined;
    const hasDelta = body.delta !== undefined;
    const amount = hasSet ? body.set : body.delta;
    if (hasSet === hasDelta || !Number.isInteger(amount) || (hasSet && (amount as number) < 0)) {
      return void res.status(400).json({ error: "body must have exactly one integer field: set (>= 0) or delta" });
    }
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const shop = found.shop;
      const applied = hasSet ? shop.adjustMoney((amount as number) - shop.money) : shop.adjustMoney(amount as number);
      console.log(`[admin] money of ${name} ${hasSet ? `set to $${shop.money}` : `adjusted by $${applied} -> $${shop.money}`}`);
      // Report ok only once storage holds the new value (written, read back and compared).
      const stored = await shop.persistAndVerify();
      res.json({ ok: true, money: shop.money, applied, shopId: stored.shopId, storage: storageName });
    } catch (err) {
      console.error("[admin] money update failed", err);
      res.status(500).json({ error: `Không ghi được tiền vào ${storageName}: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.patch("/admin/users/:name/level", JSON_BODY, async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    const level = ((req.body ?? {}) as { set?: unknown }).set;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > ADMIN_MAX_LEVEL) {
      return void res.status(400).json({ error: `body must be { set } with an integer level from 1 to ${ADMIN_MAX_LEVEL}` });
    }
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const shop = found.shop;
      shop.setExp(minExpForLevel(level));
      console.log(`[admin] level of ${name} set to ${level} (${shop.progress.xp} xp)`);
      // Report ok only once storage holds the new value (written, read back and compared).
      const stored = await shop.persistAndVerify();
      res.json({ ok: true, level: levelFromExp(stored.xp).level, xp: stored.xp, shopId: stored.shopId, storage: storageName });
    } catch (err) {
      console.error("[admin] level update failed", err);
      res.status(500).json({ error: `Không ghi được level vào ${storageName}: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.delete("/admin/users/:name/decorations", JSON_BODY, async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    const body = (req.body ?? {}) as { ids?: unknown; venue?: unknown; refund?: unknown };
    const hasIds = body.ids !== undefined;
    const hasVenue = body.venue !== undefined;
    if (!hasIds && !hasVenue) return void res.status(400).json({ error: "ids or venue is required" });
    if (hasIds && (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string"))) {
      return void res.status(400).json({ error: "ids must be an array of strings" });
    }
    if (hasVenue && body.venue !== "shop" && body.venue !== "restaurant" && body.venue !== "house") {
      return void res.status(400).json({ error: "venue must be \"shop\", \"restaurant\" or \"house\"" });
    }
    const refund = parseRefundMode(body.refund);
    if (!refund) return void res.status(400).json({ error: "refund must be \"full\" or \"none\"" });
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const shop = found.shop;
      const ids = hasIds ? (body.ids as string[]) : undefined;
      const venue = hasVenue ? (body.venue as "shop" | "restaurant" | "house") : undefined;
      const selector: string[] | ((piece: Piece) => boolean) =
        ids && venue
          ? (piece) => ids.includes(piece.id) && areaOf(piece) === venue
          : ids ?? ((piece) => areaOf(piece) === venue!);
      const { removed, refunded } = shop.removePieces(selector, refund);
      console.log(`[admin] removed ${removed} decoration(s) of ${name}, refunded $${refunded}`);
      res.json({ ok: true, removed, refunded, money: shop.money });
    } catch (err) {
      console.error("[admin] remove decorations failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/admin/users/:name/tiles", async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const tiles = found.shop.tilesByKind();
      res.json({ name, money: found.shop.money, tiles, total: found.shop.tiles.size });
    } catch (err) {
      console.error("[admin] read tiles failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.delete("/admin/users/:name/tiles", JSON_BODY, async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    const body = (req.body ?? {}) as { kinds?: unknown; all?: unknown; refund?: unknown };
    const hasKinds = body.kinds !== undefined;
    const hasAll = body.all !== undefined;
    if (hasKinds === hasAll) {
      return void res.status(400).json({ error: "body must have exactly one of kinds or all: true" });
    }
    if (hasAll && body.all !== true) return void res.status(400).json({ error: "all must be true" });
    if (hasKinds && (!Array.isArray(body.kinds) || !body.kinds.length || body.kinds.some((k) => typeof k !== "string"))) {
      return void res.status(400).json({ error: "kinds must be a non-empty array of tile kinds" });
    }
    const refund = parseRefundMode(body.refund);
    if (!refund) return void res.status(400).json({ error: "refund must be \"full\" or \"none\"" });
    try {
      const found = await shopOfUser(name);
      if ("error" in found) return void res.status(404).json({ error: "user not found" });
      const shop = found.shop;
      const selector = hasAll ? "all" : (body.kinds as string[]);
      const { removed, refunded } = shop.removeTiles(selector, refund);
      console.log(`[admin] removed ${removed} tile(s) of ${name}, refunded $${refunded}`);
      res.json({ ok: true, removed, refunded, money: shop.money });
    } catch (err) {
      console.error("[admin] remove tiles failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/admin/decorations/reset", JSON_BODY, async (req, res) => {
    const body = (req.body ?? {}) as { venue?: unknown; refund?: unknown; dryRun?: unknown };
    if (body.venue !== "restaurant") {
      return void res.status(400).json({ error: "only venue \"restaurant\" is allowed" });
    }
    const refund = parseRefundMode(body.refund);
    if (!refund) return void res.status(400).json({ error: "refund must be \"full\" or \"none\"" });
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") {
      return void res.status(400).json({ error: "dryRun must be a boolean" });
    }
    const dryRun = body.dryRun === true;
    try {
      let users = 0;
      let pieces = 0;
      let refundTotal = 0;
      for (const user of await listUsers()) {
        const shop = await openShop(user.name, user.key, false);
        if (dryRun) {
          const restaurantPieces = shop.piecesByVenue().filter((p) => p.venue === "restaurant");
          if (!restaurantPieces.length) continue;
          users++;
          pieces += restaurantPieces.length;
          refundTotal += restaurantPieces.reduce((sum, p) => sum + p.price, 0);
        } else {
          const { removed, refunded } = shop.removePieces((piece) => areaOf(piece) === "restaurant", refund);
          if (!removed) continue;
          users++;
          pieces += removed;
          refundTotal += refunded;
        }
      }
      if (dryRun) return void res.json({ users, pieces, refund: refundTotal });
      console.log(`[admin] restaurant reset: ${users} user(s), ${pieces} piece(s) removed, $${refundTotal} refunded`);
      res.json({ users, pieces, refund: refundTotal, removed: pieces, refunded: refundTotal });
    } catch (err) {
      console.error("[admin] restaurant reset failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  // ---------------------------------------------------------------- Custom furniture (portal)

  app.get("/admin/custom-decor", (_req, res) => {
    res.json({ items: DECORATION_CATALOG.filter((d) => isCustomDecoration(d.kind)) });
  });

  app.post("/admin/custom-decor", express.json({ limit: "1mb" }), async (req, res) => {
    const body = (req.body ?? {}) as { def?: unknown; imageBase64?: unknown };
    if (!body.def || typeof body.def !== "object") return void res.status(400).json({ error: "body must be { def, imageBase64? }" });
    const given = body.def as Record<string, unknown>;
    // No kind yet: derive one from the label (kinds can't change after creation).
    const kind = typeof given.kind === "string" && given.kind ? given.kind : generateCustomKind(typeof given.label === "string" ? given.label : "");
    const def = parseCustomDecoration({ ...given, kind });
    if (!def) return void res.status(400).json({ error: "def không hợp lệ: kiểm kind, tên (1–40 ký tự), giá, nhóm, loại và kích thước (4–400)" });
    try {
      const existing = getCustomDecorImage(def.kind);
      let png: Buffer | undefined;
      if (body.imageBase64 !== undefined) {
        const parsed = parseImagePng(body.imageBase64);
        if (parsed.error) return void res.status(400).json({ error: parsed.error });
        png = parsed.png;
      }
      if (!existing && !png) return void res.status(400).json({ error: "món mới cần kèm ảnh PNG (imageBase64)" });
      if (!existing && DECORATION_CATALOG.filter((d) => isCustomDecoration(d.kind)).length >= CUSTOM_DECOR_MAX_ITEMS) {
        return void res.status(409).json({ error: `đã đạt giới hạn ${CUSTOM_DECOR_MAX_ITEMS} món tuỳ chỉnh` });
      }
      const artwork = png ?? existing!;
      const record: CustomDecorRecord = { version: 1, def, imagePng: artwork.toString("base64") };
      await saveCustomDecor(def.kind, record);
      addCustomDecoration(def);
      setCustomDecorImage(def.kind, artwork);
      console.log(`[admin] saved custom decor ${def.kind} (${def.label}), ${artwork.length} byte PNG`);
      res.json({ ok: true, def });
    } catch (err) {
      console.error("[admin] save custom decor failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.delete("/admin/custom-decor/:kind", async (req, res) => {
    const kind = req.params.kind;
    try {
      if (!getCustomDecorImage(kind)) return void res.status(404).json({ error: "không có món tuỳ chỉnh này" });
      // Refuse while any player still owns a piece (or a yard cell) of it: deleting would drop
      // the kind from their save and leave paid furniture pointing at nothing.
      const tileKind = decorPropKind(kind);
      for (const user of await listUsers()) {
        const shop = await openShop(user.name, user.key, false);
        if (shop.pieces.some((piece) => piece.kind === kind)) {
          return void res.status(409).json({ error: `${user.name} còn dùng món này trong quán/nhà hàng` });
        }
        for (const tile of shop.tiles.values()) {
          if (tile === tileKind) return void res.status(409).json({ error: `${user.name} còn dùng món này trong sân` });
        }
      }
      await deleteCustomDecor(kind);
      removeCustomDecoration(kind);
      deleteCustomDecorImage(kind);
      console.log(`[admin] deleted custom decor ${kind}`);
      res.json({ ok: true });
    } catch (err) {
      console.error("[admin] delete custom decor failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  // ---------------------------------------------------------------- Seasonal events

  const eventsAnswer = async () => {
    const entries = EVENT_IDS.map(async (id) => {
      const config = eventConfig(id);
      // The switches must keep working while the saves can't be read.
      const claimed = await countGiftClaims(id, config.gift.round).catch((err) => {
        console.error("[admin] counting gift claims failed", err);
        return null;
      });
      return [id, { config, running: isEventRunning(id), claimed, parts: EVENT_PARTS[id], moneyGift: hasMoneyGift(id) }] as const;
    });
    return {
      events: Object.fromEntries(await Promise.all(entries)),
      now: Date.now(),
      saved: !hasUnsavedEvents(),
      storage: storageName,
      maxGiftAmount: MAX_GIFT_AMOUNT,
      maxGiftMessageLength: MAX_GIFT_MESSAGE_LENGTH,
    };
  };
  const eventIdOf = (raw: unknown): EventId | undefined => EVENT_IDS.find((id) => id === raw);

  app.get("/admin/events", async (_req, res) => {
    try {
      res.json(await eventsAnswer());
    } catch (err) {
      console.error("[admin] read events failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.put("/admin/events", JSON_BODY, async (req, res) => {
    const { on } = (req.body ?? {}) as { on?: unknown };
    const id = on === null ? null : eventIdOf(on);
    if (id === undefined) return void res.status(400).json({ error: "body must be { on } (an event id, or null for none)" });
    try {
      await selectEvent(id);
      console.log(`[admin] event on: ${id ?? "none"}`);
      res.json(await eventsAnswer());
    } catch (err) {
      console.error("[admin] event choice failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.put("/admin/events/:id", JSON_BODY, async (req, res) => {
    const id = eventIdOf(req.params.id);
    if (!id) return void res.status(404).json({ error: "không có event này" });
    const change: unknown = req.body;
    if (typeof change !== "object" || change === null || Array.isArray(change)) {
      return void res.status(400).json({ error: "body must be an event config object" });
    }
    try {
      const config = await updateEvent(id, change as Record<string, unknown>);
      if (!config) return void res.status(400).json({ error: "Ngày kết thúc phải sau ngày bắt đầu" });
      console.log(`[admin] event ${id} ${config.enabled ? "on" : "off"}: ${JSON.stringify(config)}`);
      res.json(await eventsAnswer());
    } catch (err) {
      console.error("[admin] event update failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  app.post("/admin/events/:id/replay-gift", JSON_BODY, async (req, res) => {
    const id = eventIdOf(req.params.id);
    if (!id) return void res.status(404).json({ error: "không có event này" });
    if (!hasMoneyGift(id)) return void res.status(404).json({ error: "event này không có quà tiền" });
    const round = ((req.body ?? {}) as { round?: unknown }).round;
    if (typeof round !== "number") return void res.status(400).json({ error: "body must be { round } (the current round)" });
    try {
      const config = await replayGift(id, round);
      if (!config) return void res.status(409).json({ error: "Quà vừa được phát lại rồi" });
      console.log(`[admin] event ${id}: gift round ${config.gift.round}`);
      res.json(await eventsAnswer());
    } catch (err) {
      console.error("[admin] gift replay failed", err);
      res.status(500).json({ error: String(err) });
    }
  });

  // A body over its route's limit is refused before the route runs: answer in the same JSON shape as the rest.
  app.use("/admin", (err: { type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (err?.type !== "entity.too.large") return next(err);
    res.status(413).json({ error: req.path === "/custom-decor" ? IMAGE_TOO_BIG : "Dữ liệu gửi lên quá lớn" });
  });
}
