import { Callbacks, type Room } from "@colyseus/sdk";
import {
  BUILD_REFUND_RATE,
  DECORATION_CATEGORIES,
  ERASE_TOOL,
  Messages,
  ServerEvents,
  buildRotationCount,
  buildTilesForSale,
  getHouse,
  houseDefOf,
  housePaid,
  houseRefund,
  houseSwapAmount,
  housesForSale,
  type Area,
  type BuildTileDef,
  type HouseAction,
  type HouseDef,
  type HouseResultEvent,
  formatMoneyFull,
} from "@boba/shared";
import { setMoney } from "./money";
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

/** window event (detail: HousePlaceRequest, none = stop): BuildController lets the host pick a spot for the house. */
export const HOUSE_PLACE = "house-place";
export interface HousePlaceRequest {
  action: "buy" | "move" | "swap";
  /** HouseDef id of the house to put down. */
  kind: string;
}

/** window event (detail: HousePlacing, none = stopped): the spot being picked changed. */
export const HOUSE_PLACING = "house-placing";
export interface HousePlacing extends HousePlaceRequest {
  /** Kind standing in the yard when this started ("" = none). */
  from: string;
  cx: number;
  cy: number;
  /** Why it can't stand there (player-facing), undefined when it can. */
  reason?: string;
}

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

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, textContent = "") =>
  Object.assign(document.createElement(tag), { className, textContent });

/** Write only what differs, so nothing is laid out again for the same text. */
const setText = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

const HOUSE_GROUP = "🏠 Nhà (mỗi sân một nhà)";
/** No answer to a house action after this long: let the player try again (the server refuses repeats). */
const HOUSE_ANSWER_MS = 6000;
const HOUSE_DONE_MS = 2600;

/**
 * The houses in the build panel, and the bar over the game that every purchase, move, swap and sale goes through:
 * it shows the price or refund and only its OK button sends the action.
 */
class HouseShop {
  readonly heading = el("h3", "build-group", HOUSE_GROUP);
  readonly list = el("div", "house-list");
  /** The group's tab (set by the panel). */
  tab?: HTMLElement;
  /**
   * The bar's parts live as long as the bar: only their text and `disabled` change. The spot is checked again every
   * moment, and a new button under a finger already pressing the old one would lose the click.
   */
  private readonly bar = el("div", "house-bar");
  private readonly barTitle = el("strong", "");
  private readonly barNote = el("span", "house-bar-note");
  private readonly barText = el("div", "house-bar-text");
  private readonly okBtn = this.barButton("ok", "", () => this.confirm());
  private readonly cancelBtn = this.barButton("cancel", "Huỷ", () => this.close());
  /** What the cards were made for; the same cards stay while it does (same reason as the bar's buttons). */
  private cardsKey = "";
  /** Bring what depends on the wallet up to date, one per buying card. */
  private walletUpdates: (() => void)[] = [];
  private area: Area = "yard";
  private host = false;
  private money = 0;
  private placing?: HousePlacing;
  /** Kind the player is asked about before selling. */
  private selling = "";
  private refusal = "";
  /** Action sent, waiting for its HouseResult. */
  private waiting?: { action: HouseAction; timer: ReturnType<typeof setTimeout> };
  private doneTimer?: ReturnType<typeof setTimeout>;
  private readonly unsubscribers: (() => void)[] = [];

  constructor(
    private readonly room: Room<BobaShopState>,
    /** Drop the picked material (on phones this also switches from walking to building). */
    private readonly clearTool: () => void,
  ) {
    this.bar.id = "house-bar";
    this.bar.setAttribute("role", "dialog");
    this.bar.hidden = true;
    this.barText.append(this.barTitle, this.barNote);
    document.getElementById("game-wrap")?.append(this.bar);
    window.addEventListener(HOUSE_PLACING, this.onPlacing);
    window.addEventListener("keydown", this.onKeyDown);
    const $ = Callbacks.get(room);
    this.unsubscribers.push(
      $.listen("house", (house) => {
        if (house) this.unsubscribers.push($.onChange(house, () => this.onHouseChanged()));
        this.onHouseChanged();
      }),
      room.onMessage(ServerEvents.HouseResult, (result: HouseResultEvent) => this.onResult(result)),
    );
    this.render();
  }

