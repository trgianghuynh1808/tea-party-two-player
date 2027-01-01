import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ALL_STATIONS,
  BASES,
  EYE_COLORS,
  FASHION_ITEMS,
  HAIR_COLORS,
  POND_ENTRY_SPAWN,
  SLOTS,
  defaultLook,
  equip,
  layersOf,
  scaled,
  type BaseId,
  type FashionItem,
  type Look,
  type Slot,
  formatMoneyFull,
  formatPrice,
} from "@boba/shared";
import {
  addProbe,
  ask,
  compare,
  compose,
  hashOf,
  looksWithEveryItem,
  manifest,
  paintInBed,
  paintLook,
  paintPair,
  sheetOf,
  shots,
  veilOf,
  visible,
  wrongItems,
  type Job,
  type Painted,
  type PairKind,
  type Shot,
  type Veil,
} from "./fashionArt";
import { joinAsGuest, joinAsHost, registerCharacter, shopFile, submitPlayerName, userFile, writeShopSave } from "./helpers";
import { OWN_ADMIN_TOKEN, startOwnClient, startOwnServer, type OwnServer } from "./ownServer";

/**
 * Every item of the fashion catalog, one by one (the list comes from the catalog, nothing is typed in here):
 * - sheets: the game's composer against pictures painted from the exported art, for every item on both builds, in every
 *   pose, as either person of every pair; and crosswise (hats x hair, outfits and skirts x backs, tops x bottoms).
 * - buy: through the wardrobe: price, paid once, worn, seen by both players from 4 sides, taken off, there after a reload.
 * - actions: every item on two players while they stand, dance, sit, carry each other, fish...: the pixels on both screens.
 * - slow downloads: clothes changed again before the last ones arrived.
 * - Noel, Tet: sold while the event is on only; what was bought stays.
 * - phone: finding, trying, turning, buying and being short of money by touch.
 * A failure lists the items it is about. Pictures for the owner go to .claude/screenshots/fashion-tung-mon-*.png.
 */

/** Thousands of steps per test: a trace of them is hundreds of MB and slows the pages down. */
test.use({ trace: "off" });

const ITEMS: FashionItem[] = Object.values(FASHION_ITEMS);
const WEARABLE = ITEMS.filter((i) => !i.npcOnly);
const WALKS = ["down", "left", "right", "up"].flatMap((d) => [0, 1, 2].map((n) => `walk_${d}_${n}`));
const SHOTS = ".claude/screenshots";
const HOST_BASE: BaseId = "mai";
const GUEST_BASE: BaseId = "tuan";

type Render = { x: number; y: number; pose: string; textureKey: string; ready: boolean; look: Look };
type PlayerState = { teleportSeq: number; direction: string; money: number; x: number; y: number; seatId: string; bedId: string; heldItem: string; hookState: string; carrying: string };
type Win = {
  __GAME__: {
    room: { sessionId: string; roomId: string };
    state: { players: Map<string, PlayerState>; weatherSlot: number; fishPhase: string; phase: string };
    send(type: string, payload?: unknown): void;
    playerRender(id: string): Render | null;
    playerScreenPoint(id: string): { x: number; y: number } | null;
    weatherRender(): { tintAlpha: number } | null;
  };
};

/** Things worn from behind or while lying that are not drawn there on purpose (CONTRACT.md, section 3). */
const hiddenIn = ({ id, slot }: FashionItem, pose: string) =>
  ((slot === "kinh" || id === "vong_co") && /_up(_|$)/.test(pose)) || ((slot === "lung" || slot === "duoi") && /^(sleep|cry|carry_top|cradle_held)/.test(pose));

const uniqueUser = (tag: string) => `${tag}${Math.random().toString(36).slice(2, 10)}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(([t, p]) => (window as unknown as Win).__GAME__.send(t, p), [type, payload] as const);
const idOf = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__.room.sessionId);
const render = (page: Page, id: string) => page.evaluate((sid) => (window as unknown as Win).__GAME__.playerRender(sid), id);
const player = (page: Page, id: string): Promise<PlayerState> =>
  page.evaluate((sid) => {
    const p = (window as unknown as Win).__GAME__.state.players.get(sid)!;
    const { teleportSeq, direction, money, x, y, seatId, bedId, heldItem, hookState, carrying } = p;
    return { teleportSeq, direction, money, x, y, seatId, bedId, heldItem, hookState, carrying };
  }, id);
const poseOf = async (page: Page, id: string) => (await render(page, id))?.pose ?? "";
const short = (e: unknown) => String((e as Error).message ?? e).replace(/\u001b\[\d+m/g, "").split("\n").filter(Boolean).slice(0, 4).join(" ").slice(0, 300);

/**
 * Containers starting and stopping on this machine make Chromium drop whatever is loading: not the game's doing (it
 * asks again by itself, or offers to reload when it could not start).
 */
const NETWORK_CHANGED = "net::ERR_NETWORK_CHANGED";
/** Get into the game; a page that could not load is opened again. */
async function enter(page: Page, join: () => Promise<unknown>) {
  for (let left = 4; ; left--) {
    page.setDefaultTimeout(40_000);
    try {
      await join();
      page.setDefaultTimeout(90_000);
      return;
    } catch (e) {
      if (!left) throw e;
      console.log(`opening the page again: ${short(e)}`);
      await page.evaluate(() => (localStorage.clear(), sessionStorage.clear())).catch(() => undefined);
    }
  }
}

/** Console errors, exceptions and failed requests of a page (a reload cancels what was still loading: not counted). */
function watch(page: Page, who: string, problems: string[]) {
  page.on("console", (m) => m.type() === "error" && !m.text().includes(NETWORK_CHANGED) && problems.push(`${who} console: ${m.text()}`));
  page.on("console", (m) => /fashion/i.test(m.text()) && m.type() === "warning" && problems.push(`${who} warning: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`${who} error: ${e.message}`));
  page.on("requestfailed", (r) => !["net::ERR_ABORTED", NETWORK_CHANGED].includes(r.failure()?.errorText ?? "") && problems.push(`${who} request: ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${who} request: ${r.url()} ${r.status()}`));
}

/** A save of somebody who has a character; `owned` = everything they bought. */
const saveOf = (base: BaseId, owned: string[], money: number, decorations: unknown[] = []) => ({
  version: 1,
  money,
  decorations,
  wardrobe: {
    created: true, giftClaimed: true, look: defaultLook(base), owned,
    hairColors: [defaultLook(base).hairColor], eyeColors: [defaultLook(base).eyeColor], outfits: [null, null, null],
  },
});

interface Pair {
  host: Page;
  guest: Page;
  ids: { host: string; guest: string };
  names: { host: string; guest: string };
  problems: string[];
}
/** Two players standing in the tea shop, on whose floor no petals or snow fall. */
async function withPair(browser: Browser, opts: { owned?: string[]; money?: number; decorations?: unknown[] }, run: (p: Pair) => Promise<void>) {
  const names = { host: uniqueUser("ih"), guest: uniqueUser("ig") };
  await writeShopSave(names.host, saveOf(HOST_BASE, opts.owned ?? [], opts.money ?? 0, opts.decorations));
  await writeShopSave(names.guest, saveOf(GUEST_BASE, opts.owned ?? [], opts.money ?? 0));
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [host, guest] = [await contexts[0]!.newPage(), await contexts[1]!.newPage()];
  const problems: string[] = [];
  watch(host, "host", problems);
  watch(guest, "guest", problems);
  try {
    for (const page of [host, guest]) await addProbe(page);
    await enter(host, () => joinAsHost(host, names.host));
    const room = await host.evaluate(() => (window as unknown as Win).__GAME__.room.roomId);
    await enter(guest, () => joinAsGuest(guest, room, names.guest));
    const ids = { host: await idOf(host), guest: await idOf(guest) };
    for (const page of [host, guest]) {
      await page.addStyleTag({ content: "#shift-overlay, #fishing-summary { display: none !important; }" });
      for (const id of Object.values(ids)) await expect.poll(async () => (await render(page, id))?.ready, { timeout: 30_000 }).toBe(true);
    }
    await stayDay(host);
    await run({ host, guest, ids, names, problems });
    expect(problems).toEqual([]);
  } catch (e) {
    if (problems.length) console.log(`problems on the pages:\n${problems.join("\n")}`);
    throw e;
  } finally {
    for (const c of contexts) await c.close();
    for (const n of Object.values(names)) for (const f of [shopFile(n), userFile(n)]) await rm(f, { force: true });
  }
}

