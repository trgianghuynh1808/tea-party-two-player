// Fashion layer sheets: loads the manifest and the per-item atlases on demand, recolours them (skin, hair, eyes)
// and keeps a bounded cache. Data format: client/assets-src/fashion/CONTRACT.md, section 3. No Phaser here.

export type Build = "f" | "m";
/** [z, sx, sy, w, h, dx, dy]: a box in the atlas PNG and where it goes, relative to the point between the feet. */
export type Piece = readonly [number, number, number, number, number, number, number];
export type Tint = "skin" | "hair" | "eye";
export const TINTS: readonly Tint[] = ["skin", "hair", "eye"];

type Files = Partial<Record<Build, string>>;
export interface ManifestItem {
  slot: string;
  files: Files;
  /** Hair only: the versions worn under a hat. */
  flat?: Files;
  deep?: Files;
  /** Hats: which of them to use below this one (`deep` = only what hangs out below a wide brim). */
  flatHair?: "flat" | "deep";
}
export interface PoseBox {
  w: number;
  h: number;
  ox: number;
  oy: number;
  /** Between the two hands, relative to the feet (`hold_*` and `fish_*` poses). */
  hand?: [number, number];
}
export interface PairPass {
  who?: "a" | "b";
  /** An effect item (the kiss heart) instead of a person. */
  fx?: string;
  pose: string;
  ox: number;
  oy: number;
  mirror?: boolean;
  zoff?: number;
  zhead?: number;
  group?: number;
  zmin?: number | null;
  zmax?: number | null;
}
export interface PairDef {
  w: number;
  h: number;
  frames: number;
  passes: PairPass[];
}
export interface Manifest {
  version: string;
  items: Record<string, ManifestItem>;
  colors: { placeholders: Record<Tint, string[]>; tables: Record<Tint, Record<string, string[]>> };
  poses: Record<string, PoseBox>;
  pairs: Record<string, PairDef>;
}

export interface Atlas {
  file: string;
  canvas: HTMLCanvasElement;
  frames: Record<string, Piece[]>;
  /** Which placeholder colours occur in this image (nothing to recolour for most clothes). */
  tints: Tint[];
  bytes: number;
}

/** A canvas kept in main memory: we read it back and draw many tiny boxes, which a GPU canvas is slow at. */
export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

/** "#rrggbb" -> the little-endian ABGR word of an opaque pixel, as read through a Uint32Array. */
const pixelOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((0xff << 24) | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
};

const LOAD_TIMEOUT_MS = 15000;
/** A file that failed is not asked for again before this. */
const FAIL_COOLDOWN_MS = 4000;

export interface AssetLimits {
  /** Decoded atlases kept while nobody needs them (the body and default clothes are never dropped). */
  atlasBytes: number;
  tintedBytes: number;
}
export const DEFAULT_ASSET_LIMITS: AssetLimits = { atlasBytes: 16 * 1024 * 1024, tintedBytes: 6 * 1024 * 1024 };

export class FashionAssets {
  private manifestJob: Promise<Manifest> | null = null;
  private version = "";
  /** Insertion order = least recently used first. */
  private readonly atlases = new Map<string, Atlas>();
  private readonly jobs = new Map<string, Promise<Atlas>>();
  private readonly failedAt = new Map<string, number>();
  private readonly tinted = new Map<string, HTMLCanvasElement>();
  private readonly pinned = new Set<string>();

  /** `base` ends with "/" and is relative to the app base (the client may be served under a sub-path). */
  constructor(
    private readonly base = `${import.meta.env.BASE_URL}assets/fashion/`,
    private readonly limits: AssetLimits = DEFAULT_ASSET_LIMITS,
  ) {}

  manifest(): Promise<Manifest> {
    this.manifestJob ??= this.fetch("manifest.json", { cache: "no-cache" })
      .then((r) => r.json() as Promise<Manifest>)
      .then((m) => {
        this.version = m.version;
        return m;
      })
      .catch((e) => {
        this.manifestJob = null; // the next caller tries again
        throw e;
      });
    return this.manifestJob;
  }

  /** Never drop these files from the cache (body + default clothes: the fallback must always be at hand). */
  pin(files: Iterable<string>) {
    for (const f of files) this.pinned.add(f);
  }

  /** One item file ("items/ao_tim-f"), shared by simultaneous callers. Rejects on error or timeout. */
  atlas(file: string): Promise<Atlas> {
    const hit = this.atlases.get(file);
    if (hit) {
      this.atlases.delete(file);
      this.atlases.set(file, hit);
      return Promise.resolve(hit);
    }
    const running = this.jobs.get(file);
    if (running) return running;
    const failed = this.failedAt.get(file);
    if (failed !== undefined && performance.now() - failed < FAIL_COOLDOWN_MS) return Promise.reject(new Error(`fashion: ${file} failed`));
    const job = this.load(file)
      .then((a) => {
        this.failedAt.delete(file);
        this.atlases.set(file, a);
        this.trim();
        return a;
      })
      .catch((e) => {
        this.failedAt.set(file, performance.now());
        throw e;
      })
      .finally(() => this.jobs.delete(file));
    this.jobs.set(file, job);
    return job;
  }

