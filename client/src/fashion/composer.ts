// Turns a Look into ONE sprite sheet (canvas + frame boxes) per appearance, so a dressed character costs one texture
// no matter how many items are worn. Phaser-free: phaserTextures.ts wraps the result for the game, LookPreview.ts
// draws it in the DOM. Layer order, colours, `right` and pairs follow client/assets-src/fashion/CONTRACT.md.
//
// A character never disappears and is never drawn without clothes: an item that is late or broken is replaced by the
// default outfit until it arrives, and if even the body or the default clothes are missing a drawn stand-in is used.
import { BASES, FASHION_ITEMS, layersOf, unequip, type Look } from "../../../shared/src/fashion";
import { gfx } from "../graphics";
import { FashionAssets, makeCanvas, type Atlas, type Build, type Manifest, type PairPass, type Piece, type Tint } from "./assets";

/** Which poses a sheet holds: previews only walk, guests walk, carry a cup and sit, farm workers also hold tools up and wave, players do everything. */
export type PoseSet = "walk" | "guest" | "work" | "full";
export type PairKind = "carry" | "cradle" | "hug" | "kiss";
export type Direction = "down" | "left" | "right" | "up";

export interface FrameBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The point between the feet, inside the frame: the sprite's anchor. */
  ox: number;
  oy: number;
  /** Where something is held, relative to the feet (already mirrored in `right` frames). */
  hand?: [number, number];
  /** Highest drawn px of the head (hair and hat, not wings; the hearts of a kiss too), relative to the feet: names and umbrellas go above it. */
  top?: number;
}
export interface FashionSheet {
  /** Unique per composed image (a sheet that is redrawn because a late item arrived gets a new id). */
  id: string;
  canvas: HTMLCanvasElement;
  frames: Record<string, FrameBox>;
  /** Items shown as default clothes for now; a new sheet follows once they load. */
  missing: string[];
  /** No art at all: one plain figure in every frame, also in a pair's sheet. */
  standIn?: true;
  bytes: number;
  /** Main-thread time spent composing, ms. */
  ms: number;
}

/** Walk cycle of `walk_<dir>_<n>` / `hold_<dir>_<n>`; 1 = standing. */
export const WALK_CYCLE: readonly number[] = [0, 1, 2, 1];

const SETS: Record<Exclude<PoseSet, "full">, RegExp> = { walk: /^walk_/, guest: /^(walk|hold|sit)_/, work: /^((walk|hold)_|(sit|fish)_left|dance_0$)/ };
/** `fx` = effects of a pair (the heart of a kiss), not worn by anybody. */
const LAYER_ORDER = ["than", "toc", "ao", "quan", "bo", "giay", "mu", "kinh", "co", "lung", "duoi", "fx"];
/** z from which `zhead` applies in pairs (the head and everything on it). */
const HEAD_Z = 18;

/** How long to wait for slow items before showing the default clothes instead. */
const SLOW_MS = 1200;
/** Extra wait for the default clothes that replace a late item (normally preloaded, so instant). */
const FALLBACK_MS = 800;
const RETRY_MS = [5000, 15000, 60000];
/** Compose in slices no longer than this, so a new guest never costs a frame. */
const SLICE_MS = 5;
/** Keep a replaced sheet this long: a sprite may still show it in the current frame. */
const RETIRE_MS = 500;
const SHEET_WIDTH = 720;

export interface ComposerLimits {
  /** Finished sheets nobody shows any more, kept for guests that come back and for quick changes of mind. */
  idleSheets: number;
  idleBytes: number;
}
export const DEFAULT_COMPOSER_LIMITS: ComposerLimits = {
  idleSheets: 6,
  /** Follows the graphics level (0 = nothing is kept). Sheets somebody wears are never dropped. */
  get idleBytes() {
    return gfx().idleCharacterMB * 1024 * 1024;
  },
};

