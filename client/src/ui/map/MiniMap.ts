import "./map.css";
import type { Room } from "@colyseus/sdk";
import { GamePhase, mapPlaces, mapWorldOf, type MapPlace } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { MapArt } from "./mapArt";
import { MapFace, playerColor } from "./MapFaces";
import { mapSpaces, spaceKeyAt, spaceLabel, type Box, type MapSpace } from "./mapSpaces";

/** Where a player is drawn right now (smooth), or undefined while they aren't. */
export type DrawnAt = (sessionId: string) => { x: number; y: number } | undefined;

/** World px across the little map, at most. */
const VIEW_WIDTH = 1250;
const FRAME_MS = 40;
/** How often it looks for new places and things built. */
const REFRESH_MS = 700;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });

/** Names on the sheets and everybody's places, as of now. */
export function readMap(state: BobaShopState): { places: MapPlace[]; spaces: MapSpace[] } {
  const places = mapPlaces(mapWorldOf(state));
  return { places, spaces: mapSpaces(places, state) };
}

/** The little map at the top of the side panel: what is around the player, and where the others are. Opens the big one. */
export class MiniMap {
  readonly node = el("button", "mini-map");
  private readonly canvas = el("canvas");
  private readonly faces = el("span", "map-faces");
  private readonly title = el("span", "mini-map-title");
  /** Who is somewhere else, a line each. */
  private readonly friend = el("span", "mini-map-friend");
  private listed = "";
  private readonly byId = new Map<string, MapFace>();
  private readonly timer: ReturnType<typeof setInterval>;
  private spaces: MapSpace[] = [];
  private refreshed = 0;
  private drawn = "";

  constructor(
    private readonly room: Room<BobaShopState>,
    private readonly art: MapArt,
    private readonly drawnAt: DrawnAt,
    open: () => void,
  ) {
    this.node.id = "mini-map";
    this.node.type = "button";
    this.node.title = "Mở bản đồ";
    this.node.setAttribute("aria-label", "Mở bản đồ");
    this.node.append(this.canvas, this.faces, this.title, this.friend, el("span", "mini-map-open", "🗺️ Bản đồ"));
    this.node.addEventListener("click", () => {
      this.node.blur(); // keep Space / WASD for the game
      open();
    });
    this.timer = setInterval(() => this.update(), FRAME_MS);
  }

  /** The catalog of Build / Decorate is open below it. */
  building = false;

  destroy() {
    clearInterval(this.timer);
    for (const face of this.byId.values()) face.remove();
    this.node.remove();
  }

  private update() {
    const state = this.room.state;
    const me = state?.players?.get(this.room.sessionId);
    if (!me) return;
    const at = this.drawnAt(this.room.sessionId) ?? me;
    const key = spaceKeyAt(at, state);
    // A climb fills the screen and its player can't go anywhere.
    this.node.hidden = key === "minigame";
    if (this.node.hidden) return;
    this.node.classList.toggle("slim", state.phase === GamePhase.Playing);
    this.node.classList.toggle("building", this.building);
    const now = performance.now();
    if (now - this.refreshed > REFRESH_MS) {
      this.refreshed = now;
      this.spaces = readMap(state).spaces;
    }
    const space = this.spaces.find((s) => s.key === key);
    const [width, height] = [this.node.clientWidth, this.node.clientHeight];
    if (!space || !width || !height) return;
    const view = viewAround(at, space.box, width / height);
    this.paint(space, view, width, height, now);
    this.title.textContent = spaceLabel(key, this.spaces);

    const elsewhere: { color: string; name: string; place: string }[] = [];
    for (const [id, player] of state.players) {
      const pos = id === this.room.sessionId ? at : this.drawnAt(id) ?? player;
      const there = spaceKeyAt(pos, state);
      const face = this.face(id);
      face.show(player);
      face.el.hidden = there !== key;
      if (there !== key) {
        elsewhere.push({ color: playerColor(player), name: player.name, place: spaceLabel(there, this.spaces) });
        continue;
      }
      // At the edge of the little map somebody further away on the same sheet still shows the way.
      const x = clamp(((pos.x - view.x) / view.width) * width, 9, width - 9);
      const y = clamp(((pos.y - view.y) / view.height) * height, 12, height - 8);
      face.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    for (const [id, face] of this.byId) {
      if (state.players.has(id)) continue;
      face.remove();
      this.byId.delete(id);
    }
    this.list(elsewhere);
  }

  private list(elsewhere: { color: string; name: string; place: string }[]) {
    const key = JSON.stringify(elsewhere);
    if (key === this.listed) return;
    this.listed = key;
    this.friend.hidden = !elsewhere.length;
    this.node.classList.toggle("crowded", elsewhere.length > 2);
    this.friend.replaceChildren(
      ...elsewhere.map(({ color, name, place }) => {
        const line = el("span", "mini-map-away");
        line.style.setProperty("--who", color);
        line.append(el("b", "", name), `: ${place}`);
        return line;
      }),
    );
  }

  private face(id: string): MapFace {
    let face = this.byId.get(id);
    if (!face) {
      const mine = id === this.room.sessionId;
      face = new MapFace(mine);
      this.byId.set(id, face);
      if (mine) this.faces.append(face.el);
      else this.faces.prepend(face.el);
    }
    return face;
  }

  private sheetAt = 0;
  private sheet?: { key: string; canvas: HTMLCanvasElement; scale: number; version: string };

  private paint(space: MapSpace, view: Box, width: number, height: number, now: number) {
    if (this.sheet?.key !== space.key || now - this.sheetAt > REFRESH_MS) {
      this.sheetAt = now;
      this.sheet = { key: space.key, ...this.art.sheet(space) };
    }
    const { canvas: sheet, scale, version } = this.sheet;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)];
    const drawn = `${space.key}|${Math.round(view.x * 2)}|${Math.round(view.y * 2)}|${w}x${h}|${version}`;
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h });
    const ctx = this.canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(sheet, (view.x - space.box.x) * scale, (view.y - space.box.y) * scale, view.width * scale, view.height * scale, 0, 0, w, h);
  }
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** The part of `box` to show, `aspect` wide, with `at` as near the middle as the edges allow. */
function viewAround(at: { x: number; y: number }, box: Box, aspect: number): Box {
  let width = Math.min(box.width, VIEW_WIDTH);
  let height = width / aspect;
  if (height > box.height) {
    height = box.height;
    width = height * aspect;
  }
  return {
    x: box.x + clamp(at.x - box.x - width / 2, 0, box.width - width),
    y: box.y + clamp(at.y - box.y - height * 0.6, 0, box.height - height),
    width,
    height,
  };
}
