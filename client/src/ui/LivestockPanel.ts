import type { Room } from "@colyseus/sdk";
import type { BobaShopState } from "@boba/shared/schema";
import {
  LIVESTOCK_ACTION,
  LIVESTOCK_ANIMALS,
  LIVESTOCK_BARNS,
  LIVESTOCK_KEEP_MAX,
  LIVESTOCK_MILL_PRICE,
  LIVESTOCK_MILL_SECONDS,
  LIVESTOCK_PRODUCTS,
  LIVESTOCK_RESULT,
  LIVESTOCK_WORK,
  LIVESTOCK_WORKER_LOOKS,
  LIVESTOCK_WORKER_LOOK_LABELS,
  LIVESTOCK_WORKER_MAX,
  LIVESTOCK_WORKER_PRICE,
  emptyLivestockSave,
  emptyLivestockWork,
  getFarmCrop,
  getLivestockAnimal,
  livestockBarnCount,
  livestockCareLimit,
  livestockFromState,
  livestockProductsValue,
  livestockSalePrice,
  livestockStage,
  livestockSteps,
  mergeLivestockWork,
  type Area,
  type LivestockAction,
  type LivestockAnimal,
  type LivestockBarnId,
  type LivestockProductId,
  type LivestockResultEvent,
  type LivestockSave,
  type LivestockStep,
  type LivestockWork,
  type LivestockWorkEvent,
  type LivestockWorkerLook,
  formatMoneyFull,
  formatPrice,
} from "@boba/shared";
import { layoutRect } from "../forceLandscape";
import { ART_AGE, ART_KIND, LIVESTOCK_SHEETS, animalRect, animalSet, propRect, type PropFrame } from "../scenes/livestockArt";
import { MILL_NAME, alertText, animalBlock, animalName, careText, growth, millOffer, millStatus, money, outOfFeed, sellHint, shortAlert, shortOf, stageText, statusText, workLine, workLines } from "./livestockView";
import "./livestockPanel.css";

/** Window event that opens the panel while the player is in the farm (a tap on an animal, a worker, the mill...). */
export const LIVESTOCK_OPEN_EVENT = "livestock-open";
export type LivestockPage = "animals" | "shop" | "store";
export interface LivestockOpenDetail {
  /** Show this animal's card. */
  id?: number;
  page?: LivestockPage;
  /** The mill: where to buy it, or its card once it is there. */
  section?: "mill";
}

const UPDATE_MS = 300;
const MSG_MS = 6000;
/** A button stays locked at least this long after a click: longer than a double click, and than the server's own check. */
const LOCK_MS = 500;
/** No answer after this long: the connection is bad. */
const ANSWER_MS = 6000;
/** The +/- of the kept amounts is sent once the player stops tapping. */
const KEEP_SEND_MS = 500;
const KEEP_STEP = 10;
/** The two answers to "sell it?" ignore the second tap of a double tap. */
const CONFIRM_GUARD_MS = 400;
/** Own answers are told from other senders' (the scene pets animals) by their ids: these start here. */
const FIRST_REQUEST_ID = 1_000_000;

