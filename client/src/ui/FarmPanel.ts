import type { Room } from "@colyseus/sdk";
import {
  FARM_CROPS,
  FARM_PHASE_LABELS,
  FARM_PLOT_COUNT,
  FARM_PLOT_PRICES,
  FARM_POT_MAX_LEVEL,
  FARM_BIRD_MAX_LEVEL,
  FARM_WORKER_ACT_SECONDS,
  FARM_WORKER_HIRE_PRICE,
  FARM_WORKER_TASKS,
  FARM_WORKER_TASK_LABELS,
  Messages,
  ServerEvents,
  canUseFarmShopCrop,
  farmPhaseSeconds,
  farmPotUpgradeChance,
  getFarmBird,
  getFarmCrop,
  type Area,
  type FarmCropPhase,
  type FarmWorkerTask,
} from "@boba/shared";
import { farmArtUrl } from "../scenes/farmArt";
import type { BobaShopState, FarmPlot } from "@boba/shared/schema";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the panel re-reads the synced garden (phases, counts, button states). */
const UPDATE_MS = 300;
/** How long a server message (error / pot upgrade result) stays readable. */
const MSG_MS = 6000;

const ROMAN = ["I", "II", "III"];
const CROP_EMOJI: Record<string, string> = { lettuce: "🥬", carrot: "🥕" };

