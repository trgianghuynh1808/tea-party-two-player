import { mkdir } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { RESTAURANT, RESTAURANT_ENTRY_SPAWN, SHOP_ENTRY_SPAWN, venueMenu } from "@boba/shared";
import { joinAsGuest, joinAsHost, writeShopSave } from "./helpers";

/** Dressed customers and staff (fashion characters). Pictures go to .claude/screenshots/ (or FASHION_SHOTS). */
const SHOTS = process.env.FASHION_SHOTS ?? ".claude/screenshots";

type Guest = { orderId: string; index: number; x: number; y: number; look: unknown; pose: string; ready: boolean; seated: boolean };
type Hook = {
  send(type: string, payload?: unknown): void;
  room: { roomId: string };
  state: { phase: string; decorations: { id: string; kind: string; x: number; y: number }[] };
  guests(): Guest[];
  staffRender(): { textureKey: string } | null;
};
type Win = { __GAME__?: Hook };

let seq = 0;
/** Names are cut to 16 characters. */
const user = (tag: string) => `${tag.slice(0, 5)}${Date.now().toString(36).slice(-7)}${seq++}`;
const send = (page: Page, type: string, payload?: unknown) =>
  page.evaluate(({ type, payload }) => (window as unknown as Win).__GAME__!.send(type, payload), { type, payload });
const guests = (page: Page) => page.evaluate(() => (window as unknown as Win).__GAME__!.guests());

/** One table with a chair on every side and two with a chair left and right: eight seats. */
const seating = (left: number, y: number) =>
  [0, 170, 330].flatMap((dx) => {
    const x = left + dx;
    const sides = [
      { kind: "table", x, y },
      { kind: "chair", x: x - 44, y, rotation: 3 },
      { kind: "chair", x: x + 44, y, rotation: 1 },
    ];
    return dx ? sides : [...sides, { kind: "chair", x, y: y - 32 }, { kind: "chair", x, y: y + 34, rotation: 2 }];
  });
const save = {
  version: 1,
  money: 500,
  decorations: [...seating(340, 400), ...seating(RESTAURANT.x + 340, RESTAURANT.y + 400)],
};

async function warpTo(page: Page, spot: { x: number; y: number }) {
  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.staffRender()?.textureKey.startsWith("fashion-"));
  await send(page, "debug_warp", spot);
  await page.waitForTimeout(800);
  // The "open the shop?" card would cover the room.
  await page.addStyleTag({ content: "#shift-overlay { display: none !important }" });
}

/**
 * Seat (or walk in) eight customers at once, more than a shift ever sends together: made-up orders are handed to the
 * client's own scene, the server knows nothing about them. Returns once `ms` of frames were timed.
 */
const crowd = (page: Page, area: "shop" | "restaurant", walkIn: boolean, ms: number) =>
  page.evaluate(
    async ({ area, walkIn, ms, drink, split }) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      // Phaser keeps its own reference to the scene's update, so the scene is caught through its controller.
      const { CustomerController } = await load("/src/scenes/CustomerController.ts");
      const controller = await new Promise<any>((resolve) => {
        const update = CustomerController.prototype.update;
        CustomerController.prototype.update = function (...args: unknown[]) {
          CustomerController.prototype.update = update;
          resolve(this);
          return update.apply(this, args);
        };
      });
      const { scene } = controller;
      const time = async () => {
        const cpu: number[] = [];
        const gaps: number[] = [];
        let start = 0;
        let last = 0;
        const pre = () => {
          start = performance.now();
          if (last) gaps.push(start - last);
          last = start;
        };
        const post = () => void cpu.push(performance.now() - start);
        scene.game.events.on("prestep", pre);
        scene.game.events.on("postrender", post);
        await new Promise((r) => setTimeout(r, ms));
        scene.game.events.off("prestep", pre);
        scene.game.events.off("postrender", post);
        const at = (list: number[], q: number) => +[...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)].toFixed(2);
        return { frames: gaps.length, gap50: at(gaps, 0.5), gap95: at(gaps, 0.95), gapMax: at(gaps, 1), cpu50: at(cpu, 0.5), cpu95: at(cpu, 0.95), cpuMax: at(cpu, 1) };
      };
      const empty = await time();
      const all = [...(window as unknown as Win).__GAME__!.state.decorations].filter((d) => (d.x > split) === (area === "restaurant"));
      all.filter((d) => d.kind === "table").forEach((table, n) => {
        const seats = all.filter((d) => d.kind === "chair" && Math.hypot(d.x - table.x, d.y - table.y) < 60);
        controller.addOrder({
          id: `crowd_${area}_${walkIn}_${n}`, kind: "normal", servedMask: 0, staffMask: 0, tableId: table.id, duration: 100,
          timeLeft: walkIn ? 100 : 80, seats: seats.map((s) => s.id).join(","), drinks: seats.map(() => drink).join(","),
          looks: ["pink_girl", "schoolboy", "maid", "young_master"].join(","),
        });
      });
      return { empty, busy: await time() };
    },
    { area, walkIn, ms, drink: venueMenu(area, 0)[0].id, split: RESTAURANT.x },
  );

