// The wardrobe: try anything on, buy it, wear what is owned, keep three outfits. It only talks to its callbacks (the
// server decides) and re-reads everything from `update()`.
import {
  EYE_COLORS,
  FASHION_ITEMS,
  HAIR_COLORS,
  SLOTS,
  canWearLook,
  checkPurchase,
  equip,
  layersOf,
  owns,
  unequip,
  type BuyError,
  type BuyKind,
  type FashionItem,
  type Look,
  type Slot,
  type Wardrobe,
} from "../../../shared/src/fashion";
import { formatMoneyFull, formatPrice } from "../../../shared/src/money";
import { scaled } from "../../../shared/src/pricing";
import { buyAndWear } from "../fashion/buyAndWear";
import type { FashionComposer } from "../fashion/composer";
import { LookPreview } from "../fashion/LookPreview";
import { drawUntilComplete } from "../fashion/redraw";
import "./fashion.css";
import { priceTitle, setMoney } from "./money";

export type FashionResult = { ok: true } | { ok: false; error: BuyError | "failed" };
export interface WardrobeData {
  wardrobe: Wardrobe;
  money: number;
  /** Seasonal events that are on ("noel", "tet"): their items are only listed then, or once owned. */
  activeEvents?: readonly string[];
}
export interface WardrobeCallbacks {
  /** Resolves once the server answered. The bought thing is then put on through `onWear`. */
  onBuy(kind: BuyKind, id: string): Promise<FashionResult>;
  /** Wear this look; everything in it is owned. */
  onWear(look: Look): Promise<FashionResult>;
  onSaveOutfit(index: number): Promise<FashionResult>;
  onWearOutfit(index: number): Promise<FashionResult>;
  onClose(): void;
}

type Tab = Slot | "mau_toc" | "mau_mat" | "phoi";
const TABS: readonly { id: Tab; name: string }[] = [
  ...SLOTS.flatMap((s): { id: Tab; name: string }[] =>
    s.id === "toc" ? [s, { id: "mau_toc", name: "Màu tóc" }, { id: "mau_mat", name: "Màu mắt" }] : [s],
  ),
  { id: "phoi", name: "Bộ phối" },
];
const RARITY = { thuong: "", dep: "Đẹp", hiem: "Hiếm" } as const;
const EVENTS: Record<string, string> = { noel: "Noel", tet: "Tết" };
const ERRORS: Record<BuyError | "failed", string> = {
  unknown: "Không tìm thấy món này.",
  owned: "Bạn đã có món này rồi.",
  money: "Bạn không đủ tiền.",
  not_for_sale: "Món này không bán.",
  failed: "Không làm được, thử lại nhé.",
};

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });
export const button = (className: string, text: string, onClick: () => void) => {
  const b = el("button", className, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
};
/** Draws a card's picture when it scrolls into view, a few at a time (each item is its own download). */
export class LazyPictures {
  private readonly jobs = new Map<Element, () => Promise<void>>();
  private readonly ready: (() => Promise<void>)[] = [];
  private running = 0;
  private readonly seen: IntersectionObserver;

  constructor(root: Element) {
    this.seen = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const job = isIntersecting && this.jobs.get(target);
          if (!job) continue;
          this.forget(target);
          this.ready.push(job);
        }
        this.next();
      },
      { root, rootMargin: "120px" },
    );
  }

  add(target: Element, draw: () => Promise<void>) {
    this.jobs.set(target, draw);
    this.seen.observe(target);
  }

  clear() {
    this.seen.disconnect();
    this.jobs.clear();
    this.ready.length = 0;
  }

  private forget(target: Element) {
    this.jobs.delete(target);
    this.seen.unobserve(target);
  }

  private next() {
    while (this.running < 6 && this.ready.length) {
      this.running++;
      void this.ready
        .shift()!()
        .catch(() => undefined)
        .finally(() => {
          this.running--;
          this.next();
        });
    }
  }
}