const buildOf = (look: Look): Build => (BASES.find((b) => b.id === look.base)?.female === false ? "m" : "f");
const skinOf = (look: Look) => BASES.find((b) => b.id === look.base)?.skin ?? BASES[0].skin;
const tintsOf = (look: Look): Record<Tint, string> => ({ skin: skinOf(look), hair: look.hairColor, eye: look.eyeColor });
/** Clothes that keep the figure decent: without these files the stand-in is drawn. */
const isDefaultClothes = (id: string) => {
  const item = FASHION_ITEMS[id];
  return !!item?.free && item.slot !== "toc";
};
const lookKey = (look: Look) => `${look.base}.${look.hairColor}.${look.eyeColor}.${layersOf(look).join(".")}`;

interface Layer {
  id: string;
  atlas: Atlas;
}
interface Resolved {
  layers: Layer[];
  missing: string[];
}
interface Drawn {
  z: number;
  image: HTMLCanvasElement;
  piece: Piece;
  pass?: PairPass;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Let the browser paint. A message is not throttled like a chain of timeouts. */
const breathe = () =>
  new Promise<void>((resolve) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      resolve();
    };
    c.port2.postMessage(0);
  });

class Entry {
  refs = 0;
  sheet: FashionSheet | null = null;
  complete = false;
  running = false;
  tries = 0;
  timer: ReturnType<typeof setTimeout> | undefined;
  readonly listeners = new Set<(s: FashionSheet) => void>();
  constructor(
    readonly key: string,
    readonly build: () => Promise<FashionSheet>,
  ) {}
}

/** One consumer's subscription. `onSheet` gets the first drawable sheet and again whenever a better one is ready. */
export class SheetHandle {
  private shown: Entry | null = null;
  private wanted: Entry | null = null;
  /** Listening to `shown` as well as `wanted`: a better sheet for the old clothes frees the one on screen. */
  private readonly listeners = new Map<Entry, (s: FashionSheet) => void>();
  private released = false;

  constructor(
    private readonly owner: FashionComposer,
    private readonly onSheet: (s: FashionSheet) => void,
  ) {}

  /** @internal Switch to another sheet; the old one stays alive until the new one has been delivered. */
  want(entry: Entry) {
    if (this.released || entry === this.wanted) return;
    this.leaveWanted();
    this.wanted = entry;
    if (entry !== this.shown) {
      this.listen(entry);
      this.owner.keep(entry);
    }
    const listener = this.listeners.get(entry)!;
    if (entry.sheet) queueMicrotask(() => entry.sheet && listener(entry.sheet));
  }

  release() {
    if (this.released) return;
    this.leaveWanted();
    if (this.shown) this.leave(this.shown);
    this.shown = null;
    this.released = true;
  }

  private leaveWanted() {
    if (!this.wanted) return;
    if (this.wanted !== this.shown) this.leave(this.wanted);
    this.wanted = null;
  }

  private listen(entry: Entry) {
    const listener = (sheet: FashionSheet) => {
      if (this.listeners.get(entry) !== listener) return;
      if (entry !== this.wanted) return this.onSheet(sheet);
      const before = this.shown;
      this.shown = entry;
      this.onSheet(sheet);
      if (before && before !== entry) this.leave(before);
    };
    this.listeners.set(entry, listener);
    entry.listeners.add(listener);
  }

  private leave(entry: Entry) {
    entry.listeners.delete(this.listeners.get(entry)!);
    this.listeners.delete(entry);
    this.owner.drop(entry);
  }
}

/** A dressed person: `setLook` keeps showing the old clothes until the new sheet is ready. */
export interface LookHandle {
  setLook(look: Look): void;
  release(): void;
}

/** Not structuredClone: missing before Safari 15.4 / Chrome 98. */
const cloneLook = (look: Look): Look => ({ ...look, items: { ...look.items } });

export class FashionComposer {
  /** Called right before a sheet's canvas is freed (the Phaser layer drops its texture here). */
  readonly onRetire = new Set<(s: FashionSheet) => void>();

  /** Insertion order = least recently used first (a dropped entry moves to the end). */
  private readonly entries = new Map<string, Entry>();
  /** Drawing jobs run one after another. */
  private queue: Promise<unknown> = Promise.resolve();
  private serial = 0;
  private standInCanvas: HTMLCanvasElement | null = null;

