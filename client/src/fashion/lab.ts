// Dev-only page (client/fashion-lab.html): the wardrobe and character creation against a fake server, every item in
// every pose, timings, and the Phaser textures. `?view=` picks one; ?upright=1 turns the page like the game does on phones.
import "../style.css";
import {
  BASES,
  FASHION_ITEMS,
  applyPurchase,
  canWearLook,
  checkPurchase,
  createCharacter,
  defaultLook,
  emptyWardrobe,
  equip,
  randomLook,
  saveOutfit,
  wearOutfit,
  type BaseId,
  type Look,
  type Wardrobe,
} from "../../../shared/src/fashion";
import { initForceLandscape } from "../forceLandscape";
import { CharacterCreator } from "../ui/CharacterCreator";
import { WardrobePanel, type FashionResult } from "../ui/WardrobePanel";
import { FashionComposer, WALK_CYCLE, type FashionSheet, type PairKind, type PoseSet } from "./composer";
import { LookPreview } from "./LookPreview";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "";
const lab = document.getElementById("lab")!;
const composer = new FashionComposer();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Results for scripts driving this page. */
const out: Record<string, unknown> = { composer };
(window as unknown as { __FASHION__: typeof out }).__FASHION__ = out;

if (params.has("upright")) initForceLandscape();
void composer.preload().catch((e) => console.warn("fashion preload", e));

// ---------------------------------------------------------------- Fake server

let wardrobe: Wardrobe = createCharacter(emptyWardrobe(), defaultLook((params.get("base") as BaseId) ?? "mai"), { returning: false })!;
let money = Number(params.get("money") ?? 48500);
/** The event that is on (`?event=noel` / `tet`); the button on the wardrobe view (`?events=1` shows it) goes through them. */
const EVENT_CHOICES: string[][] = [[], ["tet"], ["noel"]];
let activeEvents = EVENT_CHOICES.find(([id]) => id === (params.get("event") ?? undefined)) ?? [];
const delay = Number(params.get("delay") ?? 150);
const reply = async (ok: boolean): Promise<FashionResult> => {
  await sleep(delay);
  return ok ? { ok: true } : { ok: false, error: "failed" };
};

function openWardrobe() {
  const sync = () => panel.update({ wardrobe, money, activeEvents });
  const change = (next: Wardrobe) => {
    const ok = next !== wardrobe;
    wardrobe = next;
    sync();
    return reply(ok);
  };
  const panel = new WardrobePanel(composer, { wardrobe, money, activeEvents }, {
    async onBuy(kind, id) {
      await sleep(delay);
      const check = checkPurchase(wardrobe, money, kind, id, activeEvents);
      if (!check.ok) return check;
      money -= check.cost;
      wardrobe = applyPurchase(wardrobe, kind, id);
      sync();
      return { ok: true };
    },
    onWear: (look) => (canWearLook(wardrobe, look) ? change({ ...wardrobe, look }) : reply(false)),
    onSaveOutfit: (i) => change(saveOutfit(wardrobe, i)),
    onWearOutfit: (i) => change(wearOutfit(wardrobe, i)),
    onClose: () => {
      panel.destroy();
      toggle.remove();
      showProfile();
    },
  });
  panel.mount();
  const toggle = document.createElement("button");
  const label = () => (toggle.textContent = `Sự kiện: ${activeEvents[0] ?? "tắt"}`);
  toggle.style.cssText = "position:fixed;top:12px;left:110px;z-index:100;padding:4px 8px";
  toggle.onclick = () => {
    activeEvents = EVENT_CHOICES[(EVENT_CHOICES.indexOf(activeEvents) + 1) % EVENT_CHOICES.length]!;
    label();
    sync();
  };
  label();
  toggle.hidden = !params.has("events");
  document.body.append(toggle);
  out.panel = panel;
  out.save = () => ({ wardrobe, money });
}

function openCreator(returning: boolean) {
  const creator = new CharacterCreator(composer, {
    username: params.get("name") ?? "Giang",
    returning,
    async onCreate({ look, gift }) {
      const made = createCharacter(emptyWardrobe(), look, { returning, gift });
      if (!made) return reply(false);
      wardrobe = made;
      await sleep(delay);
      creator.destroy();
      openWardrobe();
      return { ok: true };
    },
  });
  creator.mount();
  out.creator = creator;
}

/** The two profile popups: mine and the other player's. */
function showProfile() {
  lab.replaceChildren();
  for (const look of [wardrobe.look, randomLook("friend")]) {
    const p = new LookPreview(composer, look, { walking: true });
    p.el.style.cssText = "width:180px;height:200px;margin:12px;display:inline-flex";
    lab.append(p.el);
  }
}