const FLOOR = { x: 400, y: 430 };
async function warpBoth({ host, guest, ids }: Pair, at = FLOOR, gap = 120) {
  await send(host, "debug_warp", at);
  await send(guest, "debug_warp", { x: at.x + gap, y: at.y });
  for (const page of [host, guest]) {
    await expect.poll(async () => Math.round((await render(page, ids.host))!.x)).toBe(at.x);
    await expect.poll(async () => Math.round((await render(page, ids.guest))!.x)).toBe(at.x + gap);
  }
}
const KEY = { up: "w", down: "s", left: "a", right: "d" } as const;
type Dir = keyof typeof KEY;
/** Turn with the keyboard and wait until everybody sees them standing that way. */
async function face({ host, guest }: Pair, page: Page, id: string, dir: Dir) {
  await expect(async () => {
    await page.keyboard.press(KEY[dir], { delay: 60 });
    for (const p of [host, guest]) await expect.poll(() => poseOf(p, id), { timeout: 3000 }).toMatch(new RegExp(`^(walk|hold)_${dir}_1$`));
  }).toPass({ timeout: 20_000 });
}

/** The weather changes at every full ten minutes: turn it back at once, wherever a test is by then. */
const stayDay = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as Win).__GAME__;
    setInterval(() => g.state.weatherSlot !== 0 && g.send("debug_weather", { slot: 0 }), 300);
  });

/** Daylight, and the overlay it puts over the picture (indoors and outdoors differ) once it has blended in. */
async function daylight(p: Pair, indoors: boolean): Promise<Veil> {
  await send(p.host, "debug_weather", { slot: 0 });
  const veil = veilOf(0, indoors);
  for (const page of [p.host, p.guest])
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__GAME__.weatherRender()?.tintAlpha), { timeout: 15_000 }).toBeCloseTo(veil.alpha, 5);
  return veil;
}

/** What `watcher` sees of one player is exactly `look`: all 12 walking frames of the texture on screen. */
async function seesLook(watcher: Page, id: string, look: Look) {
  const want = Object.fromEntries(WALKS.map((w) => [w, hashOf(paintLook(look, w))]));
  await expect
    .poll(
      async () => {
        const r = await render(watcher, id);
        const got = r && (await sheetOf(watcher, r.textureKey, WALKS));
        return got ? WALKS.filter((w) => got[w] !== want[w]).join(" ") : "no picture";
      },
      { timeout: 10_000, intervals: [50, 100, 200], message: "frames that differ from the art" },
    )
    .toBe("");
}
/** ... and the canvas shows it. */
async function screenShows(watcher: Page, id: string, veil: Veil) {
  let wrong: string[] = ["not looked at"];
  await expect(async () => {
    const [shot] = await shots(watcher, [id]);
    const m = compare(shot!, paintLook(shot!.look, shot!.pose), veil);
    wrong = wrongItems(m);
    expect(wrong, `on the screen in ${shot!.pose}`).toEqual([]);
  }).toPass({ timeout: 15_000, intervals: [50, 100, 200] });
}

async function closeUp(page: Page, id: string, name: string) {
  await mkdir(SHOTS, { recursive: true });
  const p = (await page.evaluate((sid) => (window as unknown as Win).__GAME__.playerScreenPoint(sid), id))!;
  const size = page.viewportSize()!;
  const clip = { width: 320, height: 240, x: 0, y: 0 };
  clip.x = Math.max(0, Math.min(size.width - clip.width, p.x - 160));
  clip.y = Math.max(0, Math.min(size.height - clip.height, p.y - 140));
  await page.screenshot({ path: `${SHOTS}/fashion-tung-mon-${name}.png`, clip });
}

// ---------------------------------------------------------------- Sheets

const lookOf = (base: BaseId, ...ids: string[]): Look => ids.reduce((look, id) => {
  const item = FASHION_ITEMS[id]!;
  // Staff clothes can't be put on by a player: the staff's looks hold them directly.
  return item.npcOnly ? { ...look, items: { ...look.items, [item.slot]: id } } : equip(look, id);
}, defaultLook(base));
const BUILDS: readonly BaseId[] = [HOST_BASE, GUEST_BASE];

/** Compose `jobs` in the game's page and compare every frame with the painted one. `label` names the item of a job. */
async function checkSheets(page: Page, jobs: (Job & { label: string })[], wanted?: string[]) {
  const wrong: string[] = [];
  let frames = 0;
  for (let at = 0; at < jobs.length; at += 40) {
    const some = jobs.slice(at, at + 40);
    const got = await compose(page, some.map(({ label: _, ...job }) => ({ ...job, wanted })));
    got.forEach((sheet, i) => {
      const job = some[i]!;
      const bad = Object.entries(sheet.frames).filter(([name, hash]) => {
        frames++;
        return hash !== hashOf("kind" in job ? paintPair(job.kind, job.a, job.b, Number(name.split("_")[1])) : paintLook(job.look, name));
      });
      if (sheet.missing.length) wrong.push(`${job.label}: not loaded: ${sheet.missing.join()}`);
      if (bad.length || !Object.keys(sheet.frames).length) wrong.push(`${job.label}: ${bad.map(([n]) => n).join(" ") || "no frames"}`);
    });
  }
  return { wrong, frames };
}
const lobby = async (page: Page, problems: string[]) => {
  watch(page, "page", problems);
  await addProbe(page);
  await enter(page, async () => {
    await page.goto("/?test=1");
    await expect(page.locator("#name-form button[type=submit]")).toBeEnabled({ timeout: 40_000 });
  });
};

test("sheets: every item, on both builds, in every pose and as either person of every pair", async ({ page }) => {
  test.setTimeout(900_000);
  const problems: string[] = [];
  await lobby(page, problems);
  const partner = lookOf("khoa", "hoodie_xanh", "jean");
  const jobs = BUILDS.flatMap((base) =>
    ITEMS.flatMap(({ id }) => {
      const look = lookOf(base, id);
      expect(layersOf(look), id).toContain(id);
      return [
        { label: `${id} (${base})`, look },
        ...(["carry", "cradle", "hug", "kiss"] as const).flatMap((kind) => [
          { label: `${id} (${base}) ${kind} a`, kind, a: look, b: partner },
          { label: `${id} (${base}) ${kind} b`, kind, a: partner, b: look },
        ]),
      ];
    }),
  );
  const { wrong, frames } = await checkSheets(page, jobs);
  console.log(`sheets: ${ITEMS.length} items, ${jobs.length} sheets, ${frames} frames, ${wrong.length} wrong`);
  expect(wrong).toEqual([]);
  // Every colour on every hairstyle, and every eye colour.
  const colours = BUILDS.flatMap((base) => [
    ...HAIR_COLORS.flatMap((c) =>
      ITEMS.filter((i) => i.slot === "toc").map((i) => ({ label: `${i.id} ${c.id} (${base})`, look: { ...lookOf(base, i.id), hairColor: c.id } })),
    ),
    ...EYE_COLORS.map((c) => ({ label: `eyes ${c.id} (${base})`, look: { ...lookOf(base), eyeColor: c.id } })),
  ]);
  const coloured = await checkSheets(page, colours, WALKS);
  console.log(`colours: ${colours.length} sheets, ${coloured.wrong.length} wrong`);
  expect(coloured.wrong).toEqual([]);
  expect(problems).toEqual([]);
});

