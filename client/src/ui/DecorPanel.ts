import { Callbacks, type Room } from "@colyseus/sdk";
import { BUILD_REFUND_RATE, ERASE_TOOL, HOUSE_WALLS, HOUSE_WALLS_OFF, decorationsForSale, DECORATION_CATEGORIES, DECORATION_REFUND_RATE, rotationCount, type Area, type DecorationDef, formatMoneyFull } from "@boba/shared";
import { setMoney } from "./money";
import type { BobaShopState } from "@boba/shared/schema";
import { addRotateBadge, makeRotateButton } from "./rotateUi";
import { decorImageUrl } from "../customCatalog";
import { showPicture } from "../tet/tetPictures";
import { layoutRect } from "../forceLandscape";
import { HOUSE_WALL_SHEET, HOUSE_WALL_SHEET_SIZE, wallThumbBox } from "../scenes/houseWallArt";
import { HOUSE_WALL_TOOL, pickHouseWallTool } from "./houseWallTool";
import { markEventItem, watchEventItems, type EventGroup } from "../noelExtras/eventItems";

/** game.events event: the player started dragging a catalog item out of the panel. */
export const PALETTE_DRAG_START = "palette-drag-start";
/** game.events event: turn the piece being placed / the selected piece (⟳ button). */
export const DECOR_ROTATE = "decor-rotate";
/** window event: the player opened the pets group of the catalog (their moving artwork loads then). */
export const PETS_CATALOG_OPEN = "pets-catalog-open";
export interface PaletteDragStart {
  kind: string;
  pointerId: number;
  clientX: number;
  clientY: number;
}

const hex = (color: number) => "#" + color.toString(16).padStart(6, "0");

const WALLS_TITLE = "🧱 Tường ngăn";

/** Which catalog groups are expanded, remembered between visits (first group open by default). */
const OPEN_SECTIONS_KEY = "decor-open-sections";

function loadOpenSections(): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY) ?? "null");
    if (Array.isArray(saved)) return new Set(saved.filter((v): v is string => typeof v === "string"));
  } catch {
    // Corrupt value or storage unavailable: fall back to the default.
  }
  return new Set([DECORATION_CATEGORIES[0].id]);
}

function saveOpenSections(open: Set<string>) {
  try {
    localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify([...open]));
  } catch {
    // Private mode / storage full: the state just isn't remembered.
  }
}

/** One group of a catalog: `title` starts with the emoji its tab shows. */
export interface CatalogGroup {
  title: string;
  target: HTMLElement;
}

/**
 * Bar above a catalog (decorate and build panels): the ⟳ button plus one tab per group. On phones it sticks under
 * the panel header, and a tab scrolls the panel to its group (opening it); big screens only show the ⟳ button.
 */
export function makeCatalogBar(rotateBtn: HTMLElement, groups: CatalogGroup[]): { node: HTMLElement; tabs: HTMLButtonElement[]; attach: () => void; destroy: () => void } {
  const node = Object.assign(document.createElement("div"), { className: "catalog-bar" });
  const strip = Object.assign(document.createElement("div"), { className: "catalog-tabs" });
  let panel: HTMLElement | null = null;
  /** Scroll position a tab jumped to: its group stays the current one there, even if it is too short to reach the top. */
  let jumpedTo = -1;

  /** Bottom edge of the bar once it sticks under the header. */
  const stuckBottom = () => layoutRect(panel!.querySelector(".panel-header")!).bottom + layoutRect(node).height;
  const setCurrent = (index: number) => {
    tabs.forEach((tab, i) => tab.classList.toggle("active", i === index));
    const tab = tabs[index];
    if (tab) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  };
  const onScroll = () => {
    if (!panel || !node.offsetWidth || Math.abs(panel.scrollTop - jumpedTo) < 1) return;
    jumpedTo = -1;
    const line = stuckBottom() + 12;
    let current = Math.max(0, groups.findIndex(({ target }) => target.offsetWidth)); // the first one shown here
    groups.forEach(({ target }, i) => {
      if (target.offsetWidth && layoutRect(target).top <= line) current = i;
    });
    if (!tabs[current].classList.contains("active")) setCurrent(current);
  };
  const tabs = groups.map(({ title, target }, i) => {
    const tab = Object.assign(document.createElement("button"), {
      type: "button",
      className: i === 0 ? "catalog-tab active" : "catalog-tab",
      title,
      textContent: title.split(" ")[0],
    });
    tab.setAttribute("aria-label", title);
    tab.addEventListener("click", () => {
      tab.blur(); // keep Space / WASD for the game
      if (!panel) return;
      if (target instanceof HTMLDetailsElement) target.open = true;
      panel.scrollTop += layoutRect(target).top - stuckBottom() - 4;
      jumpedTo = panel.scrollTop;
      setCurrent(i);
    });
    return tab;
  });
  strip.append(...tabs);
  node.append(rotateBtn, strip);
  return {
    node,
    tabs,
    /** Call once the bar is in the page. */
    attach() {
      panel = node.closest<HTMLElement>(".side-panel");
      panel?.addEventListener("scroll", onScroll, { passive: true });
    },
    destroy: () => panel?.removeEventListener("scroll", onScroll),
  };
}

