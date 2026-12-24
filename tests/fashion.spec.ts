import { expect, test, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, rm } from "node:fs/promises";
import {
  ALL_STATIONS,
  FARM_ENTRY_SPAWN,
  FASHION_ITEMS,
  GIFT_OUTFITS,
  POND_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
  defaultLook,
    farmLandSpot,
  scaled,
  type Look,
} from "@boba/shared";
import { createCharacter, joinAsGuest, joinAsHost, shopFile, userFile, writeShopSave } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Fashion in the game: creating a character (new and returning players), the wardrobe (buy, wear, take off, what the
 * partner sees), every action drawn with the new characters, turning them in the profile, and phones.
 * Pictures for the owner go to .claude/screenshots/fashion-game-*.png.
 */

type Render = { x: number; y: number; moving: boolean; nameY: number; pose: string; textureKey: string; ready: boolean; cropHeight: number | null; look: Look };
type PlayerState = { teleportSeq: number; look: string; money: number; x: number; y: number; seatId: string; bedId: string; heldItem: string; hookState: string; carriedBy: string; carrying: string };
type Hook = {
  room: { sessionId: string; roomId: string };
  state: { players: Map<string, PlayerState>; decorations: Iterable<{ id: string; kind: string; x: number; y: number }>; weatherSlot: number };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Render | null;
  playerScreenPoint(id: string): { x: number; y: number } | null;
};
type Win = { __GAME__: Hook };

const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__.send(t, p), [type, payload] as const);
const idOf = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.room.sessionId);
const roomOf = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.room.roomId);
const render = (page: Page, id: string) => page.evaluate((sid) => (window as unknown as Win).__GAME__.playerRender(sid), id);
const player = (page: Page, id: string) =>
  page.evaluate((sid) => {
    const p = (window as unknown as Win).__GAME__.state.players.get(sid)!;
    return {
      look: p.look, money: p.money, x: p.x, y: p.y, seatId: p.seatId, bedId: p.bedId,
      heldItem: p.heldItem, hookState: p.hookState, carriedBy: p.carriedBy, carrying: p.carrying,
    };
  }, id);
const pose = async (page: Page, id: string) => (await render(page, id))?.pose ?? "";
const dressed = (page: Page, id: string) => expect.poll(async () => (await render(page, id))?.ready, { timeout: 20_000 }).toBe(true);

const SHOTS = ".claude/screenshots";
/** The canvas area only: the side panel says nothing about the characters. */
async function shot(page: Page, name: string, whole = false) {
  await mkdir(SHOTS, { recursive: true });
  const path = `${SHOTS}/fashion-game-${name}.png`;
  if (whole) await page.screenshot({ path });
  else await page.locator("#game canvas").screenshot({ path });
}

/** A close look at a player: 300x260 CSS px around them. */
async function closeUp(page: Page, id: string, name: string) {
  await mkdir(SHOTS, { recursive: true });
  const p = (await page.evaluate((sid) => (window as unknown as Win).__GAME__.playerScreenPoint(sid), id))!;
  const size = page.viewportSize()!;
  const clip = { width: 300, height: 260, x: 0, y: 0 };
  clip.x = Math.max(0, Math.min(size.width - clip.width, p.x - 150));
  clip.y = Math.max(0, Math.min(size.height - clip.height, p.y - 150));
  await page.screenshot({ path: `${SHOTS}/fashion-game-${name}.png`, clip });
}

const cleanUp = async (...names: string[]) => {
  for (const n of names) for (const f of [shopFile(n), userFile(n)]) await rm(f, { force: true });
};

const LOOKS: Record<"host" | "guest", Look> = {
  host: { base: "mai", hairColor: "hong", eyeColor: "xanh_la", items: { toc: "toc_hai_chum", ao: "thuy_thu", quan: "xep_ly", giay: "tat_cao", mu: "tai_meo", duoi: "duoi_meo" } },
  guest: { base: "khoa", hairColor: "hat_de", eyeColor: "xanh_duong", items: { toc: "toc_ngan_roi", ao: "hoodie_xanh", quan: "kaki", giay: "sneaker_do", lung: "ba_lo" } },
};

/** A save whose player already owns and wears `look`. */
const dressedSave = (look: Look, money = 5000) => ({
  version: 1,
  money,
  decorations: [],
  wardrobe: {
    created: true, giftClaimed: true, look, owned: Object.values(look.items),
    hairColors: [look.hairColor], eyeColors: [look.eyeColor], outfits: [null, null, null],
  },
});

