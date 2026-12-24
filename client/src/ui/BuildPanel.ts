import { Callbacks, type Room } from "@colyseus/sdk";
import { BUILD_REFUND_RATE, buildTilesForSale, DECORATION_CATEGORIES, ERASE_TOOL, buildRotationCount, type BuildTileDef } from "@boba/shared";
import { propThumbnail } from "../scenes/YardView";
import { isTouchDevice } from "../input/TouchControls";
import { makeCatalogBar, makeCatalogTitle, type CatalogGroup } from "./DecorPanel";
import { addRotateBadge, makeRotateButton } from "./rotateUi";
import { decorImageUrl } from "../customCatalog";
import { markEventItem, watchEventItems, type EventGroup } from "../noelExtras/eventItems";
import type { BobaShopState } from "@boba/shared/schema";

/** game.events event: turn the prop being placed / the selected prop (⟳ button, build mode). */
export const BUILD_ROTATE = "build-rotate";

/** window event (detail: BuildPaletteDrag): the player pressed a furniture item in the panel, BuildController drags it. */
export const BUILD_PALETTE_DRAG = "build-palette-drag";
export interface BuildPaletteDrag {
  /** Build tile kind (`decor_<kind>`). */
  tool: string;
  pointerId: number;
  clientX: number;
  clientY: number;
}

/**
 * window event (cancelable, detail: pointer id): a card of the panel was pressed, before anything changes.
 * BuildController prevents it while another finger is dragging: the panel then ignores the press.
 */
export const BUILD_PANEL_PRESS = "build-panel-press";

/** Whether the panel may react to this press (no other drag in progress). */
const pressAllowed = (pointerId: number) =>
  window.dispatchEvent(new CustomEvent<number>(BUILD_PANEL_PRESS, { detail: pointerId, cancelable: true }));

const hex = (color: number) => "#" + color.toString(16).padStart(6, "0");

const GROUPS: { title: string; has: (def: BuildTileDef) => boolean }[] = [
  { title: "🟫 Sàn (kéo để lát kín vùng)", has: (d) => d.shape === "floor" },
  { title: "🧱 Tường & rào (kéo để vẽ khung)", has: (d) => d.shape === "wall" || d.shape === "fence" },
  { title: "🚪 Cửa (đặt lên 1 ô)", has: (d) => d.shape === "door" },
  { title: "🌳 Cây cối (bấm vào 1 ô)", has: (d) => d.group === "tree" },
  { title: "🪵 Đồ ngoài trời (bấm vào 1 ô)", has: (d) => d.group === "outdoor" },
  // Furniture shared with the decorate catalog, in its groups (rugs / wall art have no yard version).
  ...DECORATION_CATEGORIES.map((c) => ({
    title: `${c.title} (nội thất, kéo vào sân)`,
    has: (d: BuildTileDef) => d.group === "decor" && d.category === c.id,
  })),
];

/**
 * Build mode side panel: pick a material (or the eraser), then drag over the yard (BuildController).
 * No tool is picked to start with; pressing the selected tool again unpicks it, so the player can select /
 * move / rotate / sell placed props instead (same gestures as decorate mode).
 */
export class BuildPanel {
  private buttons = new Map<string, HTMLElement>();
  private selected = "";
  private moneyLabel: HTMLElement;
  private unsubscribers: (() => void)[] = [];

