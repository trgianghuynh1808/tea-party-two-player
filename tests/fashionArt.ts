import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { BASES, FASHION_ITEMS, WEATHER_LOOKS, layersOf, weatherKey, type Look } from "@boba/shared";
import type { Manifest, Piece, Tint } from "../client/src/fashion/assets";

// What a dressed character must look like, painted here in Node straight from the exported pictures by the rules of
// client/assets-src/fashion/CONTRACT.md (not with the game's composer), and what the game really put on the screen.
// Every painted pixel remembers which item it belongs to, so that a difference names the item.

const DIR = "client/public/assets/fashion";
export const manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, "utf8")) as Manifest;

type Picture = { width: number; height: number; px: Int32Array };

/** Palette PNGs only (what build.py writes): 0xRRGGBB per pixel, -1 where transparent. */
function decode(file: string): Picture {
  const data = readFileSync(file);
  const chunks: Record<string, Buffer[]> = {};
  for (let at = 8; at < data.length; ) {
    const size = data.readUInt32BE(at);
    (chunks[data.toString("latin1", at + 4, at + 8)] ??= []).push(data.subarray(at + 8, at + 8 + size));
    at += 12 + size;
  }
  const head = chunks.IHDR![0]!;
  const [width, height, bits] = [head.readUInt32BE(0), head.readUInt32BE(4), head[8]!];
  if (head[9] !== 3 || head[12] !== 0) throw new Error(`${file}: not a plain palette picture`);
  const palette = chunks.PLTE![0]!;
  const alpha = chunks.tRNS?.[0] ?? Buffer.alloc(0);
  const raw = inflateSync(Buffer.concat(chunks.IDAT!));
  const stride = Math.ceil((width * bits) / 8);
  let above = new Uint8Array(stride);
  const px = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = Uint8Array.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const [a, b, c] = [i ? line[i - 1]! : 0, above[i]!, i ? above[i - 1]! : 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      line[i]! += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
    }
    for (let x = 0; x < width; x++) {
      const n = (line[(x * bits) >> 3]! >> (8 - bits - ((x * bits) % 8))) & ((1 << bits) - 1);
      px[y * width + x] = (alpha[n] ?? 255) ? palette.readUIntBE(n * 3, 3) : -1;
    }
    above = line;
  }
  return { width, height, px };
}

const sheets = new Map<string, { picture: Picture; frames: Record<string, Piece[]> }>();
function sheet(file: string) {
  let s = sheets.get(file);
  if (!s) {
    const { frames } = JSON.parse(readFileSync(`${DIR}/${file}.json`, "utf8")) as { frames: Record<string, Piece[]> };
    sheets.set(file, (s = { picture: decode(`${DIR}/${file}.png`), frames }));
  }
  return s;
}

export interface Painted {
  w: number;
  h: number;
  ox: number;
  oy: number;
  /** 0xRRGGBB, -1 = nothing. */
  px: Int32Array;
  /** Index into `names` of the item each pixel belongs to. */
  owner: Int16Array;
  names: string[];
}
const blank = (w: number, h: number, ox: number, oy: number): Painted => ({
  w, h, ox, oy, px: new Int32Array(w * h).fill(-1), owner: new Int16Array(w * h).fill(-1), names: [],
});

interface Part { z: number; name: string; picture: Picture; piece: Piece; swap: Map<number, number>; ox: number; oy: number; mirror: boolean }
const hexOf = (s: string) => parseInt(s.slice(1), 16);
const SLOT_ORDER = ["than", "toc", "ao", "quan", "bo", "giay", "mu", "kinh", "co", "lung", "duoi", "fx"];

/** One person's pieces in one pose, not sorted by z yet. `who` marks the names of a pair ("a:ao_tim"). */
function parts(look: Look, pose: string, at: { ox: number; oy: number; mirror?: boolean }, who = "", only?: string): Part[] {
  const base = BASES.find((b) => b.id === look.base)!;
  const build = base.female ? "f" : "m";
  const chosen: Record<Tint, string> = { skin: base.skin, hair: look.hairColor, eye: look.eyeColor };
  const swap = new Map<number, number>();
  for (const [tint, from] of Object.entries(manifest.colors.placeholders) as [Tint, string[]][])
    from.forEach((hex, i) => swap.set(hexOf(hex), hexOf(manifest.colors.tables[tint][chosen[tint]]![i]!)));
  const ids = only ? [only] : ["than", ...layersOf(look)];
  const hat = ids.map((id) => manifest.items[id]!.flatHair).find(Boolean);
  return ids
    .sort((a, b) => SLOT_ORDER.indexOf(manifest.items[a]!.slot) - SLOT_ORDER.indexOf(manifest.items[b]!.slot))
    .flatMap((id) => {
      const item = manifest.items[id]!;
      const file = ((item.slot === "toc" && hat && item[hat]) || item.files)[build] ?? item.files.f!;
      const { picture, frames } = sheet(file);
      return (frames[pose] ?? []).map((piece) => ({ z: piece[0], name: who + id, picture, piece, swap, ox: at.ox, oy: at.oy, mirror: !!at.mirror }));
    });
}