/** Two dressed players in one room. */
async function withPair(browser: Browser, run: (host: Page, guest: Page, ids: { host: string; guest: string }) => Promise<void>) {
  const names = [uniqueUser("fh"), uniqueUser("fg")];
  await writeShopSave(names[0]!, dressedSave(LOOKS.host));
  await writeShopSave(names[1]!, dressedSave(LOOKS.guest));
  for (const n of names) await registerUser(n);
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [host, guest] = [await contexts[0]!.newPage(), await contexts[1]!.newPage()];
  try {
    await joinAsHost(host, names[0]!);
    await joinAsGuest(guest, await roomOf(host), names[1]!);
    const ids = { host: await idOf(host), guest: await idOf(guest) };
    // The shift card would lie over the players in the pictures.
    for (const page of [host, guest]) await page.addStyleTag({ content: "#shift-overlay, #fishing-summary { display: none !important; }" });
    for (const page of [host, guest]) for (const id of Object.values(ids)) await dressed(page, id);
    await run(host, guest, ids);
  } finally {
    for (const c of contexts) await c.close();
    await cleanUp(...names);
  }
}

/** The server only reads a shop save of a user it knows. */
async function registerUser(username: string) {
  const res = await fetch(`${TEST_SERVER_URL}/player-character`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, characterId: "maid" }),
  });
  expect(res.ok).toBe(true);
}

/** Put both beside each other and wait until each page draws them there. */
async function standAt(host: Page, guest: Page, ids: { host: string; guest: string }, at: { x: number; y: number }, gap = 60) {
  await send(host, "debug_warp", at);
  await send(guest, "debug_warp", { x: at.x + gap, y: at.y });
  for (const page of [host, guest]) {
    await expect.poll(async () => Math.round((await render(page, ids.host))!.x)).toBe(at.x);
    await expect.poll(async () => Math.round((await render(page, ids.guest))!.x)).toBe(at.x + gap);
  }
}

/** Look up at the furniture, and make sure it sticks: the client's own position message after a warp still says "down". */
async function faceUp(page: Page, id: string) {
  const direction = () => page.evaluate((sid) => (window as unknown as { __GAME__: { state: { players: Map<string, { direction: string }> } } }).__GAME__.state.players.get(sid)!.direction, id);
  await expect(async () => {
    await page.evaluate((sid) => {
      const g = (window as unknown as Win).__GAME__;
      const p = g.state.players.get(sid)!;
      g.send("position", { x: p.x, y: p.y, direction: "up", teleportSeq: p.teleportSeq });
    }, id);
    await page.waitForTimeout(300);
    expect(await direction()).toBe("up");
  }).toPass({ timeout: 10_000 });
}

const YARD = { x: 480, y: 1400 };