test("sheets, crosswise: hats x hair, clothes x backs, tops x bottoms, and what an outfit replaces", async ({ page }) => {
  test.setTimeout(900_000);
  const problems: string[] = [];
  await lobby(page, problems);
  const of = (...slots: Slot[]) => WEARABLE.filter((i) => slots.includes(i.slot));
  const cross = (a: FashionItem[], b: FashionItem[]) =>
    a.flatMap((x) => b.map((y, i) => ({ label: `${x.id} + ${y.id}`, look: lookOf(BUILDS[i % 2]!, x.id, y.id) })));
  // An outfit takes the top and the bottom off, and either of those takes the outfit off again.
  for (const whole of of("bo")) {
    for (const part of of("ao", "quan")) {
      const over = lookOf(HOST_BASE, part.id, whole.id);
      expect([over.items.ao, over.items.quan, over.items.bo], `${part.id} then ${whole.id}`).toEqual([undefined, undefined, whole.id]);
      expect(layersOf(over).filter((id) => ["ao", "quan"].includes(FASHION_ITEMS[id]!.slot)), whole.id).toEqual([]);
      const back = lookOf(HOST_BASE, whole.id, part.id);
      expect([back.items.bo, back.items[part.slot]], `${whole.id} then ${part.id}`).toEqual([undefined, part.id]);
      expect(layersOf(back).filter((id) => ["ao", "quan"].includes(FASHION_ITEMS[id]!.slot)).length, part.id).toBe(2);
    }
  }
  for (const [name, jobs, wanted] of [
    ["hats x hair", cross(of("mu"), of("toc")), [...WALKS, "sleep_0", "cry_0", "sit_down", "dance_5"]],
    ["tops x bottoms", cross(of("ao"), of("quan")), ["walk_down_1", "walk_left_0", "walk_up_1", "sit_down", "sit_left", "dance_2"]],
    ["clothes x backs", cross(of("bo", "ao", "quan"), of("lung", "duoi")), ["walk_down_1", "walk_right_1", "walk_up_1", "sit_down", "sit_left"]],
  ] as const) {
    const { wrong } = await checkSheets(page, jobs, [...wanted]);
    console.log(`${name}: ${jobs.length} sheets, ${wrong.length} wrong`);
    expect(wrong, name).toEqual([]);
  }
  // Wings and cloaks of either person, over every hairstyle and every outfit.
  const others = of("bo", "toc");
  const pairs = of("lung", "duoi").flatMap((back) =>
    others.flatMap((other, i) => {
      const [a, b] = [lookOf(HOST_BASE, back.id, other.id), lookOf(GUEST_BASE, others[(i + 9) % others.length]!.id, back.id)];
      return (["carry", "cradle"] as const).map((kind) => ({ label: `${kind} ${back.id} + ${other.id}`, kind, a, b }));
    }),
  );
  const { wrong } = await checkSheets(page, pairs);
  console.log(`backs x pairs: ${pairs.length} sheets, ${wrong.length} wrong`);
  expect(wrong).toEqual([]);
  expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- Buying

type Thing = { kind: "item"; tab: string; id: string; name: string; price: number; free: boolean; wear: (look: Look) => Look; item?: FashionItem }
  | { kind: "hairColor" | "eyeColor"; tab: string; id: string; name: string; price: number; free: boolean; wear: (look: Look) => Look; item?: undefined };
const THINGS: Thing[] = [
  ...WEARABLE.map((item): Thing => ({ kind: "item", tab: item.slot, id: item.id, name: item.name, price: item.price, free: !!item.free, wear: (l) => equip(l, item.id), item })),
  ...HAIR_COLORS.map((c): Thing => ({ kind: "hairColor", tab: "mau_toc", ...c, free: false, wear: (l) => ({ ...l, hairColor: c.id }) })),
  ...EYE_COLORS.map((c): Thing => ({ kind: "eyeColor", tab: "mau_mat", ...c, free: false, wear: (l) => ({ ...l, eyeColor: c.id }) })),
];
const thingsOf = (...tabs: string[]) => tabs.flatMap((t) => THINGS.filter((x) => x.tab === t));
const card = (page: Page, name: string) => page.locator(".fw-grid .fw-item").filter({ has: page.locator(".fw-name").getByText(name, { exact: true }) });
const openWardrobe = async (page: Page) => {
  await page.locator("#fashion-btn").click();
  await expect(page.locator(".fw-wardrobe")).toBeVisible();
};

/** One thing through the wardrobe of the host, from its card to the default clothes again. */
async function buyWearTakeOff(p: Pair, thing: Thing, veil: Veil) {
  const { host, guest, ids } = p;
  const plain = defaultLook(HOST_BASE);
  const look = thing.wear(plain);
  const own = thing.free || (thing.kind !== "item" && plain[thing.kind] === thing.id);
  const worn = card(host, thing.name);
  const action = host.locator(".fw-bar .fw-btn");
  await worn.scrollIntoViewIfNeeded();
  if (thing.kind === "item") {
    // Its picture on the card.
    await expect.poll(() => worn.locator("canvas").evaluate((c: HTMLCanvasElement) => {
      if (c.classList.contains("broken")) return -1;
      return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v > 0).length;
    }), { message: "picture on the card" }).toBeGreaterThan(20);
  }
  const before = (await player(host, ids.host)).money;
  const isPlain = JSON.stringify(layersOf(look)) === JSON.stringify(layersOf(plain)) && look.hairColor === plain.hairColor && look.eyeColor === plain.eyeColor;
  await worn.click();
  await expect(worn).toHaveAttribute("aria-pressed", "true");
  let paid = 0;
  if (!own) {
    paid = scaled(thing.price);
    expect(paid, "price").toBeGreaterThan(0);
    await expect(action).toHaveText(`Mua ${formatPrice(paid)}`);
    await action.dblclick(); // an impatient player pays once
  } else if (!isPlain) await action.click();
  await expect(worn.locator(".fw-price")).toHaveText("Đang mặc");
  await expect.poll(async () => (await player(host, ids.host)).money, { message: "money after buying" }).toBe(before - paid);
  // Asking for it again, past the wardrobe: refused and free of charge.
  const again = await ask(host, { action: "buy", kind: thing.kind, id: thing.id });
  expect([again.ok, again.error], "bought twice").toEqual([false, "owned"]);
  expect((await player(guest, ids.host)).money, "money after asking twice").toBe(before - paid);
  // Worn: the same for both players, from all 4 sides; and the item can be seen at all.
  for (const page of [host, guest]) await seesLook(page, ids.host, look);
  for (const page of [host, guest]) await screenShows(page, ids.host, veil);
  if (thing.item)
    for (const dir of ["down", "left", "right", "up"]) {
      const pose = `walk_${dir}_1`;
      const seen = visible(paintLook(look, pose)).get(thing.id) ?? 0;
      if (!hiddenIn(thing.item, pose)) expect(seen, `pixels seen in ${pose}`).toBeGreaterThan(2);
    }
  // Off again.
  if (isPlain) return;
  if (thing.kind !== "item" || thing.tab === "toc") {
    await expect(action).toHaveCount(0); // hair and colours are only swapped
    const usual = thing.kind === "item" ? FASHION_ITEMS[plain.items.toc!]!.name : (thing.kind === "hairColor" ? HAIR_COLORS : EYE_COLORS).find((c) => c.id === plain[thing.kind])!.name;
    await card(host, usual).click();
    await action.click();
  } else await action.filter({ hasText: "Tháo" }).click();
  await expect(worn.locator(".fw-price")).toHaveText("Đã có");
  for (const page of [host, guest]) await seesLook(page, ids.host, plain);
  expect((await player(host, ids.host)).money, "money after taking it off").toBe(before - paid);
}

for (const [group, tabs, facing] of [
  ["hair and colours", ["toc", "mau_toc", "mau_mat"], "down"],
  ["tops and bottoms", ["ao", "quan"], "left"],
  ["whole outfits", ["bo"], "right"],
  ["shoes and accessories", ["giay", "mu", "kinh", "co"], "down"],
  ["backs and tails", ["lung", "duoi"], "up"],
] as const) {
  test(`buy, ${group}: paid once, worn, seen by both, taken off, still there after a reload`, async ({ browser }) => {
    test.setTimeout(900_000);
    const things = thingsOf(...tabs);
    const sold = things.filter((t) => !t.item?.event);
    const START = 1_000_000;
    await withPair(browser, { money: START }, async (p) => {
      const { host, guest, ids, names } = p;
      await warpBoth(p);
      const veil = await daylight(p, true);
      await face(p, host, ids.host, facing);
      await openWardrobe(host);
      const wrong: string[] = [];
      let tab = "";
      for (const thing of sold) {
        if (tab !== thing.tab) await host.locator(`.fw-tab[data-tab="${(tab = thing.tab)}"]`).click();
        await buyWearTakeOff(p, thing, veil).catch(async (e) => {
          wrong.push(`${thing.id} (${thing.name}): ${short(e)}`);
          await ask(host, { action: "wear", look: defaultLook(HOST_BASE) });
          await host.locator(`.fw-tab[data-tab="${thing.tab}"]`).click();
        });
      }
      console.log(`buy ${group}: ${sold.length - wrong.length}/${sold.length}`);
      expect(wrong).toEqual([]);

      // The event things of these tabs: neither shown nor sold while the event is off.
      const { money } = await player(host, ids.host);
      for (const { id, name } of things.filter((t) => t.item?.event)) {
        await expect(card(host, name), id).toHaveCount(0);
        const r = await ask(host, { action: "buy", kind: "item", id });
        expect([id, r.ok, r.error]).toEqual([id, false, "not_for_sale"]);
      }
      const paid = sold.filter((t) => !t.free && !(t.kind !== "item" && defaultLook(HOST_BASE)[t.kind] === t.id)).reduce((n, t) => n + scaled(t.price), 0);
      expect(money).toBe(START - paid);

      // Dressed in the last thing of every tab and kept as an outfit: all of it is there after a reload.
      const last = tabs.reduce((look, t) => thingsOf(t).filter((x) => sold.includes(x)).at(-1)!.wear(look), defaultLook(HOST_BASE));
      expect((await ask(host, { action: "wear", look: last })).ok).toBe(true);
      const { wardrobe } = await ask(host, { action: "save_outfit", index: 1 });
      const bought = sold.filter((t) => t.kind === "item" && !t.free).map((t) => t.id);
      expect([...wardrobe.owned].sort()).toEqual([...bought].sort());
      await expect.poll(async () => JSON.parse(await readFile(shopFile(names.host), "utf8")).wardrobe, { timeout: 20_000 }).toEqual(wardrobe);
      await expect(async () => {
        await host.reload();
        await host.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__, null, { timeout: 30_000 });
      }).toPass({ timeout: 150_000 });
      const id = await idOf(host);
      await expect.poll(async () => (await render(host, id))?.ready, { timeout: 30_000 }).toBe(true);
      for (const page of [host, guest]) await seesLook(page, id, last);
      await host.addStyleTag({ content: "#shift-overlay { display: none !important; }" });
      await openWardrobe(host);
      const kept: string[] = [];
      for (const t of tabs) {
        await host.locator(`.fw-tab[data-tab="${t}"]`).click();
        const state = await host.locator(".fw-grid .fw-item").evaluateAll((cards) => cards.map((c) => [c.querySelector(".fw-name")!.textContent, c.querySelector(".fw-price")!.textContent]));
        for (const [name, price] of state) if (price !== "Đã có" && price !== "Đang mặc") kept.push(`${name}: ${price}`);
        expect(state.length, t).toBe(sold.filter((x) => x.tab === t).length);
      }
      expect(kept, "cards that forgot they were bought").toEqual([]);
      expect((await player(host, id)).money).toBe(money);
      expect((await ask(host, { action: "get" })).wardrobe).toEqual(wardrobe);
    });
  });
}

