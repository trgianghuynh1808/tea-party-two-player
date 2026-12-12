import type { Room } from "@colyseus/sdk";
import {
  FARM_CROPS,
  FARM_PHASE_LABELS,
  FARM_LAND_COUNT,
  FARM_LAND_PRICES,
  farmLandPlots,
  FARM_POT_MAX_LEVEL,
  FARM_POT_PRICE,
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
  canUseFarmShopCrop,
  farmCropGrowSeconds,
  farmPotUpgradeChance,
  farmPotUpgradeCost,
  getFarmBird,
  getFarmCrop,
  isFarmSeedRetired,
  type Area,
  type FarmCropPhase,
  type FarmWorkerAppearance,
  type FarmWorkerTask,
} from "@boba/shared";
import { farmArtUrl, farmPestArtUrl, farmPotArtUrl } from "../scenes/farmArt";
import { farmBirdSheetUrl } from "../scenes/farmBirdArt";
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
 * - 🛒 Cửa hàng: all host-only. Mua ô and Mua chậu are one button each that always buys the next
 *   plot / the next owned plot without a pot (computed from the synced plots when clicked);
 *   Nâng chậu aims at the first pot below FARM_POT_MAX_LEVEL; then seeds, workers (up to
 *   FARM_WORKER_MAX, each does all four tasks; the host picks the look) and the next bird.
 * - 🏚️ Nhà kho: how much of everything is stored; sell vegetables (host only, money to the host).
 * The buttons are built once and only their text / disabled / bar width change per render, so a
 * button the player is focused on is never torn down by a patch. Errors and pot upgrade results
 * arrive on the room's InteractFailed channel and are shown in #farm-msg.
 * Nâng chậu previews in a fixed dialog (#farm-upgrade-popup) before anything is spent (T77):
 * Hủy / Esc / leaving the garden only close it; Xác nhận closes it, re-checks the frozen facts
 * against live state and then sends one upgrade_pot for the frozen plot.
 */
/** Seed button text: price, total grow time (level-1 pot) and EXP per hand harvest. */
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
  private readonly upgradeBtn = el("button", "btn small") as HTMLButtonElement;
  // Pot upgrade preview (T77): the dialog #farm-upgrade opens instead of sending right away.
  /** Facts frozen when the dialog opened; Xác nhận re-checks them against live state. */
  private upgradeSnap?: { plot: number; level: number };
  private readonly upgradeDialog: HTMLElement;
  private readonly upgradeTargetEl: HTMLElement;
  private readonly upgradeImgFrom: HTMLImageElement;
  private readonly upgradeImgTo: HTMLImageElement;
  private readonly upgradeLevelFrom: HTMLElement;
  private readonly upgradeLevelTo: HTMLElement;
  private readonly upgradeCostsEl: HTMLElement;
  private readonly upgradeChanceEl: HTMLElement;
  private readonly upgradeCancel: HTMLButtonElement;
  private readonly upgradeConfirm: HTMLButtonElement;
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
  /** The single warehouse button: sells every stored vegetable of every species. */
  private readonly sellAllBtn = el("button", "btn small") as HTMLButtonElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
  ) {
    this.root.classList.add("farm-panel");
    this.upgradeBtn.id = "farm-upgrade";
    this.buyPlotBtn.id = "farm-buy-plot";
    this.buyPotBtn.id = "farm-buy-pot";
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
    land.append(el("h3", "", "Đất & chậu"));
    this.buyPlotBtn.type = "button";
    wire(this.buyPlotBtn, () => ({ action: "buy_land", land: this.nextLandToBuy() }));
    land.append(this.buyPlotBtn);
    // One shared pot: whatever seed is sown decides the species; the shared pot art is its thumbnail.
    this.buyPotBtn.type = "button";
    const potThumb = el("img", "farm-thumb");
    potThumb.src = farmPotArtUrl(1);
    potThumb.alt = "";
    this.buyPotBtn.append(potThumb, this.buyPotLabel);
    wire(this.buyPotBtn, () => ({ action: "buy_pot", plot: this.nextPlotForPot() }));
    land.append(this.buyPotBtn);
    // The upgrade only previews first (T77); Xác nhận in the dialog sends for the frozen plot.
    this.upgradeBtn.type = "button";
    this.upgradeBtn.addEventListener("click", () => this.openUpgradeDialog());
    land.append(this.upgradeBtn);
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
    const veg = el("div", "farm-section");
    veg.append(el("h3", "", "Cây thu hoạch chờ bán"));
    for (const crop of FARM_CROPS) {
      const row = el("div", "farm-store-row");
      row.dataset.kind = "vegetables";
      row.dataset.species = crop.id;
      const count = el("span", "farm-count", "0");
      this.storeRows.set(`vegetables:${crop.id}`, row);
      this.storeCounts.set(`vegetables:${crop.id}`, count);
      row.append(el("span", "farm-store-name", `${CROP_EMOJI[crop.id] ?? "🥗"} ${crop.name}`), count);
      veg.append(row);
    }
    // One click sells the whole vegetable stock, one sell action per species that has any.
    this.sellAllBtn.addEventListener("click", () => {
      for (const crop of FARM_CROPS) {
        const n = this.room.state.farm.vegetables.get(crop.id) ?? 0;
        if (n > 0) send({ action: "sell", species: crop.id, count: n });
      }
      this.sellAllBtn.blur(); // keep Space for the game
    });
    veg.append(this.sellAllBtn);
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
    this.upgradeCostsEl = el("div", "farm-upgrade-costs");
    this.upgradeCostsEl.id = "farm-upgrade-costs";
    // An attempt spends the whole pest recipe; the upgrade itself never charges the wallet.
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
      this.upgradeCostsEl,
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
      ? "Vườn của bạn — nhân viên và chim tự chăm cây; mua ô, chậu, nhân viên ở tab Cửa hàng."
      : "Bạn là khách: nhân viên và chim tự chăm cây; mua, bán và nâng cấp chỉ dành cho chủ vườn.";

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

  /** One compact line for a plot: number, pot level, state or phase, countdown, pest. */
  private plotText(id: number, plot: FarmPlot | undefined, now: number): string {
    const head = `#${id + 1}`;
    if (!plot) return `${head} · —`;
    const level = plot.potLevel ?? 0;
    const pot = level > 0 ? `Chậu ${ROMAN[Math.min(level, ROMAN.length) - 1]}` : "Chưa có chậu";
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
    return `${head} · ${pot} · ${state}`;
  }

  /** First land not yet bought (lands are bought in order), or -1 when all are owned. */
  private nextLandToBuy(): number {
    const plots = this.room.state.farm.plots;
    for (let land = 0; land < FARM_LAND_COUNT; land++) if (!plots[farmLandPlots(land)[0]]?.owned) return land;
    return -1;
  }

  /** First owned plot without a pot, or -1. */
  private nextPlotForPot(): number {
    return Array.from(this.room.state.farm.plots).findIndex((p) => p.owned && (p.potLevel ?? 0) === 0);
  }

  /** Lowest-level potted plot below the top level (lowest id on ties), or -1. */
  private nextPlotToUpgrade(): number {
    const plots = Array.from(this.room.state.farm.plots);
    const up = plots.filter((p) => p.owned && (p.potLevel ?? 0) > 0 && p.potLevel < FARM_POT_MAX_LEVEL);
    if (up.length === 0) return -1;
    const lowest = Math.min(...up.map((p) => p.potLevel));
    return plots.findIndex((p) => p.owned && (p.potLevel ?? 0) === lowest);
  }

  /**
   * A plot's next pot upgrade, shared by the button (disabled + title), the preview
   * dialog and the confirm re-check (T77): same pot / host / max-level / pest-recipe maths as
   * the server's upgrade_pot branch. `ingredients` is the recipe of the target level with the stored counts.
   */
  private upgradePlan(plot: FarmPlot | undefined, host: boolean) {
    const level = plot?.potLevel ?? 0;
    const toLevel = level + 1;
    const chance = farmPotUpgradeChance(toLevel);
    const ingredients = (farmPotUpgradeCost(toLevel) ?? []).map((c) => ({
      crop: getFarmCrop(c.species),
      species: c.species,
      need: c.count,
      have: this.room.state.farm.pests.get(c.species) ?? 0,
    }));
    const maxed = level >= FARM_POT_MAX_LEVEL;
    const enough = ingredients.length > 0 && ingredients.every((i) => i.have >= i.need);
    const can = level > 0 && host && !maxed && enough && chance !== undefined;
    const recipe = ingredients.map((i) => `${i.need} ${i.crop?.pestName ?? i.species}`).join(" + ");
    const title = level < 1
      ? "Ô chưa có chậu"
      : !host
        ? "Chỉ chủ vườn nâng chậu"
        : maxed
          ? "Chậu đã cấp cao nhất"
          : !enough
            ? `Chưa đủ sâu để nâng chậu, cần ${recipe}`
            : `Cơ hội ${Math.round((chance ?? 0) * 100)}% lên cấp ${toLevel}, tốn ${recipe}`;
    return { level, toLevel, chance, ingredients, can, title };
  }

  /**
   * Open the preview for the next plot to upgrade (T77). The dialog freezes what it shows — the periodic
   * render never rewrites it — and Xác nhận re-checks everything against live state before sending.
   */
  private openUpgradeDialog() {
    if (this.area !== "farm" || !this.upgradeDialog.hidden) return;
    const me = this.room.state.players.get(this.room.sessionId);
    const index = this.nextPlotToUpgrade();
    const plot = this.room.state.farm.plots[index];
    const plan = this.upgradePlan(plot, !!me?.host);
    if (index < 0 || !plan.can) return;
    const roman = (level: number) => ROMAN[Math.min(Math.max(level, 1), ROMAN.length) - 1];
    this.upgradeSnap = { plot: index, level: plan.level };
    this.upgradeTargetEl.textContent = `Chậu #${index + 1} · cấp ${roman(plan.level)}`;
    this.upgradeImgFrom.src = farmPotArtUrl(plan.level);
    this.upgradeImgTo.src = farmPotArtUrl(plan.toLevel);
    this.upgradeLevelFrom.textContent = roman(plan.level);
    this.upgradeLevelTo.textContent = roman(plan.toLevel);
    this.upgradeCostsEl.replaceChildren(
      el("p", "farm-upgrade-cost", "Nguyên liệu:"),
      ...plan.ingredients.map((i) => {
        const row = el("div", "farm-upgrade-ingredient");
        row.dataset.species = i.species;
        const img = el("img", "farm-upgrade-ingredient-img");
        img.src = farmPestArtUrl(i.species);
        img.alt = i.crop?.pestName ?? i.species;
        const name = el("span", "farm-upgrade-ingredient-name", `${i.need} ${i.crop?.pestName ?? i.species}`);
        const count = el("span", "farm-upgrade-ingredient-count", `${i.have}/${i.need}`);
        if (i.have < i.need) row.classList.add("missing");
        row.append(img, name, count);
        return row;
      }),
    );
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
   * the pot, its level, the pest stock or the upgrade step itself changed, nothing is sent.
   */
  private confirmUpgrade() {
    const snap = this.upgradeSnap;
    this.closeUpgradeDialog(true);
    if (!snap) return;
    const me = this.room.state.players.get(this.room.sessionId);
    const plan = this.upgradePlan(this.room.state.farm.plots[snap.plot], !!me?.host);
    if (!plan.can || plan.level !== snap.level) {
      this.showMsg("Tình trạng ô đã thay đổi, hãy mở lại để xem thông tin mới.");
      return;
    }
    this.room.send(Messages.FarmAction, { action: "upgrade_pot", plot: snap.plot });
  }

  // ---------------------------------------------------------------- 🛒 Cửa hàng

  /** Does the garden still hold a pot carrying this legacy species' marker? Its seeds / sower hinge on it. */
  private hasPot(species: string): boolean {
    return this.room.state.farm.plots.some((p) => p.potSpecies === species);
  }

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

    // Mua chậu: always the first owned plot without a pot; the sown seed decides the species.
    const potIdx = this.nextPlotForPot();
    this.buyPotBtn.disabled = !host || potIdx < 0 || money < FARM_POT_PRICE;
    this.buyPotLabel.textContent = potIdx < 0 ? `Mua chậu · $${FARM_POT_PRICE}` : `Mua chậu #${potIdx + 1} · $${FARM_POT_PRICE}`;
    this.buyPotBtn.title = !host
      ? "Chỉ chủ vườn đặt chậu"
      : potIdx < 0
        ? farm.plots.some((p) => p.owned)
          ? "Mọi ô đã có chậu"
          : "Mua ô đất trước"
        : money < FARM_POT_PRICE
          ? "Không đủ tiền"
          : "Đặt chậu lên ô kế tiếp — gieo giống nào cũng được";

    // Nâng chậu: the first potted plot below the top level; the dialog previews it before anything is spent.
    const upIdx = this.nextPlotToUpgrade();
    const plan = this.upgradePlan(farm.plots[upIdx], host);
    this.upgradeBtn.disabled = upIdx < 0 || !plan.can;
    this.upgradeBtn.textContent = upIdx < 0 ? "⬆️ Nâng chậu" : `⬆️ Nâng chậu #${upIdx + 1}`;
    this.upgradeBtn.title = upIdx < 0
      ? farm.plots.some((p) => (p.potLevel ?? 0) > 0)
        ? "Chậu đã cấp cao nhất"
        : "Chưa có chậu để nâng"
      : plan.title;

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
      label.textContent = seedLabel(crop);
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
    let total = 0;
    let any = false;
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
      total += veg * crop.sellPrice;
      if (veg > 0) any = true;
      if (seedRow) this.storeCounts.get(`seeds:${crop.id}`)!.textContent = String(seeds);
      this.storeCounts.get(`pests:${crop.id}`)!.textContent = String(pests);
    }
    this.sellAllBtn.disabled = !host || !any;
    this.sellAllBtn.textContent = `Bán hết · +$${total}`;
    this.sellAllBtn.title = !host
      ? "Chỉ chủ vườn bán cây (tiền vào ví chủ)"
      : !any
        ? "Kho rau trống"
        : "Bán hết rau trong kho, tiền vào ví bạn";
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