test("actions: every action is drawn with the players' own clothes, on both screens", async ({ browser }) => {
  test.setTimeout(240_000);
  await withPair(browser, async (host, guest, ids) => {
    const both = async (id: string, wanted: RegExp) => {
      for (const page of [host, guest]) await expect.poll(() => pose(page, id), { timeout: 15_000 }).toMatch(wanted);
    };
    for (const page of [host, guest]) {
      expect((await render(page, ids.host))!.look).toEqual(LOOKS.host);
      expect((await render(page, ids.guest))!.look).toEqual(LOOKS.guest);
    }
    await send(host, "debug_weather", { slot: 0 });
    await standAt(host, guest, ids, YARD, 90);
    await both(ids.host, /^walk_\w+_1$/);
    await closeUp(host, ids.host, "dung");

    // Walking uses the step frames of its direction.
    await host.keyboard.down("a");
    await expect.poll(() => pose(host, ids.host)).toMatch(/^walk_left_[02]$/);
    await expect.poll(() => pose(guest, ids.host)).toMatch(/^walk_left_[02]$/);
    await closeUp(host, ids.host, "di");
    await host.keyboard.up("a");
    await standAt(host, guest, ids, YARD, 90);

    for (const [action, wanted, file] of [
      ["dance", /^dance_\d$/, "mua"],
      ["tantrum", /^cry_\d$/, "an-va"],
      ["sleep", /^sleep_0$/, "ngu"],
    ] as const) {
      await host.locator(`#${action}-btn`).click();
      await both(ids.host, wanted);
      await closeUp(guest, ids.host, file);
      await host.locator(`#${action}-btn`).click();
      await both(ids.host, /^walk_/);
    }

    for (const [action, wanted, file] of [
      ["carry", /^carry_[012]$/, "cong"],
      ["cradle", /^cradle_[012]$/, "be"],
    ] as const) {
      // Either of the two can be the one who carries.
      for (const [page, id, other, suffix] of [[host, ids.host, ids.guest, "1"], [guest, ids.guest, ids.host, "2"]] as const) {
        await standAt(host, guest, ids, YARD, 60);
        await page.locator(`#${action}-btn`).click();
        await both(id, wanted);
        expect((await player(host, id)).carrying).toBe(other);
        await closeUp(host, id, `${file}-${suffix}`);
        await page.locator(`#${action}-btn`).click();
        await both(id, /^walk_/);
        await both(other, /^walk_/);
      }
    }

    const anchor = ids.host < ids.guest ? ids.host : ids.guest;
    for (const [action, file] of [["hug", "om"], ["kiss", "hon"]] as const) {
      await standAt(host, guest, ids, YARD, 60);
      await guest.locator(`#${action}-btn`).click();
      await both(anchor, new RegExp(`^${action}_0$`));
      await closeUp(host, anchor, file);
      await guest.locator(`#${action}-btn`).click();
      await both(anchor, /^walk_/);
    }

    // Rain: umbrellas, and the names above them.
    // The weather clock ran on since the start and may have reached the rain by itself: dry again first.
    await send(host, "debug_weather", { slot: 0 });
    await standAt(host, guest, ids, YARD, 90);
    const umbrella = () => host.evaluate((sid) => (window as unknown as { __GAME__: { umbrella(id: string): { visible: boolean } | null } }).__GAME__.umbrella(sid)?.visible, ids.host);
    await expect.poll(umbrella).toBe(false);
    const dry = (await render(host, ids.host))!.nameY;
    await send(host, "debug_weather", { slot: 1 });
    await expect.poll(async () => (await render(host, ids.host))!.nameY).toBeLessThan(dry - 15);
    await closeUp(host, ids.host, "o-du");
    await standAt(host, guest, ids, YARD, 60);
    await host.locator("#carry-btn").click();
    await both(ids.host, /^carry_/);
    await closeUp(host, ids.host, "o-du-cong");
    await host.locator("#carry-btn").click();
    await both(ids.host, /^walk_/);
    await host.locator("#cradle-btn").click();
    await both(ids.host, /^cradle_/);
    await closeUp(host, ids.host, "o-du-be");
    await host.locator("#cradle-btn").click();
    await send(host, "debug_weather", { slot: 0 });
  });
});

test("furniture: sitting on chairs, sofas and in the tub, and sleeping in a bed", async ({ page }) => {
  test.setTimeout(150_000);
  const name = uniqueUser("fs");
  const decorations = [
    { id: "d1", kind: "chair", x: 200, y: 340, rotation: 0 },
    { id: "d2", kind: "chair_pink", x: 330, y: 340, rotation: 0 },
    { id: "d3", kind: "sofa_lilac", x: 480, y: 340, rotation: 0 },
    { id: "d4", kind: "bath_tub_water", x: 660, y: 340, rotation: 0 },
    { id: "d5", kind: "bed_red_2", x: 200, y: 470, rotation: 0 },
    { id: "d6", kind: "bed_plaid", x: 330, y: 470, rotation: 0 },
  ];
  await registerUser(name);
  await writeShopSave(name, { ...dressedSave(LOOKS.host), decorations });
  try {
    await joinAsHost(page, name);
    const id = await idOf(page);
    await page.addStyleTag({ content: "#shift-overlay, #fishing-summary { display: none !important; }" });
    await dressed(page, id);
    const placed = await page.evaluate(() =>
      [...(window as unknown as Win).__GAME__.state.decorations].map(({ id, kind, x, y }) => ({ id, kind, x, y })),
    );
    expect(placed.map((d) => d.kind).sort()).toEqual(decorations.map((d) => d.kind).sort());
    for (const d of placed) {
      const bed = d.kind.startsWith("bed");
      await send(page, "debug_warp", { x: d.x, y: d.y + (bed ? 40 : 24) });
      await expect.poll(async () => Math.round((await render(page, id))!.x)).toBe(d.x);
      await faceUp(page, id);
      await send(page, "interact");
      await expect.poll(async () => (await player(page, id))[bed ? "bedId" : "seatId"], { message: d.kind }).toBe(d.id);
      await expect.poll(() => pose(page, id)).toBe(bed ? "sleep_0" : "sit_down");
      const drawn = (await render(page, id))!;
      if (d.kind === "bath_tub_water") expect(drawn.cropHeight).not.toBeNull(); // the water hides the legs
      else if (!bed) expect(drawn.cropHeight).toBeNull();
      await closeUp(page, id, `ngoi-${d.kind}`.replace("ngoi-bed", "giuong"));
      await send(page, bed ? "leave_bed" : "leave_seat");
      await expect.poll(() => pose(page, id)).toMatch(/^walk_/);
      expect((await render(page, id))!.cropHeight).toBeNull();
    }
  } finally {
    await cleanUp(name);
  }
});

