import express, { type Application } from "express";
import {
  BASES,
  PLAYER_FASHION_PATH,
  defaultLegacyCharacter,
  normalizeUsername,
  usernameKey,
  type LegacyCharacter,
  type CreateCharacterResponse,
  type PlayerFashionResponse,
  type Wardrobe,
} from "@boba/shared";
import { confirmUserCharacter, loadShop, loadUser, userIdOf, type UserRecord } from "../persistence/ShopStore.js";
import { openShop, type SharedShop } from "../shop/SharedShop.js";
import { refusePlayer } from "../rooms/playerAccess.js";
import { createPlayerCharacter } from "./actions.js";

/** Old-style character (Player.character / gender) of someone who only has a new one: clients from before fashion draw it. */
const legacyCharacterOf = (w: Wardrobe): LegacyCharacter =>
  defaultLegacyCharacter(BASES.find((b) => b.id === w.look.base)?.female ? "female" : "male");

/** The same for a user without a saved old character; undefined when they have not created a new one either. */
export async function legacyCharacterFor(user: UserRecord | undefined): Promise<LegacyCharacter | undefined> {
  if (!user) return undefined;
  const { wardrobe } = await openShop(user.name, user.key, false);
  return wardrobe.created ? legacyCharacterOf(wardrobe) : undefined;
}

/**
 * Did they play before fashion existed? They picked an old character, or (older still) their shop has something in
 * it: a new player can't enter a room, so can't earn anything, before creating a character.
 */
const playedBefore = (user: UserRecord | undefined, shop: SharedShop): boolean =>
  !!user?.characterId ||
  shop.money > 0 ||
  shop.progress.xp > 0 ||
  shop.pieces.length > 0 ||
  shop.tiles.size > 0 ||
  shop.houses.some(Boolean) ||
  shop.rodLevel > 1 ||
  Object.keys(shop.caught).length > 0 ||
  shop.farm.plots.some((plot) => plot.owned);

const describe = (user: UserRecord | undefined, shop: SharedShop): PlayerFashionResponse =>
  shop.wardrobe.created
    ? { created: true, returning: false, look: shop.wardrobe.look }
    : { created: false, returning: playedBefore(user, shop) };

/**
 * Lobby: does this name have a character (public: everyone sees how a player looks), and create it (not without the token
 * of a name with a PIN, like PLAYER_CHARACTER_PATH).
 */
export function registerFashionRoutes(app: Application): void {
  app.use(PLAYER_FASHION_PATH, (_req, res, next) => {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
    });
    next();
  });
  app.options(PLAYER_FASHION_PATH, (_req, res) => res.sendStatus(204));
  app.get(PLAYER_FASHION_PATH, async (req, res) => {
    const name = normalizeUsername(req.query.username);
    if (!name) return res.sendStatus(400);
    const key = usernameKey(name);
    try {
      const user = await loadUser(key);
      // A name nobody used yet: don't create a record just for looking. Shops are older than user records, though:
      // someone who last played back then has only a shop, and is a returning player like creating will say.
      if (!user && !(await loadShop(userIdOf(key)))) return res.json({ created: false, returning: false } satisfies PlayerFashionResponse);
      res.json(describe(user, await openShop(user?.name ?? name, key, false)));
    } catch (err) {
      console.error("[fashion] can't read a player", err);
      res.sendStatus(503);
    }
  });
  app.post(PLAYER_FASHION_PATH, express.json(), async (req, res) => {
    const name = normalizeUsername(req.body?.username);
    if (!name) return res.sendStatus(400);
    const key = usernameKey(name);
    try {
      if (await refusePlayer(res, key, req.body.pinToken)) return;
      const user = await loadUser(key);
      const shop = await openShop(name, key, false);
      const error = createPlayerCharacter(shop, req.body.look, req.body.gift, playedBefore(user, shop));
      if (!error) {
        await shop.flush(); // a failed write is retried in the background
        // Only after the new character: an old one alone would make a new player look like a returning one.
        await confirmUserCharacter(name, key, legacyCharacterOf(shop.wardrobe).id).catch((err) =>
          console.error("[fashion] old-style character not saved (legacyCharacterFor covers it)", err),
        );
      }
      res.json({ ok: !error, ...(error ? { error } : {}), ...describe(user, shop) } satisfies CreateCharacterResponse);
    } catch (err) {
      console.error("[fashion] can't create a character", err);
      res.sendStatus(503);
    }
  });
}