  /** The atlas image in someone's colours. Images without placeholder colours are returned as they are. */
  tint(m: Manifest, atlas: Atlas, chosen: Record<Tint, string>): HTMLCanvasElement {
    if (!atlas.tints.length) return atlas.canvas;
    const key = `${atlas.file}|${atlas.tints.map((t) => chosen[t]).join("|")}`;
    const hit = this.tinted.get(key);
    if (hit) {
      this.tinted.delete(key);
      this.tinted.set(key, hit);
      return hit;
    }
    const swap = new Map<number, number>();
    for (const t of atlas.tints) {
      const table = m.colors.tables[t][chosen[t]] ?? Object.values(m.colors.tables[t])[0];
      m.colors.placeholders[t].forEach((from, i) => swap.set(pixelOf(from), pixelOf(table[i])));
    }
    const { width, height } = atlas.canvas;
    const image = atlas.canvas.getContext("2d")!.getImageData(0, 0, width, height);
    const px = new Uint32Array(image.data.buffer);
    // Neighbouring pixels mostly repeat, so remember the last lookup.
    let last = 0;
    let lastTo = 0;
    for (let i = 0; i < px.length; i++) {
      const c = px[i];
      if (c === 0) continue;
      if (c !== last) {
        last = c;
        lastTo = swap.get(c) ?? c;
      }
      px[i] = lastTo;
    }
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.putImageData(image, 0, 0);
    this.tinted.set(key, canvas);
    this.trim();
    return canvas;
  }

  /** Decoded bytes held right now. */
  bytes(): { atlases: number; tinted: number; count: number } {
    let atlases = 0;
    let tinted = 0;
    for (const a of this.atlases.values()) atlases += a.bytes;
    for (const c of this.tinted.values()) tinted += c.width * c.height * 4;
    return { atlases, tinted, count: this.atlases.size };
  }

  clear() {
    this.atlases.clear();
    this.tinted.clear();
  }

  // Dropped canvases are left to the garbage collector: a compose job may still be drawing from them.
  private trim() {
    let { atlases, tinted } = this.bytes();
    for (const [file, a] of this.atlases) {
      if (atlases <= this.limits.atlasBytes) break;
      if (this.pinned.has(file)) continue;
      this.atlases.delete(file);
      atlases -= a.bytes;
    }
    for (const [key, c] of this.tinted) {
      if (tinted <= this.limits.tintedBytes || this.tinted.size <= 1) break;
      this.tinted.delete(key);
      tinted -= c.width * c.height * 4;
    }
  }

  private async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), LOAD_TIMEOUT_MS);
    try {
      const r = await fetch(this.base + path, { ...init, signal: abort.signal });
      if (!r.ok) throw new Error(`fashion: ${path} ${r.status}`);
      // Read the body inside the timeout too: a stalled download must also count as a failure.
      const body = await r.blob();
      return new Response(body, { headers: { "Content-Type": r.headers.get("Content-Type") ?? "" } });
    } finally {
      clearTimeout(timer);
    }
  }

  private async load(file: string): Promise<Atlas> {
    const m = await this.manifest();
    const v = `?v=${encodeURIComponent(this.version)}`;
    const [json, png] = await Promise.all([
      this.fetch(`${file}.json${v}`).then((r) => r.json() as Promise<{ frames: Record<string, Piece[]> }>),
      this.fetch(`${file}.png${v}`).then((r) => r.blob()),
    ]);
    const image = await decode(png);
    const { canvas, ctx } = makeCanvas(image.width, image.height);
    ctx.drawImage(image, 0, 0);
    if ("close" in image) image.close();
    return { file, canvas, frames: json.frames, tints: findTints(m, ctx, canvas), bytes: canvas.width * canvas.height * 4 };
  }
}

/** Decode without colour management: placeholder colours must come out exactly as written in the PNG. */
async function decode(png: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(png, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  } catch {
    const url = URL.createObjectURL(png);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function findTints(m: Manifest, ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement): Tint[] {
  const owner = new Map<number, Tint>();
  for (const t of TINTS) for (const hex of m.colors.placeholders[t]) owner.set(pixelOf(hex), t);
  const px = new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
  const found = new Set<Tint>();
  let last = 0;
  for (let i = 0; i < px.length && found.size < TINTS.length; i++) {
    if (px[i] === last) continue;
    last = px[i];
    const t = owner.get(last);
    if (t) found.add(t);
  }
  return TINTS.filter((t) => found.has(t));
}