test("staff clothes can be neither bought nor worn, and nobody wears what they do not own", async ({ browser }) => {
  await withPair(browser, { money: 1_000_000 }, async ({ host, ids }) => {
    const wrong: string[] = [];
    for (const { id, npcOnly, free, slot } of ITEMS) {
      if (free) continue;
      const plain = defaultLook(HOST_BASE);
      if ((await ask(host, { action: "wear", look: { ...plain, items: { ...plain.items, [slot]: id } } })).ok) wrong.push(`${id} worn`);
      if (npcOnly && (await ask(host, { action: "buy", kind: "item", id })).ok) wrong.push(`${id} bought`);
    }
    expect(wrong).toEqual([]);
    expect((await player(host, ids.host)).money).toBe(1_000_000);
  });
});

// ---------------------------------------------------------------- Actions

const EVERYTHING = WEARABLE.filter((i) => !i.free).map((i) => i.id);
/** What one player's body shows, painted; undefined = in the partner's picture. `x` = where from their own feet. */
type Paint = (shot: Shot, look: Look, other: Look) => { want: Painted; x?: number } | undefined;

/**
 * Both players change through looks that together hold every item, while they keep doing the same thing. On both
 * screens the pixels must be those of the painted picture. Things over the body (the 💤, a rod) may cover up to
 * 1 - `share` of an item; `behind` = where a cup hides the clothes.
 */
async function everyItemWhile(
  p: Pair,
  what: string,
  veil: Veil,
  paint: Record<"host" | "guest", Paint>,
  opts: { share?: number; reachY?: number; behind?: { left: number; right: number; top: number; bottom: number }; /** The thing used (a blanket, a cup) may hide an item altogether. */ covers?: boolean; /** Take up the action (again) until everybody's pose is `only`. */ keep?: { only: RegExp; up: () => Promise<void> } } = {},
): Promise<string[]> {
  const { host, guest, ids } = p;
  const wrong: string[] = [];
  /** Seen on both screens, per player. */
  const seen = { host: new Set<string>(), guest: new Set<string>() };
  const poses = new Set<string>();
  const wear = async (looks: { host: Look; guest: Look }) => {
    // Everything is wrong: say so now instead of waiting for each of the other rounds.
    if (wrong.length > 60) throw new Error(`${what}: ${wrong.join("\n")}`);
    await opts.keep?.up();
    for (const [page, look] of [[host, looks.host], [guest, looks.guest]] as const) {
      const r = await ask(page, { action: "wear", look });
      if (!r.ok) wrong.push(`${what}: could not wear ${Object.values(look.items).join()}`);
    }
    for (const [page, where] of [[host, "host"], [guest, "guest"]] as const) {
      const open = new Map<string, string>([["-", "nothing drawn"]]);
      const good = new Set<string>();
      const until = Date.now() + (opts.keep ? 45_000 : 15_000); // longer than the weather takes to blend back (stayDay)
      while (open.size && Date.now() < until) {
        const both = await shots(page, [ids.host, ids.guest]);
        if (opts.keep && both.some((s) => !opts.keep!.only.test(s?.pose ?? ""))) {
          await opts.keep.up();
          continue;
        }
        open.clear();
        (["host", "guest"] as const).forEach((who, i) => {
          const shot = both[i];
          const other = who === "host" ? "guest" : "host";
          const drawn = shot && paint[who](shot, looks[who], looks[other]);
          if (!shot || !drawn) return;
          poses.add(shot.pose);
          const m = compare(shot, drawn.want, veil, { x: drawn.x, reachY: opts.reachY, behind: opts.behind });
          const bad = wrongItems(m, opts.share);
          const pair = drawn.want.names.some((n) => n.startsWith("a:"));
          for (const [name, e] of m.items) {
            const key = pair ? name : `${who}:${name}`;
            const fault = bad.find((b) => b.startsWith(`${name} `));
            if (!fault && e.painted >= 4) good.add(key);
            else if (fault && !good.has(key)) open.set(key, `${fault} in ${shot.pose}`);
          }
        });
        if (open.size) await page.waitForTimeout(60);
      }
      for (const [key, why] of open) wrong.push(`${what}, ${where}'s screen, ${key}: ${why}`);
      if (page === host) (["host", "guest"] as const).forEach((who) => { lastGood[who] = new Set([...good]); });
      else
        for (const key of good) {
          if (!lastGood.host.has(key)) continue;
          const [who, id] = key.split(":") as [string, string];
          // In a pair, "a" and "b" are the roles.
          (who === "host" || who === "a" ? seen.host : seen.guest).add(id);
        }
    }
  };
  const lastGood = { host: new Set<string>(), guest: new Set<string>() };
  const [forHost, forGuest] = [looksWithEveryItem(defaultLook(HOST_BASE)), looksWithEveryItem(defaultLook(GUEST_BASE))];
  for (const [i, look] of forHost.entries()) await wear({ host: look, guest: forGuest[(i + 11) % forGuest.length]! });
  // An item under another one in every look (hair in a hood...) gets a round of its own.
  const pose = [...poses][0] ?? "";
  const missed = WEARABLE.filter((i) => !seen.host.has(i.id) || !seen.guest.has(i.id));
  for (const i of missed) await wear({ host: lookOf(HOST_BASE, i.id), guest: lookOf(GUEST_BASE, i.id) });
  const parts = { carry: ["carry_top", "carry_back"], cradle: ["cradle_top", "cradle_held"] }[pose.split("_")[0]!] ?? [pose, pose];
  // What the painted picture shows of them was compared in that round. In a pair the partner may stand right in front
  // (the glasses of a hug, a necklace behind the carrier's head); on somebody alone everything has to be seen.
  const covered: string[] = [];
  (["host", "guest"] as const).forEach((who, n) => {
    for (const i of missed)
      if (!seen[who].has(i.id) && !hiddenIn(i, parts[n]!)) (opts.covers || /^(carry|cradle|hug|kiss)/.test(pose) ? covered : wrong).push(`${what}: ${i.id} was never seen on ${who} (${pose})`);
  });
  if (covered.length) console.log(`${covered.length} covered by the partner, the cup or the blanket: ${covered.map((c) => c.replace(" was never seen", "")).join("; ")}`);
  console.log(`${what}: ${WEARABLE.length} items, ${forHost.length + missed.length} rounds, poses ${[...poses].sort().join(" ")}; ${wrong.length} wrong${wrong.map((w) => `\n  ${w}`).join("")}`);
  return wrong;
}