test("T1: both players see the same customers, dressed and different from each other", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const host = user("host");
  await writeShopSave(host, save);
  await joinAsHost(page, host);
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await joinAsGuest(page2, await page.evaluate(() => (window as unknown as Win).__GAME__!.room.roomId), user("friend"));
  await send(page, "start_shift", { venue: "shop" });

  const seen = [new Map<string, string>(), new Map<string, string>()];
  await expect
    .poll(
      async () => {
        for (const [i, p] of [page, page2].entries()) {
          for (const g of await guests(p)) if (g.ready) seen[i].set(`${g.orderId}/${g.index}`, JSON.stringify(g.look));
        }
        return [...seen[0].keys()].filter((k) => seen[1].has(k)).length;
      },
      { timeout: 120_000, intervals: [500] },
    )
    .toBeGreaterThanOrEqual(4);
  const both = [...seen[0].keys()].filter((k) => seen[1].has(k));
  for (const key of both) expect(seen[1].get(key), key).toBe(seen[0].get(key));
  expect(new Set(both.map((k) => seen[0].get(k))).size).toBe(both.length);
  await other.close();
});

test("T2: while the clothes load there is a silhouette, and blocked items fall back to default clothes", async ({ page }) => {
  test.setTimeout(120_000);
  const host = user("slow");
  await writeShopSave(host, save);
  let open = () => {};
  const gate = new Promise<void>((resolve) => (open = resolve));
  await page.route("**/assets/fashion/**", async (route) => {
    await gate;
    // Only the body, the default clothes and the free hairstyles ever arrive.
    if (/manifest\.json|items\/(than|ba_lo_trang|ao_thun_tron|quan_dui|toc_dai_thang|toc_bob|toc_ngan_roi|toc_re_ngoi)-/.test(route.request().url())) return route.continue();
    return route.abort();
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await joinAsHost(page, host);
  await page.waitForFunction(() => (window as unknown as Win).__GAME__?.staffRender() != null);
  expect(await page.evaluate(() => (window as unknown as Win).__GAME__!.staffRender()!.textureKey)).toBe("person-silhouette");
  await send(page, "debug_warp", SHOP_ENTRY_SPAWN);
  await page.addStyleTag({ content: "#shift-overlay { display: none !important }" });
  await page.waitForTimeout(500);
  await crowd(page, "shop", false, 1000);
  expect((await guests(page)).map((g) => g.ready)).toEqual(Array(8).fill(false));
  await mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/fashion-khach-dang-tai.png` });
  open();
  await expect.poll(async () => (await guests(page)).every((g) => g.ready), { timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/fashion-khach-loi-anh.png` });
  expect(errors).toEqual([]);
});

for (const [area, spawn, file] of [
  ["shop", SHOP_ENTRY_SPAWN, "fashion-quan-tra"],
  ["restaurant", RESTAURANT_ENTRY_SPAWN, "fashion-nha-hang"],
] as const) {
  test(`T3: eight customers in the ${area}, timed`, async ({ page }) => {
    test.setTimeout(120_000);
    const host = user(area);
    await writeShopSave(host, save);
    await joinAsHost(page, host);
    await warpTo(page, spawn);
    const walking = await crowd(page, area, true, 4000);
    console.log(`T20 ${area} walk-in ${JSON.stringify(walking)}`);
    await expect.poll(async () => (await guests(page)).filter((g) => g.ready && g.seated).length, { timeout: 20_000 }).toBe(8);
    for (const g of await guests(page)) expect(g.pose).toMatch(/^sit_/);
    await mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${file}.png` });
  });
}
