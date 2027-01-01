import { Callbacks, type Room } from "@colyseus/sdk";
import {
  BUILD_REFUND_RATE,
  DECORATION_CATEGORIES,
  ERASE_TOOL,
  Messages,
  MAX_HOUSES,
  ServerEvents,
  buildRotationCount,
  buildTilesForSale,
  freeHouseSlot,
  furnitureOutside,
  houseWallRefund,
  houseWallsOf,
  houseWallsOutside,
  houseRoom,
  getHouse,
  houseDefOf,
  houseList,
  housePaid,
  houseRefund,
  housesOf,
  refundFor,
  houseSlotAt,
  houseSwapAmount,
  housesForSale,
  type Area,
  type BuildTileDef,
  type HouseAction,
  type HouseDef,
  type HouseResultEvent,
  formatMoneyFull,
} from "@boba/shared";
import { setMoney, setPrice } from "./money";
import { houseTradeText } from "./houseTradeText";
import { propThumbnail } from "../scenes/YardView";
import { isTouchDevice } from "../input/TouchControls";
import { makeCatalogBar, makeCatalogTitle, type CatalogGroup } from "./DecorPanel";
import { addRotateBadge, makeRotateButton } from "./rotateUi";
import { decorImageUrl } from "../customCatalog";
import { showPicture } from "../tet/tetPictures";
import { layoutRect } from "../forceLandscape";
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
  /** Which house (0 = the first one). */
  slot: number;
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

/** window event: Esc in the yard puts the picked material down (from BuildController, which draws with it). */
export const BUILD_TOOL_DROP = "build-tool-drop";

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

const HOUSE_GROUP = `🏠 Nhà (tối đa ${MAX_HOUSES} nhà mỗi sân)`;
/** Servers from before several houses. */
const ONE_HOUSE_GROUP = "🏠 Nhà (mỗi sân một nhà)";
/** Call `changed` when a house of state.houses or the furniture changes. Servers with one house have no state.houses. */
function onHouses(room: Room<BobaShopState>, changed: () => void): () => void {
  const seen = () => {
    const { houses, decorations } = room.state;
    if (!houses?.enabled) return "";
    // Also where the furniture stands: that decides what a smaller house has no room for.
    const pieces = [...(decorations ?? [])].flatMap((d) => (houseSlotAt(d) === undefined ? [] : `${d.kind},${d.x},${d.y},${d.rotation}`));
    return [...houses.list].map((h) => `${h.kind},${h.cx},${h.cy},${h.paid}`).join() + houses.rooms + pieces.join(";") + [...(houses.walls?.entries() ?? [])];
  };
  let last = seen();
  const check = () => {
    const now = seen();
    if (now === last) return;
    last = now;
    changed();
  };
  room.onStateChange(check);
  return () => room.onStateChange.remove(check);
}

/** What a smaller house has no room for, in words ("" = nothing). */
const notFitting = (pieces: number, walls: number) => [pieces && `${pieces} món nội thất`, walls && `${walls} ô tường`].filter(Boolean).join(" và ");

/** No answer to a house action after this long: let the player try again (the server refuses repeats). */
const HOUSE_ANSWER_MS = 6000;
const HOUSE_DONE_MS = 2600;