/**
 * The garden's sidebar panel, shown while the local player is in the garden. Three tabs:
 * - 🌱 Vườn: one card per plot (tap one to pick it) and the actions on the picked plot — sới, gieo,
 *   tưới, bắt sâu, thu hoạch (open to everyone in the garden) and nâng chậu (host only).
 * - 🛒 Cửa hàng: buy the picked plot, its pot (per crop), seeds, workers (one per task; the sower
 *   plants the crop it was hired with) and the next bird — all host-only.
 * - 🏚️ Nhà kho: how much of everything is stored; sell vegetables (host only, money to the host).
 * The buttons are built once and only their text / disabled / bar width change per render, so a
 * button the player is focused on is never torn down by a patch. Errors and pot upgrade results
 * arrive on the room's InteractFailed channel and are shown in #farm-msg.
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
  private readonly buyPlotBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly birdBtn = el("button", "btn small") as HTMLButtonElement;
  private readonly buyPotBtns = new Map<string, HTMLButtonElement>();
  /** Label spans inside the pot buttons: updateShop rewrites their text, keeping the thumbnails. */
  private readonly buyPotLabels = new Map<string, HTMLElement>();
  private readonly buySeedsBtns = new Map<string, HTMLButtonElement>();
  private readonly seedRows = new Map<string, HTMLElement>();
  private readonly seedLabels = new Map<string, HTMLElement>();
  private readonly seedCounts = new Map<string, HTMLElement>();
  private readonly hireBtns: HTMLButtonElement[] = [];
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
    this.birdBtn.id = "farm-buy-bird";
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
    wire(this.tillBtn, () => ({ action: "till", plot: picked() }));
    wire(this.sowBtn, () => ({ action: "sow", plot: picked() }));
    wire(this.waterBtn, () => ({ action: "water", plot: picked() }));
    wire(this.catchBtn, () => ({ action: "catch_pest", plot: picked() }));
    wire(this.harvestBtn, () => ({ action: "harvest", plot: picked() }));
    wire(this.upgradeBtn, () => ({ action: "upgrade_pot", plot: picked() }));
    actions.append(this.tillBtn, this.sowBtn, this.waterBtn, this.catchBtn, this.harvestBtn, this.upgradeBtn);
    garden.append(el("h2", "", "Ô đất & cây"), plotsEl, actions);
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
    // Legacy pots are retired (the server refuses them too); only the current species sell.
    for (const crop of FARM_CROPS) {
      if (crop.legacy) continue;
      const btn = el("button", "btn small farm-buy-pot") as HTMLButtonElement;
      btn.type = "button";
      btn.dataset.species = crop.id;
      const thumb = el("img", "farm-thumb");
      thumb.src = farmArtUrl(crop.id, "", 1) ?? "";
      thumb.alt = "";
      const label = el("span", "farm-buy-label", `Chậu ${crop.name} · $${crop.potPrice}`);
      btn.append(thumb, label);
      wire(btn, () => ({ action: "buy_pot", plot: picked(), species: crop.id }));
      this.buyPotBtns.set(crop.id, btn);
      this.buyPotLabels.set(crop.id, label);
      land.append(btn);
    }
    const seeds = el("div", "farm-section");
    seeds.append(el("h3", "", "Hạt giống"));
    for (const crop of FARM_CROPS) {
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
    workers.append(el("h3", "", `Nhân viên · $${FARM_WORKER_HIRE_PRICE}/người`));
    for (const task of FARM_WORKER_TASKS) {
      // The sower is hired per crop ("người gieo chọn giống"); the other tasks take no pick.
      const targets = task === "sow" ? FARM_CROPS : [undefined];
      for (const crop of targets) {
        const label = crop ? `Gieo ${crop.name}` : FARM_WORKER_TASK_LABELS[task];
        const btn = el("button", "btn small farm-hire") as HTMLButtonElement;
        btn.type = "button";
        btn.dataset.task = task;
        btn.dataset.label = label;
        if (crop) btn.dataset.species = crop.id;
        wire(btn, () => ({ action: "hire_worker", task, ...(crop ? { species: crop.id } : {}) }));
        this.hireBtns.push(btn);
        workers.append(btn);
      }
    }
    const birds = el("div", "farm-section");
    birds.append(el("h3", "", "Chim bắt sâu"));
    wire(this.birdBtn, () => ({ action: "buy_bird" }));
    birds.append(this.birdBtn);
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

    this.root.replaceChildren(tabsEl, this.noteEl, this.msgEl, garden, shop, store);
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
      ? "Vườn của bạn — khách cùng phòng cũng sới, tưới, thu và bắt sâu giúp được."
      : "Bạn là khách: chăm cây và bắt sâu thoải mái; mua, bán và nâng cấp chỉ dành cho chủ vườn.";

    for (const tab of this.tabs) tab.classList.toggle("selected", tab.dataset.tab === this.page);
    for (const [page, node] of Object.entries(this.pages)) node!.hidden = page !== this.page;

    const now = Date.now();
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.updatePlotCard(i, farm.plots[i], now);
    const plot = farm.plots[this.selectedPlot];
    this.updateActions(plot, host);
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
      const potName = plot.potSpecies ? getFarmCrop(plot.potSpecies)?.name : undefined;
      const pot = potName ? ` · ${potName}${plot.potLevel ? ` ${ROMAN[Math.min(plot.potLevel, ROMAN.length) - 1]}` : ""}` : "";
      if (!plot.owned) text = `Chưa mua · $${FARM_PLOT_PRICES[i] ?? "?"}`;
      else if (plot.cropSpecies && plot.cropPhase) {
        const phase = (plot.cropPhase || "") as FarmCropPhase;
        const label = FARM_PHASE_LABELS[phase] ?? phase;
        if (phase === "sown") text = `${label}${pot} — cần tưới`;
        else if (phase === "ripe") {
          text = `${label}${pot} — thu được!`;
          pct = 1;
        } else {
          const dur = farmPhaseSeconds(phase, plot.potLevel) * 1000;
          const left = Math.max(0, plot.phaseEndsAt - now);
          pct = dur > 0 ? Math.min(1, 1 - left / dur) : 0;
          text = `${label}${pot} · còn ${Math.ceil(left / 1000)}s`;
        }
        if (plot.pest) text += " · 🐛";
      } else if (plot.tilled) text = potName ? `Đã sới · chậu ${potName}` : "Đã sới, chờ gieo";
      else text = potName ? `Chậu ${potName} · đất trống` : "Đất trống";
    }
    this.plotStates[i].textContent = text;
    this.plotBars[i].style.width = `${Math.round(pct * 100)}%`;
  }

  /** Only what can happen right now is enabled; titles say why the rest can't. */
  private updateActions(plot: FarmPlot | undefined, host: boolean) {
    const farm = this.room.state.farm;
    if (!plot) {
      for (const btn of [this.tillBtn, this.sowBtn, this.waterBtn, this.catchBtn, this.harvestBtn, this.upgradeBtn]) btn.disabled = true;
      return;
    }
    const potCrop = plot.potSpecies ? getFarmCrop(plot.potSpecies) : undefined;
    const seeds = plot.potSpecies ? farm.seeds.get(plot.potSpecies) ?? 0 : 0;
    const pests = plot.potSpecies ? farm.pests.get(plot.potSpecies) ?? 0 : 0;

    this.tillBtn.disabled = !(plot.owned && !plot.tilled && !plot.cropSpecies);
    this.tillBtn.title = !plot.owned ? "Chưa mua ô này" : plot.tilled ? "Ô này đã sới rồi" : "Sới đất để gieo hạt";

    this.sowBtn.disabled = !(plot.owned && plot.tilled && !plot.cropSpecies && potCrop && seeds >= 1);
    this.sowBtn.textContent = potCrop ? `🌱 Gieo ${potCrop.name}` : "🌱 Gieo hạt";
    this.sowBtn.title = !plot.owned
      ? "Chưa mua ô này"
      : !potCrop
        ? "Ô chưa có chậu (đặt ở tab Cửa hàng)"
        : !plot.tilled
          ? "Sới đất trước đã"
          : seeds < 1
            ? `Hết hạt ${potCrop.name} (mua ở tab Cửa hàng)`
            : `Gieo ${potCrop.name} (theo chậu trên ô)`;

    this.waterBtn.disabled = !(plot.cropSpecies && plot.cropPhase === "sown");
    this.waterBtn.title = this.waterBtn.disabled ? "Không có cây nào đang chờ tưới" : "Tưới để cây bắt đầu lớn";

    this.catchBtn.disabled = !plot.pest;
    this.catchBtn.title = this.catchBtn.disabled ? "Không có sâu trên ô này" : "Bắt sâu vào kho chung (nâng chậu được)";

    this.harvestBtn.disabled = !(plot.cropSpecies && plot.cropPhase === "ripe");
    this.harvestBtn.title = this.harvestBtn.disabled ? "Cây chưa chín" : "Thu 1 cây vào nhà kho";

    const maxed = (plot.potLevel ?? 0) >= FARM_POT_MAX_LEVEL;
    const canUpgrade = host && !!potCrop && !maxed;
    this.upgradeBtn.disabled = !canUpgrade || pests < 1;
    this.upgradeBtn.title = !potCrop
      ? "Ô chưa có chậu"
      : !host
        ? "Chỉ chủ vườn nâng chậu"
        : maxed
          ? "Chậu đã cấp cao nhất"
          : pests < 1
            ? `Cần 1 sâu ${potCrop.pestName} (đang có ${pests})`
            : `Cơ hội ${Math.round((farmPotUpgradeChance((plot.potLevel ?? 0) + 1) ?? 0) * 100)}% lên cấp ${(plot.potLevel ?? 0) + 1}, tốn 1 sâu ${potCrop.pestName}`;
  }

  // ---------------------------------------------------------------- 🛒 Cửa hàng

  /** Does the garden still hold a pot of this species? Legacy seeds / sowers hinge on it. */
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

    // The pot label lives in its own span so the rewrite keeps the thumbnail image.
    for (const crop of FARM_CROPS) {
      const btn = this.buyPotBtns.get(crop.id);
      if (!btn) continue; // legacy pots are retired and never rendered
      const label = this.buyPotLabels.get(crop.id)!;
      btn.disabled = !host || !plot?.owned || !!plot?.potSpecies || money < crop.potPrice;
      label.textContent = `Chậu ${crop.name} · $${crop.potPrice}`;
      btn.title = !host
        ? "Chỉ chủ vườn đặt chậu"
        : !plot?.owned
          ? "Mua ô đất trước"
          : plot?.potSpecies
            ? "Ô đã có chậu rồi"
            : money < crop.potPrice
              ? "Không đủ tiền"
              : `Đặt chậu ${crop.name} (gieo đúng hạt ${crop.name}) lên ô đang chọn`;
    }

    for (const crop of FARM_CROPS) {
      const btn = this.buySeedsBtns.get(crop.id)!;
      const label = this.seedLabels.get(crop.id)!;
      const have = farm.seeds.get(crop.id) ?? 0;
      const shopOk = canUseFarmShopCrop(crop, this.hasPot(crop.id));
      btn.disabled = !host || money < crop.seedPrice || !shopOk;
      // A legacy seed row only stays while a pot of it stands in the garden (or its
      // leftover seeds are still around); fresh gardens hide the retired species.
      this.seedRows.get(crop.id)!.hidden = !!crop.legacy && !shopOk && have < 1;
      label.textContent = `+1 hạt ${crop.name} · $${crop.seedPrice}`;
      btn.title = !host
        ? "Chỉ chủ vườn mua hạt"
        : !shopOk
          ? `Giống cũ, chỉ bán hạt khi vườn còn chậu ${crop.name}`
          : `Mua thêm hạt (đang có ${have})`;
      this.seedCounts.get(crop.id)!.textContent = `${have} hạt`;
    }

    for (const btn of this.hireBtns) {
      const task = btn.dataset.task as FarmWorkerTask;
      const label = btn.dataset.label ?? FARM_WORKER_TASK_LABELS[task];
      const crop = btn.dataset.species ? getFarmCrop(btn.dataset.species) : undefined;
      const shopOk = !crop || canUseFarmShopCrop(crop, this.hasPot(crop.id));
      const hired = farm.workers.some((w) => w.task === task);
      btn.disabled = !host || hired || money < FARM_WORKER_HIRE_PRICE || !shopOk;
      btn.textContent = hired ? `✓ ${label}` : `Thuê: ${label} · $${FARM_WORKER_HIRE_PRICE}`;
      btn.title = !host
        ? "Chỉ chủ vườn thuê nhân viên"
        : hired
          ? "Công đoạn này đã có người làm"
          : money < FARM_WORKER_HIRE_PRICE
            ? "Không đủ tiền"
            : !shopOk
              ? `Giống cũ, chỉ thuê khi vườn còn chậu ${crop!.name}`
              : `Nhân viên tự ${label.toLowerCase()} mỗi ${FARM_WORKER_ACT_SECONDS}s, kể cả khi bạn thoát`;
    }

    const next = getFarmBird(farm.birdLevel + 1);
    this.birdBtn.disabled = !host || !next || money < (next?.price ?? 0);
    this.birdBtn.textContent = next
      ? `🐦 Mua ${next.name} · $${next.price} (bắt mỗi ${next.catchSeconds}s)`
      : `🏆 Chim đã cấp cao nhất (${FARM_BIRD_MAX_LEVEL})`;
    this.birdBtn.title = !host ? "Chỉ chủ vườn mua chim" : next ? "Chim tự bắt sâu vào kho chung" : "Đã có chim cấp cao nhất rồi";
  }

  // ---------------------------------------------------------------- 🏚️ Nhà kho

  private updateStore(host: boolean, farm: BobaShopState["farm"]) {
    for (const crop of FARM_CROPS) {
      const veg = farm.vegetables.get(crop.id) ?? 0;
      const seeds = farm.seeds.get(crop.id) ?? 0;
      const pests = farm.pests.get(crop.id) ?? 0;
      // A legacy species keeps its rows only while its pots stand in the garden or something
      // of it is still stored; fresh gardens show just the current species.
      const keep = !crop.legacy || this.hasPot(crop.id);
      this.storeRows.get(`vegetables:${crop.id}`)!.hidden = !keep && veg < 1;
      this.storeRows.get(`seeds:${crop.id}`)!.hidden = !keep && seeds < 1;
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
      this.storeCounts.get(`seeds:${crop.id}`)!.textContent = String(seeds);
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