const alone: Paint = (shot, look) => ({ want: paintLook(look, shot.pose) });
const ALONE = { host: alone, guest: alone };
/** The pair as drawn by the one who carries. */
const carried = (kind: PairKind, who: "host" | "guest"): Record<"host" | "guest", Paint> => {
  const paint: Paint = (shot, look, other) => {
    const [name, frame] = shot.pose.split("_");
    return { want: name === kind ? paintPair(kind, look, other, Number(frame)) : paintLook(look, shot.pose) };
  };
  return { host: who === "host" ? paint : () => undefined, guest: who === "guest" ? paint : () => undefined };
};
const bothSee = async (p: Pair, id: string, wanted: RegExp) => {
  for (const page of [p.host, p.guest]) await expect.poll(() => poseOf(page, id), { timeout: 15_000 }).toMatch(wanted);
};

test("actions: every item on somebody standing, from all 4 sides, on both screens", async ({ browser }) => {
  test.setTimeout(900_000);
  await withPair(browser, { owned: EVERYTHING }, async (p) => {
    const { host, guest, ids } = p;
    const wrong: string[] = [];
    for (const dir of ["down", "left", "right", "up"] as const) {
      await warpBoth(p);
      const veil = await daylight(p, true);
      for (const [page, id] of [[host, ids.host], [guest, ids.guest]] as const) await face(p, page, id, dir);
      wrong.push(...(await everyItemWhile(p, `standing ${dir}`, veil, ALONE)));
      await closeUp(guest, ids.host, `dung-${dir}`);
    }
    expect(wrong).toEqual([]);
  });
});

for (const [action, pose] of [["dance", /^dance_/], ["tantrum", /^cry_/], ["sleep", /^sleep_0$/]] as const)
  test(`actions: every item during a ${action}, on both screens`, async ({ browser }) => {
    test.setTimeout(600_000);
    await withPair(browser, { owned: EVERYTHING }, async (p) => {
      const { host, guest, ids } = p;
      await warpBoth(p);
      const veil = await daylight(p, true);
      for (const page of [host, guest]) await page.locator(`#${action}-btn`).click();
      for (const id of Object.values(ids)) await bothSee(p, id, pose);
      const wrong = await everyItemWhile(p, action, veil, ALONE);
      await closeUp(guest, ids.host, action);
      for (const page of [host, guest]) await page.locator(`#${action}-btn`).click();
      for (const id of Object.values(ids)) await bothSee(p, id, /^walk_/);
      expect(wrong).toEqual([]);
    });
  });

for (const kind of ["carry", "cradle"] as const)
  test(`actions: every item on both people of a ${kind}, whoever carries, on both screens`, async ({ browser }) => {
    test.setTimeout(900_000);
    await withPair(browser, { owned: EVERYTHING }, async (p) => {
      const { host, guest, ids } = p;
      const wrong: string[] = [];
      for (const [who, page, id] of [["host", host, ids.host], ["guest", guest, ids.guest]] as const) {
        await warpBoth(p, FLOOR, 60);
        const veil = await daylight(p, true);
        await page.locator(`#${kind}-btn`).click();
        await bothSee(p, id, new RegExp(`^${kind}_`));
        wrong.push(...(await everyItemWhile(p, `${kind} by ${who}`, veil, carried(kind, who))));
        await closeUp(host, id, `${kind}-${who}`);
        await page.locator(`#${kind}-btn`).click();
        for (const i of Object.values(ids)) await bothSee(p, i, /^walk_/);
      }
      expect(wrong).toEqual([]);
    });
  });

for (const kind of ["hug", "kiss"] as const)
  test(`actions: every item on both people of a ${kind}, on both screens`, async ({ browser }) => {
    test.setTimeout(600_000);
    await withPair(browser, { owned: EVERYTHING }, async (p) => {
      const { host, guest, ids } = p;
      const anchor = ids.host < ids.guest ? "host" : "guest";
      await warpBoth(p, FLOOR, 60);
      const veil = await daylight(p, true);
      await guest.locator(`#${kind}-btn`).click();
      await bothSee(p, ids[anchor], new RegExp(`^${kind}_0$`));
      const at = { host: (await render(host, ids.host))!.x, guest: (await render(host, ids.guest))!.x };
      const mine = at[anchor];
      const theirs = anchor === "host" ? at.guest : at.host;
      // `a` stands on the right.
      const paint: Paint = (_, look, other) => ({ want: theirs > mine ? paintPair(kind, other, look, 0) : paintPair(kind, look, other, 0), x: (theirs - mine) / 2 });
      const wrong = await everyItemWhile(p, kind, veil, { host: anchor === "host" ? paint : () => undefined, guest: anchor === "guest" ? paint : () => undefined });
      await closeUp(host, ids[anchor], kind);
      await guest.locator(`#${kind}-btn`).click();
      for (const i of Object.values(ids)) await bothSee(p, i, /^walk_/);
      expect(wrong).toEqual([]);
    });
  });

/** Look up at the furniture; the client's own position message after a warp still says "down", so ask until it sticks. */
async function faceUp(page: Page, id: string) {
  await expect(async () => {
    await page.evaluate((sid) => {
      const g = (window as unknown as Win).__GAME__;
      const p = g.state.players.get(sid)!;
      g.send("position", { x: p.x, y: p.y, direction: "up", teleportSeq: p.teleportSeq });
    }, id);
    await page.waitForTimeout(300);
    expect((await player(page, id)).direction).toBe("up");
  }).toPass({ timeout: 10_000 });
}