  constructor(
    readonly assets = new FashionAssets(),
    private readonly limits: ComposerLimits = DEFAULT_COMPOSER_LIMITS,
  ) {}

  /** Load the body, the default clothes and the four free hairstyles (small): call it when the game loads, so the fallback is always at hand. */
  async preload(): Promise<void> {
    const m = await this.assets.manifest();
    const free = Object.keys(FASHION_ITEMS).filter((id) => FASHION_ITEMS[id].free);
    const files = ["than", ...free].flatMap((id) => [m.items[id]?.files, m.items[id]?.flat, m.items[id]?.deep].flatMap((f) => Object.values(f ?? {})));
    this.assets.pin(files);
    await Promise.allSettled(files.map((f) => this.assets.atlas(f)));
  }

  acquire(look: Look, poses: PoseSet, onSheet: (s: FashionSheet) => void): LookHandle {
    const handle = new SheetHandle(this, onSheet);
    const setLook = (next: Look) => handle.want(this.lookEntry(cloneLook(next), poses));
    setLook(look);
    return { setLook, release: () => handle.release() };
  }

  /** Both people of a carry / cradle / hug / kiss in one sheet; frames are `<kind>_<n>`. `a` carries or cradles. */
  acquirePair(kind: PairKind, a: Look, b: Look, onSheet: (s: FashionSheet) => void): { release(): void } {
    const handle = new SheetHandle(this, onSheet);
    handle.want(this.pairEntry(kind, cloneLook(a), cloneLook(b)));
    return handle;
  }

  // Entries outlive whoever asked for them. Their build functions are made here, away from the handles: a closure keeps
  // everything in its scope, and a handle leads to a sprite and through it to the whole game of a room left long ago.
  private lookEntry(look: Look, poses: PoseSet): Entry {
    return this.entry(`${poses}:${lookKey(look)}`, () => this.composeLook(look, poses));
  }

  private pairEntry(kind: PairKind, a: Look, b: Look): Entry {
    return this.entry(`${kind}:${lookKey(a)}+${lookKey(b)}`, () => this.composePair(kind, a, b));
  }

  /**
   * Draw one pose of a look, without building a sheet (cards, saved outfits). Feet at (x, y), whole scale.
   * Resolves to false when art was missing and default clothes or the stand-in were drawn: see redraw.ts.
   */
  async snapshot(look: Look, target: HTMLCanvasElement, opts: { pose?: string; x: number; y: number; scale: number; stale?: () => boolean }): Promise<boolean> {
    const pose = opts.pose ?? "walk_down_1";
    const ctx = target.getContext("2d")!;
    const m = await this.assets.manifest().catch(() => null);
    const r = m && (await this.resolve(m, look, 15000));
    if (opts.stale?.()) return true;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(opts.scale, opts.scale);
    if (m && r) for (const d of this.pieces(m, look, r.layers, pose)) blit(ctx, d, 0, 0);
    else ctx.drawImage(this.standIn(), -36, -84);
    ctx.restore();
    return !!r && !r.missing.length;
  }

  /** Draw one item alone, as large as fits by a whole factor. Rejects if its file can't be loaded. */
  async itemThumb(itemId: string, look: Look, target: HTMLCanvasElement, stale?: () => boolean): Promise<void> {
    const m = await this.assets.manifest();
    const files = m.items[itemId]?.files;
    const file = files?.[buildOf(look)] ?? files?.f ?? files?.m;
    if (!file) throw new Error(`fashion: no art for ${itemId}`);
    const atlas = await this.assets.atlas(file);
    if (stale?.()) return;
    const slot = FASHION_ITEMS[itemId]?.slot;
    // Things worn on the back are seen from behind.
    const poses = slot === "lung" || slot === "duoi" ? ["walk_up_1", "walk_left_1", "walk_down_1"] : ["walk_down_1", "walk_left_1", "walk_up_1"];
    const pose = poses.find((p) => atlas.frames[p]?.length);
    if (!pose) return;
    const drawn = this.pieces(m, look, [{ id: itemId, atlas }], pose);
    const x0 = Math.min(...drawn.map((d) => d.piece[5]));
    const y0 = Math.min(...drawn.map((d) => d.piece[6]));
    const w = Math.max(...drawn.map((d) => d.piece[5] + d.piece[3])) - x0;
    const h = Math.max(...drawn.map((d) => d.piece[6] + d.piece[4])) - y0;
    const scale = Math.max(1, Math.floor(Math.min(target.width / w, target.height / h)));
    const ctx = target.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.save();
    ctx.translate(Math.round((target.width - w * scale) / 2), Math.round((target.height - h * scale) / 2));
    ctx.scale(scale, scale);
    for (const d of drawn) blit(ctx, d, -x0, -y0);
    ctx.restore();
  }