/** What the action bar is about: an item or a colour. */
type Pick = { kind: "item"; item: FashionItem } | { kind: "hairColor" | "eyeColor"; id: string; name: string; price: number };

export class WardrobePanel {
  /** Full-screen layer: append it to the body (it follows the turned page on phones held upright). */
  readonly el: HTMLElement;

  private readonly preview: LookPreview;
  private readonly money = el("b", "fw-money");
  private readonly tabs = el("div", "fw-tabs");
  private readonly grid = el("div", "fw-grid");
  private readonly bar = el("div", "fw-bar");
  private readonly trying = el("div", "fw-trying");
  private readonly toast = el("p", "fw-toast");
  private readonly pictures: LazyPictures;
  private readonly cards = new Map<string, HTMLElement>();
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  private tab: Tab = "ao";
  /** What the preview shows: the worn look plus everything being tried on. */
  private draft: Look;
  private pick: Pick | null = null;
  private busy = false;
  private closed = false;

  constructor(
    private readonly composer: FashionComposer,
    private data: WardrobeData,
    private readonly on: WardrobeCallbacks,
  ) {
    this.draft = data.wardrobe.look;
    this.el = el("div", "fashion-layer");
    this.el.tabIndex = -1;
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-modal", "true");
    this.el.setAttribute("aria-label", "Tủ đồ");

    const card = el("div", "fw-card fw-wardrobe");
    const head = el("header", "fw-head");
    const close = button("fw-close", "✕", () => this.close());
    close.setAttribute("aria-label", "Đóng tủ đồ");
    head.append(el("h2", "", "Tủ đồ"), this.money, close);

    const stage = el("section", "fw-stage");
    this.preview = new LookPreview(composer, this.draft);
    stage.append(this.preview.el, el("p", "fw-tip", "Kéo để xoay"), this.trying);

    this.tabs.setAttribute("role", "tablist");
    for (const t of TABS) {
      const b = button("fw-tab", t.name, () => this.openTab(t.id));
      b.setAttribute("role", "tab");
      b.dataset.tab = t.id;
      this.tabs.append(b);
    }
    this.tabs.addEventListener("wheel", (e) => (this.tabs.scrollLeft += e.deltaY), { passive: true });
    this.toast.setAttribute("role", "status");
    this.toast.hidden = true;
    const shop = el("section", "fw-shop");
    shop.append(this.tabs, this.grid, this.bar, this.toast);
    card.append(head, stage, shop);
    this.el.append(card);
    this.el.addEventListener("click", (e) => e.target === this.el && this.close());
    this.el.addEventListener("keydown", (e) => {
      // The game listens for keys on the window: typing or moving in here must not move the character.
      e.stopPropagation();
      if (e.key === "Escape") this.close();
    });

    this.pictures = new LazyPictures(this.grid);
    this.refresh();
  }

  /** Show it and take the keyboard, so Esc closes it and the game gets no keys. */
  mount(parent: HTMLElement = document.body) {
    parent.append(this.el);
    this.el.focus({ preventScroll: true });
    this.openTab(this.tab); // sizes are known now: centre the tab, load the pictures in view
  }

  /** New wardrobe or balance from the server. Things being tried on stay on. */
  update(data: WardrobeData) {
    const before = this.data;
    this.data = data;
    if ((before.activeEvents ?? []).join() !== (data.activeEvents ?? []).join()) {
      // The items on offer changed: start over from the worn look.
      this.pick = null;
      this.setDraft(data.wardrobe.look);
      this.fillGrid();
    } else if (JSON.stringify(before.wardrobe) !== JSON.stringify(data.wardrobe)) {
      // Nothing was being tried on: follow the worn look.
      if (sameLook(this.draft, before.wardrobe.look)) this.setDraft(data.wardrobe.look);
      if (this.tab === "phoi") this.fillGrid();
    } else if (before.money === data.money) return;
    this.refresh();
  }