function put(out: Painted, list: Part[]) {
  for (const { name, picture, piece: [, sx, sy, w, h, dx, dy], swap, ox, oy, mirror } of [...list].sort((a, b) => a.z - b.z)) {
    let owner = out.names.indexOf(name);
    if (owner < 0) owner = out.names.push(name) - 1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c = picture.px[(sy + y) * picture.width + sx + x]!;
        if (c < 0) continue;
        const [X, Y] = [mirror ? ox - dx - x - 1 : ox + dx + x, oy + dy + y];
        if (X < 0 || Y < 0 || X >= out.w || Y >= out.h) continue;
        out.px[Y * out.w + X] = swap.get(c) ?? c;
        out.owner[Y * out.w + X] = owner;
      }
  }
}

export function mirrored(p: Painted): Painted {
  const out = { ...blank(p.w, p.h, p.w - p.ox, p.oy), names: p.names };
  for (let i = 0; i < p.px.length; i++) {
    const to = i - (i % p.w) + (p.w - 1 - (i % p.w));
    out.px[to] = p.px[i]!;
    out.owner[to] = p.owner[i]!;
  }
  return out;
}

/** One person in a pose of the game ("walk_right_1", "dance_3"...). */
export function paintLook(look: Look, pose: string): Painted {
  const left = pose.replace("_right", "_left");
  const f = manifest.poses[left]!;
  const out = blank(f.w, f.h, f.ox, f.oy);
  put(out, parts(look, left, f));
  return left === pose ? out : mirrored(out);
}

export type PairKind = "carry" | "cradle" | "hug" | "kiss";
/** Two people in one picture; the names are "a:<item>" and "b:<item>". The feet are where the game puts the sprite. */
export function paintPair(kind: PairKind, a: Look, b: Look, frame: number): Painted {
  const def = manifest.pairs[kind]!;
  const sides = def.passes.filter((p) => p.who).map((p) => p.ox);
  const out = blank(def.w, def.h, Math.round((Math.min(...sides) + Math.max(...sides)) / 2), def.passes.find((p) => p.who === "a")!.oy);
  for (const group of [...new Set(def.passes.map((p) => p.group ?? 0))].sort((x, y) => x - y))
    put(
      out,
      def.passes
        .filter((p) => (p.group ?? 0) === group)
        .flatMap((p) =>
          parts(p.who === "b" ? b : a, p.pose.replace("{f}", String(frame)), p, p.fx ? "fx:" : `${p.who}:`, p.fx)
            .filter(({ z }) => (p.zmin == null || z >= p.zmin) && (p.zmax == null || z < p.zmax))
            .map((d) => ({ ...d, z: d.z + (p.zoff ?? 0) + (d.z >= 18 ? (p.zhead ?? 0) : 0) })),
        ),
    );
  return out;
}

/** The sleeper in a bed: the lying figure turned upright, cut below the shoulders (BED_* in client/src/fashion/playerView.ts). */
export function paintInBed(look: Look): Painted {
  const lying = paintLook(look, "sleep_0");
  // Origin = the player's position minus the feet offset used by `compare` (see `feetY` there).
  const out = { ...blank(120, 120, 60, 60 + FEET_Y), names: lying.names };
  for (let i = 0; i < lying.px.length; i++) {
    const [x, y] = [i % lying.w, Math.floor(i / lying.w)];
    if (x < 46 || lying.px[i]! < 0) continue;
    const to = (60 + 14 - (x - lying.ox) - 1) * 120 + 60 + 11 + (y - lying.oy);
    out.px[to] = lying.px[i]!;
    out.owner[to] = lying.owner[i]!;
  }
  return out;
}

/** FNV-1a over the pixels, the same as `__probe.hash` in the page. */
export function hashOf({ px }: Painted): number {
  let h = 0x811c9dc5;
  for (const c of px) h = Math.imul(h ^ c, 0x01000193);
  return h >>> 0;
}

/** Pixels per item that can be seen in a painted picture. */
export function visible(p: Painted): Map<string, number> {
  const out = new Map<string, number>();
  for (const o of p.owner) if (o >= 0) out.set(p.names[o]!, (out.get(p.names[o]!) ?? 0) + 1);
  return out;
}

// ---------------------------------------------------------------- The page

/** Feet below the player's position (client/src/scenes/characterArt.ts). */
export const FEET_Y = 16;
/** Half the size of the square taken from the screen. */
const REACH = 90;

