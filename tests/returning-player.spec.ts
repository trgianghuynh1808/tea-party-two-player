import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  FASHION_ITEMS,
  GIFT_OUTFITS,
  HOUSE,
  LEGACY_CHARACTERS,
  PLAYER_FASHION_PATH,
  decodeLook,
  defaultLook,
  emptyFarmSave,
  housesForSale,
  tileKey,
  usernameKey,
} from "@boba/shared";
import { shopFile, shopIdOf, userFile } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Players from before the wardrobe existed, with a full save (money, EXP, rod, fish, house, pet, garden, yard):
 * - T1: with a user record and an old character. T2: with only a shop (saved before user records existed).
 * Both are asked to create a character on every visit until it is done, get one gift outfit exactly once, and find
 * everything else as they left it.
 */
type Hook = {
  room: { sessionId: string };
  state: {
    players: Map<string, { money: number; xp: number; rodLevel: number; caughtLog: string; look: string }>;
    decorations: Iterable<{ kind: string }>;
    house: { kind: string; cx: number; cy: number };
    farm: { plots: Iterable<{ owned: boolean }>; seeds: Map<string, number> };
  };
  pets(): { kind: string }[];
};
type Win = { __GAME__: Hook };

const HOME = { kind: housesForSale()[0]!.id, cx: 25, cy: 14, paid: 123 };
const PETS = ["pet_corgi", "pet_rabbit"];

function fullSave() {
  const farm = emptyFarmSave(Date.now());
  for (const plot of farm.plots.slice(0, 6)) plot.owned = plot.tilled = true;
  farm.storage.seeds.carrot = 3;
  return {
    version: 1,
    money: 4321,
    rodLevel: 3,
    caught: { ca_ro: 7, ca_chep: 2 },
    decorations: [
      { kind: "chair_pink", x: 330, y: 400, rotation: 0 },
      { kind: PETS[0]!, x: HOUSE.x + 200, y: HOUSE.y + 240, rotation: 0 },
      { kind: PETS[1]!, x: HOUSE.x + 320, y: HOUSE.y + 240, rotation: 0 },
    ],
    tiles: { [tileKey(4, 20, "floor")]: "path_dirt" },
    house: HOME,
    progress: { xp: 260, shopShifts: 5, restaurantShifts: 2, fishingSessions: 4, harvests: 9, earnedMoney: 777 },
    farm,
  };
}

const readJson = async (file: string) => JSON.parse(await readFile(file, "utf8"));
/** The garden's clock runs on by itself. */
const comparable = (save: Record<string, unknown>) => ({ ...save, farm: { ...(save.farm as object), processedAt: 0 } });

async function typeName(page: Page, name: string) {
  await page.locator("#username-input").fill(name);
  await page.locator("#name-form button[type=submit]").click();
}

async function play(page: Page, characterId: string | undefined) {
  const name = `rp${Math.random().toString(36).slice(2, 10)}`;
  const before = fullSave();
  const at = "2026-01-01T00:00:00.000Z";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const inGame = () => page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  try {
    for (const file of [shopFile(name), userFile(name)]) await mkdir(path.dirname(file), { recursive: true });
    await writeFile(shopFile(name), JSON.stringify(before));
    if (characterId) {
      await writeFile(userFile(name), JSON.stringify({ version: 1, name, key: usernameKey(name), shopId: shopIdOf(name), characterId, createdAt: at, lastSeenAt: at }));
    }

    const creator = page.locator(".fw-creator");
    const gifts = creator.locator(".gifts .fw-item");
    await page.goto("/?test=1");
    await typeName(page, name);
    await expect(gifts).toHaveCount(GIFT_OUTFITS.length);
    // Leaving halfway, first with a gift already tapped and by reloading, then with the close button.
    await gifts.first().click();
    await page.reload();
    await typeName(page, name);
    await expect(gifts).toHaveCount(GIFT_OUTFITS.length);
    await creator.locator(".fw-close").click();
    await expect(creator).toHaveCount(0);
    expect((await readJson(shopFile(name))).wardrobe?.created ?? false).toBe(false);

    const gift = GIFT_OUTFITS[3]!;
    await typeName(page, name);
    await creator.locator(".fw-item", { hasText: "Khoa" }).click();
    await gifts.filter({ hasText: FASHION_ITEMS[gift]!.name }).click();
    await creator.locator(".fw-foot .primary").click();
    await expect(page.locator("#lobby-char-name")).toHaveText("Khoa");

    // Asking again gives nothing.
    const again = await page.request.post(`${TEST_SERVER_URL}${PLAYER_FASHION_PATH}`, { data: { username: name, look: defaultLook("mai"), gift: GIFT_OUTFITS[0] } });
    expect(await again.json()).toMatchObject({ ok: false, error: "created", look: { base: "khoa" } });

    await page.locator("#create-btn").click();
    await inGame();
    const seen = () =>
      page.evaluate(() => {
        const { room, state, pets } = (window as unknown as Win).__GAME__;
        const me = state.players.get(room.sessionId)!;
        return {
          money: me.money, xp: me.xp, rodLevel: me.rodLevel, caught: me.caughtLog, look: me.look,
          house: [state.house.kind, state.house.cx, state.house.cy],
          land: [...state.farm.plots].filter((p) => p.owned).length,
          kinds: [...state.decorations].map((d) => d.kind).sort(),
          pets: pets().map((p) => p.kind).sort(),
        };
      });
    const expected = {
      money: before.money, xp: 260, rodLevel: 3, caught: "ca_ro:7,ca_chep:2", house: [HOME.kind, HOME.cx, HOME.cy], land: 6,
      kinds: ["chair_pink", ...PETS].sort(), pets: PETS,
    };
    await expect.poll(seen).toMatchObject(expected);
    expect(decodeLook((await seen()).look)).toMatchObject({ base: "khoa", items: { bo: gift } });

    // Back later: straight in, nothing asked, nothing given, and the file has all that was there plus the wardrobe.
    await page.reload();
    await inGame();
    await expect(creator).toHaveCount(0);
    await expect.poll(seen).toMatchObject(expected);
    await expect.poll(async () => (await readJson(shopFile(name))).wardrobe?.owned).toEqual([gift]);
    const { wardrobe, ...after } = await readJson(shopFile(name));
    expect(wardrobe).toMatchObject({ created: true, giftClaimed: true });
    expect(comparable(after)).toMatchObject(comparable(before));
    // The old character stays in the record: clients from before the wardrobe still draw it.
    expect((await readJson(userFile(name))).characterId).toBe(characterId ?? "young_master");
    expect(errors).toEqual([]);
  } finally {
    for (const file of [shopFile(name), userFile(name)]) await rm(file, { force: true });
  }
}

test("T1: an old character and a full save: asked until done, one gift, everything else untouched", async ({ page }) => {
  await play(page, LEGACY_CHARACTERS.at(-1)!.id);
});

test("T2: a full save without a user record is a returning player too", async ({ page }) => {
  await play(page, undefined);
});
