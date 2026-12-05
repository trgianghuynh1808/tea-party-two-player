import type { Room } from "@colyseus/sdk";
import {
  FARM_CROPS,
  FARM_PHASE_LABELS,
  FARM_PLOT_COUNT,
  FARM_PLOT_PRICES,
  FARM_POT_MAX_LEVEL,
  FARM_POT_PRICE,
  FARM_BIRD_MAX,
  FARM_BIRDS,
  FARM_WORKER_APPEARANCES,
  FARM_WORKER_APPEARANCE_LABELS,
  FARM_WORKER_HIRE_PRICE,
  FARM_WORKER_MAX,
  FARM_WORKER_TASK_LABELS,
  FARM_WORKER_WORK_SECONDS,
  Messages,
  ServerEvents,
  canUseFarmShopCrop,
  farmPhaseSeconds,
  farmPotUpgradeChance,
  farmUpgradePestSpecies,
  getFarmBird,
  getFarmCrop,
  isFarmSeedRetired,
  type Area,
  type FarmCropDef,
  type FarmCropPhase,
  type FarmWorkerAppearance,
  type FarmWorkerTask,
} from "@boba/shared";
import { farmArtUrl, farmPotArtUrl } from "../scenes/farmArt";
import { WORKER_ART_DIR } from "../scenes/farmWorkerArt";
import type { BobaShopState, FarmPlot } from "@boba/shared/schema";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the panel re-reads the synced garden (phases, counts, button states). */
const UPDATE_MS = 300;
/** How long a server message (error / pot upgrade result) stays readable. */
const MSG_MS = 6000;

const ROMAN = ["I", "II", "III"];
const CROP_EMOJI: Record<string, string> = { lettuce: "🥬", carrot: "🥕" };
/** Emoji of each worker task, shown in the garden's worker status lines. */
const TASK_EMOJI: Record<FarmWorkerTask, string> = { till: "⛏️", sow: "🌱", water: "💧", harvest: "🧺" };

/** A small avatar: the first cell (standing, facing front) of a worker look's sheet, cut with CSS. */
const workerAvatar = (look: string) => {
  const avatar = el("span", "farm-worker-avatar");
  avatar.style.backgroundImage = `url(${WORKER_ART_DIR}/${look}.png)`;
  return avatar;
};

/**
 * The garden's sidebar panel, shown while the local player is in the garden. Three tabs:
 * - 🌱 Vườn: one card per plot (tap one to pick it) and the actions on the picked plot — sới,
 *   tưới, bắt sâu, thu hoạch (open to everyone in the garden), the seed picker + gieo (any
 *   species still in the shared store grows in the plot's pot) and nâng chậu (host only).
 *   Below the actions, #farm-worker-status lists every hired worker with what it is doing now.
 * - 🛒 Cửa hàng: buy the picked plot, one shared pot for it, seeds, workers (up to FARM_WORKER_MAX,
 *   each does all four tasks; the host picks the look) and the next bird — all host-only.
 * - 🏚️ Nhà kho: how much of everything is stored; sell vegetables (host only, money to the host).
 * The buttons are built once and only their text / disabled / bar width change per render, so a
 * button the player is focused on is never torn down by a patch. Errors and pot upgrade results
 * arrive on the room's InteractFailed channel and are shown in #farm-msg.
 * Nâng chậu previews in a fixed dialog (#farm-upgrade-popup) before anything is spent (T77):
 * Hủy / Esc / leaving the garden only close it; Xác nhận closes it, re-checks the frozen facts
 * against live state and then sends one upgrade_pot for the frozen plot.
 */
export class FarmPanel {
  private area: Area = "shop";
  private page: "garden" | "shop" | "store" = "garden";
  private selectedPlot = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  private msgTimer?: ReturnType<typeof setTimeout>;

