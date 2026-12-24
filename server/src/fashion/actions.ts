import {
  applyPurchase,
  canWearLook,
  checkPurchase,
  createCharacter,
  sanitizeLook,
  saveOutfit,
  wearOutfit,
  type BuyKind,
  type FashionResultEvent,
  type Look,
} from "@boba/shared";
import type { SharedShop } from "../shop/SharedShop.js";
import { activeFashionEvents } from "./events.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Carry out one untrusted action on the sender's own wardrobe; returns why not, or undefined when done. */
function run(shop: SharedShop, request: Record<string, unknown>): FashionResultEvent["error"] {
  const w = shop.wardrobe;
  if (request.action === "get") return undefined;
  if (!w.created) return "failed";
  switch (request.action) {
    case "buy": {
      const kind = request.kind as BuyKind; // checkPurchase refuses unknown kinds and ids
      const id = typeof request.id === "string" ? request.id : "";
      const check = checkPurchase(w, shop.money, kind, id, activeFashionEvents());
      if (!check.ok) return check.error;
      shop.setWardrobe(applyPurchase(w, kind, id), check.cost);
      return undefined;
    }
    case "wear":
      if (!canWearLook(w, request.look as Look)) return "failed"; // also refuses anything that is not a valid look
      shop.setWardrobe({ ...w, look: sanitizeLook(request.look) });
      return undefined;
    case "save_outfit":
    case "wear_outfit": {
      const next = (request.action === "save_outfit" ? saveOutfit : wearOutfit)(w, request.index as number);
      if (next === w) return "failed";
      shop.setWardrobe(next);
      return undefined;
    }
    default:
      return "failed";
  }
}

/** Answer to a FASHION message. Nothing awaits in here, so a double click can't pay twice: the second one finds it owned. */
export function handleFashionMessage(shop: SharedShop, payload: unknown): FashionResultEvent {
  const request = isRecord(payload) ? payload : {};
  const error = run(shop, request);
  return {
    ...(Number.isFinite(request.requestId) ? { requestId: request.requestId as number } : {}),
    ok: !error,
    ...(error ? { error } : {}),
    wardrobe: shop.wardrobe,
    activeEvents: activeFashionEvents(),
  };
}

/** First character of a player, with the gift outfit when they are `returning`. Returns why not, or undefined when done. */
export function createPlayerCharacter(shop: SharedShop, look: unknown, gift: unknown, returning: boolean): "created" | "invalid" | undefined {
  if (shop.wardrobe.created) return "created";
  const next = createCharacter(shop.wardrobe, look as Look, { returning, gift: typeof gift === "string" ? gift : undefined });
  if (!next) return "invalid";
  shop.setWardrobe(next);
  return undefined;
}