  destroy() {
    window.removeEventListener(HOUSE_PLACING, this.onPlacing);
    window.removeEventListener("keydown", this.onKeyDown);
    clearTimeout(this.waiting?.timer);
    clearTimeout(this.doneTimer);
    this.unsubscribers.forEach((off) => off());
    this.bar.remove();
  }

  setArea(area: Area) {
    this.area = area;
    if (area !== "yard") this.closeSale();
    this.render();
  }

  setHost(host: boolean) {
    this.host = host;
    this.render();
  }

  setMoney(money: number) {
    this.money = money;
    this.render();
    this.renderBar();
  }

  /** The player went on to something else: the question about selling is off. */
  closeSale() {
    if (!this.selling || this.waiting) return;
    this.selling = "";
    this.refusal = "";
    this.renderBar();
  }

  /** Esc answers the question about selling with no (Esc while picking a spot is BuildController's). */
  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Escape") this.closeSale();
  };

  private onPlacing = (e: Event) => {
    const next = (e as CustomEvent<HousePlacing | undefined>).detail;
    const moved = next?.cx !== this.placing?.cx || next?.cy !== this.placing?.cy;
    if (moved) this.refusal = "";
    this.placing = next;
    // Also without a spot: "nothing is being placed" is what the build mode says when it is turned off (Xong).
    this.closeSale();
    this.renderBar();
  };

  private onHouseChanged() {
    if (this.selling && !this.waiting && this.room.state.house.kind !== this.selling) this.closeSale();
    this.render();
  }

  // -------------------------------------------------------------- Cards

  private render() {
    const { house } = this.room.state;
    const hidden = !house?.enabled || this.area !== "yard";
    this.heading.hidden = this.list.hidden = hidden;
    if (this.tab) this.tab.hidden = hidden;
    const own = houseDefOf(house);
    const defs = hidden ? [] : housesForSale();
    if (!hidden && own && !defs.includes(own)) defs.unshift(own);
    const { hostName } = this.room.state;
    const key = JSON.stringify([defs.map((def) => def.id), own?.id, housePaid(house), this.host, hostName]);
    if (key !== this.cardsKey) {
      this.cardsKey = key;
      this.walletUpdates = [];
      this.list.replaceChildren(...defs.map((def) => this.card(def, own)));
      if (!hidden && !this.host) this.list.append(el("p", "house-note", `Chỉ ${hostName || "chủ phòng"} mua, dời hoặc bán được nhà.`));
    }
    this.walletUpdates.forEach((update) => update());
  }

  private card(def: HouseDef, own: HouseDef | undefined): HTMLElement {
    const card = el("div", def === own ? "house-card owned" : "house-card");
    card.dataset.house = def.id;
    let picture: HTMLElement;
    if (def.thumb) {
      picture = Object.assign(el("img", "house-thumb"), { loading: "lazy", src: decorImageUrl(def.thumb), alt: "" });
    } else {
      picture = el("span", "house-thumb drawn");
      picture.style.setProperty("--wall", hex(def.color));
      picture.style.setProperty("--roof", hex(def.roof));
    }
    const text = el("div", "house-text");
    const price = el("strong", "", "");
    setMoney(price, def.price);
    text.append(el("span", "name", def.label), price, el("span", "house-size", `${def.w}×${def.h} ô`));
    if (def === own) text.append(el("span", "house-owned", "✔ Nhà đang có"));
    card.append(picture, text);
    if (!this.host) return card;

    const actions = el("div", "house-actions");
    const button = (action: HouseAction["action"], label: string, run: () => void, cost = 0) => {
      const btn = Object.assign(el("button", `house-btn ${action}`, label), { type: "button" });
      btn.dataset.houseAction = action;
      btn.addEventListener("click", (e) => {
        btn.blur(); // keep Space / WASD for the game
        if (!pressAllowed((e as PointerEvent).pointerId) || this.waiting) return;
        run();
      });
      actions.append(btn);
      if (cost <= 0) return;
      const note = el("span", "house-missing");
      this.walletUpdates.push(() => {
        const missing = cost - this.money;
        btn.disabled = missing > 0;
        setText(note, `Thiếu ${formatMoneyFull(missing)}`);
        if (missing <= 0) note.remove();
        else if (!note.parentNode) text.append(note);
      });
    };
    if (def === own) {
      button("move", "Dời", () => this.pickSpot("move", def));
      button("sell", "Bán", () => this.askSale(def));
    } else if (own) {
      const amount = houseSwapAmount(own, def, housePaid(this.room.state.house));
      text.append(el("span", "house-swap", amount < 0 ? `Đổi: trả ${formatMoneyFull(-amount)}` : `Đổi: nhận ${formatMoneyFull(amount)}`));
      button("swap", "Đổi", () => this.pickSpot("swap", def), -amount);
    } else {
      button("buy", "Mua", () => this.pickSpot("buy", def), def.price);
    }
    card.append(actions);
    return card;
  }

  private pickSpot(action: HousePlaceRequest["action"], def: HouseDef) {
    this.closeSale();
    this.clearTool();
    window.dispatchEvent(new CustomEvent<HousePlaceRequest>(HOUSE_PLACE, { detail: { action, kind: def.id } }));
  }

  private askSale(def: HouseDef) {
    this.clearTool(); // also ends picking a spot
    this.selling = def.id;
    this.refusal = "";
    this.renderBar();
  }

  // -------------------------------------------------------------- Bar

  private renderBar() {
    if (this.doneTimer && (this.placing || this.selling)) {
      clearTimeout(this.doneTimer);
      this.doneTimer = undefined;
    }
    if (this.doneTimer) return; // showing the outcome
    const { placing } = this;
    const own = houseDefOf(this.room.state.house);
    const def = getHouse(placing?.kind ?? this.selling);
    this.bar.hidden = !def;
    if (!def) return;
    let title: string;
    let ok: string;
    let detail = "";
    let blocked = false;
    if (!placing) {
      title = `Bán ${def.label}, nhận lại ${formatMoneyFull(houseRefund(def, housePaid(this.room.state.house)))}?`;
      detail = "Nội thất trong nhà vẫn được giữ, mua nhà khác sẽ thấy lại.";
      ok = "Bán nhà";
    } else {
      const amount = placing.action === "buy" ? -def.price : placing.action === "swap" && own ? houseSwapAmount(own, def, housePaid(this.room.state.house)) : 0;
      if (placing.action === "buy") [title, ok] = [`Mua ${def.label}, trả ${formatMoneyFull(def.price)}?`, "Mua và đặt"];
      else if (placing.action === "move") [title, ok] = [`Dời ${def.label} tới đây? (miễn phí)`, "Dời tới đây"];
      else [title, ok] = [`Đổi sang ${def.label}, ${amount < 0 ? `trả thêm ${formatMoneyFull(-amount)}` : `nhận lại ${formatMoneyFull(amount)}`}?`, "Đổi nhà"];
      const poor = this.money + amount < 0;
      blocked = !!placing.reason || poor;
      detail = placing.reason ?? (poor ? "Không đủ tiền" : "Chạm hoặc kéo trên sân để chọn chỗ khác.");
    }
    const waiting = !!this.waiting;
    setText(this.barTitle, title);
    setText(this.barNote, waiting ? "Đang gửi..." : this.refusal || detail);
    this.barNote.classList.toggle("bad", !!this.refusal || (blocked && !!placing?.reason));
    setText(this.okBtn, ok);
    this.okBtn.disabled = blocked || waiting;
    this.cancelBtn.disabled = waiting;
    // Not there the first time and after an outcome was shown.
    if (this.okBtn.parentNode !== this.bar) this.bar.replaceChildren(this.barText, this.okBtn, this.cancelBtn);
  }

  private barButton(name: "ok" | "cancel", label: string, run: () => void) {
    const btn = Object.assign(el("button", `house-${name}`, label), { type: "button" });
    btn.dataset.houseBar = name;
    btn.addEventListener("click", () => {
      btn.blur(); // keep Space / WASD for the game
      run();
    });
    return btn;
  }

  private close() {
    this.selling = "";
    this.refusal = "";
    window.dispatchEvent(new CustomEvent(HOUSE_PLACE));
    this.renderBar();
  }

  /** The only place that sends a house action; one at a time. */
  private confirm() {
    if (this.waiting) return;
    const p = this.placing;
    if (p?.reason) return;
    let action: HouseAction;
    if (!p) action = { action: "sell", from: this.selling };
    else if (p.action === "move") action = { action: "move", cx: p.cx, cy: p.cy };
    else if (p.action === "buy") action = { action: "buy", kind: p.kind, cx: p.cx, cy: p.cy };
    else action = { action: "swap", from: p.from, kind: p.kind, cx: p.cx, cy: p.cy };
    const timer = setTimeout(() => {
      this.waiting = undefined;
      this.refusal = "Chưa thấy máy chủ trả lời, hãy thử lại";
      this.renderBar();
    }, HOUSE_ANSWER_MS);
    this.waiting = { action, timer };
    this.refusal = "";
    this.renderBar();
    this.room.send(Messages.HouseAction, action);
  }

  private onResult(result: HouseResultEvent) {
    if (!this.waiting || result.action !== this.waiting.action.action) return; // an answer we gave up on
    clearTimeout(this.waiting.timer);
    this.waiting = undefined;
    if (!result.ok) {
      this.refusal = result.reason ?? "Không làm được, hãy thử lại";
      return this.renderBar();
    }
    this.close();
    const money = result.amount < 0 ? `, −${formatMoneyFull(-result.amount)}` : result.amount > 0 ? `, +${formatMoneyFull(result.amount)}` : "";
    const done = { buy: "Đã mua nhà", move: "Đã dời nhà", swap: "Đã đổi nhà", sell: "Đã bán nhà" }[result.action];
    this.bar.replaceChildren(el("strong", "house-bar-done", `🏠 ${done}${money}`));
    this.bar.hidden = false;
    this.doneTimer = setTimeout(() => {
      this.doneTimer = undefined;
      this.renderBar();
    }, HOUSE_DONE_MS);
  }
}