// ---------------------------------------------------------------- Every item

async function showAll() {
  const m = await composer.assets.manifest();
  const problems: string[] = [];
  const poses = Object.keys(m.poses);
  lab.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;padding:8px;background:#f6efe6";
  const slot = params.get("slot");
  for (const item of Object.values(FASHION_ITEMS)) {
    if (slot && item.slot !== slot) continue;
    for (const base of ["mai", "tuan"] as const) {
      const build = base === "mai" ? "f" : "m";
      const file = m.items[item.id]?.files[build];
      const atlas = file ? await composer.assets.atlas(file).catch(() => null) : null;
      if (!atlas) {
        problems.push(`${item.id}-${build}: missing file`);
        continue;
      }
      const empty = poses.filter((p) => !atlas.frames[p]?.length);
      if (empty.length === poses.length) problems.push(`${item.id}-${build}: never drawn`);
      // Tops, bottoms and outfits have to cover the body in every single pose.
      else if (["ao", "quan", "bo"].includes(item.slot) && empty.length) problems.push(`${item.id}-${build}: not drawn in ${empty.join(" ")}`);
      const look = { ...defaultLook(base) };
      const worn: Look = item.npcOnly ? { ...look, items: { ...look.items, [item.slot]: item.id } } : equip(look, item.id);
      const card = document.createElement("figure");
      card.style.cssText = "margin:0;font:12px system-ui;text-align:center;background:#fff;border-radius:6px";
      const shown = ["walk_down_1", "walk_left_0", "walk_up_1", "sit_down"];
      const canvas = Object.assign(document.createElement("canvas"), { width: 72 * shown.length, height: 92 });
      canvas.style.display = "block";
      const one = Object.assign(document.createElement("canvas"), { width: 72, height: 92 });
      for (const [i, pose] of shown.entries()) {
        await composer.snapshot(worn, one, { pose, x: 36, y: 86, scale: 1 });
        canvas.getContext("2d")!.drawImage(one, i * 72, 0);
      }
      card.append(canvas, `${item.name} (${build})`);
      lab.append(card);
    }
  }
  for (const id of ["than", "fx_tim"]) if (!m.items[id]) problems.push(`${id}: missing`);
  for (const k of ["carry", "cradle", "hug", "kiss"]) if (!m.pairs[k]) problems.push(`pair ${k}: missing`);
  out.all = { items: Object.keys(FASHION_ITEMS).length, poses: poses.length, problems };
  console.log("all items", out.all);
}

/** One look in every pose, and every pair: `?view=poses&seed=...` */
async function showPoses() {
  const seed = params.get("seed") ?? "1";
  lab.style.cssText = "padding:8px;background:#f6efe6";
  for (const sheet of await Promise.all([
    sheetOf(randomLook(seed), "full"),
    ...(["carry", "cradle", "hug", "kiss"] as const).map((k) => pairOf(k, randomLook(seed), randomLook(`${seed}b`))),
  ])) {
    sheet.canvas.style.cssText = "display:block;margin-bottom:8px;background:#cfe3d4";
    lab.append(sheet.canvas);
  }
  out.poses = true;
}

// ---------------------------------------------------------------- Timings

const held: { release(): void }[] = [];
const sheetOf = (look: Look, poses: PoseSet) =>
  new Promise<FashionSheet>((resolve) => {
    const h = composer.acquire(look, poses, (s) => s.missing.length || resolve(s));
    held.push(h);
  });
const pairOf = (kind: PairKind, a: Look, b: Look) =>
  new Promise<FashionSheet>((resolve) => held.push(composer.acquirePair(kind, a, b, (s) => s.missing.length || resolve(s))));