  constructor(
    root: HTMLElement,
    room: Room<BobaShopState>,
    private readonly onTool: (tool: string) => void,
    onRotate: () => void,
  ) {
    root.replaceChildren();
    this.moneyLabel = Object.assign(document.createElement("p"), { className: "decor-money" });
    const help = Object.assign(document.createElement("p"), {
      className: "hint",
      textContent:
        "Chọn vật liệu rồi kéo trên đất trống; nội thất thì kéo thẳng từ bảng vào một ô trống. Không chọn vật liệu nào thì bấm vật đã đặt để chọn, kéo để di chuyển, R/⟳ để xoay, kéo vào 🗑 hoặc Delete để bán. " +
        "Tường đứng trên sàn: lát sàn phủ cả các ô tường để sàn liền tới chân tường. " +
        "Tường chặn đường đi, nhớ đặt một ô Cửa để vào nhà. " +
        `Xây đè hoặc dùng Tẩy được hoàn ${BUILD_REFUND_RATE * 100}% tiền ô cũ. ` +
        (isTouchDevice()
          ? "Bấm nút 🚶 Đi lại trên màn hình để dùng joystick đi quanh sân, bấm 🔨 Xây tiếp để xây."
          : "Vẫn đi lại bằng WASD khi đang xây."),
    });
    const rotateBtn = makeRotateButton(onRotate);
    const list = Object.assign(document.createElement("div"), { className: "decor-list" });
    const groups: CatalogGroup[] = [];
    const eventGroups: Omit<EventGroup, "tab">[] = [];

    for (const group of GROUPS) {
      const defs = buildTilesForSale().filter(group.has);
      if (!defs.length) continue;
      const heading = Object.assign(document.createElement("h3"), { className: "build-group", textContent: group.title });
      list.append(heading);
      groups.push({ title: group.title, target: heading });
      const items: HTMLElement[] = [];
      eventGroups.push({ target: heading, items });
      for (const def of defs) {
        const price = def.shape === "prop" ? `$${def.price}` : `$${def.price}/ô`;
        const btn = this.makeButton(def.kind, def.label, price, hex(def.color), hex(def.accent), propThumbnail(def), !def.decor);
        if (!def.decor) btn.title = "Đặt lên một ô trống";
        addRotateBadge(btn, buildRotationCount(def) > 1);
        markEventItem(btn, def.event);
        list.append(btn);
        items.push(btn);
      }
    }
    const eraseTitle = Object.assign(document.createElement("h3"), { className: "build-group", textContent: "🧽 Dỡ bỏ" });
    const eraseBtn = this.makeButton(ERASE_TOOL, "Tẩy (kéo để dỡ)", "", "#ffffff", "#e63946");
    list.append(eraseTitle, eraseBtn);
    groups.push({ title: "🧽 Dỡ bỏ", target: eraseTitle });
    const bar = makeCatalogBar(rotateBtn, groups);
    const eraseTab = bar.tabs[bar.tabs.length - 1];
    // Guests build on the host's land with their own money, on empty cells only (no replacing, no eraser).
    const guestNote = Object.assign(document.createElement("p"), {
      className: "hint",
      hidden: true,
      textContent: `Bạn đang xây giúp ${room.state.hostName || "chủ phòng"}: tiền trừ vào ví của bạn, chỉ xây được trên ô trống (không xây đè, không dỡ).`,
    });

    const title = makeCatalogTitle(root, "🔨 Xây nhà", [guestNote, help]);
    root.append(title, this.moneyLabel, guestNote, help, bar.node, list);
    bar.attach();
    this.unsubscribers.push(bar.destroy);
    this.unsubscribers.push(watchEventItems(room, eventGroups.map((g, i) => ({ ...g, tab: bar.tabs[i] }))));

    const $ = Callbacks.get(room);
    this.unsubscribers.push(
      $.onAdd("players", (player, sessionId) => {
        if (sessionId !== room.sessionId) return;
        this.unsubscribers.push($.listen(player, "money", (money) => (this.moneyLabel.textContent = `💰 Ví của bạn có $${money}`)));
        this.unsubscribers.push(
          $.listen(player, "host", (host) => {
            guestNote.hidden = host;
            eraseTitle.hidden = eraseBtn.hidden = eraseTab.hidden = !host;
            if (!host && this.selected === ERASE_TOOL) this.select("");
          }),
        );
      }),
    );
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
  }

  private makeButton(tool: string, label: string, price: string, color: string, accent: string, image?: string, pixelArt = true): HTMLElement {
    const el = Object.assign(document.createElement("button"), { type: "button", className: "decor-item build-item" });
    let swatch: HTMLElement;
    if (image) {
      swatch = Object.assign(document.createElement("img"), { className: pixelArt ? "swatch-img pixel" : "swatch-img", loading: "lazy", src: decorImageUrl(image), alt: "" });
    } else {
      swatch = Object.assign(document.createElement("span"), { className: "swatch" });
      swatch.style.background = `linear-gradient(135deg, ${color} 60%, ${accent} 60%)`;
    }
    const name = Object.assign(document.createElement("span"), { className: "name", textContent: label });
    const cost = Object.assign(document.createElement("strong"), { textContent: price });
    el.append(swatch, name, cost);
    el.dataset.tool = tool;
    if (tool.startsWith("decor_")) {
      // Furniture: press and drag it onto an empty yard cell (no tool is picked), like the decorate catalog.
      el.title = "Kéo vào sân để mua và đặt";
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault(); // no text selection / native image drag
        if (!pressAllowed(e.pointerId)) return; // one drag at a time, like the decorate catalog
        this.select(""); // drop a picked tool: the drag replaces it
        window.dispatchEvent(new CustomEvent<BuildPaletteDrag>(BUILD_PALETTE_DRAG, { detail: { tool, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY } }));
      });
      this.buttons.set(tool, el);
      return el;
    }
    el.addEventListener("click", (e) => {
      if (!pressAllowed((e as PointerEvent).pointerId)) return;
      // Pressing the selected tool again unpicks it ("" = work on placed props instead).
      this.select(this.selected === tool ? "" : tool);
      el.blur(); // keep Space / WASD for the game
    });
    this.buttons.set(tool, el);
    return el;
  }

  private select(tool: string) {
    this.selected = tool;
    for (const [t, el] of this.buttons) el.classList.toggle("selected", t === tool);
    this.onTool(tool);
  }
}
