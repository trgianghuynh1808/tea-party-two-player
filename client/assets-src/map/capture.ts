// Pictures of the map (client/public/assets/map/*.webp): the game's own areas as the game draws them, without people,
// animals, weather and texts. Run again after the look of an area changes, from the repo root:
//   npx tsx client/assets-src/map/capture.ts
// Uses its own server and client with a temporary save folder, both with every event off.
// Needs Playwright's Chromium.
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { FARM, LIVESTOCK, OUTDOOR, POND, RESTAURANT, emptyFarmSave, usernameKey } from "@boba/shared";
import { fullLivestock } from "../../../tests/livestockSave";
import { startOwnClient, startOwnServer } from "../../../tests/ownServer";

const OUT = "client/public/assets/map";
/** One screen of the game (world px). */
const [W, H] = [960, 600];
/** Name, box in the world, where to stand, size of the picture. */
type Shot = [name: string, box: { x: number; y: number; width: number; height: number }, at: [number, number], scale: number];

const farm: Shot = ["farm", FARM, [FARM.x + 480, 100], 1];
const livestock: Shot = ["livestock", LIVESTOCK, [LIVESTOCK.x + 480, 500], 1];
/** A new player's world, and the garden and livestock farm with everything bought (MapArt shows what is owned out of them). */
const ROUNDS: [save: () => object, shots: Shot[]][] = [
  [() => ({}), [
    ["yard", OUTDOOR, [0, 1500], 0.5],
    ["shop", { x: 0, y: 0, width: W, height: H }, [480, 500], 1],
    ["restaurant", RESTAURANT, [RESTAURANT.x + 500, 500], 1],
    ["pond", POND, [POND.x + 480, 120], 1],
    farm,
    livestock,
  ]],
  [() => {
    const save = emptyFarmSave(Date.now());
    for (const plot of save.plots) plot.owned = true;
    return { farm: save, livestock: fullLivestock(Date.now(), (animals) => animals.splice(0)) };
  }, [["farm-owned", ...rest(farm)], ["livestock-owned", ...rest(livestock)]]],
];
function rest([, box, at, scale]: Shot): [Shot[1], Shot[2], Shot[3]] {
  return [box, at, scale];
}

/** Runs in the page: hide what is not part of the place. The scene is paused, so it stays hidden. */
function bare(): void {
  const scene = (window as any).__map_game().scene.getScene("ShopScene");
  scene.scene.pause();
  scene.cameras.main.stopFollow().removeBounds();
  for (const view of scene.players.values()) view.container.setVisible(false);
  for (const o of scene.children.list) {
    const people = (o.type === "Container" && o.depth === o.y) || o.type === "Sprite" || o.type === "Ellipse";
    if (people || o.scrollFactorX === 0 || ["Text", "ParticleEmitter"].includes(o.type)) o.setVisible(false);
  }
}

/** Runs in the page: one screen of the world. */
function look([x, y]: [number, number]): Promise<string> {
  const game = (window as any).__map_game();
  game.scene.getScene("ShopScene").cameras.main.setScroll(x, y);
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => game.renderer.snapshot((img: HTMLImageElement) => done(img.src)))));
}

/** Runs in the page: put the screens together. */
async function join({ parts, width, height, scale }: { parts: [number, number, string][]; width: number; height: number; scale: number }): Promise<string> {
  const whole = Object.assign(document.createElement("canvas"), { width, height });
  for (const [x, y, src] of parts) {
    const img = Object.assign(new Image(), { src });
    await img.decode();
    whole.getContext("2d")!.drawImage(img, x, y);
  }
  const out = Object.assign(document.createElement("canvas"), { width: width * scale, height: height * scale });
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(whole, 0, 0, out.width, out.height);
  return out.toDataURL("image/webp", 0.86);
}

const data = await mkdtemp(path.join(tmpdir(), "boba-map-"));
await mkdir(path.join(data, "events"), { recursive: true });
await writeFile(path.join(data, "events", "config.json"), JSON.stringify({ noel: { enabled: false }, tet: { enabled: false } }));
const server = await startOwnServer(data);
const client = await startOwnClient(server.url);
const browser = await chromium.launch();
try {
  for (const [i, [save, shots]] of ROUNDS.entries()) {
    const name = `Map ${i}`;
    const id = `u_${createHash("sha256").update(usernameKey(name)).digest("hex").slice(0, 32)}`;
    const now = new Date().toISOString();
    const files = { users: { version: 1, name, key: usernameKey(name), shopId: id, createdAt: now, lastSeenAt: now }, shops: { version: 1, money: 0, decorations: [], ...save() } };
    for (const [kind, value] of Object.entries(files)) {
      await mkdir(path.join(data, kind), { recursive: true });
      await writeFile(path.join(data, kind, `${id}.json`), JSON.stringify(value));
    }
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript("window.__name = (f) => f"); // tsx wraps the functions above in it
    await page.route("**/src/main.ts*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\nwindow.__map_game = () => game;` });
    });
    await page.goto(`${client.url}/?test=1`);
    await page.fill("#username-input", name);
    await page.click("#name-form button[type=submit]");
    const creator = page.locator(".fw-creator");
    await creator.waitFor();
    await creator.locator(".fw-item").first().click();
    if (await creator.locator(".gifts .fw-item").count()) await creator.locator(".gifts .fw-item").first().click();
    await creator.locator(".fw-foot .primary").click();
    await page.click("#create-btn");
    await page.waitForFunction(() => (window as any).__GAME__ && document.querySelector<HTMLElement>("#game-loading")!.hidden, undefined, { timeout: 120_000 });
    for (const [file, box, at, scale] of shots) {
      await page.evaluate(([x, y]) => {
        (window as any).__map_game().scene.getScene("ShopScene").scene.resume();
        (window as any).__GAME__.send("debug_weather", { slot: 0 });
        (window as any).__GAME__.send("debug_warp", { x, y });
      }, at);
      await page.waitForTimeout(6000); // pictures of the area still load
      await page.evaluate(bare);
      const parts: [number, number, string][] = [];
      for (let y = 0; y < box.height; y += H) for (let x = 0; x < box.width; x += W) parts.push([x, y, await page.evaluate(look, [box.x + x, box.y + y] as [number, number])]);
      const url = await page.evaluate(join, { parts, width: box.width, height: box.height, scale });
      await mkdir(OUT, { recursive: true });
      await writeFile(path.join(OUT, `${file}.webp`), Buffer.from(url.split(",")[1], "base64"));
      console.log(file);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await client.stop();
  await server.stop();
  await rm(data, { recursive: true, force: true });
}