async function bench() {
  const long: number[] = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration)))).observe({ type: "longtask" });
  const mb = (n: number) => +(n / 1048576).toFixed(2);
  const round = (n: number) => +n.toFixed(1);
  const t0 = performance.now();
  await composer.preload();
  const preload = performance.now() - t0;

  const players = [randomLook("player-1"), randomLook("player-2")];
  const guests = Array.from({ length: 8 }, (_, i) => randomLook(`guest-${i}`));
  const t1 = performance.now();
  const sheets = await Promise.all([...players.map((l) => sheetOf(l, "full")), ...guests.map((l) => sheetOf(l, "guest"))]);
  const wall = performance.now() - t1;
  const before = composer.stats();
  const t2 = performance.now();
  const pairs = await Promise.all((["carry", "cradle", "hug", "kiss"] as const).map((k) => pairOf(k, players[0], players[1])));
  const pairWall = performance.now() - t2;

  // A day of guests: 80 more, 8 at a time.
  let peak = 0;
  const guestMs: number[] = [];
  let here = held.splice(2, 8);
  for (let i = 0; i < 80; i++) {
    const sheet = await sheetOf(randomLook(`later-${i}`), "guest");
    guestMs.push(sheet.ms);
    here.push(held.pop()!);
    here.shift()!.release();
    const s = composer.stats();
    peak = Math.max(peak, s.shownBytes + s.idleBytes + s.atlases + s.tinted);
  }
  const after = composer.stats();
  for (const h of [...here, ...held]) h.release();
  await sleep(800);
  const sum = (list: { ms: number }[]) => list.reduce((n, s) => n + s.ms, 0);
  out.bench = {
    preloadMs: round(preload),
    twoPlayersEightGuestsWallMs: round(wall),
    playerMs: sheets.slice(0, 2).map((s) => round(s.ms)),
    guestMs: sheets.slice(2).map((s) => round(s.ms)),
    composeTotalMs: round(sum(sheets)),
    playerSheetMB: mb(sheets[0].bytes),
    guestSheetMB: mb(sheets[2].bytes),
    sheetsMB: mb(before.shownBytes),
    atlasMB: mb(before.atlases),
    atlasCount: before.count,
    tintedMB: mb(before.tinted),
    pairs: { wallMs: round(pairWall), ms: round(sum(pairs)), MB: mb(pairs.reduce((n, s) => n + s.bytes, 0)) },
    laterGuestMs: { avg: round(guestMs.reduce((a, b) => a + b, 0) / guestMs.length), max: round(Math.max(...guestMs)) },
    after80Guests: { sheets: after.sheets, sheetsMB: mb(after.shownBytes + after.idleBytes), atlasMB: mb(after.atlases), tintedMB: mb(after.tinted), peakMB: mb(peak) },
    released: composer.stats(),
    longTasksMs: long,
  };
  const pre = document.createElement("pre");
  pre.style.color = "#fff";
  pre.textContent = JSON.stringify(out.bench, null, 2);
  lab.append(pre);
}

// ---------------------------------------------------------------- In Phaser

async function phaser() {
  const [{ default: Phaser }, { FashionTextures }] = await Promise.all([import("phaser"), import("./phaserTextures")]);
  class Stage extends Phaser.Scene {
    create() {
      const fashion = new FashionTextures(this.textures, composer);
      const people = Array.from({ length: 10 }, (_, i) => {
        const sprite = this.add.sprite(60 + i * 92, 300, "__DEFAULT").setScale(1.2).setVisible(false);
        this.add.rectangle(60 + i * 92, 300, 40, 2, 0xff0000).setOrigin(0.5, 0);
        const handle = fashion.acquire(randomLook(`p${i}`), i < 2 ? "full" : "guest", (key) =>
          sprite.setTexture(key, `walk_down_1`).setVisible(true),
        );
        return { sprite, handle };
      });
      const pair = this.add.sprite(480, 520, "__DEFAULT").setVisible(false);
      fashion.acquirePair("carry", randomLook("p0"), randomLook("p1"), (key) => pair.setTexture(key, "carry_0").setVisible(true));
      const dirs = ["down", "left", "up", "right"];
      let n = 0;
      this.time.addEvent({
        delay: 150,
        loop: true,
        callback: () => {
          n++;
          for (const { sprite } of people) if (sprite.visible) sprite.setFrame(`walk_${dirs[Math.floor(n / 8) % 4]}_${WALK_CYCLE[n % 4]}`);
          if (n % 10 === 0) people[2 + (n / 10) % 8].handle.setLook(randomLook(`n${n}`));
          out.phaser = { ticks: n, textures: this.textures.getTextureKeys().filter((k) => k.startsWith("fashion-")).length, visible: people.filter((p) => p.sprite.visible).length };
        },
      });
    }
  }
  out.game = new Phaser.Game({ type: Phaser.AUTO, width: 960, height: 600, parent: lab, pixelArt: true, backgroundColor: "#cfe3d4", scene: Stage });
}

// ----------------------------------------------------------------

const views: Record<string, () => unknown> = {
  wardrobe: openWardrobe,
  create: () => openCreator(false),
  returning: () => openCreator(true),
  profile: showProfile,
  all: showAll,
  poses: showPoses,
  bench,
  phaser,
};
if (views[view]) void views[view]();
else {
  lab.style.cssText = "margin:auto;padding:20px;border-radius:12px;background:#f6efe6;line-height:2";
  for (const v of Object.keys(views)) lab.append(Object.assign(document.createElement("a"), { href: `?view=${v}&events=1`, textContent: v }), " · ");
  for (const b of BASES) lab.append(Object.assign(document.createElement("a"), { href: `?view=wardrobe&base=${b.id}`, textContent: b.name }), " · ");
}