  openTab(tab: Tab) {
    this.tab = tab;
    this.pick = null;
    for (const b of this.tabs.children as HTMLCollectionOf<HTMLElement>) {
      const active = b.dataset.tab === tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
      // Not scrollIntoView: it would also scroll the page around the panel.
      if (active) this.tabs.scrollLeft = b.offsetLeft - (this.tabs.clientWidth - b.offsetWidth) / 2;
    }
    this.fillGrid();
    this.grid.scrollTop = 0;
    this.refresh();
  }

  destroy() {
    this.closed = true;
    clearTimeout(this.toastTimer);
    this.pictures.clear();
    this.preview.destroy();
    this.el.remove();
  }

  private close() {
    if (!this.closed) this.on.onClose();
  }

  // ---------------------------------------------------------------- Cards

  private fillGrid() {
    this.pictures.clear();
    this.cards.clear();
    this.grid.replaceChildren();
    this.grid.classList.toggle("outfits", this.tab === "phoi");
    if (this.tab === "phoi") return this.fillOutfits();
    if (this.tab === "mau_toc" || this.tab === "mau_mat") {
      const hair = this.tab === "mau_toc";
      for (const c of hair ? HAIR_COLORS : EYE_COLORS) {
        const card = this.card(c.id, c.name, () => this.choose({ kind: hair ? "hairColor" : "eyeColor", ...c }));
        const dot = el("span", "fw-dot");
        dot.style.background = c.swatch;
        card.prepend(dot);
      }
      return;
    }
    const items = Object.values(FASHION_ITEMS).filter((i) => i.slot === this.tab && !i.npcOnly && this.offered(i));
    for (const item of items.sort((a, b) => a.price - b.price)) {
      const card = this.card(item.id, item.name, () => this.choose({ kind: "item", item }));
      card.classList.add(item.rarity);
      if (item.event) card.append(el("span", "fw-event", EVENTS[item.event] ?? "Sự kiện"));
      if (RARITY[item.rarity]) card.append(el("span", "fw-rarity", RARITY[item.rarity]));
      const canvas = el("canvas", "fw-pic");
      canvas.width = canvas.height = 72;
      card.prepend(canvas);
      const look = this.data.wardrobe.look;
      this.pictures.add(canvas, () =>
        this.composer.itemThumb(item.id, look, canvas, () => !canvas.isConnected).catch(() => canvas.classList.add("broken")),
      );
    }
  }

  private offered(item: FashionItem): boolean {
    return !item.event || !!this.data.activeEvents?.includes(item.event) || owns(this.data.wardrobe, item.id);
  }

  private card(id: string, name: string, onClick: () => void): HTMLElement {
    const card = button("fw-item", "", onClick);
    card.append(el("span", "fw-name", name), el("span", "fw-price"));
    this.cards.set(id, card);
    this.grid.append(card);
    return card;
  }

  private fillOutfits() {
    this.data.wardrobe.outfits.forEach((outfit, i) => {
      const card = el("div", "fw-outfit");
      const canvas = el("canvas", "fw-pic");
      canvas.width = 72;
      canvas.height = 88;
      const buttons = el("div", "fw-outfit-actions");
      if (outfit) {
        const wear = button("fw-btn primary", "Mặc", () => void this.act(() => this.on.onWearOutfit(i), `Đã mặc bộ ${i + 1}.`, true));
        wear.disabled = sameLook(outfit, this.data.wardrobe.look) || !canWearLook(this.data.wardrobe, outfit);
        buttons.append(wear);
        const stale = () => !canvas.isConnected;
        this.pictures.add(canvas, () => drawUntilComplete(() => this.composer.snapshot(outfit, canvas, { x: 36, y: 84, scale: 1, stale }), stale));
      } else canvas.classList.add("empty");
      buttons.append(button("fw-btn", outfit ? "Lưu đè" : "Lưu đồ đang mặc", () => void this.act(() => this.on.onSaveOutfit(i), `Đã lưu vào bộ ${i + 1}.`)));
      card.append(canvas, el("strong", "", outfit ? `Bộ ${i + 1}` : `Bộ ${i + 1} (trống)`), buttons);
      this.grid.append(card);
    });
  }

