import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  ALL_STATIONS,
  FASHION_ITEMS,
  HOUSE_ENTRY_SPAWN,
  HOUSE_ZOOM,
  RESTAURANT_ENTRY_SPAWN,
  SHOP_ENTRY_SPAWN,
  decorationsForSale,
  getHouse,
  houseBox,
  houseDoor,
  houseRoom,
  housesForSale,
  scaled,
  usernameKey,
  type Look,
} from "@boba/shared";
import { shopIdOf, submitPlayerName } from "./helpers";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";

/**
 * The new characters together with the house and the Noel event (a server and a client of their own, like noel.spec):
 * - T1: inside the house, where the camera is closer: names, held drink, chair, bed, wardrobe, both profiles, pairs.
 * - T2: in the yard people stand before or behind the house, and rain, umbrella and snow stay outside.
 * - T3: customers and staff put the Santa hat on and take it off with the event; Christmas clothes are only sold then.
 * - T4: pets live in the house; a pat shows on both screens and never takes the press on a player or the use of a chair.
 * Pictures for the owner go to .claude/screenshots/fashion-nha-*.png and fashion-noel-*.png.
 */
const SHOTS = ".claude/screenshots";
const AUTH = { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` };

type Render = { x: number; y: number; nameY: number; pose: string; textureKey: string; ready: boolean; look: Look };
type PlayerState = { x: number; y: number; money: number; seatId: string; bedId: string; heldItem: string; teleportSeq: number };
type Hook = {
  room: { sessionId: string; roomId: string };
  state: { players: Map<string, PlayerState>; decorations: Iterable<{ id: string; kind: string; x: number; y: number }>; phase: string };
  send(type: string, payload?: unknown): void;
  playerRender(id: string): Render | null;
  playerScreenPoint(id: string): { x: number; y: number } | null;
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  house(): { kind: string; visible: boolean; alpha?: number } | null;
  guests(): { look: Look; ready: boolean; pose: string }[];
  staffRender(): { textureKey: string } | null;
  chefRender(): { textureKey: string } | null;
  pets(): { id: string; kind: string; x: number; y: number; drawn?: boolean }[];
  petHearts(): string[];
  umbrella(id: string): { visible: boolean } | null;
};
type Win = { __GAME__: Hook };

const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__.send(t, p), [type, payload] as const);
const idOf = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.room.sessionId);
const render = (page: Page, id: string) => page.evaluate((sid) => (window as unknown as Win).__GAME__.playerRender(sid), id);
const player = (page: Page, id: string) =>
  page.evaluate((sid) => {
    const { x, y, money, seatId, bedId, heldItem } = (window as unknown as Win).__GAME__.state.players.get(sid)!;
    return { x, y, money, seatId, bedId, heldItem };
  }, id);
const pose = async (page: Page, id: string) => (await render(page, id))?.pose ?? "";
const toScreen = (page: Page, x: number, y: number) =>
  page.evaluate(([wx, wy]) => (window as unknown as Win).__GAME__.worldToScreen(wx, wy)!, [x, y] as const);

async function shot(page: Page, name: string, whole = false) {
  await mkdir(SHOTS, { recursive: true });
  const file = { path: `${SHOTS}/fashion-${name}.png` };
  if (whole) await page.screenshot(file);
  else await page.locator("#game canvas").screenshot(file);
}

const LOOKS: Record<"host" | "guest", Look> = {
  host: { base: "mai", hairColor: "hong", eyeColor: "xanh_la", items: { toc: "toc_hai_chum", ao: "thuy_thu", quan: "xep_ly", giay: "tat_cao", mu: "tai_meo", duoi: "duoi_meo" } },
  guest: { base: "khoa", hairColor: "hat_de", eyeColor: "xanh_duong", items: { toc: "toc_ngan_roi", ao: "hoodie_xanh", quan: "kaki", giay: "sneaker_do", lung: "ba_lo" } },
};
const HOME = { kind: housesForSale()[0].id, cx: 25, cy: 14 };
/** The room behind its door. */
const ROOM = houseRoom(0, HOME.kind);
const inside = (x: number, y: number) => ({ x: ROOM.x + x, y: ROOM.y + y });
const FURNITURE = [
  { kind: "chair", ...inside(120, 200), rotation: 0 },
  { kind: "bed_red_2", ...inside(480, 200), rotation: 0 },
];
/** Two tables with chairs in each venue, so shifts have customers to seat. */
const seating = (left: number) =>
  [340, 560].flatMap((x) => [
    { kind: "table", x: left + x, y: 400 },
    { kind: "chair", x: left + x - 44, y: 400, rotation: 3 },
    { kind: "chair", x: left + x + 44, y: 400, rotation: 1 },
  ]);

let dataDir = "";
let server: Awaited<ReturnType<typeof startOwnServer>>;
let client: OwnServer | undefined;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dataDir = await mkdtemp(path.join(tmpdir(), "boba-fashion-house-"));
  server = await startOwnServer(dataDir);
  client = await startOwnClient(server.url);
});
test.afterAll(async () => {
  await client?.stop();
  await server?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

async function setNoel(request: APIRequestContext, enabled: boolean) {
  const data = { enabled, startAt: null, endAt: null, theme: true, snow: true, giftBoxes: false, gift: { enabled: false } };
  expect((await request.put(`${server.url}/admin/events/noel`, { headers: AUTH, data })).status()).toBe(200);
}

/** A player with clothes, money, a house and furniture, as saved by an earlier visit. */
async function savedPlayer(tag: string, look: Look, more: Record<string, unknown> = {}): Promise<string> {
  const name = uniqueUser(tag);
  const id = shopIdOf(name);
  const at = new Date().toISOString();
  const wardrobe = {
    created: true, giftClaimed: true, look, owned: Object.values(look.items),
    hairColors: [look.hairColor], eyeColors: [look.eyeColor], outfits: [null, null, null],
  };
  for (const [kind, data] of [
    ["users", { version: 1, name, key: usernameKey(name), shopId: id, characterId: "maid", createdAt: at, lastSeenAt: at }],
    ["shops", { version: 1, money: 500_000, decorations: [], wardrobe, ...more }],
  ] as const) {
    await mkdir(path.join(dataDir, kind), { recursive: true });
    await writeFile(path.join(dataDir, kind, `${id}.json`), JSON.stringify(data));
  }
  return name;
}

/** Host (with the house) and guest in one room, dressed on both screens. */
async function withPair(browser: Browser, more: Record<string, unknown>, run: (host: Page, guest: Page, ids: { host: string; guest: string }) => Promise<void>) {
  const names = [await savedPlayer("ha", LOOKS.host, { house: HOME, ...more }), await savedPlayer("hb", LOOKS.guest)];
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [host, guest] = [await contexts[0].newPage(), await contexts[1].newPage()];
  const errors: string[] = [];
  for (const page of [host, guest]) page.on("pageerror", (e) => errors.push(String(e)));
  const inGame = (page: Page) => page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
  try {
    await host.goto(`${client!.url}/?test=1`);
    await submitPlayerName(host, names[0]);
    await host.locator("#create-btn").click();
    await inGame(host);
    const roomId = await host.evaluate(() => (window as unknown as Win).__GAME__.room.roomId);
    await guest.goto(`${client!.url}/?test=1&room=${roomId}`);
    await submitPlayerName(guest, names[1]);
    await inGame(guest);
    const ids = { host: await idOf(host), guest: await idOf(guest) };
    for (const page of [host, guest]) {
      await page.addStyleTag({ content: "#shift-overlay, #fishing-summary, #event-gift { display: none !important; }" });
      for (const id of Object.values(ids)) await expect.poll(async () => (await render(page, id))?.ready, { timeout: 30_000 }).toBe(true);
    }
    await run(host, guest, ids);
    expect(errors).toEqual([]);
  } finally {
    for (const c of contexts) await c.close();
  }
}

/** Both to their places, seen there on both screens. */
async function standAt(pages: [Page, Page], ids: { host: string; guest: string }, a: { x: number; y: number }, b: { x: number; y: number }) {
  await send(pages[0], "debug_warp", a);
  await send(pages[1], "debug_warp", b);
  for (const page of pages) {
    for (const [id, at] of [[ids.host, a], [ids.guest, b]] as const) {
      await expect.poll(async () => { const r = await render(page, id); return r && [Math.round(r.x), Math.round(r.y)]; }).toEqual([at.x, at.y]);
    }
  }
}

/** Turn towards the furniture or machine above. */
async function faceUp(page: Page, id: string) {
  await page.evaluate((sid) => {
    const g = (window as unknown as Win).__GAME__;
    const me = g.state.players.get(sid)!;
    g.send("position", { x: me.x, y: me.y, direction: "up", teleportSeq: me.teleportSeq });
  }, id);
  await page.waitForTimeout(200);
}

test("T1: in the house: names, drink, chair, bed, wardrobe, profiles and pairs fit the closer camera", async ({ browser, request }) => {
  test.setTimeout(240_000);
  await setNoel(request, false);
  await withPair(browser, { decorations: FURNITURE }, async (host, guest, ids) => {
    const pages: [Page, Page] = [host, guest];

    // A drink from the shop comes along into the house and sits in the hands.
    const shelf = ALL_STATIONS.find((s) => s.id === "cup_shelf")!;
    await send(host, "start_shift", { venue: "shop" });
    await expect.poll(async () => (await player(host, ids.host)).x).toBeLessThan(960);
    await send(host, "debug_warp", { x: shelf.x + 20, y: shelf.y + shelf.height / 2 + 24 });
    await expect(async () => {
      await faceUp(host, ids.host);
      await send(host, "interact");
      await host.waitForTimeout(300);
      expect((await player(host, ids.host)).heldItem).not.toBe("");
    }).toPass({ timeout: 15_000 });
    await standAt(pages, ids, inside(260, 220), inside(340, 220));
    await expect.poll(() => pose(guest, ids.host)).toMatch(/^hold_/);
    await host.waitForTimeout(400); // the fade of the door
    await shot(host, "nha-cam-ly");

    // One world px is HOUSE_ZOOM times as big as outside, and the name stands right over the head.
    const [p, q] = [await toScreen(host, ROOM.x, 200), await toScreen(host, ROOM.x + ROOM.width, 200)];
    const canvas = (await host.locator("#game canvas").boundingBox())!;
    expect(q.x - p.x).toBeCloseTo((ROOM.width * HOUSE_ZOOM * canvas.width) / 960, 0);
    for (const id of Object.values(ids)) {
      const { nameY } = (await render(host, id))!;
      expect(nameY).toBeLessThan(-45);
      expect(nameY).toBeGreaterThan(-100);
    }

    // Chair and bed.
    const placed = await host.evaluate(() => [...(window as unknown as Win).__GAME__.state.decorations].map(({ id, kind, x, y }) => ({ id, kind, x, y })));
    for (const [kind, field, drawn, leave] of [["chair", "seatId", "sit_down", "leave_seat"], ["bed_red_2", "bedId", "sleep_0", "leave_bed"]] as const) {
      const d = placed.find((o) => o.kind === kind)!;
      expect(d, kind).toBeTruthy();
      await expect(async () => {
        await send(guest, "debug_warp", { x: d.x, y: d.y + (kind === "chair" ? 24 : 40) });
        await guest.waitForTimeout(300);
        await faceUp(guest, ids.guest);
        await send(guest, "interact");
        await guest.waitForTimeout(300);
        expect((await player(guest, ids.guest))[field]).toBe(d.id);
      }).toPass({ timeout: 20_000 });
      for (const page of pages) await expect.poll(() => pose(page, ids.guest)).toBe(drawn);
      await shot(host, kind === "chair" ? "nha-ngoi" : "nha-ngu");
      await send(guest, leave);
      await expect.poll(() => pose(guest, ids.guest)).toMatch(/^walk_/);
    }

    // The wardrobe opens in here, and what is put on shows on the other screen.
    await host.locator("#fashion-btn").click();
    const wardrobe = host.locator(".fw-wardrobe");
    await expect(wardrobe).toBeVisible();
    await shot(host, "nha-tu-do", true);
    await wardrobe.locator(".fw-tabs button", { hasText: /^Áo$/ }).click();
    await wardrobe.locator(".fw-grid button", { hasText: FASHION_ITEMS.hoodie_hong!.name }).click();
    const before = (await player(host, ids.host)).money;
    await wardrobe.locator(".fw-bar .primary").click();
    await expect.poll(async () => (await render(guest, ids.host))!.look.items.ao).toBe("hoodie_hong");
    expect((await player(host, ids.host)).money).toBe(before - scaled(FASHION_ITEMS.hoodie_hong!.price));
    await host.keyboard.press("Escape");
    await expect(wardrobe).toHaveCount(0);

    // Both profiles; the partner's opens by clicking exactly on them, and not beside them.
    await standAt(pages, ids, inside(200, 240), inside(400, 240));
    await host.locator("#profile-button").click();
    await expect(host.locator("#modal .look-preview canvas")).toBeVisible();
    await host.locator("#modal-close").click();
    const beside = await toScreen(host, ROOM.x + 400 + 60, 220);
    await host.mouse.click(beside.x, beside.y);
    await expect(host.locator("#modal .look-preview")).toHaveCount(0);
    const on = await toScreen(host, ROOM.x + 400, 235);
    await host.mouse.click(on.x, on.y);
    await expect(host.locator("#modal-title")).toContainText("Hồ sơ của");
    await shot(host, "nha-ho-so-ban", true);
    await host.locator("#modal-close").click();

    // Every pair, drawn as one picture.
    for (const kind of ["carry", "cradle", "hug", "kiss"] as const) {
      await send(host, "debug_warp", inside(270, 240));
      await send(guest, "debug_warp", inside(310, 240));
      await expect(async () => {
        await send(guest, kind);
        await guest.waitForTimeout(500);
        const poses = [await pose(host, ids.host), await pose(host, ids.guest)];
        expect(poses.some((s) => s.startsWith(`${kind}_`))).toBe(true);
      }).toPass({ timeout: 20_000 });
      await shot(host, `nha-${{ carry: "cong", cradle: "be", hug: "om", kiss: "hon" }[kind]}`);
      await send(guest, kind);
      await expect.poll(async () => `${await pose(host, ids.host)} ${await pose(host, ids.guest)}`).not.toContain(`${kind}_`);
    }

    // Behind and before a piece of furniture.
    const chair = placed.find((o) => o.kind === "chair")!;
    await standAt(pages, ids, { x: chair.x + 30, y: chair.y - 22 }, { x: chair.x + 60, y: chair.y + 34 });
    await shot(host, "nha-truoc-sau-ghe");
  });
});

test("T2: in the yard people stand before and behind the house", async ({ browser, request }) => {
  test.setTimeout(150_000);
  await setNoel(request, false);
  await withPair(browser, {}, async (host, guest, ids) => {
    const box = houseBox(HOME)!;
    const door = houseDoor(HOME)!.outsideSpawn;
    const def = getHouse(HOME.kind)!;
    expect(def).toBeTruthy();
    const footTop = Math.round(box.bottom - def.h * 40);
    await standAt([host, guest], ids, { x: Math.round((box.left + box.right) / 2), y: footTop - 40 }, { x: door.x + 50, y: door.y });
    await host.waitForTimeout(1200);
    await shot(host, "nha-san-truoc-sau");
    // Somebody behind it is not lost: it turns see-through on their own screen or shows as far as they stick out.
    await send(host, "debug_warp", door);
    await expect.poll(async () => Math.round((await render(host, ids.host))!.y)).toBe(Math.round(door.y));
    await host.waitForTimeout(1200);
    await shot(host, "nha-san-truoc-cua");
    // Walking in keeps the clothes and changes the zoom only.
    const drawn = (await render(guest, ids.host))!.look;
    await send(host, "debug_warp", HOUSE_ENTRY_SPAWN);
    await expect.poll(async () => (await render(host, ids.host))!.x).toBeGreaterThan(ROOM.x);
    expect((await render(guest, ids.host))!.look).toEqual(drawn);
  });
});

test("T3: Noel: Santa hats on customers and staff come and go with the event, Christmas clothes are sold only then", async ({ browser, request }) => {
  test.setTimeout(300_000);
  await setNoel(request, false);
  await withPair(browser, { decorations: [...FURNITURE, ...seating(0)] }, async (host, guest, ids) => {
    const hats = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.guests().filter((g) => g.ready).map((g) => g.look.items.mu ?? ""));
    const people = (page: Page) =>
      page.evaluate(() => {
        const g = (window as unknown as Win).__GAME__;
        return [g.staffRender()?.textureKey, g.chefRender()?.textureKey];
      });
    await expect.poll(async () => (await people(host)).every((k) => k?.startsWith("fashion-")), { timeout: 20_000 }).toBe(true);
    const plain = await people(host);
    await send(host, "start_shift", { venue: "shop" });
    await expect.poll(async () => (await hats(host)).length, { timeout: 60_000 }).toBeGreaterThan(0);
    expect(await hats(host)).not.toContain("non_noel");

    const noelTops = Object.values(FASHION_ITEMS).filter((i) => i.event === "noel" && i.slot === "mu");
    const noelHat = noelTops.find((i) => i.id === "non_noel")!;
    const openHats = async () => {
      await host.locator("#fashion-btn").click();
      await expect(host.locator(".fw-wardrobe")).toBeVisible();
      await host.locator(".fw-wardrobe .fw-tabs button", { hasText: /^Mũ/ }).click();
      return host.locator(".fw-wardrobe .fw-grid button", { hasText: noelHat.name });
    };
    // Switched off: the server refuses it whatever the page shows.
    const money = (await player(host, ids.host)).money;
    await send(host, "fashion", { action: "buy", kind: "item", id: noelHat.id, requestId: 9001 });
    await host.waitForTimeout(500);
    expect((await player(host, ids.host)).money).toBe(money);

    await setNoel(request, true);
    for (const page of [host, guest]) {
      await expect.poll(async () => { const h = await hats(page); return h.length > 0 && h.every((id) => id === "non_noel"); }, { timeout: 90_000 }).toBe(true);
      await expect.poll(async () => (await people(page)).every((k, i) => !!k && k !== plain[i]), { timeout: 20_000 }).toBe(true);
    }
    await send(host, "debug_warp", SHOP_ENTRY_SPAWN);
    await host.waitForTimeout(1500);
    await shot(host, "noel-quan");

    const card = await openHats();
    await expect(card).toBeVisible();
    await card.click();
    await shot(host, "noel-tu-do", true);
    await host.locator(".fw-wardrobe .fw-bar .primary").click();
    await expect.poll(async () => (await render(guest, ids.host))!.look.items.mu).toBe("non_noel");
    await host.keyboard.press("Escape");
    expect((await player(host, ids.host)).money).toBeLessThan(money);

    await standAt([host, guest], ids, { x: 480, y: 1400 }, { x: 540, y: 1400 });
    await host.waitForTimeout(1500);
    await shot(host, "noel-san");
    await standAt([host, guest], ids, { x: RESTAURANT_ENTRY_SPAWN.x - 30, y: RESTAURANT_ENTRY_SPAWN.y }, { x: RESTAURANT_ENTRY_SPAWN.x + 30, y: RESTAURANT_ENTRY_SPAWN.y });
    await host.waitForTimeout(1500);
    await shot(host, "noel-nha-hang");
    await standAt([host, guest], ids, inside(260, 220), inside(340, 220));
    await host.waitForTimeout(1000);
    await shot(host, "noel-trong-nha");

    // The event ends: NPC hats go (the plain picture may be composed again, under a new key), the bought hat stays on, nothing more is sold.
    const inHats = await people(host);
    await setNoel(request, false);
    await expect.poll(async () => (await people(host)).every((k, i) => !!k && k !== inHats[i]), { timeout: 90_000 }).toBe(true);
    await expect.poll(async () => (await hats(host)).includes("non_noel"), { timeout: 20_000 }).toBe(false);
    expect((await render(host, ids.host))!.look.items.mu).toBe("non_noel");
    const after = (await player(host, ids.host)).money;
    const other = Object.values(FASHION_ITEMS).find((i) => i.event === "noel" && i.id !== "non_noel")!;
    await send(host, "fashion", { action: "buy", kind: "item", id: other.id, requestId: 9002 });
    await host.waitForTimeout(500);
    expect((await player(host, ids.host)).money).toBe(after);
    await expect((await openHats()).locator(".fw-price")).toHaveText("Đang mặc");
  });
});

test("T4: pets in the house: all of them walk about, are patted, and leave presses on players and the chair alone", async ({ browser, request }) => {
  test.setTimeout(180_000);
  await setNoel(request, false);
  const kinds = decorationsForSale().filter((d) => d.pet).map((d) => d.kind);
  expect(kinds.length).toBeGreaterThan(5);
  await withPair(browser, { decorations: FURNITURE }, async (host, guest, ids) => {
    const pages: [Page, Page] = [host, guest];
    const pets = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.pets().filter((p) => p.drawn));
    const hearts = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.petHearts());
    await standAt(pages, ids, inside(40, 320), inside(560, 320));
    // Bought with the player's own message, in the room; the first one right beside the chair.
    for (const [i, kind] of kinds.entries()) await send(host, "buy_decoration", { kind, ...(i ? inside(180 + (i % 4) * 70, 200 + Math.floor(i / 4) * 70) : inside(170, 200)), rotation: 0 });
    for (const page of pages) await expect.poll(async () => (await pets(page)).map((p) => p.kind).sort(), { timeout: 20_000 }).toEqual([...kinds].sort());
    for (const p of await pets(host)) expect(p.x > ROOM.x && p.x < ROOM.x + ROOM.width && p.y < ROOM.y + ROOM.height, p.kind).toBe(true);
    await shot(host, "nha-thu-cung");

    // A pat, exactly where the pet is drawn in the closer view; the other player sees the hearts too.
    await expect(async () => {
      const pet = (await pets(host))[0];
      const at = await toScreen(host, pet.x, pet.y - 8);
      await host.mouse.click(at.x, at.y);
      await host.waitForTimeout(150);
      expect((await hearts(host)).length).toBeGreaterThan(0);
      expect((await hearts(guest)).length).toBeGreaterThan(0);
    }).toPass({ timeout: 20_000 });
    await shot(host, "nha-vuot-ve");
    await expect.poll(() => hearts(host)).toEqual([]);

    // The partner stands right on a pet: the press is theirs.
    await expect(async () => {
      const pet = (await pets(guest))[0];
      await send(guest, "debug_warp", { x: Math.round(pet.x), y: Math.round(pet.y) + 2 });
      await host.waitForTimeout(400);
      const [who, near] = [(await render(host, ids.guest))!, (await pets(host)).find((p) => p.id === pet.id)!];
      expect(Math.abs(who.x - near.x)).toBeLessThan(10);
      expect(Math.abs(who.y - near.y)).toBeLessThan(12);
      const at = await toScreen(host, who.x, who.y - 8);
      await host.mouse.click(at.x, at.y);
      await expect(host.locator("#modal-title")).toContainText("Hồ sơ của", { timeout: 1500 });
    }).toPass({ timeout: 40_000 });
    expect(await hearts(host)).toEqual([]);
    await host.locator("#modal-close").click();

    // The chair beside a pet is still a chair.
    const chair = await guest.evaluate(() => {
      const d = [...(window as unknown as Win).__GAME__.state.decorations].find((o) => o.kind === "chair")!;
      return { id: d.id, x: d.x, y: d.y };
    });
    await expect(async () => {
      await send(guest, "debug_warp", { x: chair.x, y: chair.y + 24 });
      await guest.waitForTimeout(300);
      await faceUp(guest, ids.guest);
      await guest.keyboard.press("Space");
      await guest.waitForTimeout(300);
      expect((await player(guest, ids.guest)).seatId).toBe(chair.id);
    }).toPass({ timeout: 20_000 });
  });
});