export interface Shot {
  pose: string;
  textureKey: string;
  ready: boolean;
  look: Look;
  /** Where the player stands inside the square. */
  x: number;
  y: number;
  size: number;
  px: Int32Array;
}

/** Plain JS on purpose: it imports the game's own modules from the dev server, which Playwright must not rewrite. */
const PROBE = `
window.__probe = {
  composer: async () => (await import("/src/fashion/sceneFashion.ts")).fashionComposer(),
  hash(ctx, f) {
    const d = ctx.getImageData(f.x, f.y, f.w, f.h).data;
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ (d[i + 3] ? (d[i] << 16) | (d[i + 1] << 8) | d[i + 2] : -1), 0x01000193);
    return h >>> 0;
  },
  hashes(sheet, wanted) {
    const ctx = sheet.canvas.getContext("2d", { willReadFrequently: true });
    return Object.fromEntries(Object.entries(sheet.frames).filter(([n]) => !wanted || wanted.includes(n)).map(([n, f]) => [n, this.hash(ctx, f)]));
  },
  /** The finished picture behind a texture on screen. */
  async sheetOf(key, wanted) {
    const composer = await this.composer();
    for (const e of composer.entries.values()) if (e.sheet?.id === key) return this.hashes(e.sheet, wanted);
    return null;
  },
  async compose(jobs) {
    const composer = await this.composer();
    const out = [];
    for (const job of jobs) out.push(await new Promise((resolve) => {
      let handle;
      const done = (sheet) => {
        const result = { missing: sheet.missing, frames: this.hashes(sheet, job.wanted) };
        queueMicrotask(() => handle.release());
        resolve(result);
      };
      handle = job.kind ? composer.acquirePair(job.kind, job.a, job.b, done) : composer.acquire(job.look, "full", done);
    }));
    return out;
  },
  /** The square around each player as the game just drew it (read in the same frame, before the browser clears the canvas). */
  shots(ids, reach) {
    return new Promise((resolve) => requestAnimationFrame(() => {
      const g = window.__GAME__;
      const game = document.querySelector("#game canvas");
      const rect = game.getBoundingClientRect();
      resolve(ids.map((id) => {
        const r = g.playerRender(id);
        const at = r && g.worldToScreen(r.x, r.y);
        if (!at) return null;
        const X = (at.x - rect.left) * game.width / rect.width, Y = (at.y - rect.top) * game.height / rect.height;
        const [left, top] = [Math.round(X) - reach, Math.round(Y) - reach];
        const c = document.createElement("canvas");
        c.width = c.height = reach * 2;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(game, -left, -top);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let bytes = "";
        for (let i = 0; i < d.length; i += 4) bytes += String.fromCharCode(d[i], d[i + 1], d[i + 2]);
        return { pose: r.pose, textureKey: r.textureKey, ready: r.ready, look: r.look, x: X - left, y: Y - top, size: reach * 2, data: btoa(bytes) };
      }));
    }));
  },
  results: {},
  /** A FASHION message past the wardrobe; resolves with the server's answer. */
  ask(action) {
    const g = window.__GAME__;
    if (this.room !== g.room) {
      this.room = g.room;
      g.room.onMessage("fashion_result", (r) => { this.results[r.requestId]?.(r); });
    }
    const requestId = 1e6 + Math.floor(Math.random() * 1e9);
    return new Promise((resolve) => { this.results[requestId] = resolve; g.send("fashion", { ...action, requestId }); });
  },
};`;
export const addProbe = (page: Page) => page.addInitScript({ content: PROBE });

type Probe = {
  sheetOf(key: string, wanted?: string[]): Promise<Record<string, number> | null>;
  compose(jobs: unknown[]): Promise<{ missing: string[]; frames: Record<string, number> }[]>;
  shots(ids: string[], reach: number): Promise<(Omit<Shot, "px"> & { data: string })[]>;
  ask(action: unknown): Promise<{ ok: boolean; error?: string; wardrobe: { owned: string[]; look: Look } }>;
};
type Win = { __probe: Probe };

export const ask = (page: Page, action: unknown) => page.evaluate((a) => (window as unknown as Win).__probe.ask(a), action);
export const sheetOf = (page: Page, key: string, wanted?: string[]) =>
  page.evaluate(([k, w]) => (window as unknown as Win).__probe.sheetOf(k, w), [key, wanted] as const);

export type Job = { look: Look; wanted?: string[] } | { kind: PairKind; a: Look; b: Look };
/** Build sheets with the game's composer; returns the hash of every frame. */
export const compose = (page: Page, jobs: Job[]) => page.evaluate((j) => (window as unknown as Win).__probe.compose(j), jobs);