/**
 * Build mode side panel: pick a material (or the eraser), then drag over the yard (BuildController).
 * No tool is picked to start with; pressing the selected tool again unpicks it, so the player can select /
 * move / rotate / sell placed props instead (same gestures as decorate mode).
 */
export class BuildPanel {
  private buttons = new Map<string, HTMLElement>();
  private selected = "";
  private moneyLabel: HTMLElement;
  private readonly houses: HouseShop;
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
    this.houses = new HouseShop(room, () => this.select(""));
    list.append(this.houses.heading, this.houses.list);
    groups.push({ title: HOUSE_GROUP, target: this.houses.heading });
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
        const price = formatMoneyFull(def.price) + (def.shape === "prop" ? "" : "/ô");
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
    this.houses.tab = bar.tabs[0];
    this.houses.setArea("yard");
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
        this.unsubscribers.push($.listen(player, "money", (money) => {
          setMoney(this.moneyLabel, money, "💰 Ví của bạn có ");
          this.houses.setMoney(money);
        }));
        this.unsubscribers.push(
          $.listen(player, "host", (host) => {
            guestNote.hidden = host;
            this.houses.setHost(host);
            eraseTitle.hidden = eraseBtn.hidden = eraseTab.hidden = !host;
            if (!host && this.selected === ERASE_TOOL) this.select("");
          }),
        );
      }),
    );
  }

  /** The local player walked into `area`: houses stand in the yard only, not in the garden. */
  setArea(area: Area) {
    this.houses.setArea(area);
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
    this.houses.destroy();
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
    this.houses.closeSale();
    this.selected = tool;
    for (const [t, el] of this.buttons) el.classList.toggle("selected", t === tool);
    this.onTool(tool);
  }
}