  stats() {
    let shown = 0;
    let idle = 0;
    let sheets = 0;
    for (const e of this.entries.values()) {
      if (!e.sheet) continue;
      sheets++;
      if (e.refs) shown += e.sheet.bytes;
      else idle += e.sheet.bytes;
    }
    return { sheets, shownBytes: shown, idleBytes: idle, ...this.assets.bytes() };
  }

  /** Free everything (leaving the game). Handles must be released first. */
  destroy() {
    for (const e of this.entries.values()) {
      clearTimeout(e.timer);
      if (e.sheet) this.free(e.sheet);
    }
    this.entries.clear();
    this.assets.clear();
  }

  /** @internal */
  keep(e: Entry) {
    e.refs++;
    if (!e.complete) void this.run(e);
  }

  /** @internal */
  drop(e: Entry) {
    if (--e.refs > 0) return;
    clearTimeout(e.timer);
    if (this.entries.get(e.key) !== e) return;
    this.entries.delete(e.key);
    // Unfinished: nothing worth keeping (a job still running sees refs === 0 and frees its own result).
    if (!e.complete) return e.sheet ? this.retire(e.sheet) : undefined;
    this.entries.set(e.key, e);
    this.trim();
  }

  private entry(key: string, build: () => Promise<FashionSheet>): Entry {
    let e = this.entries.get(key);
    if (!e) this.entries.set(key, (e = new Entry(key, build)));
    return e;
  }

  /** Build an entry's sheet; while items are missing, keep trying and publish a better sheet when they arrive. */
  private async run(e: Entry) {
    if (e.running) return;
    e.running = true;
    clearTimeout(e.timer);
    try {
      const sheet = await e.build();
      if (e.refs === 0) return this.free(sheet);
      const before = e.sheet;
      // Still the same gaps, or only the plain figure now: keep the sheet that is on screen.
      if (before && ((sheet.standIn && !before.standIn) || (sheet.missing.length && sheet.missing.join() === before.missing.join()))) this.free(sheet);
      else {
        e.sheet = sheet;
        for (const l of [...e.listeners]) l(sheet);
        if (before) this.retire(before);
      }
      e.complete = !sheet.missing.length;
    } catch (err) {
      console.warn("fashion: compose failed", err);
    } finally {
      e.running = false;
    }
    if (!e.complete && e.refs > 0) {
      const wait = RETRY_MS[Math.min(e.tries++, RETRY_MS.length - 1)];
      e.timer = setTimeout(() => void this.run(e), wait);
      // A file that was only slow: redraw as soon as it lands instead of waiting for the retry.
      void this.lateArrival(e);
    }
  }

  private async lateArrival(e: Entry) {
    const pending = this.pending.get(e.sheet?.id ?? "");
    if (!pending) return;
    this.pending.delete(e.sheet!.id);
    const results = await Promise.allSettled(pending);
    if (e.refs > 0 && !e.complete && results.some((r) => r.status === "fulfilled")) void this.run(e);
  }
  /** Sheet id -> loads that had not finished when it was drawn. */
  private readonly pending = new Map<string, Promise<unknown>[]>();

  private trim() {
    const idle = [...this.entries.values()].filter((e) => e.refs === 0 && e.sheet);
    let bytes = idle.reduce((n, e) => n + e.sheet!.bytes, 0);
    let count = idle.length;
    for (const e of idle) {
      if (count <= this.limits.idleSheets && bytes <= this.limits.idleBytes) break;
      this.entries.delete(e.key);
      bytes -= e.sheet!.bytes;
      count--;
      this.retire(e.sheet!);
    }
  }

