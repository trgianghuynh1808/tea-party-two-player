import type { Room } from "@colyseus/sdk";
import {
  FARM_CROPS,
  FARM_PHASE_LABELS,
  FARM_LAND_COUNT,
  FARM_LAND_PRICES,
  farmLandPlots,
  FARM_BIRD_MAX,
  FARM_BIRDS,
  FARM_BIRD_PRICE,
  FARM_WORKER_APPEARANCES,
  FARM_WORKER_APPEARANCE_LABELS,
  FARM_WORKER_HIRE_PRICE,
  FARM_WORKER_MAX,
  FARM_WORKER_TASK_LABELS,
  FARM_WORKER_WORK_SECONDS,
  Messages,
  type FarmCropDef,
  ServerEvents,
  farmCropGrowSeconds,
  farmStorageSellValue,
  getFarmBird,
  getFarmCrop,
  type Area,
  type FarmCropPhase,
  type FarmWorkerAppearance,
  type FarmWorkerTask,
} from "@boba/shared";
import { farmItemArtUrl, farmPestArtUrl, farmSeedArtUrl } from "../scenes/farmArt";
import { farmBirdSheetUrl } from "../scenes/farmBirdArt";
import { WORKER_ART_DIR } from "../scenes/farmWorkerArt";
import type { BobaShopState, FarmPlot } from "@boba/shared/schema";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the panel re-reads the synced garden (phases, counts, button states). */
const UPDATE_MS = 300;
/** How long a server message (error / sell result) stays readable. */
const MSG_MS = 6000;

/** Emoji of each worker task, shown in the garden's worker status lines. */
const TASK_EMOJI: Record<FarmWorkerTask, string> = { till: "⛏️", sow: "🌱", water: "💧", harvest: "🧺" };

/** A small avatar: the first cell (standing, facing front) of a worker look's sheet, cut with CSS. */
const workerAvatar = (look: string) => {
  const avatar = el("span", "farm-worker-avatar");
  avatar.style.backgroundImage = `url(${WORKER_ART_DIR}/${look}.png)`;
  return avatar;
};

/** A small avatar: the first pose of a bird look's sheet (4 poses of 120x100), cut with CSS. */
const birdAvatar = (level: number) => {
  const avatar = el("span", "farm-bird-avatar");
  avatar.style.backgroundImage = `url(${farmBirdSheetUrl(level)})`;
  return avatar;
};

/**
 * The garden's sidebar panel, shown while the local player is in the garden. Three tabs:
 * - 🌱 Vườn: view only. One card per plot (state + progress bar), #farm-worker-status lists every
 *   hired worker with what it is doing now and #farm-bird-status every bird. Workers and birds
 *   tend the garden; the panel has no plot picking and no tending buttons.
 * - 🛒 Cửa hàng: all host-only. Mua ô is one button that always buys the next land (computed from
 *   the synced plots when clicked); then seeds, workers (up to FARM_WORKER_MAX, each does all four
 *   tasks; the host picks the look) and the next bird.
 * - 🏚️ Nhà kho: three grids (seeds / produce / pests) of square cells, only the stocked ones shown;
 *   #farm-sell-all sells all produce and pests at once (host only, money to the host).
 * The buttons are built once and only their text / disabled / bar width change per render, so a
 * button the player is focused on is never torn down by a patch. Errors and sell results
 * arrive on the room's InteractFailed channel and are shown in #farm-msg.
 */
/** Seed button text: price, total grow time and EXP per hand harvest. */
const seedLabel = (crop: FarmCropDef): string =>
  `+1 hạt ${crop.name} · $${crop.seedPrice} · ~${farmCropGrowSeconds(crop)}s · +${crop.exp} EXP`;

export class FarmPanel {
  private area: Area = "shop";
  private page: "garden" | "shop" | "store" = "garden";
  private readonly timer: ReturnType<typeof setInterval>;
  private msgTimer?: ReturnType<typeof setTimeout>;