export async function shots(page: Page, ids: string[]): Promise<(Shot | null)[]> {
  const raw = await page.evaluate(([i, r]) => (window as unknown as Win).__probe.shots(i, r), [ids, REACH] as const);
  return raw.map((s) => {
    if (!s) return null;
    const bytes = Buffer.from(s.data, "base64");
    const px = new Int32Array(bytes.length / 3);
    for (let i = 0; i < px.length; i++) px[i] = bytes.readUIntBE(i * 3, 3);
    return { ...s, px };
  });
}

/** The colour overlay of the weather, as laid over every pixel. */
export interface Veil { color: number; alpha: number }
export const veilOf = (slot: number, indoors: boolean): Veil => {
  const w = WEATHER_LOOKS[weatherKey(slot)];
  return { color: w.tint, alpha: w.tintAlpha * (indoors ? 0.5 : 1) };
};

/** Largest difference per channel that still counts as the same colour (rounding of the overlay). */
const NEAR = 5;

export interface Match {
  /** Pixels painted, and how many of them are on the screen as they should be. */
  painted: number;
  same: number;
  /** The same per item. */
  items: Map<string, { painted: number; same: number }>;
}

/**
 * Compare a painted picture with the screen. `x` = sideways offset of the feet from the player's position, `reachY` =
 * how far up or down the figure may stand (seats move it). `behind` = a box from the feet that something held covers.
 */
export function compare(
  shot: Shot,
  want: Painted,
  veil: Veil,
  at: { x?: number; reachY?: number; behind?: { left: number; right: number; top: number; bottom: number } } = {},
): Match {
  const mix = (c: number, shift: number) => ((c >> shift) & 255) * (1 - veil.alpha) + ((veil.color >> shift) & 255) * veil.alpha;
  const points: { x: number; y: number; r: number; g: number; b: number; owner: number }[] = [];
  want.px.forEach((c, i) => {
    const [x, y] = [(i % want.w) - want.ox, Math.floor(i / want.w) - want.oy];
    const { behind } = at;
    if (behind && x >= behind.left && x <= behind.right && y >= behind.top && y <= behind.bottom) return;
    if (c >= 0) points.push({ x, y, r: mix(c, 16), g: mix(c, 8), b: mix(c, 0), owner: want.owner[i]! });
  });
  const isSame = (p: (typeof points)[number], dx: number, dy: number) => {
    const [X, Y] = [Math.round(shot.x + (at.x ?? 0)) + p.x + dx, Math.round(shot.y) + FEET_Y + p.y + dy];
    if (X < 0 || Y < 0 || X >= shot.size || Y >= shot.size) return false;
    const c = shot.px[Y * shot.size + X]!;
    return Math.abs(((c >> 16) & 255) - p.r) <= NEAR && Math.abs(((c >> 8) & 255) - p.g) <= NEAR && Math.abs((c & 255) - p.b) <= NEAR;
  };
  let best = { same: -1, dx: 0, dy: 0 };
  const reachY = at.reachY ?? 1;
  for (let dy = -reachY; dy <= reachY; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const same = points.reduce((n, p) => n + (isSame(p, dx, dy) ? 1 : 0), 0);
      if (same > best.same) best = { same, dx, dy };
    }
  const items: Match["items"] = new Map();
  for (const p of points) {
    const name = want.names[p.owner]!;
    const e = items.get(name) ?? { painted: 0, same: 0 };
    items.set(name, { painted: e.painted + 1, same: e.same + (isSame(p, best.dx, best.dy) ? 1 : 0) });
  }
  return { painted: points.length, same: best.same, items };
}

/** The items whose pixels are not on the screen: less than `share` of what should be seen of them (specks under 4 px are left out). */
export const wrongItems = (m: Match, share = 0.9): string[] =>
  [...m.items].filter(([, e]) => e.painted >= 4 && e.same < e.painted * share).map(([name, e]) => `${name} ${e.same}/${e.painted} px`);

/** Every item once, in as few looks as possible; hats, hair, wings and so on meet different clothes in each round. */
export function looksWithEveryItem(base: Look): Look[] {
  const of = (slot: string) => Object.values(FASHION_ITEMS).filter((i) => i.slot === slot && !i.npcOnly).map((i) => i.id);
  const [tops, bottoms, whole] = [of("ao"), of("quan"), of("bo")];
  const separate = Math.max(tops.length, bottoms.length);
  return Array.from({ length: separate + whole.length }, (_, i) => {
    const items: Look["items"] = i < separate ? { ao: tops[i % tops.length], quan: bottoms[i % bottoms.length] } : { bo: whole[i - separate] };
    for (const slot of ["toc", "giay", "mu", "kinh", "co", "lung", "duoi"] as const) {
      const list = of(slot);
      items[slot] = list[(i + Math.floor(i / list.length)) % list.length];
    }
    return { ...base, items };
  });
}