  // ---------------------------------------------------------------- Trying on

  private choose(pick: Pick) {
    this.pick = pick;
    if (pick.kind === "item") {
      this.setDraft(equip(this.draft, pick.item.id));
      if (pick.item.slot === "lung" || pick.item.slot === "duoi") this.preview.show("up");
      else if (this.preview.direction === "up") this.preview.show("down");
    } else {
      this.setDraft({ ...this.draft, [pick.kind]: pick.id });
      if (pick.kind === "eyeColor") this.preview.show("down");
    }
    this.refresh();
  }

  private setDraft(look: Look) {
    this.draft = look;
    this.preview.setLook(look);
  }

  private owned(pick: Pick): boolean {
    const w = this.data.wardrobe;
    if (pick.kind === "item") return owns(w, pick.item.id);
    return (pick.kind === "hairColor" ? w.hairColors : w.eyeColors).includes(pick.id);
  }

  private worn(pick: Pick): boolean {
    const { look } = this.data.wardrobe;
    return pick.kind === "item" ? layersOf(look).includes(pick.item.id) : look[pick.kind] === pick.id;
  }

  /** Tried on, not bought: names the price of everything still missing. */
  private unpaid(): number[] {
    const w = this.data.wardrobe;
    const prices = Object.values(this.draft.items)
      .filter((id) => !owns(w, id))
      .map((id) => FASHION_ITEMS[id].price);
    if (!w.hairColors.includes(this.draft.hairColor)) prices.push(HAIR_COLORS.find((c) => c.id === this.draft.hairColor)?.price ?? 0);
    if (!w.eyeColors.includes(this.draft.eyeColor)) prices.push(EYE_COLORS.find((c) => c.id === this.draft.eyeColor)?.price ?? 0);
    return prices.map(scaled);
  }

  // ---------------------------------------------------------------- Rendering

  private refresh() {
    const w = this.data.wardrobe;
    setMoney(this.money, this.data.money);
    const wornIds = new Set(this.tab === "mau_toc" ? [w.look.hairColor] : this.tab === "mau_mat" ? [w.look.eyeColor] : layersOf(w.look));
    const triedIds = new Set(this.tab === "mau_toc" ? [this.draft.hairColor] : this.tab === "mau_mat" ? [this.draft.eyeColor] : layersOf(this.draft));
    for (const [id, card] of this.cards) {
      const kind: BuyKind = this.tab === "mau_toc" ? "hairColor" : this.tab === "mau_mat" ? "eyeColor" : "item";
      const color = kind === "item" ? undefined : (kind === "hairColor" ? HAIR_COLORS : EYE_COLORS).find((c) => c.id === id)!;
      const pick: Pick = color ? { kind: kind as "hairColor", ...color } : { kind: "item", item: FASHION_ITEMS[id] };
      const owned = this.owned(pick);
      const price = card.querySelector(".fw-price")!;
      const cost = scaled(color?.price ?? FASHION_ITEMS[id].price);
      price.textContent = wornIds.has(id) ? "Đang mặc" : owned ? "Đã có" : formatPrice(cost);
      card.title = owned ? "" : priceTitle(cost);
      card.classList.toggle("owned", owned);
      card.classList.toggle("worn", wornIds.has(id));
      card.classList.toggle("selected", triedIds.has(id));
      card.setAttribute("aria-pressed", String(triedIds.has(id)));
    }

    const unpaid = this.unpaid();
    const changed = !sameLook(this.draft, w.look);
    this.trying.replaceChildren();
    this.trying.hidden = !changed;
    if (changed) {
      const total = unpaid.reduce((a, b) => a + b, 0);
      this.trying.append(
        el("span", "", unpaid.length ? `Thử ${unpaid.length} món: ${formatPrice(total)}` : "Đang thử đồ"),
        button("fw-btn small", "Bỏ thử", () => {
          this.setDraft(this.data.wardrobe.look);
          this.pick = null;
          this.refresh();
        }),
      );
    }
    this.renderBar();
  }