test("actions: every item sitting and in bed, on both screens", async ({ browser }) => {
  test.setTimeout(900_000);
  const decorations = [
    { id: "d1", kind: "chair", x: 330, y: 470, rotation: 0 },
    { id: "d2", kind: "chair_pink", x: 480, y: 470, rotation: 0 },
    { id: "d3", kind: "bed_red_2", x: 200, y: 470, rotation: 0 },
    { id: "d4", kind: "bed_plaid", x: 620, y: 470, rotation: 0 },
  ];
  await withPair(browser, { owned: EVERYTHING, decorations }, async (p) => {
    const { host, guest, ids } = p;
    const wrong: string[] = [];
    for (const [what, places, leave] of [["sitting", ["d1", "d2"], "leave_seat"], ["in bed", ["d3", "d4"], "leave_bed"]] as const) {
      const bed = what === "in bed";
      await warpBoth(p);
      const veil = await daylight(p, true);
      for (const [i, page, id] of [[0, host, ids.host], [1, guest, ids.guest]] as const) {
        const d = decorations.find((x) => x.id === places[i])!;
        await send(page, "debug_warp", { x: d.x, y: d.y + (bed ? 40 : 24) });
        await expect.poll(async () => Math.round((await render(page, id))!.x)).toBe(d.x);
        await faceUp(page, id);
        await send(page, "interact");
        await expect.poll(async () => (await player(page, id))[bed ? "bedId" : "seatId"], { message: d.kind }).not.toBe("");
        await bothSee(p, id, bed ? /^sleep_0$/ : /^sit_/);
      }
      const paint: Paint = bed ? (_, look) => ({ want: paintInBed(look) }) : alone;
      wrong.push(...(await everyItemWhile(p, what, veil, { host: paint, guest: paint }, { reachY: bed ? 2 : 20, covers: bed })));
      await closeUp(guest, ids.host, bed ? "giuong" : "ngoi");
      for (const page of [host, guest]) await send(page, leave);
      for (const id of Object.values(ids)) await bothSee(p, id, /^walk_/);
    }
    expect(wrong).toEqual([]);
  });
});

test("actions: every item while fishing and holding a cup, on both screens", async ({ browser }) => {
  test.setTimeout(1_100_000);
  await withPair(browser, { owned: EVERYTHING }, async (p) => {
    const { host, guest, ids } = p;
    const wrong: string[] = [];
    // Outdoors: a rod. A test session lasts 20 s, so it is started and cast again whenever it is over.
    await warpBoth(p, POND_ENTRY_SPAWN, 0);
    const fishPhase = () => host.evaluate(() => (window as unknown as Win).__GAME__.state.fishPhase);
    const veil = await daylight(p, false);
    const keepFishing = async () => {
      await expect(async () => {
        if ((await fishPhase()) !== "fishing") {
          await send(host, "start_fishing");
          await expect.poll(fishPhase).toBe("fishing");
          await send(guest, "debug_warp", { x: POND_ENTRY_SPAWN.x + 110, y: POND_ENTRY_SPAWN.y });
          await send(host, "debug_warp", POND_ENTRY_SPAWN);
        }
        for (const [page, id] of [[host, ids.host], [guest, ids.guest]] as const) if (!(await player(page, id)).hookState) await send(page, "cast");
        for (const page of [host, guest]) for (const id of Object.values(ids)) expect(await poseOf(page, id)).toMatch(/^fish_/);
      }).toPass({ timeout: 40_000, intervals: [100, 200, 400] });
    };
    await keepFishing();
    await send(host, "debug_weather", { slot: 0 });
    wrong.push(...(await everyItemWhile(p, "fishing", veil, ALONE, { share: 0.6, keep: { only: /^fish_/, up: keepFishing } })));
    await closeUp(guest, ids.host, "cau-ca");
    await expect.poll(fishPhase, { timeout: 60_000 }).toBe("ended");

    // The tea shop: a cup. A shift lasts 4 minutes: a busy machine may need another one.
    const takeCups = async () => {
      const phase = () => host.evaluate(() => (window as unknown as Win).__GAME__.state.phase);
      if ((await phase()) !== "playing") {
        await send(host, "start_shift", { venue: "shop" });
        await expect.poll(phase).toBe("playing");
      }
      for (const [page, id, shelfId] of [[host, ids.host, "cup_shelf"], [guest, ids.guest, "cup_shelf_2"]] as const) {
        if ((await player(page, id)).heldItem) continue;
        const shelf = ALL_STATIONS.find((s) => s.id === shelfId)!;
        await send(page, "debug_warp", { x: shelf.x + (shelf.x < 480 ? 20 : -20), y: shelf.y + shelf.height / 2 + 24 });
        await page.waitForTimeout(300);
        await faceUp(page, id);
        await send(page, "interact");
        await expect.poll(async () => (await player(page, id)).heldItem).not.toBe("");
        await face(p, page, id, "down");
      }
    };
    await takeCups();
    const inside = await daylight(p, true);
    const [, handY] = manifest.poses.hold_down_1!.hand!;
    const cup = { left: -12, right: 12, top: handY - 14, bottom: handY + 14 };
    wrong.push(...(await everyItemWhile(p, "holding a cup", inside, ALONE, { behind: cup, covers: true, keep: { only: /^hold_down_1$/, up: takeCups } })));
    await closeUp(guest, ids.host, "cam-ly");
    expect(wrong).toEqual([]);
  });
});

test("slow downloads: changing clothes again while the last ones are still loading never stops the game", async ({ browser }) => {
  test.setTimeout(240_000);
  await withPair(browser, { owned: EVERYTHING }, async (p) => {
    const { host, guest, ids } = p;
    const slow = new Map<string, number>();
    for (const page of [host, guest])
      await page.route(/assets\/fashion\/items\//, async (route) => {
        const id = /items\/(\w+?)-[fm]/.exec(route.request().url())?.[1] ?? "";
        await new Promise((r) => setTimeout(r, slow.get(id) ?? 0));
        await route.continue().catch(() => undefined);
      });
    const alive = async () => {
      for (const page of [host, guest]) {
        const updates = () => page.evaluate(() => (window as unknown as { __GAME__: { frameStats(): { updates: number } } }).__GAME__.frameStats().updates);
        const before = await updates();
        await expect.poll(updates, { message: "the game still runs", timeout: 5000 }).toBeGreaterThan(before + 5);
      }
      expect(p.problems).toEqual([]);
    };
    /**
     * `first` is late: default clothes stand in for it. Before it arrives `second` (later still) is put on; then the
     * picture with the default clothes is replaced by the one with `first`, while the players still show it.
     */
    const twice = async (first: string, second: string, third: string) => {
      slow.set(first, 4000).set(second, 9000).set(third, 9000);
      const late = host.waitForResponse((r) => r.url().includes(`items/${first}-`));
      await ask(host, { action: "wear", look: lookOf(HOST_BASE, first) });
      await host.waitForTimeout(3700);
      await ask(host, { action: "wear", look: lookOf(HOST_BASE, second) });
      await late;
      await ask(host, { action: "wear", look: lookOf(HOST_BASE, third) });
      for (let i = 0; i < 6; i++) {
        await host.waitForTimeout(500);
        await alive();
      }
    };
    await warpBoth(p, FLOOR, 60);
    await twice("kimono", "gau", "vest");
    for (const page of [host, guest]) await seesLook(page, ids.host, lookOf(HOST_BASE, "vest"));
    for (const [kind, items] of [["carry", ["ba_ba", "ao_mua", "the_thao"]], ["cradle", ["phu_thuy", "barista", "dam_dau"]]] as const) {
      await warpBoth(p, FLOOR, 60);
      await guest.locator(`#${kind}-btn`).click();
      await bothSee(p, ids.guest, new RegExp(`^${kind}_`));
      await twice(items[0], items[1], items[2]);
      const veil = await daylight(p, true);
      for (const page of [host, guest])
        await expect(async () => {
          const [shot] = await shots(page, [ids.guest]);
          const want = paintPair(kind, defaultLook(GUEST_BASE), lookOf(HOST_BASE, items[2]), Number(shot!.pose.split("_")[1]));
          expect(wrongItems(compare(shot!, want, veil))).toEqual([]);
        }).toPass({ timeout: 20_000 });
      await guest.locator(`#${kind}-btn`).click();
      for (const id of Object.values(ids)) await bothSee(p, id, /^walk_/);
    }
    await alive();
  });
});