/**
 * Title of a catalog panel with its instructions. On phones they would fill the first screen, so they stay folded
 * behind the "?" next to the title; big screens show them as they are, without the button.
 */
export function makeCatalogTitle(root: HTMLElement, text: string, notes: HTMLElement[]): HTMLElement {
  const row = Object.assign(document.createElement("div"), { className: "catalog-title" });
  const title = Object.assign(document.createElement("h2"), { textContent: text });
  const btn = Object.assign(document.createElement("button"), { type: "button", className: "help-btn", textContent: "?", title: "Hướng dẫn" });
  btn.setAttribute("aria-label", "Hướng dẫn");
  const setOpen = (open: boolean) => {
    root.classList.toggle("help-open", open);
    btn.setAttribute("aria-expanded", String(open));
  };
  setOpen(false);
  btn.addEventListener("click", () => {
    setOpen(!root.classList.contains("help-open"));
    btn.blur(); // keep Space / WASD for the game
  });
  for (const note of notes) note.classList.add("catalog-help");
  row.append(title, btn);
  return row;
}

/**
 * "Tường ngăn" in the catalog: walls, the door and the eraser for the inside of a house. Like the materials of the yard's
 * Build panel: pressing one picks it (again: drops it), nothing is picked to start with, and HouseWallBuilder draws with it.
 */
class HouseWallTools {
  readonly section = document.createElement("details");
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly items = Object.assign(document.createElement("div"), { className: "decor-section-items" });
  private readonly offNote = Object.assign(document.createElement("p"), { className: "hint house-walls-off", hidden: true, textContent: `${HOUSE_WALLS_OFF}. Tường đã xây không mất.` });
  private picked = "";
  private area: Area = "shop";
  private host = false;

  constructor(
    private readonly room: Room<BobaShopState>,
    /** Told when the group appears or goes away. */
    private readonly onShown: (shown: boolean) => void,
  ) {
    const { section, items } = this;
    section.className = "decor-section house-walls";
    section.open = true;
    section.hidden = true;
    const summary = document.createElement("summary");
    summary.append(Object.assign(document.createElement("span"), { textContent: WALLS_TITLE }));
    for (const def of HOUSE_WALLS) items.append(this.button(def.kind, def.label, `${formatMoneyFull(def.price)}/ô`, wallThumb(def.kind)));
    const eraser = Object.assign(document.createElement("span"), { className: "swatch-wall", textContent: "🧽" });
    items.append(this.button(ERASE_TOOL, "Tẩy (kéo để dỡ)", "", eraser));
    section.append(summary, this.offNote, items);
    window.addEventListener(HOUSE_WALL_TOOL, this.onTool);
    room.onStateChange(this.update);
  }

  setArea(area: Area) {
    this.area = area;
    if (this.picked) pickHouseWallTool("");
    this.update();
  }

  /** Guests build on empty cells only, without the eraser, like in the yard. */
  setHost(host: boolean) {
    this.host = host;
    this.buttons.get(ERASE_TOOL)!.hidden = !host;
    if (!host && this.picked === ERASE_TOOL) pickHouseWallTool("");
  }

  destroy() {
    window.removeEventListener(HOUSE_WALL_TOOL, this.onTool);
    this.room.onStateChange.remove(this.update);
  }

  /** Not there on older servers. While the other player's version doesn't know the walls, a note says why nothing can be built. */
  private update = () => {
    const { houses } = this.room.state;
    const off = !houses?.wallsOn;
    if (off !== this.items.hidden) {
      this.items.hidden = off;
      this.offNote.hidden = !off;
      if (off && this.picked) pickHouseWallTool("");
    }
    const shown = this.area === "house" && !!houses?.enabled;
    if (shown !== this.section.hidden) return;
    this.section.hidden = !shown;
    if (!shown && this.picked) pickHouseWallTool("");
    this.onShown(shown);
  };