/**
 * The houses in the build panel (the host's own ones first, then the ones for sale), and the bar over the game that every
 * purchase, move, swap and sale goes through: it shows the price or refund and only its OK button sends the action.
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
  /** The house the player is asked about before selling. */
  private selling?: { slot: number; kind: string };
  /** "Đổi" was pressed on this house: the catalog shows what it can be swapped for. */
  private swapping?: { slot: number; kind: string };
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
      // The rows of state.houses, and the furniture a smaller house has no room for (undefined on servers with one house).
      onHouses(room, () => this.onHouseChanged()),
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
    if (area !== "yard") {
      this.closeSale();
      this.swapping = undefined;
    }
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
    this.selling = undefined;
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
    const gone = (at?: { slot: number; kind: string }) => !!at && this.houses()[at.slot]?.kind !== at.kind;
    if (gone(this.swapping)) this.swapping = undefined;
    if (gone(this.selling) && !this.waiting) this.closeSale();
    this.render();
  }

  /** The server knows several houses, so actions name their slot. */
  private get several() {
    return !!this.room.state.houses?.enabled;
  }

  private houses() {
    return houseList(housesOf(this.room.state));
  }

  /** What putting `def` into `slot` does to the wallet, with the furniture and walls it has no room for (sold by the server). */
  private quote(slot: number, def: HouseDef) {
    const own = this.houses()[slot];
    const from = houseDefOf(own);
    const { decorations } = this.room.state;
    const sold = this.several && decorations ? furnitureOutside(decorations, slot, def.id) : [];
    const walls = houseWallsOf(housesOf(this.room.state));
    const down = walls ? houseWallsOutside(walls.entries(), houseRoom(slot, def.id)) : [];
    const refund = sold.reduce((sum, piece) => sum + refundFor(piece.def), 0) + down.reduce((sum, wall) => sum + houseWallRefund(wall.def), 0);
    return { amount: (from ? houseSwapAmount(from, def, housePaid(own)) : -def.price) + refund, count: sold.length, walls: down.length, refund };
  }

  // -------------------------------------------------------------- Cards

  private render() {
    const { house, hostName } = this.room.state;
    const hidden = !house?.enabled || this.area !== "yard";
    this.heading.hidden = this.list.hidden = hidden;
    if (this.tab) this.tab.hidden = hidden;
    if (hidden) return;
    setText(this.heading, this.several ? HOUSE_GROUP : ONE_HOUSE_GROUP);
    const own = this.houses().flatMap((h, slot) => (h ? [{ slot, def: houseDefOf(h)! }] : []));
    // With room for one house only, the others in the catalog are what it can be swapped for.
    const swapping = this.several ? this.swapping : own[0] && { slot: 0, kind: own[0].def.id };
    const free = this.several ? freeHouseSlot(housesOf(this.room.state)) : 0;
    const defs = housesForSale().filter((def) => def.id !== swapping?.kind);
    const amounts = swapping && defs.map((def) => this.quote(swapping.slot, def).amount);
    const key = JSON.stringify([this.several, own.map(({ slot, def }) => [slot, def.id]), swapping, free, amounts, this.host, hostName]);
    if (key !== this.cardsKey) {
      this.cardsKey = key;
      this.walletUpdates = [];
      const cards = own.map(({ slot, def }) => this.ownCard(def, slot, swapping?.slot === slot));
      const note = !this.host
        ? `Chỉ ${hostName || "chủ phòng"} mua, dời hoặc bán được nhà.`
        : this.several && swapping
          ? `Chọn nhà mới để đổi ${getHouse(swapping.kind)!.label}:`
          : free === undefined
            ? `Đã đủ ${MAX_HOUSES} nhà. Muốn nhà khác thì đổi hoặc bán một nhà đang có.`
            : "";
      if (note) cards.push(el("p", "house-note", note));
      this.list.replaceChildren(...cards, ...defs.map((def) => this.saleCard(def, swapping?.slot, free)));
    }
    this.walletUpdates.forEach((update) => update());
  }

  private card(def: HouseDef, className: string) {
    const card = el("div", className);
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
    text.append(el("span", "name", def.label));
    card.append(picture, text);
    const actions = el("div", "house-actions");
    /** `cost` > 0: off while the wallet is short of it. */
    const button = (action: HouseAction["action"], label: string, run: () => void, cost = 0) => {
      const btn = Object.assign(el("button", `house-btn ${action}`, label), { type: "button" });
      btn.dataset.houseAction = action;
      btn.addEventListener("click", (e) => {
        btn.blur(); // keep Space / WASD for the game
        if (!pressAllowed((e as PointerEvent).pointerId) || this.waiting) return;
        run();
      });
      if (!actions.parentNode) card.append(actions);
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
    return { card, text, button };
  }

  /** A house standing in the yard. */
  private ownCard(def: HouseDef, slot: number, swapping: boolean): HTMLElement {
    const { card, text, button } = this.card(def, "house-card owned");
    card.dataset.slot = String(slot);
    text.append(el("span", "house-owned", this.several ? `✔ Nhà số ${slot + 1}` : "✔ Nhà đang có"));
    if (!this.host) return card;
    button("move", "Dời", () => this.pickSpot("move", def, slot));
    if (this.several) {
      button("swap", swapping ? "Thôi đổi" : "Đổi", () => {
        this.close();
        this.swapping = swapping ? undefined : { slot, kind: def.id };
        this.render();
        if (this.swapping) this.showCatalog();
      });
    }
    button("sell", "Bán", () => this.askSale(def, slot));
    return card;
  }

  /** Scroll to what the house can be swapped for: with several houses it is below the screen on phones. */
  private showCatalog() {
    const panel = this.list.closest<HTMLElement>(".side-panel");
    const note = this.list.querySelector(".house-note");
    const bar = panel?.querySelector(".catalog-bar");
    const header = panel?.querySelector(".panel-header");
    if (!panel || !note || !bar || !header) return;
    // The panel's header and the tabs stick to its top.
    const covered = layoutRect(header).bottom + layoutRect(bar).height + 8;
    panel.scrollTop += Math.max(0, layoutRect(note).top - covered);
  }

  /** A house of the catalog: to buy into the slot `free`, or to swap the house in the slot `swap` for. */
  private saleCard(def: HouseDef, swap: number | undefined, free: number | undefined): HTMLElement {
    const { card, text, button } = this.card(def, "house-card");
    const price = el("strong", "", "");
    setPrice(price, def.price);
    text.append(price, el("span", "house-size", `${def.w}×${def.h} ô`));
    if (!this.host) return card;
    if (swap !== undefined) {
      const { amount } = this.quote(swap, def);
      text.append(el("span", "house-swap", `Đổi: ${houseTradeText(amount)}`));
      button("swap", "Đổi", () => this.pickSpot("swap", def, swap), -amount);
    } else if (free !== undefined) {
      button("buy", "Mua", () => this.pickSpot("buy", def, free), -this.quote(free, def).amount);
    }
    return card;
  }

  private pickSpot(action: HousePlaceRequest["action"], def: HouseDef, slot: number) {
    this.closeSale();
    this.clearTool();
    window.dispatchEvent(new CustomEvent<HousePlaceRequest>(HOUSE_PLACE, { detail: { action, slot, kind: def.id } }));
  }

  private askSale(def: HouseDef, slot: number) {
    this.clearTool(); // also ends picking a spot
    this.selling = { slot, kind: def.id };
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
    const def = getHouse(placing?.kind ?? this.selling?.kind);
    this.bar.hidden = !def;
    if (!def) return;
    let title: string;
    let ok: string;
    let detail = "";
    let blocked = false;
    if (!placing) {
      title = `Bán ${def.label}, nhận lại ${formatMoneyFull(houseRefund(def, housePaid(this.houses()[this.selling!.slot])))}?`;
      detail = "Nội thất trong nhà vẫn được giữ, mua nhà khác sẽ thấy lại.";
      ok = "Bán nhà";
    } else {
      const { amount, count, walls, refund } = placing.action === "move" ? { amount: 0, count: 0, walls: 0, refund: 0 } : this.quote(placing.slot, def);
      if (placing.action === "buy") [title, ok] = [`Mua ${def.label}, ${houseTradeText(amount)}?`, "Mua và đặt"];
      else if (placing.action === "move") [title, ok] = [`Dời ${def.label} tới đây? (miễn phí)`, "Dời tới đây"];
      else [title, ok] = [`Đổi sang ${def.label}, ${houseTradeText(amount, "trả thêm")}?`, "Đổi nhà"];
      // While somebody plays an older version only the furniture of the small room is known here (HouseSet.rooms).
      const sold = notFitting(count, walls);
      if (sold) title += ` Nhà này nhỏ hơn: bán luôn ${sold} không vừa (đã tính ${formatMoneyFull(refund)}).`;
      else if (placing.action === "swap" && this.several && !this.room.state.houses.rooms) title += " Nội thất không vừa nhà mới sẽ được bán.";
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
    this.selling = undefined;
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
    const at = (slot: number) => (this.several ? { slot } : {});
    if (!p) {
      if (!this.selling) return;
      action = { action: "sell", from: this.selling.kind, ...at(this.selling.slot) };
    } else if (p.action === "move") action = { action: "move", cx: p.cx, cy: p.cy, ...at(p.slot) };
    else if (p.action === "buy") action = { action: "buy", kind: p.kind, cx: p.cx, cy: p.cy, ...at(p.slot) };
    else action = { action: "swap", from: p.from, kind: p.kind, cx: p.cx, cy: p.cy, ...at(p.slot) };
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
    const sold = notFitting(result.furniture?.count ?? 0, result.walls?.count ?? 0);
    const done = { buy: "Đã mua nhà", move: "Đã dời nhà", swap: "Đã đổi nhà", sell: "Đã bán nhà" }[result.action];
    this.bar.replaceChildren(el("strong", "house-bar-done", `🏠 ${done}${money}${sold ? `, đã bán ${sold} không vừa` : ""}`));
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
        "Chọn vật liệu rồi kéo trên đất trống; nội thất thì kéo thẳng từ bảng vào một ô trống. Esc hoặc bấm lại để bỏ chọn vật liệu. Không chọn vật liệu nào thì bấm vật đã đặt để chọn, kéo để di chuyển, R/⟳ để xoay, kéo vào 🗑 hoặc Delete để bán. " +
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
    const drop = () => this.select("");
    window.addEventListener(BUILD_TOOL_DROP, drop);
    this.unsubscribers.push(() => window.removeEventListener(BUILD_TOOL_DROP, drop));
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
        const btn = this.makeButton(def.kind, def.label, def.price, hex(def.color), hex(def.accent), propThumbnail(def), !def.decor, def.shape === "prop" ? "" : "/ô");
        if (!def.decor) btn.title = "Đặt lên một ô trống";
        addRotateBadge(btn, buildRotationCount(def) > 1);
        markEventItem(btn, def.event);
        list.append(btn);
        items.push(btn);
      }
    }
    const eraseTitle = Object.assign(document.createElement("h3"), { className: "build-group", textContent: "🧽 Dỡ bỏ" });
    const eraseBtn = this.makeButton(ERASE_TOOL, "Tẩy (kéo để dỡ)", 0, "#ffffff", "#e63946");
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
    // tabs[0] belongs to the houses group, which is not in eventGroups.
    this.unsubscribers.push(watchEventItems(room, eventGroups.map((g, i) => ({ ...g, tab: bar.tabs[i + 1] }))));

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

  private makeButton(tool: string, label: string, price: number, color: string, accent: string, image?: string, pixelArt = true, per = ""): HTMLElement {
    const el = Object.assign(document.createElement("button"), { type: "button", className: "decor-item build-item" });
    let swatch: HTMLElement;
    if (image) {
      const img = Object.assign(document.createElement("img"), { className: pixelArt ? "swatch-img pixel" : "swatch-img", alt: "" });
      showPicture(img, decorImageUrl(image), true);
      swatch = img;
    } else {
      swatch = Object.assign(document.createElement("span"), { className: "swatch" });
      swatch.style.background = `linear-gradient(135deg, ${color} 60%, ${accent} 60%)`;
    }
    const name = Object.assign(document.createElement("span"), { className: "name", textContent: label });
    const cost = document.createElement("strong");
    if (price) setPrice(cost, price, per);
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