test("pictures: a sample of every kind in the game, for the owner", async ({ browser }) => {
  test.setTimeout(400_000);
  await withPair(browser, { owned: EVERYTHING }, async (p) => {
    const { host, guest, ids } = p;
    const looks: [string, string[]][] = [
      ["dam-canh", ["toc_xoan_dai", "dam_da_hoi", "cao_got", "vuong_mien", "chuoi_ngoc", "canh_thien"]],
      ["vay-rong", ["toc_hai_chum", "ao_co_lo", "tang", "tat_cao", "tai_meo", "canh_rong", "duoi_rong"]],
      ["ao-choang", ["toc_mullet", "so_mi_caro", "jean", "boot", "mu_phu_thuy", "ao_choang_do"]],
      ["non-la", ["toc_hime", "ao_dai_trang", "guoc_moc", "non_la"]],
      ["kimono", ["toc_bui_cao", "kimono", "guoc_moc", "hoa_toc", "duoi_cao"]],
      ["phi-hanh-gia", ["toc_nam_tron", "phi_hanh_gia", "kinh_sao", "dan_guitar"]],
      ["tho-hong", ["toc_tet_doi", "tho_hong", "dep_tho", "kinh_tim", "ba_lo_meo"]],
      ["noel", ["toc_xoan_ngan", "bo_ong_gia_noel", "bot_long", "non_noel", "khan_noel"]],
      ["tet", ["toc_bui_cao", "ao_dai_gam_vang", "hai_gam", "man_hoa_mai", "kieng_vang", "canh_hoa_dao"]],
    ];
    for (const [i, [name, items]] of looks.entries()) {
      const [mine, theirs] = [lookOf(HOST_BASE, ...items), lookOf(GUEST_BASE, ...looks[(i + 3) % looks.length]![1])];
      await warpBoth(p, FLOOR, 60);
      await ask(host, { action: "wear", look: mine });
      await ask(guest, { action: "wear", look: theirs });
      for (const page of [host, guest]) for (const [id, look] of [[ids.host, mine], [ids.guest, theirs]] as const) await seesLook(page, id, look);
      await closeUp(guest, ids.host, `mau-${name}-dung`);
      for (const [kind, page, id] of [["carry", host, ids.host], ["cradle", guest, ids.guest]] as const) {
        await page.locator(`#${kind}-btn`).click();
        await bothSee(p, id, new RegExp(`^${kind}_`));
        await closeUp(guest, id, `mau-${name}-${kind}`);
        await page.locator(`#${kind}-btn`).click();
        for (const x of Object.values(ids)) await bothSee(p, x, /^walk_/);
        await warpBoth(p, FLOOR, 60);
      }
    }
  });
});

// ---------------------------------------------------------------- Seasonal events