const BARN_ART: Record<LivestockBarnId, PropFrame> = { coop: "coop", pen: "fold", sty: "sty", cowshed: "barn" };
const PRODUCT_ART: Record<LivestockProductId, PropFrame> = {
  egg: "icon_trung_ga", duck_egg: "icon_trung_vit", goat_milk: "icon_sua_de", wool: "icon_len", truffle: "icon_truffle", cow_milk: "icon_sua_bo",
};
const FILTERS: readonly { barn: LivestockBarnId | ""; label: string }[] = [
  { barn: "", label: "Tất cả" }, { barn: "coop", label: "Gà vịt" }, { barn: "pen", label: "Dê cừu" }, { barn: "sty", label: "Heo" }, { barn: "cowshed", label: "Bò" },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
const button = (className: string, text = ""): HTMLButtonElement => {
  const btn = el("button", className, text);
  btn.type = "button";
  return btn;
};
// The panel is refreshed a few times a second: these only touch the page when something really changed.
const setText = (node: Element, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};
const setHidden = (node: HTMLElement, hidden: boolean) => {
  if (node.hidden !== hidden) node.hidden = hidden;
};
const setDisabled = (node: HTMLButtonElement, disabled: boolean) => {
  if (node.disabled !== disabled) node.disabled = disabled;
};
const setBar = (bar: HTMLElement, part: number) => {
  const width = `${Math.round(part * 100)}%`;
  if (bar.style.width !== width) bar.style.width = width;
};

type Rect = { x: number; y: number; w: number; h: number };
/** Show one picture of an atlas in `node`, scaled to fit `box` px (whole steps when growing, at most 2). */
function setArt(node: HTMLElement, name: "animals" | "props", key: string, { x, y, w, h }: Rect, box: number) {
  if (node.dataset.art === key) return;
  node.dataset.art = key;
  const sheet = LIVESTOCK_SHEETS[name];
  const fit = Math.min(box / w, box / h);
  const scale = fit >= 1 ? Math.min(2, Math.floor(fit)) : fit;
  Object.assign(node.style, {
    width: `${w * scale}px`,
    height: `${h * scale}px`,
    backgroundImage: `url(${import.meta.env.BASE_URL}${sheet.file})`,
    backgroundSize: `${sheet.width * scale}px ${sheet.height * scale}px`,
    backgroundPosition: `${-x * scale}px ${-y * scale}px`,
    imageRendering: scale < 1 ? "auto" : "pixelated",
  });
}
/** How feed is made, next to the mill wherever it is shown. */
const millGuide = () => {
  const guide = el("div", "ls-guide");
  const list = el("ol");
  list.append(...["Trồng nông sản ở vườn", "Nhân viên tự xay thành cám", "Nhân viên tự cho ăn"].map((line) => el("li", "", line)));
  guide.append(list, el("p", "", "Bạn không phải tự xay."));
  return guide;
};
const art = (box: number, frame?: PropFrame) => {
  const holder = el("span", "ls-art");
  const picture = el("i");
  holder.append(picture);
  if (frame) setArt(picture, "props", frame, propRect(frame), box);
  return { holder, picture };
};
const setAnimalArt = (node: HTMLElement, a: Pick<LivestockAnimal, "species" | "level" | "kg" | "ready">, box: number) => {
  const set = animalSet(ART_KIND[a.species], ART_AGE[livestockStage(a.level)], { milk: a.ready > 0, weight: a.kg });
  setArt(node, "animals", set, animalRect(set, "side0"), box);
};

interface Card {
  root: HTMLElement;
  picture: HTMLElement;
  level: HTMLElement;
  stage: HTMLElement;
  bar: HTMLElement;
  status: HTMLElement;
  hint: HTMLElement;
  sell: HTMLButtonElement;
  confirm: HTMLElement;
  question: HTMLElement;
}
interface BuyRow {
  /** What a click sends: one lock for all buttons that buy the same thing. */
  action: string;
  btn: HTMLButtonElement;
  facts: HTMLElement;
  why: HTMLElement;
  count: HTMLElement;
}
interface CropRow {
  row: HTMLElement;
  stock: HTMLElement;
  /** What to plant, while feed and crop are both out. */
  grow: HTMLElement;
  amount: HTMLElement;
  less: HTMLButtonElement;
  more: HTMLButtonElement;
}
interface KeepDraft {
  amount: number;
  timer?: ReturnType<typeof setTimeout>;
  /** 0 = not sent yet. */
  sentAt: number;
}

/**
 * The livestock farm's sidebar panel ("Trại chăn nuôi"), shown while the local player is in the farm. The title button
 * folds it, LIVESTOCK_OPEN_EVENT on `window` unfolds it, on one animal's card if asked. Always on top: the four steps
 * (barn, worker, young, mill and crops) and a box for each step that lacks something; both lead to where it is solved.
 * On a phone, once there are a barn, a worker and an animal ("compact"), one line stands for all of that: what is
 * missing, else the workers' latest news; the kinds to choose from fold into a button next to it.
 * - Con vật: one card per animal; selling asks once more.
 * - Cửa hàng: barns, workers, young, mill (the mill first when it is all that is missing).
 * - Kho: products (sell all), the mill, feed and how much of each crop the mill must leave.
 * Workers do all feeding and collecting, so there is no button for that. Guests see everything and trade nothing.
 *
 * Everything is built once (cards when an animal arrives) and refreshed in place, so scrolling and focus stay put.
 * The server tells what was done while away only once, right after joining: it is kept here until the player reads it.
 */
export class LivestockPanel {
  private readonly root = el("section", "panel-section ls-panel");
  private area: Area = "shop";
  private open = true;
  private page: LivestockPage = "animals";
  /** The first visit starts where there is something to do. */
  private pagePicked = false;
  private filter: LivestockBarnId | "" = "";
  private readonly scrolls: Partial<Record<LivestockPage, number>> = {};
  private readonly timer: ReturnType<typeof setInterval>;
  private msgTimer?: ReturnType<typeof setTimeout>;
  private readonly off: (() => void)[] = [];

  private requestSeq = FIRST_REQUEST_ID;
  /** Actions on their way, by what they do: a second click is ignored. */
  private readonly sent = new Map<string, { requestId: number; at: number; done: boolean }>();
  /** Kept amounts the player is changing, until the server's state shows them. */
  private readonly drafts = new Map<string, KeepDraft>();
  /** The animal whose sale waits for a yes. */
  private asking?: { id: number; at: number };
  private away?: LivestockWork;

  private readonly msg = el("p", "ls-msg");
  private readonly toggle = button("ls-toggle");
  private readonly body = el("div", "ls-body");
  private readonly tabs = new Map<LivestockPage, HTMLButtonElement>();
  private readonly pages: Record<LivestockPage, HTMLElement>;
  private readonly steps = new Map<string, HTMLButtonElement>();
  private readonly alerts = new Map<string, { box: HTMLButtonElement; text: HTMLElement; short: HTMLElement; offer: HTMLElement }>();
  private readonly guestNote = el("p", "ls-note");
  private readonly awayBox = el("div", "ls-away");
  private readonly awayList = el("ul");
  private readonly awayFeed = el("p", "ls-away-feed");
  private readonly log = el("p", "ls-log");
  /** Phones: the one line while nothing is missing, and the button that unfolds the kinds. */
  private readonly calm = el("p", "ls-calm");
  /** Holds the boxes and the calm line. */
  private readonly nowLine = el("div", "ls-now");
  private readonly pick = button("ls-pick");
  private readonly filters = new Map<string, HTMLButtonElement>();
  private readonly filterRow = el("div", "ls-filters");
  private readonly cards = new Map<number, Card>();
  private readonly cardList = el("div", "ls-cards");
  private readonly noAnimals = el("div", "ls-empty");
  private readonly buys = new Map<string, BuyRow>();
  private readonly sections = new Map<string, HTMLElement>();
  private readonly workerTitle = el("h3");
  private readonly workerNote = el("p", "ls-note");
  private readonly looks = new Map<LivestockWorkerLook, HTMLButtonElement>();
  private look: LivestockWorkerLook = LIVESTOCK_WORKER_LOOKS[0];
  private readonly products = new Map<LivestockProductId, { cell: HTMLElement; count: HTMLElement }>();
  private readonly sellAll = button("btn small primary");
  private readonly millTitle = el("h3");
  /** The mill stands first in the shop. Only changes when the page is opened, never under a finger. */
  private millFirst = false;
  private readonly millCard = el("div", "ls-mill");
  private readonly millState = el("span", "ls-mill-state");
  private readonly millTodo = el("span", "ls-mill-todo");
  private readonly millTrack = el("div", "ls-bar");
  private readonly millBar = el("i");
  private readonly crops = new Map<string, CropRow>();

  constructor(
    /** The panel goes right after this element of the side panel. */
    after: HTMLElement,
    private readonly room: Room<BobaShopState>,
    private readonly serverNow: () => number,
  ) {
    this.root.id = "livestock-panel";
    this.root.hidden = true;
    this.msg.id = "livestock-msg";
    this.msg.setAttribute("role", "status");
    this.msg.hidden = true;
    this.toggle.id = "livestock-toggle";
    this.toggle.append(el("span", "", "🐄 Trại chăn nuôi"), el("span", "ls-arrow", "▾"));
    this.toggle.addEventListener("click", () => {
      this.open = !this.open;
      if (this.open) this.settle();
      this.render();
    });
    this.guestNote.id = "livestock-guest";
    this.awayBox.id = "livestock-away";
    this.awayBox.hidden = true;
    this.calm.id = "livestock-calm";
    this.pick.id = "livestock-pick";
    this.pick.addEventListener("click", () => {
      this.filterRow.classList.toggle("open");
      this.render();
    });
    this.log.id = "livestock-log";
    this.log.hidden = true;

    const tabs = el("div", "ls-tabs");
    for (const [page, label] of [["animals", "Con vật"], ["shop", "Cửa hàng"], ["store", "Kho"]] as const) {
      const tab = button("ls-tab", label);
      tab.dataset.tab = page;
      tab.addEventListener("click", () => this.showPage(page));
      this.tabs.set(page, tab);
      tabs.append(tab);
    }
    this.pages = { animals: this.buildAnimals(), shop: this.buildShop(), store: this.buildStore() };
    this.buildAway();
    this.body.append(tabs, this.guestNote, this.awayBox, ...this.buildSteps(), ...Object.values(this.pages));
    const msgSlot = el("div", "ls-msg-slot");
    msgSlot.append(this.msg);
    this.root.append(msgSlot, this.toggle, this.body);
    // Keep Space and the arrows for the game.
    this.root.addEventListener("click", (e) => (e.target as HTMLElement).closest("button")?.blur());
    after.after(this.root);

    const onOpen = (e: Event) => this.openAt((e as CustomEvent<LivestockOpenDetail | null>).detail ?? {});
    window.addEventListener(LIVESTOCK_OPEN_EVENT, onOpen);
    this.off.push(
      () => window.removeEventListener(LIVESTOCK_OPEN_EVENT, onOpen),
      room.onMessage(LIVESTOCK_RESULT, (result: LivestockResultEvent) => this.onResult(result)),
      room.onMessage(LIVESTOCK_WORK, (work: LivestockWorkEvent) => this.onWork(work)),
    );
    this.timer = setInterval(() => this.render(), UPDATE_MS);
  }

  setArea(area: Area) {
    if (area !== this.area) this.settle();
    this.area = area;
    setHidden(this.root, area !== "livestock");
    if (area === "livestock") {
      if (!this.pagePicked) {
        this.pagePicked = true;
        this.page = this.room.state.livestock.animals.size ? "animals" : "shop";
      }
      this.render();
      return;
    }
    // Outside the farm nothing can be changed any more.
    this.dropDrafts();
    this.asking = undefined;
    this.msg.hidden = true;
    this.log.hidden = true;
  }

  destroy() {
    clearInterval(this.timer);
    clearTimeout(this.msgTimer);
    this.dropDrafts();
    for (const off of this.off) off();
    this.root.remove();
  }

  private dropDrafts() {
    for (const draft of this.drafts.values()) clearTimeout(draft.timer);
    this.drafts.clear();
  }

  // ---------------------------------------------------------------- Opening and moving around

  private openAt({ id, page, section }: LivestockOpenDetail) {
    if (this.area !== "livestock") return;
    this.open = true;
    if (section === "mill") return this.room.state.livestock.hasMill ? this.goTo("store", "millwork") : this.goTo("shop", "mill");
    if (id === undefined || !this.room.state.livestock.animals.has(String(id))) {
      this.showPage(page ?? this.page);
      return;
    }
    this.filter = "";
    this.showPage("animals");
    const card = this.cards.get(id);
    if (card) this.scrollTo(card.root);
  }

  /** The player looks somewhere else: things may take their right places again. */
  private settle() {
    this.nowLine.style.minHeight = this.millCard.style.minHeight = "";
    this.nowLine.classList.remove("held");
    const { hasMill, barns, workers, animals } = this.room.state.livestock;
    const first = !hasMill && !!barns && workers.length > 0 && animals.size > 0;
    if (first === this.millFirst) return;
    this.millFirst = first;
    this.scrolls.shop = 0;
    const mill = this.sections.get("mill")!;
    if (first) this.pages.shop.prepend(mill);
    else this.pages.shop.append(mill);
  }

  /** Buying the mill empties the box above and shortens its card: both keep their height, so nothing moves under the finger. */
  private holdStill() {
    for (const node of [this.nowLine, this.millCard]) node.style.minHeight = `${node.offsetHeight}px`;
    this.nowLine.classList.add("held");
  }

  private showPage(page: LivestockPage) {
    const side = this.root.parentElement!;
    const changed = page !== this.page;
    if (changed) {
      this.scrolls[this.page] = side.scrollTop;
      this.asking = undefined;
      this.page = page;
    }
    this.settle();
    this.render();
    if (changed) side.scrollTop = this.scrolls[page] ?? 0;
  }

  /** Bring a part of the panel into view (in layout px: the page may be turned) and blink it once. */
  private scrollTo(target: HTMLElement) {
    const side = this.root.parentElement!;
    const header = side.querySelector<HTMLElement>(".panel-header");
    const covered = header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
    side.scrollTop += layoutRect(target).top - layoutRect(side).top - covered - 8;
    target.classList.remove("ls-blink");
    void target.offsetWidth;
    target.classList.add("ls-blink");
  }

  private goTo(page: LivestockPage, section: string) {
    this.showPage(page);
    this.scrollTo(this.sections.get(section)!);
  }

  /** Where a step is done, or what it lacks is solved. */
  private goToStep(id: LivestockStep["id"]) {
    if (id !== "feed") return this.goTo("shop", id);
    if (!this.room.state.livestock.hasMill) return this.goTo("shop", "mill");
    const crop = outOfFeed(this.readSteps(this.read()))[0]?.crop;
    this.goTo("store", crop ? `crop:${crop}` : "feed");
  }

  // ---------------------------------------------------------------- Talking to the server

  /** Send once: false while the same thing is still on its way. */
  private act(key: string, action: LivestockAction): boolean {
    if (this.sent.has(key) || !this.room.state.livestock.enabled) return false;
    const requestId = this.requestSeq++;
    this.sent.set(key, { requestId, at: performance.now(), done: false });
    this.room.send(LIVESTOCK_ACTION, { ...action, requestId });
    this.render();
    return true;
  }

  private onResult(result: LivestockResultEvent) {
    const found = [...this.sent].find(([, s]) => s.requestId === result.requestId);
    if (!found) return; // somebody else's question
    const [key, sent] = found;
    sent.done = true;
    if (!result.ok) {
      const crop = key.slice("keep:".length);
      if (key.startsWith("keep:") && this.drafts.get(crop)?.sentAt) this.drafts.delete(crop);
      this.say(result.reason ?? "Chưa làm được, thử lại nhé", false);
    } else if (result.message) {
      // A server from before formatMoney sends the bare number.
      const text = result.message.replace(/\+(\d+)/, (_, n: string) => `+${formatMoneyFull(Number(n))}`);
      this.say(text + (result.exp ? ` · +${result.exp} EXP` : ""), true);
    }
    this.render();
  }

  /** Unlock what was answered; tell the player about what never was. */
  private checkSent() {
    const now = performance.now();
    for (const [key, { at, done }] of this.sent) {
      if (now - at < (done ? LOCK_MS : ANSWER_MS)) continue;
      this.sent.delete(key);
      if (done) continue;
      if (key.startsWith("keep:")) this.drafts.delete(key.slice("keep:".length));
      this.say("Mạng chậm, chưa rõ đã xong chưa. Xem lại rồi hãy bấm tiếp nhé", false);
    }
  }

  private say(text: string, ok: boolean) {
    if (this.area !== "livestock") return;
    clearTimeout(this.msgTimer);
    this.msg.textContent = text;
    this.msg.className = `ls-msg ${ok ? "ok" : "bad"}`;
    this.msg.hidden = false;
    this.msgTimer = setTimeout(() => (this.msg.hidden = true), MSG_MS);
  }

  // ---------------------------------------------------------------- News from the workers

  private onWork(work: LivestockWorkEvent) {
    if (work.away || this.area !== "livestock") {
      mergeLivestockWork((this.away ??= emptyLivestockWork()), work);
      this.renderAway();
      return;
    }
    const line = workLine(work, this.isHost());
    setText(this.log, line);
    this.log.title = line;
    this.log.hidden = false;
  }

  private buildAway() {
    const head = el("div", "ls-away-head");
    const close = button("ls-close", "✕");
    close.setAttribute("aria-label", "Đóng");
    close.addEventListener("click", () => {
      this.away = undefined;
      this.awayBox.hidden = true;
    });
    head.append(el("strong", "", "Lúc bạn vắng, nhân viên đã"), close);
    this.awayBox.append(head, this.awayList, this.awayFeed);
  }

  private renderAway() {
    if (!this.away) return;
    this.awayList.replaceChildren(...workLines(this.away, this.isHost()).map((line) => el("li", "", line)));
    this.awayBox.hidden = false;
  }

  // ---------------------------------------------------------------- Building

  private buildSteps(): HTMLElement[] {
    const list = el("div", "ls-steps");
    list.id = "livestock-steps";
    const boxes = el("div", "ls-alerts");
    this.nowLine.append(boxes, this.calm, this.pick);
    // Names and order come from the rules. The room's state is not here yet.
    livestockSteps(emptyLivestockSave(), {}).forEach(({ id, label }, i) => {
      const step = button("ls-step");
      step.dataset.step = id;
      step.append(el("b", "", String(i + 1)), el("span", "", label));
      step.addEventListener("click", () => this.goToStep(id));
      this.steps.set(id, step);
      list.append(step);

      const box = button("ls-alert");
      box.dataset.step = id;
      const text = el("span", "ls-full");
      const short = el("span", "ls-short");
      const offer = el("span", "ls-offer", millOffer());
      box.append(el("strong", "", `Bước ${i + 1}: ${label}`), text, offer, short);
      box.addEventListener("click", () => this.goToStep(id));
      this.alerts.set(id, { box, text, short, offer });
      boxes.append(box);
    });
    return [list, this.nowLine];
  }

  private buildAnimals() {
    const page = el("div", "ls-page");
    page.dataset.page = "animals";
    for (const { barn, label } of FILTERS) {
      const chip = button("ls-filter", label);
      chip.dataset.barn = barn;
      chip.addEventListener("click", () => {
        this.filter = barn;
        this.filterRow.classList.remove("open");
        this.render();
      });
      this.filters.set(barn, chip);
      this.filterRow.append(chip);
    }
    const buy = button("btn small", "Mua con giống");
    buy.addEventListener("click", () => this.goTo("shop", "animal"));
    this.noAnimals.append(el("p", "ls-note", "Chưa có con vật nào."), buy);
    page.append(this.log, this.filterRow, this.cardList, this.noAnimals);
    return page;
  }

  private buildCard(a: LivestockAnimal): Card {
    const { id } = a;
    const root = el("article", "ls-card");
    root.dataset.id = String(id);
    const { holder, picture } = art(52);
    const info = el("div", "ls-info");
    const head = el("div", "ls-head");
    const level = el("span", "ls-level");
    head.append(el("strong", "", animalName(a)), level);
    const stage = el("span", "ls-sub");
    const track = el("div", "ls-bar");
    const bar = el("i");
    track.append(bar);
    info.append(head, stage, track);
    const status = el("p", "ls-status");
    const hint = el("p", "ls-hint");
    const sell = button("btn small ls-sell");
    sell.addEventListener("click", () => {
      this.asking = { id, at: performance.now() };
      this.render();
    });
    const confirm = el("div", "ls-confirm");
    const question = el("p");
    const tooSoon = () => this.asking?.id !== id || performance.now() - this.asking.at < CONFIRM_GUARD_MS;
    const yes = button("btn small primary ls-yes", "Bán");
    yes.addEventListener("click", () => {
      if (tooSoon()) return;
      this.asking = undefined;
      this.act(`sell:${id}`, { action: "sell_animal", id });
      this.render();
    });
    const no = button("btn small ls-no", "Giữ nuôi");
    no.addEventListener("click", () => {
      if (tooSoon()) return;
      this.asking = undefined;
      this.render();
    });
    confirm.append(question, yes, no);
    root.append(holder, info, status, hint, sell, confirm);
    return { root, picture, level, stage, bar, status, hint, sell, confirm, question };
  }

  private section(id: string, title: string | HTMLElement, ...content: HTMLElement[]) {
    const section = el("div", "ls-section");
    section.dataset.section = id;
    section.append(typeof title === "string" ? el("h3", "", title) : title, ...content);
    this.sections.set(id, section);
    return section;
  }

  /** One thing to buy: a big button (picture, name, facts, why not) and how many there are. */
  private buyRow(key: string, name: string, picture: HTMLElement | undefined, action: () => LivestockAction, sendAs = key) {
    const row = el("div", "ls-row");
    const btn = button("btn small ls-buy");
    btn.dataset.buy = key;
    const label = el("span", "ls-label");
    const facts = el("small");
    const why = el("small", "ls-why");
    label.append(el("strong", "", name), facts, why);
    if (picture) btn.append(picture);
    btn.append(label);
    btn.addEventListener("click", () => {
      if (sendAs === "mill") this.holdStill();
      this.act(sendAs, action());
    });
    const count = el("span", "ls-count");
    row.append(btn, count);
    this.buys.set(key, { action: sendAs, btn, facts, why, count });
    return row;
  }

  private buildShop() {
    const page = el("div", "ls-page");
    page.dataset.page = "shop";
    const barns = LIVESTOCK_BARNS.map((barn) => this.buyRow(barn.id, barn.name, art(36, BARN_ART[barn.id]).holder, () => ({ action: "buy_barn", barn: barn.id })));

    const looks = el("div", "ls-looks");
    LIVESTOCK_WORKER_LOOKS.forEach((look, i) => {
      const pick = button("ls-look");
      pick.dataset.look = look;
      const face = el("i");
      face.style.backgroundImage = `url(${import.meta.env.BASE_URL}assets/livestock/workers.png)`;
      face.style.backgroundPositionX = `${-56 * i - 4}px`;
      pick.append(face, el("span", "", LIVESTOCK_WORKER_LOOK_LABELS[look]));
      pick.addEventListener("click", () => {
        this.look = look;
        this.render();
      });
      this.looks.set(look, pick);
      looks.append(pick);
    });
    const hire = this.buyRow("worker", "Thuê nhân viên", undefined, () => ({ action: "hire_worker", look: this.look }));

    const young = LIVESTOCK_ANIMALS.map((def) => {
      const { holder, picture } = art(36);
      setAnimalArt(picture, { species: def.id, level: 1, kg: 0, ready: 0 }, 36);
      return this.buyRow(def.id, def.name, holder, () => ({ action: "buy_animal", species: def.id, count: 1 }));
    });
    const mill = this.buyRow("mill", MILL_NAME, art(36, "mill_rest").holder, () => ({ action: "buy_mill" }));
    page.append(
      this.section("barn", "1. Chuồng", ...barns),
      this.section("worker", this.workerTitle, this.workerNote, looks, hire),
      this.section("animal", "3. Con giống", ...young),
      this.section("mill", this.millTitle, mill, millGuide()),
    );
    return page;
  }

  private buildStore() {
    const page = el("div", "ls-page");
    page.dataset.page = "store";
    const grid = el("div", "ls-products");
    for (const { id, name } of LIVESTOCK_PRODUCTS) {
      const cell = el("div", "ls-product");
      cell.dataset.product = id;
      const count = el("strong", "", "0");
      cell.append(art(28, PRODUCT_ART[id]).holder, count, el("span", "", name));
      this.products.set(id, { cell, count });
      grid.append(cell);
    }
    this.sellAll.id = "livestock-sell-all";
    this.sellAll.addEventListener("click", () => this.act("sell_products", { action: "sell_products" }));

    const millInfo = el("div", "ls-info");
    this.millTrack.append(this.millBar);
    millInfo.append(this.millState, this.millTrack, this.millTodo, this.buyRow("mill-store", "Mua máy xay cám", undefined, () => ({ action: "buy_mill" }), "mill"));
    this.millCard.append(art(52, "mill_rest").holder, millInfo);

    const rows = LIVESTOCK_ANIMALS.map(({ crop, id }) => {
      const row = el("div", "ls-crop");
      row.dataset.crop = crop;
      const cropName = getFarmCrop(crop)!.name;
      const label = el("span", "ls-label");
      const stock = el("small");
      const grow = el("small", "ls-why", `Trồng ${cropName.toLocaleLowerCase("vi")} ở vườn để có cám`);
      grow.hidden = true;
      label.append(el("strong", "", cropName), stock, grow);
      const less = button("ls-step-btn", "−");
      less.setAttribute("aria-label", `Giữ lại ít ${cropName} hơn`);
      const amount = el("span", "ls-amount");
      const more = button("ls-step-btn", "+");
      more.setAttribute("aria-label", `Giữ lại nhiều ${cropName} hơn`);
      less.addEventListener("click", () => this.changeKeep(crop, -1));
      more.addEventListener("click", () => this.changeKeep(crop, 1));
      const keep = el("span", "ls-keep");
      keep.append(less, amount, more);
      row.append(art(28, `crop_${ART_KIND[id]}`).holder, label, keep);
      this.crops.set(crop, { row, stock, grow, amount, less, more });
      this.sections.set(`crop:${crop}`, row);
      return row;
    });
    const title = el("div", "ls-title");
    title.append(el("h3", "", "Cám"), el("span", "ls-sub", "giữ lại để bán"));
    page.append(
      this.section("products", "Sản phẩm", grid, this.sellAll),
      this.section("millwork", MILL_NAME, this.millCard, millGuide()),
      this.section("feed", title, ...rows, el("p", "ls-note", "Máy xay chừa lại số nông sản này trong kho vườn. Nút Bán hết ở vườn vẫn bán cả phần đó.")),
    );
    return page;
  }

  /** One tap on +/-: shown at once, sent when the tapping stops. */
  private changeKeep(crop: string, by: 1 | -1) {
    const now = this.drafts.get(crop)?.amount ?? this.room.state.livestock.keep.get(crop) ?? 0;
    const stepped = by > 0 ? Math.floor(now / KEEP_STEP + 1) * KEEP_STEP : Math.ceil(now / KEEP_STEP - 1) * KEEP_STEP;
    const amount = Math.max(0, Math.min(LIVESTOCK_KEEP_MAX, stepped));
    clearTimeout(this.drafts.get(crop)?.timer);
    const draft: KeepDraft = { amount, sentAt: 0 };
    const send = () => {
      // While the one before is still on its way, this one waits.
      if (this.act(`keep:${crop}`, { action: "set_keep", crop, amount })) draft.sentAt = performance.now();
      else draft.timer = setTimeout(send, 200);
    };
    draft.timer = setTimeout(send, KEEP_SEND_MS);
    this.drafts.set(crop, draft);
    this.render();
  }

  // ---------------------------------------------------------------- Refreshing

  private isHost = () => !!this.room.state.players.get(this.room.sessionId)?.host;
  private read = () => livestockFromState(this.room.state.livestock);
  private stockOf = (crop: string) => this.room.state.farm.vegetables.get(crop) ?? 0;
  private readVegetables = () => Object.fromEntries(LIVESTOCK_ANIMALS.map(({ crop }) => [crop, this.stockOf(crop)]));
  private readSteps = (save: LivestockSave) => livestockSteps(save, this.readVegetables());

  private render() {
    this.checkSent();
    if (this.area !== "livestock") return;
    setHidden(this.body, !this.open);
    this.toggle.setAttribute("aria-expanded", String(this.open));
    if (!this.open) return;
    const save = this.read();
    const steps = this.readSteps(save);
    const host = this.isHost();
    const wallet = this.room.state.players.get(this.room.sessionId)?.money ?? 0;
    const now = this.serverNow();
    for (const [page, tab] of this.tabs) {
      tab.classList.toggle("selected", page === this.page);
      setHidden(this.pages[page], page !== this.page);
    }
    setHidden(this.guestNote, host);
    setText(this.guestNote, `Bạn là khách: xem được mọi thứ, còn mua bán là của ${this.room.state.hostName || "chủ trại"}.`);
    this.root.classList.toggle("compact", save.barns.length > 0 && save.workers.length > 0 && save.animals.length > 0);
    this.renderSteps(steps, host);
    if (this.page !== "animals") setHidden(this.pick, true);
    if (this.page === "animals") this.renderAnimals(save, host, now);
    else if (this.page === "shop") this.renderShop(save, host, wallet);
    else this.renderStore(save, steps, host, wallet, now);
  }

  private renderSteps(steps: readonly LivestockStep[], host: boolean) {
    const next = steps.find((s) => !s.done && !s.locked)?.id;
    for (const { id, label, done, locked, alerts } of steps) {
      const step = this.steps.get(id)!;
      step.classList.toggle("done", done);
      step.classList.toggle("next", id === next);
      step.classList.toggle("locked", locked);
      const title = `${label}: ${done ? "xong" : locked ? "chờ bước trước" : "còn thiếu"}`;
      if (step.title !== title) step.title = title;
      const { box, text, short, offer } = this.alerts.get(id)!;
      setHidden(box, locked || !alerts.length);
      const noMill = alerts.some((a) => a.code === "no_mill");
      box.classList.toggle("no-mill", noMill);
      box.classList.toggle("buy", noMill && host);
      setHidden(offer, !noMill || !host);
      if (alerts.length) {
        setText(text, alertText(alerts, host));
        setText(short, shortAlert(alerts, host));
      }
    }
    setHidden(this.calm, steps.some((s) => s.alerts.length > 0));
    setText(this.calm, this.log.hidden ? "✓ Đủ 4 bước, trại đang chạy" : this.log.textContent!);
    const hungry = outOfFeed(steps);
    setHidden(this.awayFeed, !hungry.length);
    if (hungry.length) setText(this.awayFeed, `⚠️ Hết cám: ${hungry.map((s) => s.name.toLocaleLowerCase("vi")).join(", ")}`);
  }

  private renderAnimals(save: LivestockSave, host: boolean, now: number) {
    const counts = new Map<string, number>([["", save.animals.length]]);
    for (const a of save.animals) {
      const { barn } = getLivestockAnimal(a.species)!;
      counts.set(barn, (counts.get(barn) ?? 0) + 1);
    }
    if (!counts.has(this.filter)) this.filter = "";
    const choose = counts.size > 2; // one barn only: nothing to choose
    setHidden(this.filterRow, !choose);
    setHidden(this.pick, !choose);
    setText(this.pick, this.filter ? FILTERS.find((f) => f.barn === this.filter)!.label : "Lọc");
    const unfolded = String(this.filterRow.classList.contains("open"));
    if (this.pick.getAttribute("aria-expanded") !== unfolded) this.pick.setAttribute("aria-expanded", unfolded);
    for (const { barn, label } of FILTERS) {
      const chip = this.filters.get(barn)!;
      setHidden(chip, !counts.has(barn));
      setText(chip, `${label} ${counts.get(barn) ?? 0}`);
      chip.classList.toggle("selected", barn === this.filter);
    }
    setHidden(this.noAnimals, save.animals.length > 0);

    const here = new Set(save.animals.map((a) => a.id));
    for (const [id, card] of this.cards) {
      if (here.has(id)) continue;
      card.root.remove();
      this.cards.delete(id);
    }
    if (this.asking && !here.has(this.asking.id)) this.asking = undefined;
    const care = livestockCareLimit(save);
    save.animals.forEach((a, i) => {
      let card = this.cards.get(a.id);
      if (!card) {
        card = this.buildCard(a);
        this.cards.set(a.id, card);
        this.cardList.append(card.root); // ids only go up, so the newest is last
      }
      this.renderCard(card, a, host, now, i < care);
    });
  }

  private renderCard(card: Card, a: LivestockAnimal, host: boolean, now: number, caredFor: boolean) {
    const hide = !!this.filter && getLivestockAnimal(a.species)!.barn !== this.filter;
    setHidden(card.root, hide);
    if (hide) return;
    setAnimalArt(card.picture, a, 52);
    const { price, kind } = livestockSalePrice(a);
    setText(card.level, `Lv ${a.level}`);
    setText(card.stage, stageText(a) + (host ? "" : ` · giá ${formatPrice(price)}`));
    setBar(card.bar, growth(a, now));
    setText(card.status, statusText(a, now, caredFor));
    card.status.classList.toggle("hungry", !a.eatUntil);
    const hint = sellHint(a);
    setHidden(card.hint, !hint);
    setText(card.hint, hint);

    const asking = host && this.asking?.id === a.id;
    const [verb, more] = kind === "meat" ? ["Bán", ""] : ["Trả giống", " (nửa giá mua)"];
    setHidden(card.sell, !host || asking);
    setText(card.sell, `${verb} ${money(price)}`);
    setDisabled(card.sell, this.sent.has(`sell:${a.id}`));
    setHidden(card.confirm, !asking);
    if (asking) setText(card.question, `${verb} ${animalName(a)} lấy ${money(price)}${more}?`);
  }

  /** `owned` = nothing left to buy here, said with this text. */
  private renderBuy(key: string, host: boolean, facts: string, block: string, { count = "", owned = "" } = {}) {
    const row = this.buys.get(key)!;
    const why = owned || (host ? block : "Chỉ chủ trại mua được");
    setText(row.facts, facts);
    setText(row.why, why);
    setHidden(row.why, !why);
    setText(row.count, count);
    setHidden(row.count, !count);
    setDisabled(row.btn, !!why || this.sent.has(row.action));
    row.btn.classList.toggle("owned", !!owned);
  }

  private renderShop(save: LivestockSave, host: boolean, wallet: number) {
    for (const { id, price, capacity } of LIVESTOCK_BARNS) {
      const owned = save.barns.includes(id);
      this.renderBuy(id, host, `${owned ? "" : `${formatPrice(price)} · `}chứa ${capacity} con`, shortOf(price, wallet),
        owned ? { owned: "✓ Đã có", count: `${livestockBarnCount(save, id)}/${capacity}` } : {});
    }
    setText(this.workerTitle, `2. Nhân viên ${save.workers.length}/${LIVESTOCK_WORKER_MAX}`);
    setText(this.workerNote, `Tự xay cám, cho ăn, thu và dọn, kể cả khi bạn thoát. ${careText(save)}.`);
    for (const [look, pick] of this.looks) pick.classList.toggle("selected", look === this.look);
    this.renderBuy("worker", host, `${formatPrice(LIVESTOCK_WORKER_PRICE)} một người, trả một lần`, shortOf(LIVESTOCK_WORKER_PRICE, wallet),
      save.workers.length >= LIVESTOCK_WORKER_MAX ? { owned: "✓ Đã đủ người" } : {});
    for (const def of LIVESTOCK_ANIMALS) {
      const have = save.animals.filter((a) => a.species === def.id).length;
      this.renderBuy(def.id, host, `${formatPrice(def.price)} · ăn ${getFarmCrop(def.crop)!.name.toLocaleLowerCase("vi")}`, animalBlock(save, def, wallet), { count: have ? `${have} con` : "" });
    }
    setText(this.millTitle, this.millFirst ? (save.mill ? MILL_NAME : `Còn thiếu: ${MILL_NAME}`) : `4. ${MILL_NAME}`);
    this.renderBuy("mill", host, save.mill ? "đang ở trại" : `${formatPrice(LIVESTOCK_MILL_PRICE)} · mua là có ngay ở trại`, shortOf(LIVESTOCK_MILL_PRICE, wallet), save.mill ? { owned: "✓ Đã có" } : {});
  }

  private renderStore(save: LivestockSave, steps: readonly LivestockStep[], host: boolean, wallet: number, now: number) {
    for (const [id, { cell, count }] of this.products) {
      const n = save.products[id]?.count ?? 0;
      setText(count, n.toLocaleString("vi-VN"));
      cell.classList.toggle("none", !n);
    }
    const value = livestockProductsValue(save);
    setHidden(this.sellAll, !host);
    setDisabled(this.sellAll, !value || this.sent.has("sell_products"));
    setText(this.sellAll, value ? `Bán hết · +${money(value)}` : "Chưa có gì để bán");

    const { code, text, todo, left } = millStatus(save, this.readVegetables(), now);
    const noMill = code === "none";
    setText(this.millState, noMill && !host ? alertText([{ code: "no_mill", text: "" }], host) : text);
    // The button says it already, and a guest can't do any of it.
    setText(this.millTodo, noMill || !host ? "" : todo);
    setHidden(this.millTodo, !this.millTodo.textContent);
    setHidden(this.millTrack, left === undefined);
    setBar(this.millBar, left === undefined ? 0 : 1 - left / (LIVESTOCK_MILL_SECONDS * 1000));
    const buy = this.buys.get("mill-store")!;
    setHidden(buy.btn.parentElement!, !noMill || !host);
    this.renderBuy("mill-store", host, `${formatPrice(LIVESTOCK_MILL_PRICE)} · có ngay ở trại`, shortOf(LIVESTOCK_MILL_PRICE, wallet));

    const short = new Set(outOfFeed(steps).map((s) => s.crop));
    for (const { crop, name } of LIVESTOCK_ANIMALS) {
      const { row, stock, grow, amount, less, more } = this.crops.get(crop)!;
      const synced = save.keep[crop] ?? 0;
      const draft = this.drafts.get(crop);
      if (draft?.sentAt && (draft.amount === synced || performance.now() - draft.sentAt > ANSWER_MS)) this.drafts.delete(crop);
      const keep = this.drafts.get(crop)?.amount ?? synced;
      setText(stock, `${name} · cám ${save.feed[crop] ?? 0} · kho ${this.stockOf(crop)}`);
      setText(amount, String(keep));
      setHidden(less, !host);
      setHidden(more, !host);
      setDisabled(less, keep <= 0);
      setDisabled(more, keep >= LIVESTOCK_KEEP_MAX);
      row.classList.toggle("short", short.has(crop));
      setHidden(grow, !short.has(crop) || this.stockOf(crop) > 0);
    }
  }
}
