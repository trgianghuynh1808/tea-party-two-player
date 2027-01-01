import "./map.css";
import type { Room } from "@colyseus/sdk";
import {
  FARM_GATE,
  LIVESTOCK_GATE,
  MINIGAME_GATE,
  Messages,
  POND_BUILDING,
  RESTAURANT_BUILDING,
  RESTAURANT_DOOR_X,
  SHOP_BUILDING,
  getDecorationDef,
  getHouse,
  houseBox,
  houseList,
  houseName,
  housesOf,
  travelBlockedReason,
  type MapPlace,
  type MapTravelMessage,
  type MapTravelResultEvent,
  type Rect,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { decorImageUrl } from "../../customCatalog";
import { MapArt } from "./mapArt";
import { MapFace } from "./MapFaces";
import { clamp, readMap, type DrawnAt } from "./MiniMap";
import { isIn, spaceKeyAt, spaceLabel, type Box, type MapSpace } from "./mapSpaces";

const FRAME_MS = 50;
const REFRESH_MS = 400;
/** No answer after this long: let the player try again. */
const ANSWER_MS = 6000;
const NOTE_MS = 3500;
/** More seats than this on a sheet: they stay off it until asked for. */
const SEATS_SHOWN = 10;
/** Smallest thing to press on the map (CSS px). */
const PRESS_PX = 36;
/** Room around what stands on the street (world px). */
const STREET_MARGIN = 70;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
const button = (className: string) => Object.assign(el("button", className), { type: "button" as const });

/** What the buildings of the street look like from outside, to cut out of its picture. */
const FRONTS: Record<string, Rect> = { shop: SHOP_BUILDING, restaurant: RESTAURANT_BUILDING, pond: POND_BUILDING, farm: FARM_GATE, livestock: LIVESTOCK_GATE, minigame: MINIGAME_GATE };

/** What the tabs show of the street; the other areas show themselves. */
const TAB_VIEWS: Record<string, Rect> = {
  yard: { left: -340, top: SHOP_BUILDING.top - 20, right: 400, bottom: SHOP_BUILDING.top + 490 },
  shop: { ...SHOP_BUILDING, left: SHOP_BUILDING.left - 6, right: SHOP_BUILDING.right + 6, bottom: SHOP_BUILDING.bottom + 40 },
  restaurant: { ...RESTAURANT_BUILDING, left: RESTAURANT_DOOR_X - 215, right: RESTAURANT_DOOR_X + 215, bottom: RESTAURANT_BUILDING.bottom + 20 },
};

interface Pin {
  place: MapPlace;
  button: HTMLButtonElement;
  name: HTMLElement;
}

/**
 * The big map: a tab for every area and bought house, its picture with everything one can go to, everybody in the room, and
 * the same places as a list. Pressing a place asks the server to bring the player there.
 */
export class MapPanel {
  readonly node = el("div", "map-overlay");
  private readonly tabs = el("div", "map-tabs");
  private readonly view = el("div", "map-view");
  private readonly stage = el("div", "map-stage");
  private readonly canvas = el("canvas");
  private readonly pinLayer = el("div", "map-pins");
  private readonly faceLayer = el("div", "map-faces");
  private readonly note = el("p", "map-note");
  private readonly people = el("div", "map-people");
  private readonly list = el("div", "map-list");
  private timer?: ReturnType<typeof setInterval>;
  private readonly resize = new ResizeObserver(() => this.render());

  private places: MapPlace[] = [];
  private spaces: MapSpace[] = [];
  private key = "";
  /** The part of the sheet on the stage. */
  private shown: Box = { x: 0, y: 0, width: 1, height: 1 };
  private seats = false;
  private listed = "";
  private painted = "";
  private refreshed = 0;
  private readonly faces = new Map<string, { onMap: MapFace; inList: MapFace; row: HTMLButtonElement; where: HTMLElement }>();
  /** The place we asked for and are waiting to get to. */
  private going?: { id: string; until: number };
  private noteUntil = 0;

  constructor(
    private readonly room: Room<BobaShopState>,
    private readonly art: MapArt,
    private readonly drawnAt: DrawnAt,
    /** The map is done: closed by the player, or they got where they wanted. */
    private readonly close: () => void,
  ) {
    this.node.id = "map-panel";
    this.node.setAttribute("role", "dialog");
    this.node.setAttribute("aria-modal", "true");
    this.node.setAttribute("aria-label", "Bản đồ");
    const card = el("div", "map-card");
    const left = el("div", "map-left");
    left.append(el("h2", "", "🗺️ Bản đồ"), this.tabs);
    this.pinLayer.setAttribute("role", "group");
    this.stage.append(this.canvas, this.pinLayer, this.faceLayer);
    this.note.setAttribute("aria-live", "polite");
    this.view.append(this.stage);
    const middle = el("div", "map-middle");
    middle.append(this.view, this.note);
    const right = el("div", "map-right");
    const shut = button("map-close");
    shut.textContent = "✕ Đóng";
    shut.setAttribute("aria-label", "Đóng bản đồ");
    shut.addEventListener("click", close);
    right.append(shut, this.people, this.list);
    card.append(left, middle, right);
    this.node.append(card);
    this.node.addEventListener("click", (e) => {
      if (e.target === this.node) close();
    });
    window.addEventListener("keydown", this.onKey);

    this.key = this.hereKey();
  }

  /** Once it is on the page. */
  start() {
    this.refresh();
    this.resize.observe(this.view);
    this.timer = setInterval(() => this.update(), FRAME_MS);
  }

  destroy() {
    clearInterval(this.timer);
    this.resize.disconnect();
    window.removeEventListener("keydown", this.onKey);
    for (const { onMap, inList } of this.faces.values()) for (const face of [onMap, inList]) face.remove();
    this.node.remove();
    this.art.keepOnly(this.hereKey()); // the little map's
  }

  /** ServerEvents.MapTravelResult. */
  arrived({ id, ok, reason }: MapTravelResultEvent) {
    if (this.going?.id !== id) return;
    this.stopGoing();
    if (ok) this.close();
    else this.say(reason || "Chưa tới được đó, thử lại nhé");
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") this.close();
  };

  private at(id: string) {
    return this.drawnAt(id) ?? this.room.state.players.get(id);
  }

  private hereKey(): string {
    const at = this.at(this.room.sessionId);
    return at ? spaceKeyAt(at, this.room.state) : "yard";
  }

  /** Servers from before the map can't bring anybody anywhere: it only shows the way then. */
  private get canTravel() {
    return this.room.state.mapTravel === true;
  }

  // ---------------------------------------------------------------- Keeping up with the room

  private update() {
    const now = performance.now();
    if (this.hereKey() === "minigame") return this.close();
    if (now - this.refreshed > REFRESH_MS) this.refresh();
    if (this.going && now > this.going.until) {
      this.stopGoing();
      this.say("Chưa tới được đó, thử lại nhé");
    }
    this.placeFaces();
  }

  private refresh() {
    this.refreshed = performance.now();
    const { places, spaces } = readMap(this.room.state);
    this.places = places;
    this.spaces = spaces;
    // The house on the map was sold.
    if (!spaces.some((s) => s.key === this.key)) this.key = "yard";
    const listed = JSON.stringify([this.key, this.seats, this.canTravel, places.map((p) => [p.id, p.label, p.x, p.y])]);
    if (listed !== this.listed) {
      this.listed = listed;
      this.renderTabs();
      this.renderList();
      this.render();
    } else {
      this.paint();
      this.paintTabs();
    }
    this.renderNote();
  }

  private open(key: string) {
    this.key = key;
    this.seats = false;
    this.refresh();
    this.list.scrollTop = 0;
  }

  // ---------------------------------------------------------------- Areas

  private readonly tabPictures = new Map<string, HTMLCanvasElement>();

  private renderTabs() {
    const keep = new Map([...this.tabs.children].map((tab) => [(tab as HTMLElement).dataset.key, tab as HTMLButtonElement]));
    this.tabs.replaceChildren(
      ...this.spaces.map((space) => {
        let tab = keep.get(space.key);
        if (!tab) {
          tab = button("map-tab");
          tab.dataset.key = space.key;
          const picture = Object.assign(el("canvas"), { width: 128, height: 88 });
          this.tabPictures.set(space.key, picture);
          tab.append(picture, el("span"));
          tab.addEventListener("click", () => this.open(space.key));
        }
        tab.lastElementChild!.textContent = this.labelOf(space);
        tab.setAttribute("aria-pressed", String(space.key === this.key));
        return tab;
      }),
    );
    for (const key of this.tabPictures.keys()) if (!this.spaces.some((s) => s.key === key)) this.tabPictures.delete(key);
    this.paintTabs();
    this.tabs.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /** On the map the picture tells the rest: short names. */
  private nameOf(place: MapPlace): string {
    if (place.kind === "entry") return "Lối vào";
    if (place.kind !== "door") return place.label;
    if (place.subject === "minigame") return "Mini game";
    const space = this.spaces.find((s) => s.key === (place.house === undefined ? place.subject : `house:${place.house}`));
    return space ? this.labelOf(space) : place.label;
  }

  /** A house is called what its places in the list are. */
  private labelOf(space: MapSpace) {
    return space.house === undefined ? space.label : houseName(houseList(housesOf(this.room.state)), space.house);
  }

  private paintTabs() {
    for (const space of this.spaces) {
      const canvas = this.tabPictures.get(space.key)!;
      if (canvas.dataset.drawn) continue;
      // Buildings from outside, places without a building as they are.
      const front = TAB_VIEWS[space.key];
      const from = front ? "yard" : space.area;
      const image = space.kind ? this.art.image(getHouse(space.kind)?.thumb ?? "") : this.art.base(from);
      if (!image) continue;
      canvas.dataset.drawn = "1";
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#84ba5a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (space.kind) {
        const scale = Math.min((canvas.width - 8) / image.width, (canvas.height - 8) / image.height);
        ctx.drawImage(image, (canvas.width - image.width * scale) / 2, (canvas.height - image.height * scale) / 2, image.width * scale, image.height * scale);
        continue;
      }
      const sheet = this.spaces.find((s) => s.key === from)!.box;
      const px = image.width / sheet.width;
      const aspect = canvas.width / canvas.height;
      const box = front ?? { left: sheet.x, top: sheet.y, right: sheet.x + sheet.height * aspect, bottom: sheet.y + sheet.height };
      const height = Math.min(box.bottom - box.top, (box.right - box.left) / aspect);
      const [x, y] = [(box.left + box.right - height * aspect) / 2, box.top];
      ctx.drawImage(image, (x - sheet.x) * px, (y - sheet.y) * px, height * aspect * px, height * px, 0, 0, canvas.width, canvas.height);
    }
  }

  // ---------------------------------------------------------------- The sheet and its places

  private get space(): MapSpace {
    return this.spaces.find((s) => s.key === this.key) ?? this.spaces[0];
  }

  /** Places of this sheet, as they are on the map. */
  private here(): MapPlace[] {
    return this.places.filter((p) => isIn(this.space, p) || (this.key === "yard" && p.area === "yard"));
  }

  private seatsShown(here: MapPlace[]) {
    return this.seats || here.filter((p) => p.kind === "seat").length <= SEATS_SHOWN;
  }

  private render() {
    const { clientWidth: width, clientHeight: height } = this.view;
    if (!width || !height || !this.spaces.length) return;
    const { box } = this.space;
    this.shown = this.key === "yard" ? this.streetView(box, width / height) : box;
    const scale = Math.min(width / this.shown.width, height / this.shown.height);
    this.stage.style.width = `${Math.floor(this.shown.width * scale)}px`;
    this.stage.style.height = `${Math.floor(this.shown.height * scale)}px`;
    this.painted = "";
    this.paint();
    this.renderPins(scale);
    this.placeFaces();
  }

  /** What there is on the street and in the yard, in the shape of the screen. */
  private streetView(box: Box, aspect: number): Box {
    const rects: Rect[] = Object.values(FRONTS).map((r) => ({ ...r, bottom: r.bottom + 120 }));
    for (const house of houseList(housesOf(this.room.state))) {
      const at = houseBox(house);
      if (at) rects.push({ ...at, bottom: at.bottom + 60 });
    }
    for (const p of this.here()) rects.push({ left: p.x, right: p.x, top: p.y, bottom: p.y });
    for (const id of this.room.state.players.keys()) {
      const at = this.at(id);
      if (at && spaceKeyAt(at, this.room.state) === "yard") rects.push({ left: at.x, right: at.x, top: at.y, bottom: at.y });
    }
    const left = Math.max(box.x, Math.min(...rects.map((r) => r.left)) - STREET_MARGIN);
    const right = Math.min(box.x + box.width, Math.max(...rects.map((r) => r.right)) + STREET_MARGIN);
    const bottom = Math.min(box.y + box.height, Math.max(...rects.map((r) => r.bottom)) + STREET_MARGIN);
    const width = Math.min(box.width, Math.max(right - left, (bottom - box.y) * aspect));
    const height = Math.min(box.height, Math.max(bottom - box.y, width / aspect));
    return { x: clamp((left + right - width) / 2, box.x, box.x + box.width - width), y: box.y, width, height };
  }

  private paint() {
    const { box } = this.space;
    const { canvas: sheet, scale, version } = this.art.sheet(this.space);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const [w, h] = [Math.round(this.stage.clientWidth * dpr), Math.round(this.stage.clientHeight * dpr)];
    const painted = `${this.key}|${version}|${w}x${h}`;
    if (!w || !h || painted === this.painted) return;
    this.painted = painted;
    Object.assign(this.canvas, { width: w, height: h });
    const ctx = this.canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const { x, y, width, height } = this.shown;
    ctx.drawImage(sheet, (x - box.x) * scale, (y - box.y) * scale, width * scale, height * scale, 0, 0, w, h);
  }

  /** What a place covers on the sheet (world px). */
  private extent(place: MapPlace): Rect {
    if (place.kind === "door") {
      const front = place.house === undefined ? FRONTS[place.subject ?? ""] : houseBox(houseList(housesOf(this.room.state))[place.house]);
      if (front) return { ...front, bottom: Math.max(front.bottom, place.box.bottom) };
    }
    if (place.kind === "entry") return { left: place.x - 45, right: place.x + 45, top: place.y - 20, bottom: place.y + 30 };
    if (place.kind === "dock") return { left: place.x - 440, right: place.x + 440, top: place.y - 40, bottom: place.y + 40 };
    if (place.kind === "bed" || place.kind === "seat") {
      const def = getDecorationDef(place.subject!);
      return { ...place.box, top: place.box.bottom - (def?.imageHeight ?? 40) };
    }
    if (place.kind === "station") return { ...place.box, top: place.box.top - 28 };
    if (place.kind === "workers") return { left: place.x - 65, right: place.x + 65, top: place.y - 70, bottom: place.y + 45 };
    return place.box;
  }

  private renderPins(scale: number) {
    const here = this.here();
    const seats = this.seatsShown(here);
    const pins: Pin[] = [];
    for (const place of here) {
      if (place.kind === "seat" && !seats) continue;
      const r = this.extent(place);
      const width = Math.max(PRESS_PX, (r.right - r.left) * scale);
      const height = Math.max(PRESS_PX, (r.bottom - r.top) * scale);
      const pin = button(`map-pin ${place.kind}`);
      pin.dataset.place = place.id;
      pin.setAttribute("aria-label", place.label);
      pin.title = place.label;
      pin.disabled = !this.canTravel;
      Object.assign(pin.style, {
        left: `${((r.left + r.right) / 2 - this.shown.x) * scale - width / 2}px`,
        top: `${((r.top + r.bottom) / 2 - this.shown.y) * scale - height / 2}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
      const name = el("span", "map-name", this.nameOf(place));
      // In a row of crates a name is hardly wider than its crate.
      if (place.kind === "station") name.style.maxWidth = `${Math.max(38, (r.right - r.left + 10) * scale)}px`;
      pin.append(name);
      pin.addEventListener("click", () => this.go(place));
      pins.push({ place, button: pin, name });
    }
    // Small things are pressed before the big ones they stand on.
    pins.sort((a, b) => b.button.offsetWidth - a.button.offsetWidth);
    this.pinLayer.replaceChildren(...pins.map((p) => p.button));
    this.placeNames(pins);
  }

  /** Names go where they cover no other one; those without room show when pointed at (the list has them all). */
  private placeNames(pins: Pin[]) {
    const [W, H] = [this.stage.clientWidth, this.stage.clientHeight];
    // Not under anybody's face either, as they stand now.
    const taken: Rect[] = [...this.room.state.players.keys()].flatMap((id) => {
      const at = this.at(id);
      if (!at || spaceKeyAt(at, this.room.state) !== this.key) return [];
      const [x, y] = [((at.x - this.shown.x) / this.shown.width) * W, ((at.y - this.shown.y) / this.shown.height) * H];
      return { left: x - 18, right: x + 18, top: y - 18, bottom: y + 32 };
    });
    const rank = ({ place }: Pin) => ["door", "dock", "barn", "land", "mill", "workers", "nest", "bed", "station", "entry", "seat"].indexOf(place.kind);
    for (const pin of [...pins].sort((a, b) => rank(a) - rank(b))) {
      const { button: b, name, place } = pin;
      const [left, top, width, height] = [b.offsetLeft, b.offsetTop, b.offsetWidth, b.offsetHeight];
      if (place.kind === "door") name.style.maxWidth = `${Math.max(width + 16, 96)}px`;
      const [w, h] = [name.offsetWidth, name.offsetHeight];
      const onSign = place.kind === "door" && place.house === undefined;
      const tops = onSign ? [height * 0.14 - h / 2, -h, height] : place.kind === "station" || place.kind === "land" || place.kind === "dock" ? [(height - h) / 2 + (place.kind === "station" ? height * 0.3 : 0), height - 2, -h + 2] : [height - 4, -h + 4, (height - h) / 2];
      let free: Rect | undefined;
      for (const dy of tops) {
        const x = clamp(left + (width - w) / 2, 2, W - w - 2);
        const y = clamp(top + dy, 2, H - h - 2);
        const box = { left: x, top: y, right: x + w, bottom: y + h };
        if (taken.some((t) => t.left < box.right && t.right > box.left && t.top < box.bottom && t.bottom > box.top)) continue;
        free = box;
        break;
      }
      name.classList.toggle("quiet", !free);
      const box = free ?? { left: clamp(left + (width - w) / 2, 2, W - w - 2), top: clamp(top - h, 2, H - h - 2) };
      if (free) taken.push(free);
      name.style.left = `${box.left - left}px`;
      name.style.top = `${box.top - top}px`;
    }
  }

  // ---------------------------------------------------------------- List

  private renderList() {
    const here = this.here();
    const count = new Map<string, number>();
    const total = (p: MapPlace) => here.filter((q) => q.kind === p.kind && q.label === p.label).length;
    const row = (place: MapPlace) => {
      const n = (count.get(place.label) ?? 0) + 1;
      count.set(place.label, n);
      const item = button("map-row");
      item.dataset.place = place.id;
      item.disabled = !this.canTravel;
      const picture = place.kind === "bed" || place.kind === "seat" ? getDecorationDef(place.subject!) : undefined;
      const url = picture?.views?.front ?? picture?.image;
      const image = url && this.art.image(url);
      if (image) {
        const icon = el("img");
        icon.src = image.src || decorImageUrl(url);
        icon.alt = "";
        item.append(icon);
      }
      item.append(el("span", "", total(place) > 1 ? `${place.label} ${n}` : place.label));
      item.addEventListener("click", () => this.go(place));
      return item;
    };
    const seats = here.filter((p) => p.kind === "seat");
    const rows: HTMLElement[] = here.filter((p) => p.kind !== "seat").map(row);
    if (seats.length > SEATS_SHOWN) {
      const more = button("map-row more");
      more.textContent = this.seats ? "▾ Ẩn chỗ ngồi" : `▸ Chỗ ngồi (${seats.length})`;
      more.setAttribute("aria-expanded", String(this.seats));
      more.addEventListener("click", () => {
        this.seats = !this.seats;
        this.refresh();
      });
      rows.push(more);
    }
    if (this.seatsShown(here)) rows.push(...seats.map(row));
    this.list.replaceChildren(...rows);
  }

  // ---------------------------------------------------------------- People

  private placeFaces() {
    const { state, sessionId } = this.room;
    const [W, H] = [this.stage.clientWidth, this.stage.clientHeight];
    for (const [id, player] of state.players) {
      let face = this.faces.get(id);
      if (!face) {
        const mine = id === sessionId;
        const row = button("map-person");
        const inList = new MapFace(mine);
        const where = el("small");
        const text = el("span");
        text.append(el("strong", "", mine ? "Bạn" : player.name), where);
        row.append(inList.el, text);
        row.addEventListener("click", () => {
          const at = this.at(id);
          const key = at && spaceKeyAt(at, state);
          if (key && this.spaces.some((s) => s.key === key)) this.open(key);
        });
        face = { onMap: new MapFace(mine, mine ? "Bạn" : player.name), inList, row, where };
        this.faces.set(id, face);
        if (mine) {
          this.faceLayer.append(face.onMap.el);
          this.people.prepend(row);
        } else {
          this.faceLayer.prepend(face.onMap.el);
          this.people.append(row);
        }
      }
      face.onMap.show(player);
      face.inList.show(player);
      const at = this.at(id) ?? player;
      const key = spaceKeyAt(at, state);
      const sheet = this.spaces.find((s) => s.key === key);
      const where = sheet ? this.labelOf(sheet) : spaceLabel(key, this.spaces);
      if (face.where.textContent !== where) face.where.textContent = where;
      face.onMap.el.hidden = key !== this.key;
      if (key !== this.key) continue;
      const x = clamp((at.x - this.shown.x) / this.shown.width, 0, 1) * W;
      const y = clamp((at.y - this.shown.y) / this.shown.height, 0, 1) * H;
      face.onMap.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    for (const [id, face] of this.faces) {
      if (state.players.has(id)) continue;
      face.onMap.remove();
      face.inList.remove();
      face.row.remove();
      this.faces.delete(id);
    }
  }

  // ---------------------------------------------------------------- Going there

  private blocked(): string | undefined {
    const me = this.room.state.players.get(this.room.sessionId);
    return me && travelBlockedReason(this.room.state.phase, me);
  }

  private go(place: MapPlace) {
    if (!this.canTravel || this.going) return;
    const reason = this.blocked();
    if (reason) return this.say(reason);
    this.going = { id: place.id, until: performance.now() + ANSWER_MS };
    this.node.classList.add("going");
    for (const b of this.node.querySelectorAll<HTMLElement>("[data-place]")) b.classList.toggle("chosen", b.dataset.place === place.id);
    this.noteUntil = 0;
    this.renderNote();
    this.room.send(Messages.MapTravel, { id: place.id } satisfies MapTravelMessage);
  }

  private stopGoing() {
    this.going = undefined;
    this.node.classList.remove("going");
    for (const b of this.node.querySelectorAll(".chosen")) b.classList.remove("chosen");
  }

  private say(text: string) {
    this.noteUntil = performance.now() + NOTE_MS;
    this.setNote(text, "bad");
    // Said again: shake again.
    this.note.style.animation = "none";
    void this.note.offsetWidth;
    this.note.style.animation = "";
  }

  private renderNote() {
    if (performance.now() < this.noteUntil) return;
    if (!this.canTravel) return this.setNote("", "");
    const going = this.going && this.places.find((p) => p.id === this.going!.id);
    if (going) return this.setNote(`Đang tới ${going.label}…`, "");
    const reason = this.blocked();
    this.setNote(reason ?? "Chạm vào nơi muốn tới là tới ngay", reason ? "wait" : "");
  }

  private setNote(text: string, tone: string) {
    if (this.note.textContent !== text) this.note.textContent = text;
    this.note.dataset.tone = tone;
  }
}