test("hands: a cup in the shop, the rod at the pond and a garden tool are held by the new characters", async ({ browser }) => {
  test.setTimeout(300_000);
  await withPair(browser, async (host, guest, ids) => {
    // The garden: a tool in the hands.
    await standAt(host, guest, ids, FARM_ENTRY_SPAWN);
    await send(host, "farm_action", { action: "buy_land" });
    await send(host, "debug_warp", { x: farmLandSpot(0).x, y: farmLandSpot(0).y + 90 });
    await expect.poll(async () => (await player(host, ids.host)).y).toBe(farmLandSpot(0).y + 90);
    await shot(host, "khu-vuon");

    // The pond: both poses of fishing, on both screens.
    await standAt(host, guest, ids, POND_ENTRY_SPAWN, 0);
    const fishPhase = () => host.evaluate(() => (window as unknown as { __GAME__: { state: { fishPhase: string } } }).__GAME__.state.fishPhase);
    for (const [i, dir] of ["left", "right", "down", "up"].entries()) {
      // A test session lasts 20 s: each direction gets its own.
      await expect.poll(fishPhase, { timeout: 40_000 }).not.toBe("fishing");
      await send(host, "start_fishing");
      await expect.poll(fishPhase).toBe("fishing");
      await send(guest, "debug_warp", { x: POND_ENTRY_SPAWN.x + 90, y: POND_ENTRY_SPAWN.y });
      await host.keyboard.down({ left: "a", right: "d", down: "s", up: "w" }[dir]!);
      await host.waitForTimeout(120);
      await host.keyboard.up({ left: "a", right: "d", down: "s", up: "w" }[dir]!);
      await expect.poll(async () => (await player(host, ids.host)).hookState, { timeout: 20_000 }).toBe("");
      await send(host, "cast");
      for (const page of [host, guest]) await expect.poll(() => pose(page, ids.host)).toMatch(new RegExp(`^fish_${dir}_[01]$`));
      await host.waitForTimeout(250);
      await closeUp(host, ids.host, `cau-${i + 1}-${dir}`);
      if (i === 0) await shot(guest, "khu-ao");
      if ((await player(host, ids.host)).hookState === "drop") await send(host, "retract");
    }
    await expect.poll(fishPhase, { timeout: 60_000 }).toBe("ended");

    // The tea shop: a cup, from every side.
    await send(host, "start_shift", { venue: "shop" });
    const shelf = ALL_STATIONS.find((s) => s.id === "cup_shelf")!;
    await expect.poll(async () => (await player(host, ids.host)).x).toBeLessThan(960);
    await send(host, "debug_warp", { x: shelf.x + 20, y: shelf.y + shelf.height / 2 + 24 });
    await host.waitForTimeout(300);
    await faceUp(host, ids.host);
    await send(host, "interact");
    await expect.poll(async () => (await player(host, ids.host)).heldItem).not.toBe("");
    for (const [key, dir] of [["s", "down"], ["d", "right"], ["a", "left"], ["w", "up"]] as const) {
      await host.keyboard.press(key, { delay: 80 });
      for (const page of [host, guest]) await expect.poll(() => pose(page, ids.host)).toBe(`hold_${dir}_1`);
      await closeUp(host, ids.host, `cam-ly-${dir}`);
    }
    await shot(host, "khu-quan");
  });
});