for (const [event, label] of [["noel", "Noel"], ["tet", "Tết"]] as const) {
  test(`${label}: every item of the event is sold while it is on; afterwards it is not, but who has it keeps wearing it`, async ({ browser, request }) => {
    test.setTimeout(600_000);
    const dataDir = await mkdtemp(path.join(tmpdir(), "boba-fashion-items-"));
    let server: Awaited<ReturnType<typeof startOwnServer>> | undefined;
    let client: OwnServer | undefined;
    const contexts: BrowserContext[] = [];
    const problems: string[] = [];
    try {
      server = await startOwnServer(dataDir);
      client = await startOwnClient(server.url);
      const { url } = client;
      const setEvent = async (enabled: boolean) => {
        const data = { enabled, startAt: null, endAt: null, giftBoxes: false, gift: { enabled: false } };
        const res = await request.put(`${server!.url}/admin/events/${event}`, { headers: { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` }, data });
        expect(res.status()).toBe(200);
      };
      await setEvent(true);
      const names = { host: uniqueUser("nh"), guest: uniqueUser("ng") };
      await registerCharacter(request, names.host, HOST_BASE, server.url);
      await registerCharacter(request, names.guest, GUEST_BASE, server.url);
      for (const name of Object.values(names)) {
        const res = await request.patch(`${server.url}/admin/users/${name}/money`, { headers: { Authorization: `Bearer ${OWN_ADMIN_TOKEN}` }, data: { set: 100_000 } });
        expect(res.status()).toBe(200);
      }
      const open = async (name: string, room = "") => {
        const page = await (contexts[contexts.push(await browser.newContext()) - 1]!).newPage();
        watch(page, name, problems);
        await addProbe(page);
        await enter(page, async () => {
          await page.goto(`${url}/?test=1${room && `&room=${room}`}`);
          await submitPlayerName(page, name);
          if (!room) await page.locator("#create-btn").click();
          await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
        });
        await page.addStyleTag({ content: "#shift-overlay, #event-gift { display: none !important; }" });
        return page;
      };
      const host = await open(names.host);
      const guest = await open(names.guest, await host.evaluate(() => (window as unknown as Win).__GAME__.room.roomId));
      const p: Pair = { host, guest, ids: { host: await idOf(host), guest: await idOf(guest) }, names, problems };
      for (const page of [host, guest]) for (const id of Object.values(p.ids)) await expect.poll(async () => (await render(page, id))?.ready, { timeout: 30_000 }).toBe(true);
      expect((await ask(host, { action: "wear", look: defaultLook(HOST_BASE) })).ok).toBe(true);
      await stayDay(host);
      await warpBoth(p);
      const veil = await daylight(p, true);

      const sold = THINGS.filter((t) => t.item?.event === event);
      expect(sold.length).toBeGreaterThan(5);
      await openWardrobe(host);
      const wrong: string[] = [];
      for (const thing of sold) {
        await host.locator(`.fw-tab[data-tab="${thing.tab}"]`).click();
        await expect(card(host, thing.name).locator(".fw-event")).toHaveText(label);
        await buyWearTakeOff(p, thing, veil).catch((e) => wrong.push(`${thing.id}: ${short(e)}`));
      }
      expect(wrong).toEqual([]);
      console.log(`${label}: ${sold.length}/${sold.length} bought while the event is on`);

      // The end of the event: the one who bought keeps all of it, the other one can't get any.
      await setEvent(false);
      await openWardrobe(guest);
      // An open wardrobe hears of it with the next answer of the server.
      await expect.poll(async () => (await guest.evaluate(() => (window as unknown as { __probe: { ask(a: unknown): Promise<{ activeEvents: string[] }> } }).__probe.ask({ action: "get" }))).activeEvents, { timeout: 15_000 }).toEqual([]);
      await ask(host, { action: "get" });
      const { money } = await player(guest, p.ids.guest);
      for (const thing of sold) {
        for (const page of [host, guest]) await page.locator(`.fw-tab[data-tab="${thing.tab}"]`).click();
        await expect(card(guest, thing.name), thing.id).toHaveCount(0);
        const r = await ask(guest, { action: "buy", kind: "item", id: thing.id });
        expect([thing.id, r.ok, r.error]).toEqual([thing.id, false, "not_for_sale"]);
        await card(host, thing.name).click();
        await host.locator(".fw-bar .fw-btn", { hasText: "Mặc" }).click();
        const look = thing.wear(defaultLook(HOST_BASE));
        for (const page of [host, guest]) await seesLook(page, p.ids.host, look);
        await screenShows(guest, p.ids.host, veil);
        await host.locator(".fw-bar .fw-btn", { hasText: "Tháo" }).click();
        await seesLook(guest, p.ids.host, defaultLook(HOST_BASE));
      }
      expect((await player(guest, p.ids.guest)).money).toBe(money);

      // Still there after a restart of the server with the event off.
      const dressed = sold.filter((t) => t.tab !== "ao").reduce((look, t) => t.wear(look), defaultLook(HOST_BASE));
      expect((await ask(host, { action: "wear", look: dressed })).ok).toBe(true);
      await seesLook(guest, p.ids.host, dressed);
      await guest.locator(".fw-close").click();
      await closeUp(guest, p.ids.host, `${event}-da-tat`);
      expect(problems).toEqual([]);
      for (const c of contexts.splice(0)) await c.close();
      await server.stop();
      server = await startOwnServer(dataDir, server.port);
      const back = await open(names.host);
      const id = await idOf(back);
      await expect.poll(async () => (await render(back, id))?.ready, { timeout: 30_000 }).toBe(true);
      await seesLook(back, id, dressed);
      const { wardrobe } = await ask(back, { action: "get" });
      expect(sold.filter((t) => !wardrobe.owned.includes(t.id))).toEqual([]);
      expect(problems).toEqual([]);
    } finally {
      for (const c of contexts) await c.close();
      await client?.stop();
      await server?.stop();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
}

// ---------------------------------------------------------------- Phones

/** Drag one finger, as the browser reports it (real scrolling, unlike `scrollIntoView`). */
async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8) {
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= steps; i++) {
    const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [at] });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120); // rest before letting go: no fling
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await touch.detach();
}

for (const [width, height] of [[640, 360], [360, 800]] as const) {
  test(`phone ${width}x${height}: every card is within reach; find, try on, turn, buy and run out of money by touch`, async ({ browser }) => {
    test.setTimeout(300_000);
    const name = uniqueUser("ip");
    const dress = FASHION_ITEMS.kimono!;
    const wings = FASHION_ITEMS.canh_rong!;
    const START = scaled(dress.price) + 100;
    await writeShopSave(name, saveOf(HOST_BASE, [], START));
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    const problems: string[] = [];
    watch(page, "phone", problems);
    try {
      await addProbe(page);
      await enter(page, async () => {
        await page.goto("/?test=1");
        await page.locator("#username-input").fill(name);
        await page.locator("#name-form button[type=submit]").tap();
        await page.locator("#create-btn").tap();
        await page.waitForFunction(() => !!(window as { __GAME__?: unknown }).__GAME__);
      });
      const id = await idOf(page);
      await expect.poll(async () => (await render(page, id))?.ready, { timeout: 30_000 }).toBe(true);
      await page.locator("#shift-overlay .link-btn").tap();
      await page.locator("#menu-btn").tap();
      await page.locator("#fashion-btn").tap();
      await expect(page.locator(".fw-wardrobe")).toBeVisible();

      // Turned with CSS when held upright: a finger moving along the page's x axis moves down the screen.
      const upright = height > width;
      const along = (at: { x: number; y: number }, dx: number, dy: number) => (upright ? { x: at.x - dy, y: at.y + dx } : { x: at.x + dx, y: at.y + dy });
      const middle = async (selector: string) => {
        const b = (await page.locator(selector).boundingBox())!;
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      /** Is the middle of this element inside its scrolling box and on top? */
      const reachable = (selector: string, text: string) =>
        page.locator(selector).evaluateAll((all, wanted) => {
          const e = all.find((x) => (x.querySelector(".fw-name") ?? x).textContent === wanted);
          if (!e) return null;
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!hit && e.contains(hit);
        }, text);
      const swipeTo = async (box: string, item: string, text: string, dx: number, dy: number) => {
        for (let i = 0; i < 40 && !(await reachable(item, text)); i++) {
          const from = await middle(box);
          await swipe(page, along(from, -dx / 2, -dy / 2), along(from, dx / 2, dy / 2));
        }
        expect(await reachable(item, text), `${text} by swiping`).toBe(true);
      };
      const openTab = async (tab: Slot) => {
        const text = SLOTS.find((s) => s.id === tab)!.name;
        await page.locator(".fw-tabs").evaluate((e) => (e.scrollLeft = 0));
        await swipeTo(".fw-tabs", ".fw-tab", text, -150, 0);
        await page.locator(`.fw-tab[data-tab="${tab}"]`).tap();
        await expect(page.locator(`.fw-tab[data-tab="${tab}"]`)).toHaveClass(/active/);
      };
      const tapCard = async (item: FashionItem) => {
        await swipeTo(".fw-grid", ".fw-item", item.name, 0, -90);
        await card(page, item.name).tap();
        await expect(card(page, item.name)).toHaveAttribute("aria-pressed", "true");
      };
      const pic = async (what: string) => {
        await mkdir(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/fashion-tung-mon-dt-${width}x${height}-${what}.png` });
      };

      // Every card of every tab can be tapped: tried on, nothing bought.
      const wrong: string[] = [];
      for (const tab of await page.locator(".fw-tab").evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.tab!))) {
        if (tab === "phoi") continue;
        await page.locator(`.fw-tab[data-tab="${tab}"]`).tap();
        for (const thing of thingsOf(tab).filter((t) => !t.item?.event)) {
          try {
            await card(page, thing.name).tap({ timeout: 3000 });
            await expect(card(page, thing.name)).toHaveAttribute("aria-pressed", "true", { timeout: 3000 });
            await expect(page.locator(".fw-info strong")).toHaveText(thing.name, { timeout: 3000 });
            const cut = await card(page, thing.name).evaluate((e) => e.scrollWidth > e.clientWidth + 1 || e.querySelector(".fw-name")!.scrollHeight > e.querySelector(".fw-name")!.clientHeight + 1);
            if (cut) wrong.push(`${thing.id}: the text does not fit its card`);
          } catch (e) {
            wrong.push(`${thing.id}: ${short(e)}`);
          }
        }
      }
      console.log(`phone ${width}x${height}: ${THINGS.filter((t) => !t.item?.event).length - wrong.length} cards tried on`);
      expect(wrong).toEqual([]);
      await pic("thu-nhieu");
      await page.locator(".fw-trying .fw-btn").tap();
      expect((await player(page, id)).money).toBe(START);
      expect((await render(page, id))!.look).toEqual(defaultLook(HOST_BASE));

      // Find it by swiping, try it on, turn it around.
      await openTab("bo");
      await tapCard(dress);
      const preview = page.locator(".fw-stage .look-preview");
      const seen = new Set([await preview.getAttribute("aria-label")]);
      for (let i = 0; i < 4; i++) {
        const from = await middle(".fw-stage .look-preview");
        await swipe(page, from, along(from, 36, 0));
        seen.add(await preview.getAttribute("aria-label"));
      }
      expect(seen.size, "sides seen by dragging").toBe(4);
      await pic("mac-thu");

      // Buy: paid once, worn.
      const buy = page.locator(".fw-bar .fw-btn");
      await expect(buy).toHaveText(`Mua ${formatPrice(scaled(dress.price))}`);
      await buy.tap();
      await expect(card(page, dress.name).locator(".fw-price")).toHaveText("Đang mặc");
      expect((await player(page, id)).money).toBe(START - scaled(dress.price));
      await seesLook(page, id, equip(defaultLook(HOST_BASE), dress.id));
      await pic("da-mua");

      // Too dear: it says how much is missing and the button does nothing.
      await openTab("lung");
      await tapCard(wings);
      await expect(page.locator(".fw-info .short")).toHaveText(`Còn thiếu ${formatMoneyFull(scaled(wings.price) - 100)}`);
      await expect(buy).toBeDisabled();
      const at = await middle(".fw-bar .fw-btn");
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForTimeout(500);
      await pic("thieu-tien");
      expect((await player(page, id)).money).toBe(100);
      expect((await ask(page, { action: "buy", kind: "item", id: wings.id })).error).toBe("money");
      await page.locator(".fw-close").tap();
      await expect(page.locator(".fw-wardrobe")).toHaveCount(0);
      expect((await render(page, id))!.look).toEqual(equip(defaultLook(HOST_BASE), dress.id));
      expect(problems).toEqual([]);
    } finally {
      await context.close();
      for (const f of [shopFile(name), userFile(name)]) await rm(f, { force: true });
    }
  });
}