  private retire(sheet: FashionSheet) {
    setTimeout(() => this.free(sheet), RETIRE_MS);
  }

  private free(sheet: FashionSheet) {
    this.pending.delete(sheet.id);
    for (const cb of this.onRetire) cb(sheet);
    // Shrinking releases the pixels now instead of at some later garbage collection.
    sheet.canvas.width = sheet.canvas.height = 0;
  }

  /** The layers to draw for a look, with late or broken items replaced. null = not even the default outfit is there. */
  private async resolve(m: Manifest, look: Look, waitMs: number, late: Promise<unknown>[] = []): Promise<Resolved | null> {
    const build = buildOf(look);
    const missing: string[] = [];
    let current = look;
    let wait = waitMs;
    for (;;) {
      const ids = layersOf(current);
      const pressed = ids.map((id) => m.items[id]?.flatHair).find(Boolean);
      const jobs = ["than", ...ids].map((id) => {
        const item = m.items[id];
        const file = (pressed && item?.[pressed]?.[build]) || item?.files[build];
        return { id, job: file ? this.assets.atlas(file) : Promise.reject<Atlas>(new Error(`fashion: no art for ${id}`)) };
      });
      const got: (Atlas | undefined)[] = jobs.map(() => undefined);
      const all = Promise.all(jobs.map(({ job }, i) => job.then((a) => void (got[i] = a), () => undefined)));
      await Promise.race([all, sleep(wait)]);
      const bad = jobs.filter((_, i) => !got[i]);
      if (!bad.length) return { layers: jobs.map(({ id }, i) => ({ id, atlas: got[i]! })), missing };
      late.push(...bad.map((b) => b.job));
      if (bad.some((b) => b.id === "than" || isDefaultClothes(b.id))) return null;
      for (const { id } of bad) {
        missing.push(id);
        const next = unequip(current, FASHION_ITEMS[id].slot);
        if (layersOf(next).includes(id)) return null; // not even the base character's own hair: never show a bald head
        current = next;
      }
      wait = FALLBACK_MS;
    }
  }

  /** A person's boxes for one pose, recoloured, bottom to top. */
  private pieces(m: Manifest, look: Look, layers: Layer[], pose: string): Drawn[] {
    const colors = tintsOf(look);
    const out: Drawn[] = [];
    for (const slot of LAYER_ORDER) {
      for (const { id, atlas } of layers) {
        if ((id === "than" ? "than" : (m.items[id]?.slot ?? FASHION_ITEMS[id]?.slot)) !== slot) continue;
        const image = this.assets.tint(m, atlas, colors);
        for (const piece of atlas.frames[pose] ?? []) out.push({ z: piece[0], image, piece });
      }
    }
    return out.sort((a, b) => a.z - b.z); // stable: equal z keeps the layer order
  }

  private topOf(m: Manifest, layers: Layer[], pose: string): number {
    let top = 0;
    for (const { id, atlas } of layers) {
      const slot = m.items[id]?.slot;
      if (slot === "lung" || slot === "duoi") continue;
      for (const [, , , w, h, , dy] of atlas.frames[pose] ?? []) if (w && h) top = Math.min(top, dy);
    }
    return top;
  }

  private async composeLook(look: Look, poses: PoseSet): Promise<FashionSheet> {
    const late: Promise<unknown>[] = [];
    const m = await this.assets.manifest().catch(() => null);
    const r = m && (await this.resolve(m, look, SLOW_MS, late));
    if (!m || !r) return this.standInSheet(layersOf(look), late);
    const inPairs = new Set(Object.values(m.pairs).flatMap((p) => p.passes.flatMap((x) => frameNumbers(p.frames).map((f) => x.pose.replace("{f}", f)))));
    const names = Object.keys(m.poses).filter((p) => (poses === "full" ? !inPairs.has(p) : SETS[poses].test(p)));
    const cells = names.flatMap((name) => {
      const box = { ...m.poses[name], top: this.topOf(m, r.layers, name) };
      const right = name.replace("_left", "_right");
      return right === name ? [{ name, from: name, flip: false, ...box }] : [
        { name, from: name, flip: false, ...box },
        { name: right, from: name, flip: true, ...box, ox: box.w - box.ox, hand: box.hand && ([-box.hand[0], box.hand[1]] as [number, number]) },
      ];
    });
    return this.draw(cells, r.missing, late, (ctx, cell) => {
      const { ox, oy, w } = m.poses[cell.from];
      if (cell.flip) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      for (const d of this.pieces(m, look, r.layers, cell.from)) blit(ctx, d, ox, oy);
    });
  }