test("new player: picks a character, hair and colours; leaving halfway asks again", async ({ page }) => {
  const name = uniqueUser("fn");
  try {
    await page.goto("/?test=1");
    const type = async () => {
      await page.locator("#username-input").fill(name);
      await page.locator("#name-form button[type=submit]").click();
    };
    await type();
    const creator = page.locator(".fw-creator");
    await expect(creator).toBeVisible();
    await expect(creator.locator(".gifts")).toHaveCount(0);
    // Out again: nothing is saved, and the name asks again.
    await creator.locator(".fw-close").click();
    await expect(creator).toHaveCount(0);
    await expect(page.locator("#name-form")).toBeVisible();
    await type();
    await expect(creator).toBeVisible();
    await page.reload();
    await type();

    await creator.locator(".fw-item", { hasText: "Tuấn" }).click();
    await creator.locator(".fw-item", { hasText: FASHION_ITEMS.toc_ngan_roi!.name }).click();
    await creator.locator(".fw-swatch", { hasText: "Tím" }).first().click();
    await creator.locator(".fw-foot .primary").click();
    await expect(page.locator("#lobby-main")).toBeVisible();
    await expect(page.locator("#lobby-char-name")).toHaveText("Tuấn");
    await expect(page.locator("#lobby-char-preview .look-preview:not(.loading) canvas")).toBeVisible();
    await mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/fashion-game-sanh.png` });

    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const id = await idOf(page);
    await dressed(page, id);
    const look = (await render(page, id))!.look;
    expect(look).toMatchObject({ base: "tuan", items: { toc: "toc_ngan_roi" } });
    expect(look.hairColor).toBe("tim");

    // Once created, a reload goes straight back in.
    await page.reload();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    await expect(creator).toHaveCount(0);
  } finally {
    await cleanUp(name);
  }
});

test("returning player: is asked every visit, picks one gift, and keeps everything else", async ({ page }) => {
  const name = uniqueUser("fr");
  const decorations = [{ id: "d1", kind: "chair_pink", x: 330, y: 340, rotation: 0 }];
  try {
    await registerUser(name);
    await writeShopSave(name, { version: 1, money: 1234, decorations });
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    const creator = page.locator(".fw-creator");
    await expect(creator).toBeVisible();
    await expect(creator.locator(".gifts .fw-item")).toHaveCount(GIFT_OUTFITS.length);
    // Without a gift there is no way on.
    await creator.locator(".fw-foot .primary").click();
    await expect(creator).toBeVisible();
    await creator.locator(".fw-close").click();
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await expect(creator).toBeVisible();

    await creator.locator(".fw-item", { hasText: "Linh" }).click();
    await creator.locator(".gifts .fw-item", { hasText: FASHION_ITEMS[GIFT_OUTFITS[2]!]!.name }).click();
    await page.screenshot({ path: `${SHOTS}/fashion-game-tao-nguoi-cu.png` });
    await creator.locator(".fw-foot .primary").click();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const id = await idOf(page);
    await dressed(page, id);
    expect((await render(page, id))!.look).toMatchObject({ base: "linh", items: { bo: GIFT_OUTFITS[2] } });
    expect((await player(page, id)).money).toBe(1234);
    expect(await page.evaluate(() => [...(window as unknown as Win).__GAME__.state.decorations].map((d) => d.kind))).toEqual(["chair_pink"]);
  } finally {
    await cleanUp(name);
  }
});

test("wardrobe: buy, wear and take off; the partner sees it, the wallet pays once, and it is saved", async ({ browser }) => {
  test.setTimeout(120_000);
  await withPair(browser, async (host, guest, ids) => {
    const wardrobe = host.locator(".fw-wardrobe");
    await expect(host.locator("#fashion-btn")).toBeVisible();
    await host.locator("#fashion-btn").click();
    await expect(wardrobe).toBeVisible();
    const cost = scaled(FASHION_ITEMS.hoodie_hong!.price);
    const money = (await player(host, ids.host)).money;

    await wardrobe.locator(".fw-tabs button", { hasText: /^Áo$/ }).click();
    const card = wardrobe.locator(".fw-grid button", { hasText: FASHION_ITEMS.hoodie_hong!.name });
    await card.click();
    // Trying on costs nothing and nobody else sees it.
    expect((await render(guest, ids.host))!.look.items.ao).toBe("thuy_thu");
    await host.screenshot({ path: `${SHOTS}/fashion-game-tu-do.png` });
    await wardrobe.locator(".fw-bar .primary").dblclick();
    await expect(card.locator(".fw-price")).toHaveText("Đang mặc");
    expect((await player(host, ids.host)).money).toBe(money - cost);
    for (const page of [host, guest]) await expect.poll(async () => (await render(page, ids.host))!.look.items.ao).toBe("hoodie_hong");
    await dressed(guest, ids.host);

    await wardrobe.locator(".fw-bar button", { hasText: "Tháo" }).click();
    for (const page of [host, guest]) await expect.poll(async () => (await render(page, ids.host))!.look.items.ao).toBeUndefined();
    await expect(card.locator(".fw-price")).toHaveText("Đã có");
    await wardrobe.locator(".fw-bar button", { hasText: "Mặc" }).click();
    await expect.poll(async () => (await render(guest, ids.host))!.look.items.ao).toBe("hoodie_hong");
    expect((await player(host, ids.host)).money).toBe(money - cost);

    // The keyboard belongs to the wardrobe while it is open.
    const before = await player(host, ids.host);
    await host.keyboard.press("d", { delay: 200 });
    expect((await player(host, ids.host)).x).toBe(before.x);
    await host.keyboard.press("Escape");
    await expect(wardrobe).toHaveCount(0);

    // A change of clothes also shows while the two are drawn in one picture.
    await standAt(host, guest, ids, YARD, 60);
    await guest.locator("#carry-btn").click();
    await expect.poll(() => pose(guest, ids.guest)).toMatch(/^carry_/);
    const picture = (await render(guest, ids.guest))!.textureKey;
    await send(host, "fashion", { action: "wear", look: LOOKS.host });
    await expect.poll(async () => (await render(guest, ids.guest))!.textureKey).not.toBe(picture);
    expect(await pose(guest, ids.guest)).toMatch(/^carry_/);

    const name = await host.evaluate(() => {
      const g = (window as unknown as { __GAME__: { room: { sessionId: string }; state: { players: Map<string, { name: string }> } } }).__GAME__;
      return g.state.players.get(g.room.sessionId)!.name;
    });
    await expect
      .poll(async () => JSON.parse(await readFile(shopFile(name), "utf8")).wardrobe?.owned ?? [], { timeout: 15_000 })
      .toContain("hoodie_hong");
  });
});

test("profile: the own and the partner's character can be turned around", async ({ browser }) => {
  test.setTimeout(180_000);
  await withPair(browser, async (host, guest, ids) => {
    await standAt(host, guest, ids, YARD, 90);
    const preview = host.locator("#modal .look-preview");
    const turnAndCheck = async (file: string) => {
      await expect(preview.locator("canvas")).toBeVisible();
      await expect(preview).not.toHaveClass(/loading/);
      await host.screenshot({ path: `${SHOTS}/fashion-game-${file}.png` });
      const box = (await preview.boundingBox())!;
      const seen = new Set<string>();
      await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await host.mouse.down();
      for (let i = 0; i < 4; i++) {
        seen.add((await preview.getAttribute("aria-label"))!);
        await host.mouse.move(box.x + box.width / 2 + 34 * (i + 1), box.y + box.height / 2);
      }
      await host.mouse.up();
      expect(seen.size).toBe(4);
      // Let go: it stays where it is.
      const still = await preview.getAttribute("aria-label");
      await host.waitForTimeout(2000);
      expect(await preview.getAttribute("aria-label")).toBe(still);
      await host.locator("#modal-close").click();
      await expect(preview).toHaveCount(0);
    };
    await host.locator("#profile-button").click();
    await turnAndCheck("ho-so-minh");
    const at = (await host.evaluate((sid) => (window as unknown as Win).__GAME__.playerScreenPoint(sid), ids.guest))!;
    await host.mouse.click(at.x, at.y);
    await expect(host.locator("#modal-title")).toContainText("Hồ sơ của");
    await turnAndCheck("ho-so-ban");
  });
});

test("a partner without a look, and art that never loads, still show somebody and break nothing", async ({ browser }) => {
  const [hostName, oldName] = [uniqueUser("fo"), uniqueUser("fx")];
  await registerUser(oldName); // an old character only: what a client from before fashion joins with
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await joinAsHost(page, hostName);
    const roomId = await roomOf(page);
    const { Client } = await import("@colyseus/sdk");
    const room = await new Client(TEST_SERVER_URL).joinById(roomId, { username: oldName, deviceId: "old-client" });
    try {
      const id = room.sessionId;
      await expect.poll(async () => (await render(page, id))?.ready, { timeout: 20_000 }).toBe(true);
      expect((await render(page, id))!.look).toEqual(defaultLook("mai"));
      expect(await pose(page, id)).toMatch(/^walk_/);
    } finally {
      await room.leave();
    }

    // The art is gone: a plain figure plays on.
    const broken = await context.newPage();
    broken.on("pageerror", (e) => errors.push(e.message));
    await broken.route("**/assets/fashion/**", (route) => route.abort());
    await page.close();
    await broken.goto("/?test=1");
    await broken.locator("#create-btn").click(); // the name is remembered in this browser
    await broken.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const id = await idOf(broken);
    await expect.poll(async () => (await render(broken, id))?.textureKey ?? "", { timeout: 20_000 }).toMatch(/^fashion-/);
    await broken.keyboard.press("d", { delay: 300 });
    await expect.poll(() => pose(broken, id)).toMatch(/^walk_right_/);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await cleanUp(hostName, oldName);
  }
});

test("a server from before fashion: no wardrobe button, no fashion message, and the game still plays", async ({ page }) => {
  const name = uniqueUser("fz");
  await page.route("**/player-fashion*", (route) => route.abort()); // its 404 has no CORS header, so the browser reports a network error
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", (f) => sent.push(String(f.payload))));
  try {
    await page.goto("/?test=1");
    await page.locator("#username-input").fill(name);
    await page.locator("#name-form button[type=submit]").click();
    await expect(page.locator("#lobby-main")).toBeVisible();
    await page.locator("#create-btn").click();
    await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
    const id = await idOf(page);
    await expect.poll(async () => (await render(page, id))?.ready, { timeout: 20_000 }).toBe(true);
    expect((await render(page, id))!.look).toEqual(defaultLook("mai"));
    expect(sent.some((f) => f.includes("fashion"))).toBe(false);
  } finally {
    await cleanUp(name);
  }
});

for (const [width, height] of [[360, 800], [640, 360], [740, 360]] as const) {
  test(`phone ${width}x${height}: creator, wardrobe from the menu and profile fit, and nothing covers the game buttons`, async ({ browser }) => {
    const name = uniqueUser("fp");
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const inside = async (selector: string) => {
      const box = (await page.locator(selector).first().boundingBox())!;
      expect(box, selector).not.toBeNull();
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
    };
    try {
      await page.goto("/?test=1");
      await page.locator("#username-input").fill(name);
      await page.locator("#name-form button[type=submit]").tap();
      await expect(page.locator(".fw-creator")).toBeVisible();
      await inside(".fw-creator .fw-foot .primary");
      await createCharacter(page, "Khoa");
      await page.screenshot({ path: `${SHOTS}/fashion-game-dt-sanh-${width}x${height}.png` });
      await page.locator("#create-btn").tap();
      await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
      const id = await idOf(page);
      await dressed(page, id);
      await expect(page.locator("#fashion-btn")).toBeHidden(); // in the ☰ menu, not over the game
      await page.screenshot({ path: `${SHOTS}/fashion-game-dt-choi-${width}x${height}.png` });
      await page.locator("#menu-btn").tap();
      await inside("#fashion-btn");
      await page.screenshot({ path: `${SHOTS}/fashion-game-dt-menu-${width}x${height}.png` });
      await page.locator("#fashion-btn").tap();
      await expect(page.locator(".fw-wardrobe")).toBeVisible();
      await inside(".fw-wardrobe .fw-close");
      await page.locator(".fw-wardrobe .fw-close").tap();
      await page.locator("#shift-overlay .link-btn").tap(); // the shift card lies over the profile button
      await page.locator("#profile-button").tap();
      await expect(page.locator("#modal .look-preview canvas")).toBeVisible();
      await inside("#modal .look-preview");
      await page.screenshot({ path: `${SHOTS}/fashion-game-dt-ho-so-${width}x${height}.png` });
    } finally {
      await context.close();
      await cleanUp(name);
    }
  });
}