  private onTool = (e: Event) => {
    this.picked = (e as CustomEvent<string>).detail;
    for (const [tool, el] of this.buttons) {
      el.classList.toggle("selected", tool === this.picked);
      el.setAttribute("aria-pressed", String(tool === this.picked));
    }
  };

  private button(tool: string, label: string, price: string, picture: HTMLElement) {
    const el = Object.assign(document.createElement("button"), { type: "button", className: "decor-item build-item" });
    el.append(picture, Object.assign(document.createElement("span"), { className: "name", textContent: label }), Object.assign(document.createElement("strong"), { textContent: price }));
    el.dataset.houseWall = tool;
    el.setAttribute("aria-pressed", "false");
    el.addEventListener("click", () => {
      pickHouseWallTool(this.picked === tool ? "" : tool);
      el.blur(); // keep Space / WASD for the game
    });
    this.buttons.set(tool, el);
    return el;
  }
}

/** Cut out of the game's picture of the walls, at half its size. */
function wallThumb(kind: string): HTMLElement {
  const { x, y, width, height } = wallThumbBox(kind);
  const el = Object.assign(document.createElement("span"), { className: "swatch-wall" });
  const { style } = el;
  style.width = `${width / 2}px`;
  style.height = `${height / 2}px`;
  style.backgroundImage = `url("${import.meta.env.BASE_URL}${HOUSE_WALL_SHEET}")`;
  style.backgroundSize = `${HOUSE_WALL_SHEET_SIZE.width / 2}px ${HOUSE_WALL_SHEET_SIZE.height / 2}px`;
  style.backgroundPosition = `${-x / 2}px ${-y / 2}px`;
  return el;
}

/**
 * Furniture catalog shown in the side panel while decorating.
 * Press on an item and drag it into the shop to buy & place it (handled by ShopScene).
 */
export class DecorPanel {
  private items: { el: HTMLElement; price: number }[] = [];
  private moneyLabel: HTMLElement;
  private readonly help: HTMLElement;
  private readonly walls: HouseWallTools;
  private unsubscribers: (() => void)[] = [];

  constructor(
    root: HTMLElement,
    room: Room<BobaShopState>,
    onDragStart: (event: PaletteDragStart) => void,
    onRotate: () => void,
  ) {
    root.replaceChildren();
    this.moneyLabel = document.createElement("p");
    this.moneyLabel.className = "decor-money";
    // Guests help the host decorate: they pay for new pieces from their own wallet; sell refunds go to the host.
    const guestNote = Object.assign(document.createElement("p"), {
      className: "hint",
      hidden: true,
      textContent: `Bạn đang trang trí giúp ${room.state.hostName || "chủ phòng"}: tiền mua trừ vào ví của bạn, tiền bán hoàn về ví chủ phòng.`,
    });
    const help = (this.help = document.createElement("p"));
    help.className = "hint";

    const title = makeCatalogTitle(root, "🪑 Trang trí", [guestNote, help]);
    const rotateBtn = makeRotateButton(onRotate);

    const list = document.createElement("div");
    list.className = "decor-list";
    // One collapsible group per category; items without a category go to a last "Khác" group.
    const open = loadOpenSections();
    const groups = [...DECORATION_CATEGORIES, { id: "other", title: "📦 Khác" }];
    const sections: CatalogGroup[] = [];
    const eventGroups: Omit<EventGroup, "tab">[] = [];
    this.walls = new HouseWallTools(room, (shown) => {
      const [wallTab, ...others] = bar.tabs;
      if (shown) others[0].before(wallTab);
      else wallTab.remove();
      others.forEach((tab, i) => tab.classList.toggle("active", !shown && i === 0));
      wallTab.classList.toggle("active", shown);
    });
    list.append(this.walls.section);
    sections.push({ title: WALLS_TITLE, target: this.walls.section });
    for (const group of groups) {
      const defs = decorationsForSale().filter((d) => (d.category ?? "other") === group.id);
      if (defs.length === 0) continue;
      const section = document.createElement("details");
      section.className = "decor-section";
      section.open = open.has(group.id);
      const summary = document.createElement("summary");
      const name = document.createElement("span");
      name.textContent = group.title;
      const count = document.createElement("span");
      count.className = "decor-section-count";
      count.textContent = String(defs.length);
      summary.append(name, count);
      const items = document.createElement("div");
      items.className = "decor-section-items";
      for (const def of defs) this.addItem(items, def, onDragStart);
      section.append(summary, items);
      section.addEventListener("toggle", () => {
        if (section.open) open.add(group.id);
        else open.delete(group.id);
        saveOpenSections(open);
        // Not for a group merely remembered as open while the panel is hidden.
        if (section.open && group.id === "pets" && section.offsetParent) window.dispatchEvent(new Event(PETS_CATALOG_OPEN));
      });
      list.append(section);
      sections.push({ title: group.title, target: section });
      eventGroups.push({ target: section, items: [...items.children] as HTMLElement[], count });
    }

    const bar = makeCatalogBar(rotateBtn, sections);
    root.append(title, this.moneyLabel, guestNote, help, bar.node, list);
    bar.attach();
    bar.tabs[0].remove(); // the walls: in a house only
    bar.tabs[0].classList.remove("active");
    bar.tabs[1]?.classList.add("active");
    this.setArea("shop");
    this.unsubscribers.push(bar.destroy, () => this.walls.destroy());
    this.unsubscribers.push(watchEventItems(room, eventGroups.map((g, i) => ({ ...g, tab: bar.tabs[i + 1] }))));

    const $ = Callbacks.get(room);
    // Furniture bought here is paid from the buyer's own wallet (host or guest helping out).
    this.unsubscribers.push(
      $.onAdd("players", (player, sessionId) => {
        if (sessionId !== room.sessionId) return;
        this.unsubscribers.push($.listen(player, "money", (money) => this.updateMoney(money)));
        this.unsubscribers.push($.listen(player, "host", (host) => {
          guestNote.hidden = host;
          this.walls.setHost(host);
        }));
      }),
    );
  }