  private async composePair(kind: PairKind, a: Look, b: Look): Promise<FashionSheet> {
    const late: Promise<unknown>[] = [];
    const m = await this.assets.manifest().catch(() => null);
    const def = m?.pairs[kind];
    const [ra, rb] = m ? await Promise.all([this.resolve(m, a, SLOW_MS, late), this.resolve(m, b, SLOW_MS, late)]) : [null, null];
    if (!m || !def || !ra || !rb) return this.standInSheet([...layersOf(a), ...layersOf(b)], late, kind);
    const effects = new Map<string, Atlas>();
    for (const { fx } of def.passes) {
      const file = fx && (m.items[fx]?.files.f ?? m.items[fx]?.files.m);
      const atlas = file && (await this.assets.atlas(file).catch(() => null));
      if (atlas) effects.set(fx!, atlas); // decoration only: the pair is drawn without it
    }
    const layersIn = ({ who, fx }: PairPass): Layer[] => {
      if (!fx) return (who === "b" ? rb : ra).layers;
      const atlas = effects.get(fx);
      return atlas ? [{ id: fx, atlas }] : [];
    };
    const anchor = def.passes.find((p) => p.who === "a") ?? def.passes[0];
    // Hug and kiss stand side by side: anchored between the two. Carry and cradle: at the feet of the one walking.
    const sides = def.passes.filter((p) => p.who).map((p) => p.ox);
    const ox = Math.round((Math.min(...sides) + Math.max(...sides)) / 2);
    const cells = frameNumbers(def.frames).map((f) => {
      const tops = def.passes.map((p) => (p.oy - anchor.oy + this.topOf(m, layersIn(p), p.pose.replace("{f}", f))));
      return { name: `${kind}_${f}`, from: f, w: def.w, h: def.h, ox, oy: anchor.oy, top: Math.min(...tops) };
    });
    return this.draw(cells, [...ra.missing, ...rb.missing], late, (ctx, cell) => {
      const groups = new Map<number, Drawn[]>();
      for (const pass of def.passes) {
        const pose = pass.pose.replace("{f}", cell.from);
        const boxes = this.pieces(m, pass.who === "b" ? b : a, layersIn(pass), pose);
        const list = groups.get(pass.group ?? 0) ?? [];
        groups.set(pass.group ?? 0, list);
        for (const d of boxes) {
          if (pass.zmin != null && d.z < pass.zmin) continue;
          if (pass.zmax != null && d.z >= pass.zmax) continue;
          list.push({ ...d, pass, z: d.z + (pass.zoff ?? 0) + (d.z >= HEAD_Z ? (pass.zhead ?? 0) : 0) });
        }
      }
      for (const [, list] of [...groups].sort((x, y) => x[0] - y[0])) {
        for (const d of list.sort((x, y) => x.z - y.z)) blit(ctx, d, d.pass!.ox, d.pass!.oy, d.pass!.mirror);
      }
    });
  }