  private renderBar() {
    this.bar.replaceChildren();
    this.bar.hidden = this.tab === "phoi";
    const { pick } = this;
    if (!pick) {
      this.bar.append(el("p", "fw-hint", "Chạm vào một món để mặc thử."));
      return;
    }
    const w = this.data.wardrobe;
    const isItem = pick.kind === "item";
    const id = isItem ? pick.item.id : pick.id;
    const name = isItem ? pick.item.name : pick.name;
    const info = el("div", "fw-info");
    info.append(el("strong", "", name));
    const note = el("span");
    info.append(note);
    this.bar.append(info);

    const action = button("fw-btn primary", "", () => undefined);
    action.disabled = this.busy;
    this.bar.append(action);
    const wearOn = (look: Look): Look => (isItem ? equip(look, id) : { ...look, [pick.kind]: id });

    if (this.worn(pick)) {
      note.textContent = "Đang mặc";
      const bare = isItem ? unequip(w.look, pick.item.slot) : w.look;
      // Hair and the default clothes can't be taken off, and a colour is only swapped for another one.
      if (sameLook(bare, w.look) || (isItem && pick.item.slot === "toc")) return action.remove();
      action.textContent = "Tháo";
      action.classList.remove("primary");
      action.onclick = () => void this.act(() => this.on.onWear(bare), `Đã tháo ${name}.`, true);
    } else if (this.owned(pick)) {
      note.textContent = "Đã có";
      action.textContent = "Mặc";
      action.onclick = () => void this.act(() => this.on.onWear(wearOn(this.data.wardrobe.look)), `Đã mặc ${name}.`, true);
    } else {
      const check = checkPurchase(w, this.data.money, pick.kind, id, this.data.activeEvents);
      const cost = scaled(isItem ? pick.item.price : pick.price);
      note.textContent = check.ok ? "Đang mặc thử" : `Còn thiếu ${formatMoneyFull(cost - this.data.money)}`;
      note.classList.toggle("short", !check.ok);
      action.textContent = `Mua ${formatPrice(cost)}`;
      action.title = priceTitle(cost);
      action.disabled ||= !check.ok;
      action.onclick = () => {
        let done = `Đã mua và mặc ${name}.`;
        void this.act(async () => {
          const result = await buyAndWear(
            () => this.on.onBuy(pick.kind, id),
            () => this.on.onWear(wearOn(this.data.wardrobe.look)),
          );
          if (result.ok && !result.worn) done = `Đã mua ${name} nhưng chưa mặc được. Bấm "Mặc" để mặc sau.`;
          return result;
        }, () => done);
      };
    }
  }

  /** Run one request at a time: buttons are off meanwhile, so a double tap can't buy twice. */
  private async act(request: () => Promise<FashionResult>, done: string | (() => string), showWorn = false) {
    if (this.busy) return;
    this.busy = true;
    for (const b of this.el.querySelectorAll<HTMLButtonElement>(".fw-btn")) b.disabled = true;
    const result = await request().catch((): FashionResult => ({ ok: false, error: "failed" }));
    this.busy = false;
    if (this.closed) return;
    // Wearing or taking off shows the real look again, without the other things being tried on.
    if (result.ok && showWorn) this.setDraft(this.data.wardrobe.look);
    this.say(result.ok ? (typeof done === "string" ? done : done()) : ERRORS[result.error], !result.ok);
    if (this.tab === "phoi") this.fillGrid();
    this.refresh();
  }

  private say(text: string, bad: boolean) {
    this.toast.textContent = text;
    this.toast.classList.toggle("bad", bad);
    this.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast.hidden = true), 2200);
  }
}

/** Same appearance and same slots (item order in the record does not matter). */
function sameLook(a: Look, b: Look): boolean {
  if (a.base !== b.base || a.hairColor !== b.hairColor || a.eyeColor !== b.eyeColor) return false;
  return SLOTS.every(({ id }) => a.items[id] === b.items[id]);
}