  private readonly noteEl = el("p", "farm-note");
  private readonly msgEl = el("p", "farm-msg");
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly pages: Partial<Record<"garden" | "shop" | "store", HTMLElement>> = {};
  private readonly landCards: HTMLElement[] = [];
  private readonly landTitles: HTMLElement[] = [];
  /** One compact row per plot (index = plot id) inside its land card. */
  private readonly plotStates: HTMLElement[] = [];
  private readonly buyPlotBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly birdBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly birdTitle = el("h3", "");
  private readonly birdPicks = new Map<number, HTMLButtonElement>();
  /** The species the buy button purchases (1..FARM_BIRD_MAX_LEVEL). */
  private birdPick = 1;
  /** Bird status section of the Vườn tab: one row per bird, rebuilt only when the count changes. */
  private readonly birdStatusEl = el("div", "farm-section");
  private readonly birdStatusRows: { row: HTMLElement; state: HTMLElement }[] = [];
  private birdEmptyEl?: HTMLElement;
  private readonly buySeedsBtns = new Map<string, HTMLButtonElement>();
  private readonly seedRows = new Map<string, HTMLElement>();
  private readonly seedLabels = new Map<string, HTMLElement>();
  private readonly seedCounts = new Map<string, HTMLElement>();
  private readonly workerTitle = el("h3", "");
  private readonly workerPicks = new Map<FarmWorkerAppearance, HTMLButtonElement>();
  private workerLook: FarmWorkerAppearance = "sunflower";
  private readonly hireBtn = el("button", "btn small") as HTMLButtonElement;
  /** Worker status section of the Vườn tab: one row per worker, rebuilt only when the count changes. */
  private readonly workerStatusEl = el("div", "farm-section");
  private readonly workerStatusRows: { row: HTMLElement; state: HTMLElement }[] = [];
  private workerEmptyEl?: HTMLElement;
  /** Warehouse cells by "<kind>:<species>" (kind = seeds / vegetables / pests), shown only while stocked. */
  private readonly storeCells = new Map<string, HTMLElement>();
  private readonly storeCounts = new Map<string, HTMLElement>();
  /** "Chưa có" line of each warehouse group, shown while the group's grid is empty. */
  private readonly storeEmpty = new Map<string, HTMLElement>();
  /** The single warehouse button: sells every stored vegetable and pest at once. */
  private readonly sellAllBtn = el("button", "btn small") as HTMLButtonElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
  ) {
    this.root.classList.add("farm-panel");
    this.buyPlotBtn.id = "farm-buy-plot";
    this.birdBtn.id = "farm-buy-bird";
    this.birdBtn.type = "button";
    this.birdTitle.id = "farm-bird-title";
    this.birdStatusEl.id = "farm-bird-status";
    this.workerTitle.id = "farm-worker-title";
    this.hireBtn.id = "farm-hire-worker";
    this.hireBtn.type = "button";
    this.workerStatusEl.id = "farm-worker-status";
    this.msgEl.id = "farm-msg";
    this.msgEl.hidden = true;
    this.sellAllBtn.id = "farm-sell-all";
    this.sellAllBtn.type = "button";

    const send = (payload: object) => this.room.send(Messages.FarmAction, payload);
    /** Click = act now (the server validates everything again). */
    const wire = (btn: HTMLButtonElement, payload: () => object) =>
      btn.addEventListener("click", () => {
        send(payload());
        btn.blur(); // keep Space for the game
      });

    // Tabs: three pages, one visible at a time.
    const tabsEl = el("div", "farm-tabs");
    for (const [page, label] of [
      ["garden", "🌱 Vườn"],
      ["shop", "🛒 Cửa hàng"],
      ["store", "🏚️ Nhà kho"],
    ] as const) {
      const tab = el("button", "farm-tab", label) as HTMLButtonElement;
      tab.type = "button";
      tab.dataset.tab = page;
      tab.addEventListener("click", () => {
        this.page = page;
        this.render();
        tab.blur();
      });
      this.tabs.push(tab);
      tabsEl.append(tab);
    }

    // 🌱 Vườn: one view-only card per plot, then the worker and bird status.
    const garden = el("section", "farm-page");
    garden.dataset.page = "garden";
    const plotsEl = el("div", "farm-plots");
    for (let land = 0; land < FARM_LAND_COUNT; land++) {
      const card = el("div", "farm-plot farm-land");
      card.dataset.land = String(land);
      const title = el("strong", "", `Ô ${land + 1}`);
      card.append(title);
      for (const id of farmLandPlots(land)) {
        const row = el("span", "farm-cell", "");
        row.dataset.plot = String(id);
        this.plotStates[id] = row;
        card.append(row);
      }
      this.landCards.push(card);
      this.landTitles.push(title);
      plotsEl.append(card);
    }
    this.workerStatusEl.append(el("h3", "", "Nhân viên"));
    this.birdStatusEl.append(el("h3", "", "Chim bắt sâu"));
    garden.append(el("h2", "", "Ô đất & cây"), plotsEl, this.workerStatusEl, this.birdStatusEl);
    this.pages.garden = garden;

    // 🛒 Cửa hàng: everything host-only; plot buttons aim at the next plot that needs them.
    const shop = el("section", "farm-page");
    shop.dataset.page = "shop";
    shop.hidden = true;
    const land = el("div", "farm-section");
    land.append(el("h3", "", "Đất"));
    this.buyPlotBtn.type = "button";
    wire(this.buyPlotBtn, () => ({ action: "buy_land", land: this.nextLandToBuy() }));
    land.append(this.buyPlotBtn);
    const seeds = el("div", "farm-section");
    seeds.append(el("h3", "", "Hạt giống"));
    for (const crop of FARM_CROPS) {
      const row = el("div", "farm-row");
      const btn = el("button", "btn small farm-buy-seeds") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.species = crop.id;
      // The shop thumbnail shows the finished produce (item), not the seed sprout.
      const thumb = el("img", "farm-thumb");
      thumb.src = farmItemArtUrl(crop.id);
      thumb.alt = "";
      const label = el("span", "farm-buy-label", seedLabel(crop));
      btn.append(thumb, label);
      wire(btn, () => ({ action: "buy_seed", species: crop.id, count: 1 }));
      const count = el("span", "farm-count", "0 hạt");
      this.buySeedsBtns.set(crop.id, btn);
      this.seedRows.set(crop.id, row);
      this.seedLabels.set(crop.id, label);
      this.seedCounts.set(crop.id, count);
      row.append(btn, count);
      seeds.append(row);
    }
    const workers = el("div", "farm-section");
    workers.append(this.workerTitle);
    // The host picks the look (two choices); every worker does all four tasks.
    const picks = el("div", "farm-worker-picks");
    for (const look of FARM_WORKER_APPEARANCES) {
      const btn = el("button", "farm-worker-pick") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.look = look;
      btn.append(workerAvatar(look), el("span", "", FARM_WORKER_APPEARANCE_LABELS[look]));
      btn.addEventListener("click", () => {
        this.workerLook = look;
        this.render();
        btn.blur(); // keep Space for the game
      });
      this.workerPicks.set(look, btn);
      picks.append(btn);
    }
    wire(this.hireBtn, () => ({ action: "hire_worker", appearance: this.workerLook }));
    workers.append(picks, this.hireBtn);
    const birds = el("div", "farm-section");
    birds.append(this.birdTitle);
    // The host picks one of the two looks (same price and speed); each bird flies its own trips (at most FARM_BIRD_MAX).
    const birdPicks = el("div", "farm-bird-picks");
    for (const def of FARM_BIRDS) {
      const btn = el("button", "farm-bird-pick") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.level = String(def.level);
      btn.append(birdAvatar(def.level), el("span", "", def.name));
      btn.addEventListener("click", () => {
        this.birdPick = def.level;
        this.render();
        btn.blur(); // keep Space for the game
      });
      this.birdPicks.set(def.level, btn);
      birdPicks.append(btn);
    }
    wire(this.birdBtn, () => ({ action: "buy_bird", level: this.birdPick }));
    birds.append(birdPicks, this.birdBtn);
    shop.append(el("h2", "", "Cửa hàng vườn"), land, seeds, workers, birds);
    this.pages.shop = shop;

    // 🏚️ Nhà kho: what's stored; selling pays the host.
    const store = el("section", "farm-page");
    store.dataset.page = "store";
    store.hidden = true;
    const groups = [
      { kind: "seeds", title: "Hạt giống", art: farmSeedArtUrl, name: (c: FarmCropDef) => `Hạt ${c.name}` },
      { kind: "vegetables", title: "Nông sản", art: farmItemArtUrl, name: (c: FarmCropDef) => c.name },
      { kind: "pests", title: "Sâu", art: (id: string) => farmPestArtUrl(id), name: (c: FarmCropDef) => c.pestName },
    ] as const;
    const sections: HTMLElement[] = [];
    for (const group of groups) {
      const section = el("div", "farm-section");
      section.dataset.kind = group.kind;
      section.append(el("h3", "", group.title));
      const grid = el("div", "farm-inv-grid");
      grid.dataset.kind = group.kind;
      for (const crop of FARM_CROPS) {
        const cell = el("div", "farm-inv-cell");
        cell.dataset.kind = group.kind;
        cell.dataset.species = crop.id;
        cell.title = group.name(crop);
        cell.hidden = true;
        const img = el("img", "farm-inv-img");
        img.src = group.art(crop.id);
        img.alt = group.name(crop);
        const count = el("span", "farm-inv-count", "0");
        cell.append(img, count);
        this.storeCells.set(`${group.kind}:${crop.id}`, cell);
        this.storeCounts.set(`${group.kind}:${crop.id}`, count);
        grid.append(cell);
      }
      const empty = el("p", "farm-note farm-inv-empty", "Chưa có");
      this.storeEmpty.set(group.kind, empty);
      section.append(grid, empty);
      sections.push(section);
    }
    // One click sells every stored vegetable and pest (the server pays the host and reports it in #farm-msg).
    this.sellAllBtn.addEventListener("click", () => {
      send({ action: "sell_all" });
      this.sellAllBtn.blur(); // keep Space for the game
    });
    sections[1].append(this.sellAllBtn);
    store.append(el("h2", "", "Nhà kho"), ...sections);
    this.pages.store = store;

    this.root.replaceChildren(tabsEl, this.noteEl, this.msgEl, garden, shop, store);
    this.timer = setInterval(() => this.render(), UPDATE_MS);

    // The room's message channel also carries the garden's outcome lines (errors + sell results).
    this.room.onMessage(ServerEvents.InteractFailed, (msg: { reason: string }) => {
      if (this.area !== "farm") return;
      this.showMsg(msg.reason);
    });
  }

  /** The local player moved: the panel only lives in the garden. */
  setArea(area: Area) {
    this.area = area;
    this.root.hidden = area !== "farm";
    if (area === "farm") this.render();
  }

  destroy() {
    clearInterval(this.timer);
    clearTimeout(this.msgTimer);
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private render() {
    if (this.area !== "farm") return;
    const state = this.room.state;
    const me = state.players.get(this.room.sessionId);
    const host = !!me?.host;
    const money = me?.money ?? 0;
    const farm = state.farm;
    this.noteEl.textContent = host
      ? "Vườn của bạn — nhân viên và chim tự chăm cây; mua ô, nhân viên, chim ở tab Cửa hàng."
      : "Bạn là khách: nhân viên và chim tự chăm cây; mua và bán chỉ dành cho chủ vườn.";

    for (const tab of this.tabs) tab.classList.toggle("selected", tab.dataset.tab === this.page);
    for (const [page, node] of Object.entries(this.pages)) node!.hidden = page !== this.page;

    const now = Date.now();
    for (let land = 0; land < FARM_LAND_COUNT; land++) this.updateLandCard(land, now);
    this.updateWorkers(now);
    this.updateBirds(now);
    this.updateShop(host, money);
    this.updateStore(host, farm);
  }

  // ---------------------------------------------------------------- 🌱 Vườn

  private updateLandCard(land: number, now: number) {
    const plots = this.room.state.farm.plots;
    const ids = farmLandPlots(land);
    const owned = !!plots[ids[0]]?.owned;
    this.landCards[land].classList.toggle("locked", !owned);
    this.landTitles[land].textContent = owned ? `Ô ${land + 1}` : `Ô ${land + 1} · Chưa mua · $${FARM_LAND_PRICES[land] ?? "?"}`;
    for (const id of ids) this.plotStates[id].textContent = owned ? this.plotText(id, plots[id], now) : "";
  }

  /** One compact line for a plot: number, state or phase, countdown, pest. */
  private plotText(id: number, plot: FarmPlot | undefined, now: number): string {
    const head = `#${id + 1}`;
    if (!plot) return `${head} · —`;
    let state: string;
    if (plot.cropSpecies && plot.cropPhase) {
      const phase = (plot.cropPhase || "") as FarmCropPhase;
      const cropName = getFarmCrop(plot.cropSpecies)?.name ?? plot.cropSpecies;
      if (phase === "sown") state = `${cropName} — cần tưới`;
      else if (phase === "ripe") state = `${cropName} — thu được!`;
      else {
        const left = Math.max(0, plot.phaseEndsAt - now);
        state = `${FARM_PHASE_LABELS[phase] ?? phase} · ${cropName} · còn ${Math.ceil(left / 1000)}s`;
      }
      if (plot.pest) state += " 🐛";
    } else state = plot.tilled ? "Đã sới, chờ gieo" : "Đất trống";
    return `${head} · ${state}`;
  }

  /** First land not yet bought (lands are bought in order), or -1 when all are owned. */
  private nextLandToBuy(): number {
    const plots = this.room.state.farm.plots;
    for (let land = 0; land < FARM_LAND_COUNT; land++) if (!plots[farmLandPlots(land)[0]]?.owned) return land;
    return -1;
  }

  // ---------------------------------------------------------------- 🛒 Cửa hàng

  private updateShop(host: boolean, money: number) {
    const farm = this.room.state.farm;

    // Mua ô: always the first plot not yet bought.
    const buyIdx = this.nextLandToBuy();
    const price = buyIdx >= 0 ? FARM_LAND_PRICES[buyIdx] : 0;
    this.buyPlotBtn.disabled = !host || buyIdx < 0;
    this.buyPlotBtn.textContent = buyIdx < 0 ? `✓ Đã mua đủ ${FARM_LAND_COUNT} ô` : `Mua Ô ${buyIdx + 1} · $${price}`;
    this.buyPlotBtn.title = !host
      ? "Chỉ chủ vườn mua đất"
      : buyIdx < 0
        ? "Đã mua hết các ô đất"
        : money < price
          ? `Không đủ tiền (cần $${price})`
          : "Mua ô đất kế tiếp";

    for (const crop of FARM_CROPS) {
      const btn = this.buySeedsBtns.get(crop.id)!;
      const label = this.seedLabels.get(crop.id)!;
      const have = farm.seeds.get(crop.id) ?? 0;
      btn.disabled = !host || money < crop.seedPrice;
      label.textContent = seedLabel(crop);
      btn.title = !host
        ? "Chỉ chủ vườn mua hạt"
        : `Mua thêm hạt (đang có ${have})`;
      this.seedCounts.get(crop.id)!.textContent = `${have} hạt`;
    }

    this.updateWorkerShop(host, money);

    this.updateBirdShop(host, money);
  }

  /** The bird controls: title with the count, the look picker and the one buy button. */
  private updateBirdShop(host: boolean, money: number) {
    const count = this.room.state.farm.birds.length;
    const full = count >= FARM_BIRD_MAX;
    const def = getFarmBird(this.birdPick) ?? FARM_BIRDS[0];
    this.birdTitle.textContent = `Chim ${count}/${FARM_BIRD_MAX}`;
    for (const [level, btn] of this.birdPicks) btn.classList.toggle("selected", level === def.level);
    this.birdBtn.disabled = !host || full || money < FARM_BIRD_PRICE;
    this.birdBtn.textContent = full ? `✓ Đã đủ ${FARM_BIRD_MAX} chim` : `Mua ${def.name} · $${FARM_BIRD_PRICE}`;
    this.birdBtn.title = !host
      ? "Chỉ chủ vườn mua chim"
      : full
        ? `Đã đủ ${FARM_BIRD_MAX} chim`
        : money < FARM_BIRD_PRICE
          ? "Không đủ tiền"
          : "Chim tự bắt sâu vào kho chung, kể cả khi bạn thoát";
  }

  /** The hire controls: title with the count, the look picker and the one hire button. */
  private updateWorkerShop(host: boolean, money: number) {
    const count = this.room.state.farm.workers.length;
    const full = count >= FARM_WORKER_MAX;
    this.workerTitle.textContent = `Nhân viên ${count}/${FARM_WORKER_MAX} · $${FARM_WORKER_HIRE_PRICE}/người`;
    for (const [look, btn] of this.workerPicks) btn.classList.toggle("selected", look === this.workerLook);
    this.hireBtn.disabled = !host || full || money < FARM_WORKER_HIRE_PRICE;
    this.hireBtn.textContent = full ? `✓ Đã đủ ${FARM_WORKER_MAX} nhân viên` : `Thuê nhân viên · $${FARM_WORKER_HIRE_PRICE}`;
    this.hireBtn.title = !host
      ? "Chỉ chủ vườn thuê nhân viên"
      : full
        ? `Đã thuê đủ ${FARM_WORKER_MAX} nhân viên`
        : money < FARM_WORKER_HIRE_PRICE
          ? "Không đủ tiền"
          : "Nhân viên tự làm cả 4 việc, kể cả khi bạn thoát";
  }

  // ---------------------------------------------------------------- 🌱 Vườn: worker status

  /** One line per worker, from the synced trip milestones; nodes are rebuilt only when the count changes. */
  private updateWorkers(now: number) {
    const workers = Array.from(this.room.state.farm.workers);
    if (this.workerStatusRows.length !== workers.length) {
      for (const { row } of this.workerStatusRows) row.remove();
      this.workerStatusRows.length = 0;
      this.workerEmptyEl?.remove();
      this.workerEmptyEl = undefined;
      if (workers.length === 0) {
        this.workerEmptyEl = el("p", "farm-note", "Chưa thuê nhân viên nào");
        this.workerStatusEl.append(this.workerEmptyEl);
      }
      workers.forEach((w, i) => {
        const row = el("div", "farm-worker-row");
        row.dataset.index = String(i);
        const state = el("span", "farm-worker-state");
        const info = el("span", "farm-worker-info");
        info.append(el("strong", "", `Nhân viên ${i + 1}`), state);
        row.append(workerAvatar(w.appearance), info);
        this.workerStatusEl.append(row);
        this.workerStatusRows.push({ row, state });
      });
    }
    workers.forEach((w, i) => {
      const { row, state } = this.workerStatusRows[i];
      const avatar = row.firstElementChild as HTMLElement;
      const url = `url(${WORKER_ART_DIR}/${w.appearance}.png)`;
      if (avatar.style.backgroundImage !== url) avatar.style.backgroundImage = url;
      const task = w.task as FarmWorkerTask;
      const label = (FARM_WORKER_TASK_LABELS[task] ?? "").toLowerCase();
      let text: string;
      if (w.plotId < 0) text = "😴 Đang nghỉ ở nhà";
      else if (now < w.workAt) text = `🚶 Đi tới ô ${w.plotId + 1} để ${label}`;
      else if (now < w.workAt + FARM_WORKER_WORK_SECONDS * 1000) text = `${TASK_EMOJI[task] ?? "🛠️"} Đang ${label} ô ${w.plotId + 1}`;
      else text = "🏠 Đang về nhà";
      if (state.textContent !== text) state.textContent = text;
      row.classList.toggle("active", w.plotId >= 0);
    });
  }

  // ---------------------------------------------------------------- 🌱 Vườn: bird status

  /** One line per bird, from the synced trip milestones; nodes are rebuilt only when the count changes. */
  private updateBirds(now: number) {
    const birds = Array.from(this.room.state.farm.birds);
    if (this.birdStatusRows.length !== birds.length) {
      for (const { row } of this.birdStatusRows) row.remove();
      this.birdStatusRows.length = 0;
      this.birdEmptyEl?.remove();
      this.birdEmptyEl = undefined;
      if (birds.length === 0) {
        this.birdEmptyEl = el("p", "farm-note", "Chưa có chim nào");
        this.birdStatusEl.append(this.birdEmptyEl);
      }
      birds.forEach((_, i) => {
        const row = el("div", "farm-bird-row");
        row.dataset.index = String(i);
        const state = el("span", "farm-bird-state");
        const info = el("span", "farm-bird-info");
        const name = el("strong", "");
        info.append(name, state);
        row.append(el("span", "farm-bird-icon", "🐦"), info);
        this.birdStatusEl.append(row);
        this.birdStatusRows.push({ row, state });
      });
    }
    birds.forEach((b, i) => {
      const { row, state } = this.birdStatusRows[i];
      const name = row.querySelector("strong")!;
      const title = `${getFarmBird(b.level)?.name ?? "Chim"} ${i + 1}`;
      if (name.textContent !== title) name.textContent = title;
      let text: string;
      if (b.plotId < 0) text = "😴 Đang đậu ở tổ";
      else if (now < b.workAt) text = `🕊️ Bay tới ô ${b.plotId + 1}`;
      else if (now < b.workAt + FARM_WORKER_WORK_SECONDS * 1000) text = `🐦 Đang bắt sâu ô ${b.plotId + 1}`;
      else text = "🏠 Đang về tổ";
      if (state.textContent !== text) state.textContent = text;
      row.classList.toggle("active", b.plotId >= 0);
    });
  }

  // ---------------------------------------------------------------- 🏚️ Nhà kho

  private updateStore(host: boolean, farm: BobaShopState["farm"]) {
    const stocked = { seeds: 0, vegetables: 0, pests: 0 };
    const vegetables: Record<string, number> = {};
    const pests: Record<string, number> = {};
    for (const crop of FARM_CROPS) {
      const counts = {
        seeds: farm.seeds.get(crop.id) ?? 0,
        vegetables: farm.vegetables.get(crop.id) ?? 0,
        pests: farm.pests.get(crop.id) ?? 0,
      };
      vegetables[crop.id] = counts.vegetables;
      pests[crop.id] = counts.pests;
      for (const kind of ["seeds", "vegetables", "pests"] as const) {
        const n = counts[kind];
        const cell = this.storeCells.get(`${kind}:${crop.id}`)!;
        if (cell.hidden !== n < 1) cell.hidden = n < 1;
        const text = String(n);
        const countEl = this.storeCounts.get(`${kind}:${crop.id}`)!;
        if (countEl.textContent !== text) countEl.textContent = text;
        if (n > 0) stocked[kind]++;
      }
    }
    for (const kind of ["seeds", "vegetables", "pests"] as const) this.storeEmpty.get(kind)!.hidden = stocked[kind] > 0;
    const total = farmStorageSellValue({ vegetables, pests });
    const any = stocked.vegetables + stocked.pests > 0;
    this.sellAllBtn.disabled = !host || !any;
    this.sellAllBtn.textContent = `Bán hết · +$${total}`;
    this.sellAllBtn.title = !host
      ? "Chỉ chủ vườn bán (tiền vào ví chủ)"
      : !any
        ? "Kho không có nông sản hay sâu để bán"
        : "Bán hết nông sản và sâu trong kho, tiền vào ví bạn";
  }

  // ---------------------------------------------------------------- Messages

  private showMsg(text: string) {
    clearTimeout(this.msgTimer);
    // Sell results share the room's message channel: "Đã bán" is the success wording.
    const ok = text.includes("Đã bán");
    this.msgEl.textContent = text;
    this.msgEl.className = `farm-msg ${ok ? "ok" : "bad"}`;
    this.msgEl.hidden = false;
    this.msgTimer = setTimeout(() => (this.msgEl.hidden = true), MSG_MS);
  }
}