  /** Lay the cells out in rows and draw them, giving the browser a break every SLICE_MS. */
  private draw<C extends Omit<FrameBox, "x" | "y"> & { name: string }>(
    cells: C[],
    missing: string[],
    late: Promise<unknown>[],
    paint: (ctx: CanvasRenderingContext2D, cell: C) => void,
  ): Promise<FashionSheet> {
    const job = async (): Promise<FashionSheet> => {
      const frames: Record<string, FrameBox> = {};
      let x = 0;
      let y = 0;
      let row = 0;
      let width = 0;
      for (const { name, w, h, ox, oy, hand, top } of [...cells].sort((a, b) => b.h - a.h)) {
        if (x + w > SHEET_WIDTH) {
          x = 0;
          y += row;
          row = 0;
        }
        frames[name] = { x, y, w, h, ox, oy, top, ...(hand ? { hand } : {}) };
        x += w;
        row = Math.max(row, h);
        width = Math.max(width, x);
      }
      const { canvas, ctx } = makeCanvas(width, y + row);
      let ms = 0;
      let slice = performance.now();
      for (const cell of cells) {
        const f = frames[cell.name];
        ctx.save();
        ctx.beginPath();
        ctx.rect(f.x, f.y, f.w, f.h);
        ctx.clip();
        ctx.translate(f.x, f.y);
        paint(ctx, cell);
        ctx.restore();
        const spent = performance.now() - slice;
        if (spent > SLICE_MS) {
          ms += spent;
          await breathe();
          slice = performance.now();
        }
      }
      ms += performance.now() - slice;
      const id = `fashion-${++this.serial}`;
      if (missing.length) this.pending.set(id, late);
      return { id, canvas, frames, missing, bytes: canvas.width * canvas.height * 4, ms };
    };
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private standInSheet(missing: string[], late: Promise<unknown>[], kind?: PairKind): FashionSheet {
    const { canvas, ctx } = makeCanvas(72, 88);
    ctx.drawImage(this.standIn(), 0, 0);
    const box: FrameBox = { x: 0, y: 0, w: 72, h: 88, ox: 36, oy: 84, top: -64 };
    const names = kind ? frameNumbers(3).map((f) => `${kind}_${f}`) : STAND_IN_POSES;
    const id = `fashion-${++this.serial}`;
    this.pending.set(id, late);
    return { id, canvas, frames: Object.fromEntries(names.map((n) => [n, box])), missing: missing.length ? missing : ["than"], standIn: true, bytes: 72 * 88 * 4, ms: 0 };
  }

  /** A simple dressed figure drawn in code, for when no art can be loaded at all. */
  private standIn(): HTMLCanvasElement {
    if (this.standInCanvas) return this.standInCanvas;
    const { canvas, ctx } = makeCanvas(72, 88);
    const box = (color: string, x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    box("#4a3230", 21, 21, 30, 31); // hair
    box("#6b4a44", 22, 20, 28, 30);
    box("#f3cdb0", 25, 33, 22, 18); // face
    box("#4a3230", 29, 40, 3, 5);
    box("#4a3230", 40, 40, 3, 5);
    box("#5b6b8c", 25, 52, 22, 17); // shirt
    box("#7f92b8", 26, 53, 20, 15);
    box("#3f4a63", 27, 68, 18, 11); // trousers
    box("#4a3230", 27, 79, 8, 5);
    box("#4a3230", 37, 79, 8, 5);
    return (this.standInCanvas = canvas);
  }
}

const frameNumbers = (n: number) => Array.from({ length: n }, (_, i) => String(i));

const DIRS: readonly Direction[] = ["down", "left", "right", "up"];
const STAND_IN_POSES: readonly string[] = [
  ...DIRS.flatMap((d) => [0, 1, 2].flatMap((n) => [`walk_${d}_${n}`, `hold_${d}_${n}`])),
  ...DIRS.flatMap((d) => [`sit_${d}`, `fish_${d}_0`, `fish_${d}_1`]),
  ...[0, 1, 2, 3, 4, 5].map((n) => `dance_${n}`),
  "sleep_0",
  "cry_0",
  "cry_1",
];

/** Draw one box with the feet at (ox, oy); `mirror` flips it around x = ox. */
function blit(ctx: CanvasRenderingContext2D, { image, piece }: Drawn, ox: number, oy: number, mirror = false) {
  const [, sx, sy, w, h, dx, dy] = piece;
  if (!w || !h) return;
  if (!mirror) return ctx.drawImage(image, sx, sy, w, h, ox + dx, oy + dy, w, h);
  ctx.save();
  ctx.translate(ox, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(image, sx, sy, w, h, dx, oy + dy, w, h);
  ctx.restore();
}