  /** The player's house is decorated like the tea shop and the restaurant, but no customers come there. */
  setArea(area: Area) {
    this.walls.setArea(area);
    const place = area === "house" ? "nhà" : "quán";
    this.help.textContent =
      `Kéo đồ vào ${place} để mua. Kéo đồ trong ${place} để di chuyển, kéo vào 🗑 để bán lại ${DECORATION_REFUND_RATE * 100}%. ` +
      "Bấm R (hoặc ⟳) để xoay món đang kéo / vừa chọn; món có ⟳ xoay được." +
      (area === "house"
        ? ` Tường ngăn: chọn loại tường rồi kéo trên sàn để vẽ, cửa đặt lên một ô của tường ngang, Esc hoặc bấm lại để bỏ chọn; xây đè hoặc tẩy được hoàn ${BUILD_REFUND_RATE * 100}%.`
        : " Khách chỉ ngồi ghế/đôn đặt sát Bàn khách (để được mang nước ra bàn).");
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
  }

  private addItem(list: HTMLElement, def: DecorationDef, onDragStart: (event: PaletteDragStart) => void) {
    const el = document.createElement("div");
    el.className = "decor-item";
    el.title = `Kéo vào phòng để mua ${def.label}`;
    let swatch: HTMLElement;
    if (def.image) {
      const img = document.createElement("img");
      img.className = "swatch-img";
      showPicture(img, decorImageUrl(def.image), !!def.event); // nothing is fetched for a hidden card
      img.alt = "";
      img.draggable = false;
      swatch = img;
    } else {
      swatch = document.createElement("span");
      swatch.className = `swatch ${def.shape}`;
      swatch.style.background = hex(def.color);
    }
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = def.label;
    const price = document.createElement("strong");
    price.textContent = formatMoneyFull(def.price);
    el.append(swatch, name, price);
    addRotateBadge(el, rotationCount(def) > 1);
    markEventItem(el, def.event);

    el.addEventListener("pointerdown", (e) => {
      if (el.classList.contains("disabled")) return;
      e.preventDefault(); // no text selection / native image drag
      onDragStart({ kind: def.kind, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY });
    });
    list.append(el);
    this.items.push({ el, price: def.price });
  }

  private updateMoney(money: number) {
    setMoney(this.moneyLabel, money, "💰 Ví của bạn có ");
    for (const { el, price } of this.items) el.classList.toggle("disabled", money < price);
  }
}