  private readonly noteEl = el("p", "farm-note");
  private readonly msgEl = el("p", "farm-msg");
  private readonly targetEl = el("strong", "", "Ô 1");
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly pages: Partial<Record<"garden" | "shop" | "store", HTMLElement>> = {};
  private readonly plotCards: HTMLButtonElement[] = [];
  private readonly plotStates: HTMLElement[] = [];
  private readonly plotBars: HTMLElement[] = [];
  private readonly tillBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly sowBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly waterBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly catchBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly harvestBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly upgradeBtn = el("button", "btn small") as HTMLButtonElement;
  // Pot upgrade preview (T77): the dialog #farm-upgrade opens instead of sending right away.
  /** Facts frozen when the dialog opened; Xác nhận re-checks them against live state. */
  private upgradeSnap?: { plot: number; level: number; pestId: string };
  private readonly upgradeDialog: HTMLElement;
  private readonly upgradeTargetEl: HTMLElement;
  private readonly upgradeImgFrom: HTMLImageElement;
  private readonly upgradeImgTo: HTMLImageElement;
  private readonly upgradeLevelFrom: HTMLElement;
  private readonly upgradeLevelTo: HTMLElement;
  private readonly upgradePestEl: HTMLElement;
  private readonly upgradeChanceEl: HTMLElement;
  private readonly upgradeCancel: HTMLButtonElement;
  private readonly upgradeConfirm: HTMLButtonElement;
  /** The species the Gieo hạt button sows: picked from the store's seeds, kept valid across renders. */
  private readonly seedSelect = el("select") as HTMLSelectElement;
  private seedPick = "";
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
  private readonly buyPotBtn = el("button", "btn small farm-buy-pot") as HTMLButtonElement;
  /** Label span inside the pot button: updateShop rewrites its text, keeping the thumbnail. */
  private readonly buyPotLabel = el("span", "farm-buy-label", `Chậu dùng chung · $${FARM_POT_PRICE}`);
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
  private readonly storeCounts = new Map<string, HTMLElement>();
  /** Store rows by "<kind>:<species>", so legacy rows can hide when nothing is left to show. */
  private readonly storeRows = new Map<string, HTMLElement>();
  private readonly sellBtns = new Map<string, HTMLButtonElement>();
  private readonly sellAllBtns = new Map<string, HTMLButtonElement>();

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
  ) {
    this.root.classList.add("farm-panel");
    this.tillBtn.id = "farm-till";
    this.sowBtn.id = "farm-sow";
    this.waterBtn.id = "farm-water";
    this.catchBtn.id = "farm-catch";
    this.harvestBtn.id = "farm-harvest";
    this.upgradeBtn.id = "farm-upgrade";
    this.buyPlotBtn.id = "farm-buy-plot";
    this.buyPotBtn.id = "farm-buy-pot";
    this.seedSelect.id = "farm-seed-select";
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

    const send = (payload: object) => this.room.send(Messages.FarmAction, payload);
    /** Click = act now on the picked plot (the server validates everything again). */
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

    // 🌱 Vườn: one card per plot, then the actions on the picked plot.
    const garden = el("section", "farm-page");
    garden.dataset.page = "garden";
    const plotsEl = el("div", "farm-plots");
    for (let i = 0; i < FARM_PLOT_COUNT; i++) {
      const card = el("button", "farm-plot") as HTMLButtonElement;
      card.type = "button";
      card.dataset.plot = String(i);
      const stateEl = el("span", "farm-plot-state", "Chưa mở");
      const barWrap = el("span", "farm-bar");
      const bar = el("i");
      barWrap.append(bar);
      card.append(el("strong", "", `Ô ${i + 1}`), stateEl, barWrap);
      card.addEventListener("click", () => {
        this.selectedPlot = i;
        this.render();
        card.blur();
      });
      this.plotCards.push(card);
      this.plotStates.push(stateEl);
      this.plotBars.push(bar);
      plotsEl.append(card);
    }
    const actions = el("div", "farm-actions");
    for (const btn of [this.tillBtn, this.sowBtn, this.waterBtn, this.catchBtn, this.harvestBtn, this.upgradeBtn]) btn.type = "button";
    this.tillBtn.textContent = "⛏️ Sới đất";
    this.sowBtn.textContent = "🌱 Gieo hạt";
    this.waterBtn.textContent = "💧 Tưới nước";
    this.catchBtn.textContent = "🐛 Bắt sâu";
    this.harvestBtn.textContent = "🧺 Thu hoạch";
    this.upgradeBtn.textContent = "⬆️ Nâng chậu";
    const picked = () => this.selectedPlot;
    // The picker decides which seed the Gieo hạt button sows; the server re-validates everything.
    this.seedSelect.addEventListener("change", () => {
      this.seedPick = this.seedSelect.value;
      this.render();
      this.seedSelect.blur(); // keep Space for the game
    });
    wire(this.tillBtn, () => ({ action: "till", plot: picked() }));
    wire(this.sowBtn, () => ({ action: "sow", plot: picked(), species: this.seedPick }));
    wire(this.waterBtn, () => ({ action: "water", plot: picked() }));
    wire(this.catchBtn, () => ({ action: "catch_pest", plot: picked() }));
    wire(this.harvestBtn, () => ({ action: "harvest", plot: picked() }));
    // The upgrade only previews first (T77); Xác nhận in the dialog sends for the frozen plot.
    this.upgradeBtn.addEventListener("click", () => this.openUpgradeDialog());
    // Grid order: sới | tưới, chọn hạt | gieo, bắt sâu | thu hoạch, nâng chậu.
    actions.append(this.tillBtn, this.waterBtn, this.seedSelect, this.sowBtn, this.catchBtn, this.harvestBtn, this.upgradeBtn);
    this.workerStatusEl.append(el("h3", "", "Nhân viên"));
    this.birdStatusEl.append(el("h3", "", "Chim bắt sâu"));
    garden.append(el("h2", "", "Ô đất & cây"), plotsEl, actions, this.workerStatusEl, this.birdStatusEl);
    this.pages.garden = garden;

    // 🛒 Cửa hàng: everything host-only, aimed at the picked plot where a plot is needed.
    const shop = el("section", "farm-page");
    shop.dataset.page = "shop";
    shop.hidden = true;
    const target = el("p", "farm-target", "Ô đang chọn: ");
    target.append(this.targetEl);
    const land = el("div", "farm-section");
    land.append(el("h3", "", "Đất & chậu"));
    wire(this.buyPlotBtn, () => ({ action: "buy_plot", plot: picked() }));
    land.append(this.buyPlotBtn);
    // One shared pot: whatever seed is sown decides the species; the shared pot art is its thumbnail.
    this.buyPotBtn.type = "button";
    const potThumb = el("img", "farm-thumb");
    potThumb.src = farmPotArtUrl(1);
    potThumb.alt = "";
    this.buyPotBtn.append(potThumb, this.buyPotLabel);
    wire(this.buyPotBtn, () => ({ action: "buy_pot", plot: picked() }));
    land.append(this.buyPotBtn);
    const seeds = el("div", "farm-section");
    seeds.append(el("h3", "", "Hạt giống"));
    for (const crop of FARM_CROPS) {
      // A retired species (isFarmSeedRetired) is gone from the shop for good: no seed row at all,
      // marker pot or leftover seeds notwithstanding (old gardens sow those from the picker).
      if (isFarmSeedRetired(crop)) continue;
      const row = el("div", "farm-row");
      const btn = el("button", "btn small farm-buy-seeds") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.species = crop.id;
      // The grown plant previews the seed; legacy crops have no sprite and show text only.
      const thumb = el("img", "farm-thumb");
      const grownUrl = farmArtUrl(crop.id, "ripe", 1);
      thumb.src = grownUrl ?? "";
      thumb.alt = "";
      thumb.hidden = !grownUrl;
      const label = el("span", "farm-buy-label", `+1 hạt ${crop.name} · $${crop.seedPrice}`);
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
    // The host picks one of the four species; each bird flies its own trips (at most FARM_BIRD_MAX).
    const birdPicks = el("div", "farm-bird-picks");
    for (const def of FARM_BIRDS) {
      const btn = el("button", "farm-bird-pick") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.level = String(def.level);
      btn.append(
        el("strong", "", def.name),
        el("span", "", `$${def.price} · bắt mỗi ${def.catchSeconds}s`),
      );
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
    shop.append(el("h2", "", "Cửa hàng vườn"), target, land, seeds, workers, birds);
    this.pages.shop = shop;

    // 🏚️ Nhà kho: what's stored; selling pays the host.
    const store = el("section", "farm-page");
    store.dataset.page = "store";
    store.hidden = true;
    const veg = el("div", "farm-section");
    veg.append(el("h3", "", "Cây thu hoạch chờ bán"));
    for (const crop of FARM_CROPS) {
      const row = el("div", "farm-store-row");
      row.dataset.kind = "vegetables";
      row.dataset.species = crop.id;
      const count = el("span", "farm-count", "0");
      const sell = el("button", "btn small farm-sell") as HTMLButtonElement;
      sell.type = "button";
      sell.id = `farm-sell-${crop.id}`;
      sell.dataset.species = crop.id;
      wire(sell, () => ({ action: "sell", species: crop.id, count: 1 }));
      const sellAll = el("button", "btn small farm-sell-all") as HTMLButtonElement;
      sellAll.type = "button";
      sellAll.id = `farm-sell-all-${crop.id}`;
      sellAll.dataset.species = crop.id;
      wire(sellAll, () => ({ action: "sell", species: crop.id, count: this.room.state.farm.vegetables.get(crop.id) ?? 0 }));
      this.storeRows.set(`vegetables:${crop.id}`, row);
      this.storeCounts.set(`vegetables:${crop.id}`, count);
      this.sellBtns.set(crop.id, sell);
      this.sellAllBtns.set(crop.id, sellAll);
      row.append(el("span", "farm-store-name", `${CROP_EMOJI[crop.id] ?? "🥗"} ${crop.name}`), count, sell, sellAll);
      veg.append(row);
    }
    const stock = el("div", "farm-section");
    stock.append(el("h3", "", "Hạt & sâu"));
    for (const kind of ["seeds", "pests"] as const) {
      for (const crop of FARM_CROPS) {
        // Retired seed species have no seed row (T76); their vegetables and pests rows stay.
        if (kind === "seeds" && isFarmSeedRetired(crop)) continue;
        const row = el("div", "farm-store-row");
        row.dataset.kind = kind;
        row.dataset.species = crop.id;
        const count = el("span", "farm-count", "0");
        this.storeRows.set(`${kind}:${crop.id}`, row);
        this.storeCounts.set(`${kind}:${crop.id}`, count);
        const name = kind === "seeds" ? `Hạt ${crop.name}` : crop.pestName;
        row.append(el("span", "farm-store-name", `${kind === "seeds" ? "🌱" : "🐛"} ${name}`), count);
        stock.append(row);
      }
    }
    store.append(el("h2", "", "Nhà kho"), veg, stock);
    this.pages.store = store;

    // Pot upgrade preview (T77): a fixed overlay over the game. #farm-upgrade fills it from the
    // current state; Hủy / Esc only close it, Xác nhận re-checks and then sends one upgrade_pot.
    this.upgradeDialog = el("div", "farm-upgrade-popup");
    this.upgradeDialog.id = "farm-upgrade-popup";
    this.upgradeDialog.hidden = true;
    const upgradeCard = el("div", "farm-upgrade-card");
    upgradeCard.setAttribute("role", "dialog");
    upgradeCard.setAttribute("aria-modal", "true");
    this.upgradeTargetEl = el("p", "farm-upgrade-target");
    const pots = el("div", "farm-upgrade-pots");
    const potFrom = el("figure", "farm-upgrade-pot");
    this.upgradeImgFrom = el("img");
    this.upgradeImgFrom.id = "farm-upgrade-img-from";
    this.upgradeImgFrom.alt = "Chậu hiện tại";
    this.upgradeLevelFrom = el("figcaption", "farm-upgrade-level");
    potFrom.append(this.upgradeImgFrom, this.upgradeLevelFrom);
    const potArrow = el("span", "farm-upgrade-arrow", "→");
    const potTo = el("figure", "farm-upgrade-pot");
    this.upgradeImgTo = el("img");
    this.upgradeImgTo.id = "farm-upgrade-img-to";
    this.upgradeImgTo.alt = "Chậu sau khi nâng";
    this.upgradeLevelTo = el("figcaption", "farm-upgrade-level");
    potTo.append(this.upgradeImgTo, this.upgradeLevelTo);
    pots.append(potFrom, potArrow, potTo);
    this.upgradePestEl = el("p", "farm-upgrade-cost");
    // An attempt spends only the stored pest; the upgrade itself never charges the wallet.
    const upgradeMoney = el("p", "farm-upgrade-cost", "Tiền cần: $0");
    this.upgradeChanceEl = el("p", "farm-upgrade-cost");
    const upgradeActions = el("div", "farm-upgrade-actions");
    this.upgradeCancel = el("button", "btn", "Hủy") as HTMLButtonElement;
    this.upgradeCancel.id = "farm-upgrade-cancel";
    this.upgradeCancel.type = "button";
    this.upgradeCancel.addEventListener("click", () => this.closeUpgradeDialog(true));
    this.upgradeConfirm = el("button", "btn primary", "Xác nhận") as HTMLButtonElement;
    this.upgradeConfirm.id = "farm-upgrade-confirm";
    this.upgradeConfirm.type = "button";
    this.upgradeConfirm.addEventListener("click", () => this.confirmUpgrade());
    upgradeActions.append(this.upgradeCancel, this.upgradeConfirm);
    // While open the focus stays inside: Tab round-trips the two buttons, Escape is Hủy.
    this.upgradeDialog.addEventListener("keydown", (e) => {
      if (this.upgradeDialog.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        this.closeUpgradeDialog(true);
      } else if (e.key === "Tab") {
        e.preventDefault();
        (document.activeElement === this.upgradeConfirm ? this.upgradeCancel : this.upgradeConfirm).focus();
      }
    });
    upgradeCard.append(
      el("h2", "", "⬆️ Nâng chậu"),
      this.upgradeTargetEl,
      pots,
      this.upgradePestEl,
      upgradeMoney,
      this.upgradeChanceEl,
      upgradeActions,
    );
    this.upgradeDialog.append(upgradeCard);

    this.root.replaceChildren(tabsEl, this.noteEl, this.msgEl, garden, shop, store, this.upgradeDialog);
    this.timer = setInterval(() => this.render(), UPDATE_MS);

    // The room's message channel also carries the garden's outcome lines (errors + pot upgrades).
    this.room.onMessage(ServerEvents.InteractFailed, (msg: { reason: string }) => {
      if (this.area !== "farm") return;
      this.showMsg(msg.reason);
    });
  }

  /** The local player moved: the panel only lives in the garden. */
  setArea(area: Area) {
    this.area = area;
    // Leaving the garden only closes an open preview; nothing is ever sent from here (T77).
    if (area !== "farm") this.closeUpgradeDialog(false);
    this.root.hidden = area !== "farm";
    if (area === "farm") this.render();
  }

  destroy() {
    this.closeUpgradeDialog(false);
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
      ? "Vườn của bạn — khách cùng phòng cũng sới, tưới, thu và bắt sâu giúp được."
      : "Bạn là khách: chăm cây và bắt sâu thoải mái; mua, bán và nâng cấp chỉ dành cho chủ vườn.";

    for (const tab of this.tabs) tab.classList.toggle("selected", tab.dataset.tab === this.page);
    for (const [page, node] of Object.entries(this.pages)) node!.hidden = page !== this.page;

    const now = Date.now();
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.updatePlotCard(i, farm.plots[i], now);
    const plot = farm.plots[this.selectedPlot];
    this.updateActions(plot, host);
    this.updateWorkers(now);
    this.updateBirds(now);
    this.updateShop(plot, host, money);
    this.updateStore(host, farm);
  }

  // ---------------------------------------------------------------- 🌱 Vườn

  private updatePlotCard(i: number, plot: FarmPlot | undefined, now: number) {
    const card = this.plotCards[i];
    card.classList.toggle("selected", i === this.selectedPlot);
    let text = "Chưa mở";
    let pct = 0;
    if (plot) {
      const level = plot.potLevel ?? 0;
      // The pot's level and the crop's name are two separate facts now (the sown seed picks the species).
      const pot = level > 0 ? ` · Chậu ${ROMAN[Math.min(level, ROMAN.length) - 1]}` : "";
      const cropName = plot.cropSpecies ? getFarmCrop(plot.cropSpecies)?.name ?? plot.cropSpecies : "";
      if (!plot.owned) text = `Chưa mua · $${FARM_PLOT_PRICES[i] ?? "?"}`;
      else if (plot.cropSpecies && plot.cropPhase) {
        const phase = (plot.cropPhase || "") as FarmCropPhase;
        if (phase === "sown") text = `${cropName}${pot} — cần tưới`;
        else if (phase === "ripe") {
          text = `${cropName}${pot} — thu được!`;
          pct = 1;
        } else {
          const dur = farmPhaseSeconds(phase, level) * 1000;
          const left = Math.max(0, plot.phaseEndsAt - now);
          pct = dur > 0 ? Math.min(1, 1 - left / dur) : 0;
          text = `${FARM_PHASE_LABELS[phase] ?? phase} · ${cropName}${pot} · còn ${Math.ceil(left / 1000)}s`;
        }
        if (plot.pest) text += " · 🐛";
      } else if (plot.tilled) text = level > 0 ? `Đã sới${pot} · chờ gieo` : "Đã sới, chờ gieo";
      else text = level > 0 ? `Đất trống${pot}` : "Đất trống";
    }
    this.plotStates[i].textContent = text;
    this.plotBars[i].style.width = `${Math.round(pct * 100)}%`;
  }

  /** Only what can happen right now is enabled; titles say why the rest can't. */
  private updateActions(plot: FarmPlot | undefined, host: boolean) {
    const farm = this.room.state.farm;
    const btns = [this.tillBtn, this.sowBtn, this.waterBtn, this.catchBtn, this.harvestBtn, this.upgradeBtn];
    if (!plot) {
      for (const btn of btns) btn.disabled = true;
      this.updateSeedSelect([], "Chưa chọn ô đất");
      return;
    }
    const level = plot.potLevel ?? 0;
    const hasPot = level > 0;

    this.tillBtn.disabled = !(plot.owned && !plot.tilled && !plot.cropSpecies);
    this.tillBtn.title = !plot.owned ? "Chưa mua ô này" : plot.tilled ? "Ô này đã sới rồi" : "Sới đất để gieo hạt";

    // The picker lists every species still in the shared store; the pick stays valid across renders.
    const available = FARM_CROPS.filter((c) => (farm.seeds.get(c.id) ?? 0) >= 1);
    if (!available.some((c) => c.id === this.seedPick)) this.seedPick = available[0]?.id ?? "";
    const pick = getFarmCrop(this.seedPick);
    this.updateSeedSelect(available, !plot.owned ? "Chưa mua ô này" : "Chọn hạt để gieo (mua thêm ở tab Cửa hàng)");

    this.sowBtn.disabled = !(plot.owned && plot.tilled && !plot.cropSpecies && hasPot && pick);
    this.sowBtn.textContent = pick ? `🌱 Gieo ${pick.name}` : "🌱 Gieo hạt";
    this.sowBtn.title = !plot.owned
      ? "Chưa mua ô này"
      : !hasPot
        ? "Ô chưa có chậu (đặt ở tab Cửa hàng)"
        : !plot.tilled
          ? "Sới đất trước đã"
          : plot.cropSpecies
            ? "Ô này đang có cây"
            : !pick
              ? "Chưa có hạt giống (mua ở tab Cửa hàng)"
              : `Gieo ${pick.name} vào chậu ${ROMAN[Math.min(level, ROMAN.length) - 1]} trên ô này`;

    this.waterBtn.disabled = !(plot.cropSpecies && plot.cropPhase === "sown");
    this.waterBtn.title = this.waterBtn.disabled ? "Không có cây nào đang chờ tưới" : "Tưới để cây bắt đầu lớn";

    this.catchBtn.disabled = !plot.pest;
    this.catchBtn.title = this.catchBtn.disabled ? "Không có sâu trên ô này" : "Bắt sâu vào kho chung (nâng chậu được)";

    this.harvestBtn.disabled = !(plot.cropSpecies && plot.cropPhase === "ripe");
    this.harvestBtn.title = this.harvestBtn.disabled ? "Cây chưa chín" : "Thu 1 cây vào nhà kho";

    // The button, its preview dialog and the confirm re-check share one upgrade plan (T77).
    const plan = this.upgradePlan(plot, host);
    this.upgradeBtn.disabled = !plan.can;
    this.upgradeBtn.title = plan.title;
  }

  /**
   * The picked plot's next pot upgrade, shared by the button (disabled + title), the preview
   * dialog and the confirm re-check (T77): same pot / host / max-level / stored-pest maths as
   * the server's upgrade_pot branch.
   */
  private upgradePlan(plot: FarmPlot | undefined, host: boolean) {
    const level = plot?.potLevel ?? 0;
    // Any stored pest works: the planted crop's own first, then the first stored (FARM_CROPS order).
    const pests: Record<string, number> = {};
    for (const c of FARM_CROPS) pests[c.id] = this.room.state.farm.pests.get(c.id) ?? 0;
    const pest = getFarmCrop(farmUpgradePestSpecies(plot?.cropSpecies, pests));
    const toLevel = level + 1;
    const chance = farmPotUpgradeChance(toLevel);
    const maxed = level >= FARM_POT_MAX_LEVEL;
    const can = level > 0 && host && !maxed && !!pest && chance !== undefined;
    const title = level < 1
      ? "Ô chưa có chậu"
      : !host
        ? "Chỉ chủ vườn nâng chậu"
        : maxed
          ? "Chậu đã cấp cao nhất"
          : !pest
            ? "Chưa bắt được sâu nào (bắt sâu để nâng chậu)"
            : `Cơ hội ${Math.round((chance ?? 0) * 100)}% lên cấp ${toLevel}, tốn 1 sâu ${pest.pestName}`;
    return { level, toLevel, chance, pest, can, title };
  }

  /**
   * Open the preview for the picked plot (T77). The dialog freezes what it shows — the periodic
   * render never rewrites it — and Xác nhận re-checks everything against live state before sending.
   */
  private openUpgradeDialog() {
    if (this.area !== "farm" || !this.upgradeDialog.hidden) return;
    const me = this.room.state.players.get(this.room.sessionId);
    const plot = this.room.state.farm.plots[this.selectedPlot];
    const plan = this.upgradePlan(plot, !!me?.host);
    if (!plan.can || !plan.pest) return;
    const roman = (level: number) => ROMAN[Math.min(Math.max(level, 1), ROMAN.length) - 1];
    this.upgradeSnap = { plot: this.selectedPlot, level: plan.level, pestId: plan.pest.id };
    this.upgradeTargetEl.textContent = `Ô ${this.selectedPlot + 1} · Chậu ${roman(plan.level)}`;
    this.upgradeImgFrom.src = farmPotArtUrl(plan.level);
    this.upgradeImgTo.src = farmPotArtUrl(plan.toLevel);
    this.upgradeLevelFrom.textContent = roman(plan.level);
    this.upgradeLevelTo.textContent = roman(plan.toLevel);
    this.upgradePestEl.textContent = `Nguyên liệu: 1 ${plan.pest.pestName}`;
    this.upgradeChanceEl.textContent = `Tỉ lệ thành công: ${Math.round((plan.chance ?? 0) * 100)}%`;
    this.upgradeDialog.hidden = false;
    this.upgradeCancel.focus();
  }

  /** Close without sending anything (Hủy / Esc / leaving the garden / destroy). */
  private closeUpgradeDialog(restoreFocus: boolean) {
    this.upgradeSnap = undefined;
    if (this.upgradeDialog.hidden) return;
    this.upgradeDialog.hidden = true;
    // Back to the button that opened it, but only while it can still open a fresh preview.
    if (restoreFocus && this.area === "farm" && !this.upgradeBtn.disabled) this.upgradeBtn.focus();
  }

  /**
   * Xác nhận (T77): the dialog closes first, then the frozen facts are re-read — if the rights,
   * the pot, its level, the pest species or the upgrade step itself changed, nothing is sent.
   */
  private confirmUpgrade() {
    const snap = this.upgradeSnap;
    this.closeUpgradeDialog(true);
    if (!snap) return;
    const me = this.room.state.players.get(this.room.sessionId);
    const plan = this.upgradePlan(this.room.state.farm.plots[snap.plot], !!me?.host);
    if (!plan.can || plan.level !== snap.level || plan.pest?.id !== snap.pestId) {
      this.showMsg("Tình trạng ô đã thay đổi, hãy mở lại để xem thông tin mới.");
      return;
    }
    this.room.send(Messages.FarmAction, { action: "upgrade_pot", plot: snap.plot });
  }

  /** Rebuild the picker's options only when the stored seeds change; keep the current pick selected. */
  private updateSeedSelect(available: FarmCropDef[], title: string) {
    const farm = this.room.state.farm;
    const sig = available.map((c) => `${c.id}:${farm.seeds.get(c.id) ?? 0}`).join(",");
    if (this.seedSelect.dataset.sig !== sig) {
      this.seedSelect.dataset.sig = sig;
      const options = available.map((c) =>
        Object.assign(el("option"), { value: c.id, textContent: `${c.name} · ${farm.seeds.get(c.id) ?? 0} hạt` }),
      );
      if (!available.length) options.push(Object.assign(el("option"), { value: "", textContent: "Chưa có hạt giống" }));
      this.seedSelect.replaceChildren(...options);
      this.seedSelect.value = this.seedPick;
    }
    this.seedSelect.disabled = available.length < 1;
    this.seedSelect.title = title;
  }

  // ---------------------------------------------------------------- 🛒 Cửa hàng

  /** Does the garden still hold a pot carrying this legacy species' marker? Its seeds / sower hinge on it. */
  private hasPot(species: string): boolean {
    return this.room.state.farm.plots.some((p) => p.potSpecies === species);
  }

  private updateShop(plot: FarmPlot | undefined, host: boolean, money: number) {
    const farm = this.room.state.farm;
    const picked = this.selectedPlot;
    this.targetEl.textContent = `Ô ${picked + 1}`;
    const price = FARM_PLOT_PRICES[picked];

    this.buyPlotBtn.disabled = !host || !!plot?.owned;
    this.buyPlotBtn.textContent = plot?.owned ? `Ô ${picked + 1} đã thuộc về vườn` : `Mua Ô ${picked + 1} · $${price}`;
    this.buyPlotBtn.title = !host
      ? "Chỉ chủ vườn mua đất"
      : plot?.owned
        ? "Ô này đã mua rồi"
        : money < price
          ? `Không đủ tiền (cần $${price})`
          : "Mua ô đất này";

    // One shared pot for the picked plot; the sown seed decides the species.
    const plotHasPot = (plot?.potLevel ?? 0) > 0;
    this.buyPotBtn.disabled = !host || !plot?.owned || plotHasPot || money < FARM_POT_PRICE;
    this.buyPotLabel.textContent = `Chậu dùng chung · $${FARM_POT_PRICE}`;
    this.buyPotBtn.title = !host
      ? "Chỉ chủ vườn đặt chậu"
      : !plot?.owned
        ? "Mua ô đất trước"
        : plotHasPot
          ? "Ô đã có chậu rồi"
          : money < FARM_POT_PRICE
            ? "Không đủ tiền"
            : "Đặt chậu lên ô đang chọn — gieo giống nào cũng được";

    for (const crop of FARM_CROPS) {
      // Sync with the constructor: retired species have no row at all, so skip (never touch a node).
      if (isFarmSeedRetired(crop)) continue;
      const btn = this.buySeedsBtns.get(crop.id)!;
      const label = this.seedLabels.get(crop.id)!;
      const have = farm.seeds.get(crop.id) ?? 0;
      const shopOk = canUseFarmShopCrop(crop, this.hasPot(crop.id));
      btn.disabled = !host || money < crop.seedPrice || !shopOk;
      // A legacy seed row only stays while a pot carrying its marker stands in the garden (or
      // its leftover seeds are still around); fresh gardens hide the retired species.
      this.seedRows.get(crop.id)!.hidden = !!crop.legacy && !shopOk && have < 1;
      label.textContent = `+1 hạt ${crop.name} · $${crop.seedPrice}`;
      btn.title = !host
        ? "Chỉ chủ vườn mua hạt"
        : !shopOk
          ? `Giống cũ, chỉ bán hạt khi vườn còn chậu ${crop.name}`
          : `Mua thêm hạt (đang có ${have})`;
      this.seedCounts.get(crop.id)!.textContent = `${have} hạt`;
    }

    this.updateWorkerShop(host, money);

    this.updateBirdShop(host, money);
  }

  /** The bird controls: title with the count, the species picker and the one buy button. */
  private updateBirdShop(host: boolean, money: number) {
    const count = this.room.state.farm.birds.length;
    const full = count >= FARM_BIRD_MAX;
    const def = getFarmBird(this.birdPick) ?? FARM_BIRDS[0];
    this.birdTitle.textContent = `Chim ${count}/${FARM_BIRD_MAX}`;
    for (const [level, btn] of this.birdPicks) btn.classList.toggle("selected", level === def.level);
    this.birdBtn.disabled = !host || full || money < def.price;
    this.birdBtn.textContent = full ? `✓ Đã đủ ${FARM_BIRD_MAX} chim` : `Mua ${def.name} · $${def.price}`;
    this.birdBtn.title = !host
      ? "Chỉ chủ vườn mua chim"
      : full
        ? `Đã đủ ${FARM_BIRD_MAX} chim`
        : money < def.price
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
    for (const crop of FARM_CROPS) {
      const veg = farm.vegetables.get(crop.id) ?? 0;
      const seeds = farm.seeds.get(crop.id) ?? 0;
      const pests = farm.pests.get(crop.id) ?? 0;
      // A legacy species keeps its rows only while a pot carrying its marker stands in the
      // garden or something of it is still stored; fresh gardens show just the current species.
      const keep = !crop.legacy || this.hasPot(crop.id);
      // Retired seed species have no seed row at all, so updating it is skipped (T76).
      const seedRow = this.storeRows.get(`seeds:${crop.id}`);
      this.storeRows.get(`vegetables:${crop.id}`)!.hidden = !keep && veg < 1;
      if (seedRow) seedRow.hidden = !keep && seeds < 1;
      this.storeRows.get(`pests:${crop.id}`)!.hidden = !keep && pests < 1;
      this.storeCounts.get(`vegetables:${crop.id}`)!.textContent = String(veg);
      const sell = this.sellBtns.get(crop.id)!;
      sell.disabled = !host || veg < 1;
      sell.textContent = `Bán 1 · +$${crop.sellPrice}`;
      sell.title = !host ? "Chỉ chủ vườn bán cây (tiền vào ví chủ)" : veg < 1 ? `Kho không còn ${crop.name}` : `Bán 1 ${crop.name}, tiền vào ví bạn`;
      const sellAll = this.sellAllBtns.get(crop.id)!;
      sellAll.disabled = !host || veg < 1;
      sellAll.textContent = `Bán hết (${veg})`;
      sellAll.title = !host ? "Chỉ chủ vườn bán cây" : `Bán ${veg} ${crop.name} khỏi kho`;
      if (seedRow) this.storeCounts.get(`seeds:${crop.id}`)!.textContent = String(seeds);
      this.storeCounts.get(`pests:${crop.id}`)!.textContent = String(pests);
    }
  }

  // ---------------------------------------------------------------- Messages

  private showMsg(text: string) {
    clearTimeout(this.msgTimer);
    // Pot upgrade results share the room's message channel: "lên cấp" is the success wording.
    const ok = text.includes("lên cấp");
    this.msgEl.textContent = text;
    this.msgEl.className = `farm-msg ${ok ? "ok" : "bad"}`;
    this.msgEl.hidden = false;
    this.msgTimer = setTimeout(() => (this.msgEl.hidden = true), MSG_MS);
  }
}
