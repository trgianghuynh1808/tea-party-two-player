import type { Room } from "@colyseus/sdk";
import { DUET_BEATS, DUET_HITS_NEEDED, DUET_LEAD, FISHING_EXP, Messages, getFish, getRod, type Area, formatMoney, formatMoneyFull, formatPrice } from "@boba/shared";
import { priceTitle, setMoney } from "./money";
import type { BobaShopState, Player } from "@boba/shared/schema";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the panel re-reads the state (clock, counters, reel bar, toasts). */
const UPDATE_MS = 100;
/** How long a catch / escape toast stays up. */
const TOAST_MS = 2400;
/** How long the target ring flashes green / red after a judged beat. */
const DUET_FLASH_MS = 300;
/** Pulse ring scale at the start of a beat's lead-in (the target ring is scale 1). */
const DUET_PULSE_MAX = 2.4;

const formatClock = (seconds: number) => {
  const t = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/**
 * Overlay on top of the game canvas while the local player is at the pond:
 * - HUD (#fishing-hud): session clock, own catch count and earnings, rod name + the upgrade button.
 * - #fishing-start / #fishing-summary: start the session, or its results once it ended.
 * - #fishing-reel: the reel UI while a fish is on the line — the labelled progress bar
 *   (#reel-progress, its .reel-fill), the labelled control bar (.reel-track) with the moving safe
 *   zone (#reel-zone) and the pointer (#reel-marker), the #reel-hint status line, and a hold
 *   button (Space works too). Both the bar and the button hold (bindHold): press runs the pointer
 *   right, release lets it drift left.
 * - #fishing-duet: while the mermaid is on the line (me.duetActive) it replaces the bars: the target
 *   ring #duet-ring, the shrinking glow #duet-pulse (scale from duetBeatIn / DUET_LEAD), the score
 *   #duet-score, the hint #duet-hint; the ring flashes green/red when duetSeq changes. The hold
 *   button (#fishing-hold, Space too) is the beat button then ("🎵 NHỊP!").
 * - #fishing-toast: "a fish bit!" / "caught one!" / "it got away" flashes.
 * The panel itself sends StartFishing / UpgradeRod / Reel; the scene handles Cast / Retract.
 */
export class FishingPanel {
  private area: Area = "shop";
  /** True while a hold is on (bar, button or Space; Reel { holding } only on change, like Space). */
  private holding = false;
  /** The pointer that owns the hold right now, if any — one at a time, bar and button share it. */
  private activePointer: { id: number; target: HTMLElement } | null = null;
  private lastCatchSeq = 0;
  private lastEscapeSeq = 0;
  /** Last hookState seen for the local player: a switch to "reel" means a fish bit. */
  private lastHookState = "";
  /** Last jerkSeq shown on the bar: a higher one means the fish just jerked the zone. */
  private lastJerkSeq = 0;
  /** Last duetSeq shown: a higher one means a beat was just judged (flash the ring). */
  private lastDuetSeq = 0;
  private duetFlashTimer?: ReturnType<typeof setTimeout>;
  /** Species id of the VIP (mermaid / merman) in the pond at the last poll, "" if none (announce only arrivals). */
  private vipHere = "";
  private summaryKey = "";
  /** True once the player closes the results card: keeps it hidden until a new session ends. */
  private summaryDismissed = false;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private readonly timer: ReturnType<typeof setInterval>;
  /** requestAnimationFrame id of the per-frame reel/duet painter, 0 while it is not running. */
  private raf = 0;
  /** Last text written per element, so unchanged text never touches the DOM. */
  private readonly texts = new WeakMap<HTMLElement, string>();
  /** Last style string written per key (see paint), so unchanged values never touch the DOM. */
  private readonly painted = new Map<string, string>();

  private readonly clockEl: HTMLElement;
  private readonly fishEl: HTMLElement;
  private readonly moneyEl: HTMLElement;
  private readonly rodEl: HTMLElement;
  private readonly upgradeBtn: HTMLButtonElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly reelEl: HTMLElement;
  private readonly progressEl: HTMLElement;
  private readonly trackEl: HTMLElement;
  private readonly reelFill: HTMLElement;
  private readonly zoneEl: HTMLElement;
  private readonly markerEl: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly holdBtn: HTMLButtonElement;
  private readonly barParts: HTMLElement[];
  private readonly duetEl: HTMLElement;
  private readonly duetRing: HTMLElement;
  private readonly duetPulse: HTMLElement;
  private readonly duetScore: HTMLElement;
  private readonly duetHint: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly summaryList: HTMLElement;
  private readonly toastEl: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
  ) {
    const $ = (id: string) => {
      const node = el("div");
      node.id = id;
      return node;
    };

    // HUD: clock, catch, earnings, rod + upgrade.
    this.clockEl = el("span", "fh-clock", "⏱ 0:00");
    this.fishEl = el("span", "fh-catch", "🐟 0");
    this.moneyEl = el("span", "fh-money", "💰 $0");
    this.rodEl = el("span", "fh-rod", "🎣 Cần tre");
    this.upgradeBtn = el("button", "btn small") as HTMLButtonElement;
    this.upgradeBtn.id = "fishing-upgrade";
    this.upgradeBtn.type = "button";
    this.upgradeBtn.addEventListener("click", () => {
      this.room.send(Messages.UpgradeRod);
      this.upgradeBtn.blur(); // keep Space for the game
    });
    const hud = $("fishing-hud");
    hud.className = "fishing-hud";
    hud.append(this.clockEl, this.fishEl, this.moneyEl, this.rodEl, this.upgradeBtn);

    // Start button (shown while no session is running).
    this.startBtn = el("button", "btn fishing-start", "🎣 Bắt đầu câu") as HTMLButtonElement;
    this.startBtn.id = "fishing-start";
    this.startBtn.type = "button";
    this.startBtn.addEventListener("click", () => {
      this.room.send(Messages.StartFishing);
      this.startBtn.blur();
    });

    // The reel UI + hold button (touch-friendly; Space works too, see ShopScene), split into two
    // labelled bars so each reads clearly: #reel-progress is how close the fish is (.reel-fill) and
    // only grows while the pointer is in the zone; .reel-track is the control bar with the safe
    // zone (#reel-zone) and the pointer (#reel-marker) — pressing it (bindHold, like the button)
    // runs the pointer right, releasing drifts it left; #reel-hint says which of the two is
    // happening (server: updateHookReel).
    this.reelFill = el("div", "reel-fill");
    this.progressEl = $("reel-progress");
    this.progressEl.append(this.reelFill);
    this.zoneEl = $("reel-zone");
    this.markerEl = $("reel-marker");
    this.trackEl = el("div", "reel-track");
    this.trackEl.append(this.zoneEl, this.markerEl);
    this.hintEl = $("reel-hint");
    this.holdBtn = el("button", "btn small", "🤜 GIỮ để kéo") as HTMLButtonElement;
    this.holdBtn.id = "fishing-hold";
    this.holdBtn.type = "button";
    this.bindHold(this.trackEl);
    this.bindHold(this.holdBtn);
    // Mermaid duet: replaces the bars while she is on the line (the hold button stays as the beat button).
    this.duetPulse = $("duet-pulse");
    this.duetPulse.className = "duet-pulse";
    this.duetRing = $("duet-ring");
    this.duetRing.className = "duet-ring";
    const duetStage = el("div", "duet-stage");
    duetStage.append(this.duetPulse, this.duetRing);
    this.duetScore = $("duet-score");
    this.duetScore.className = "duet-score";
    this.duetHint = $("duet-hint");
    this.duetHint.className = "duet-hint";
    this.duetHint.textContent = "Nhấn SPACE hoặc nút khi vòng sáng khớp vòng đích!";
    this.duetEl = $("fishing-duet");
    this.duetEl.className = "fishing-duet";
    this.duetEl.hidden = true;
    this.duetEl.append(duetStage, this.duetScore, this.duetHint);

    const progressLabel = el("div", "reel-label", "🐟 Tiến độ kéo cá (chỉ tăng trong vùng xanh)");
    const trackLabel = el("div", "reel-label", "🎯 Giữ thanh: con trỏ ▶ phải · thả: ◀ trái");
    this.barParts = [progressLabel, this.progressEl, trackLabel, this.trackEl, this.hintEl];
    this.reelEl = $("fishing-reel");
    this.reelEl.className = "fishing-reel";
    this.reelEl.append(progressLabel, this.progressEl, trackLabel, this.trackEl, this.hintEl, this.duetEl, this.holdBtn);

    // Session summary (fishPhase "ended"): everyone's catch, then fish again.
    this.summaryList = el("ul", "stats");
    const again = el("button", "btn", "🔁 Câu tiếp") as HTMLButtonElement;
    again.id = "fishing-again";
    again.type = "button";
    again.addEventListener("click", () => {
      this.summaryDismissed = false; // a new session: show the card again when it ends
      this.room.send(Messages.StartFishing);
      again.blur();
    });
    const close = el("button", "btn", "✕ Đóng") as HTMLButtonElement;
    close.id = "fishing-close";
    close.type = "button";
    close.addEventListener("click", () => {
      this.summaryDismissed = true;
      this.update();
      close.blur();
    });
    const actions = el("div", "fish-card-actions");
    actions.append(again, close);
    this.summaryEl = $("fishing-summary");
    this.summaryEl.className = "fish-card";
    this.summaryEl.append(el("h2", "", "🏁 Hết phiên câu!"), this.summaryList, actions);

    this.toastEl = $("fishing-toast");
    this.toastEl.className = "fishing-toast";
    this.toastEl.hidden = true;

    this.root.replaceChildren(hud, this.startBtn, this.reelEl, this.summaryEl, this.toastEl);
    this.timer = setInterval(() => this.update(), UPDATE_MS);
  }

  /**
   * Press-and-hold wiring shared by the control bar and the hold button: the first pointer that
   * presses owns the hold; other pointers are ignored until it goes away. The press is captured on
   * the element, so its pointerup / pointercancel / lostpointercapture arrive even outside it.
   */
  private bindHold(target: HTMLElement) {
    target.addEventListener("pointerdown", (e) => {
      e.preventDefault(); // no text selection, no focus steal on the bar
      if (this.activePointer) return;
      target.setPointerCapture(e.pointerId);
      this.activePointer = { id: e.pointerId, target };
      target.classList.add("reel-held");
      if (this.holding) return;
      this.holding = true;
      this.room.send(Messages.Reel, { holding: true });
    });
    const release = (e: PointerEvent) => {
      if (this.activePointer?.id !== e.pointerId) return; // a stale or foreign pointer
      this.dropActivePointer();
      if (!this.holding) return;
      this.holding = false;
      this.room.send(Messages.Reel, { holding: false });
    };
    target.addEventListener("pointerup", release);
    target.addEventListener("pointercancel", release);
    target.addEventListener("lostpointercapture", release);
  }

  /** Forget the owning pointer: drop its capture and the pressed look (no message). */
  private dropActivePointer() {
    const active = this.activePointer;
    if (!active) return;
    this.activePointer = null;
    active.target.classList.remove("reel-held");
    try {
      active.target.releasePointerCapture(active.id);
    } catch {
      // up / cancel already released it, or the element is gone (destroy)
    }
  }

  /** No fish on the line / leaving the pond / panel gone: drop the pointer + hold silently. */
  private clearHold() {
    this.dropActivePointer();
    this.holding = false; // our hold can't matter outside a reel
  }

  destroy() {
    clearInterval(this.timer);
    this.stopFrame();
    clearTimeout(this.toastTimer);
    clearTimeout(this.duetFlashTimer);
    this.clearHold();
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** The local player moved: the panel only lives at the pond. */
  setArea(area: Area) {
    this.area = area;
    this.root.hidden = area !== "pond";
    if (area !== "pond") {
      this.clearHold(); // our hold can't matter outside the pond
      this.stopFrame();
      return;
    }
    // Coming back: don't replay old toasts.
    const me = this.room.state.players.get(this.room.sessionId);
    this.lastCatchSeq = me?.catchSeq ?? 0;
    this.lastEscapeSeq = me?.escapeSeq ?? 0;
    this.lastHookState = me?.hookState ?? "";
    this.lastJerkSeq = me?.jerkSeq ?? 0;
    this.lastDuetSeq = me?.duetSeq ?? 0;
    this.vipHere = this.vipInPond();
    this.update();
  }

  /** Set textContent only when the text changed since the last write. */
  private setText(node: HTMLElement, text: string) {
    if (this.texts.get(node) === text) return;
    this.texts.set(node, text);
    node.textContent = text;
  }

  /** Write a style value only when it differs from the last one written under this key. */
  private paint(key: string, value: string, apply: () => void) {
    if (this.painted.get(key) === value) return;
    this.painted.set(key, value);
    apply();
  }

  private stopFrame() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /**
   * Per-frame painter (requestAnimationFrame) for the continuous reel visuals: progress fill, safe
   * zone, pointer and the duet pulse. Runs only while the local player is at the pond with a fish
   * on the line; update() starts it, and it stops itself when the reel ends.
   */
  private readonly frame = () => {
    this.raf = 0;
    if (this.area !== "pond") return;
    const me = this.room.state.players.get(this.room.sessionId);
    if (!me || me.hookState !== "reel") return;
    if (me.duetActive) this.paintDuet(me);
    else this.paintBars(me);
    this.raf = requestAnimationFrame(this.frame);
  };

  private paintBars(me: Player) {
    const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
    const progress = pct(Math.min(1, Math.max(0, me.reelProgress)));
    this.paint("fill", progress, () => (this.reelFill.style.width = progress));
    // Tension bar: the green window and the pointer, placed as % of the track.
    const width = Math.min(1, Math.max(0, me.zoneWidth));
    const center = Math.min(1 - width / 2, Math.max(width / 2, me.zoneCenter));
    const zoneLeft = pct(center - width / 2);
    const zoneWidth = pct(width);
    this.paint("zoneLeft", zoneLeft, () => (this.zoneEl.style.left = zoneLeft));
    this.paint("zoneWidth", zoneWidth, () => (this.zoneEl.style.width = zoneWidth));
    const markerLeft = pct(Math.min(1, Math.max(0, me.reelPos)));
    this.paint("markerLeft", markerLeft, () => (this.markerEl.style.left = markerLeft));
  }

  /** Duet view: the glow shrinks onto the target ring over the last DUET_LEAD s before a beat. */
  private paintDuet(me: Player) {
    const beatsLeft = me.duetBeat < DUET_BEATS;
    const lead = me.duetBeatIn > 0 ? Math.min(1, me.duetBeatIn / DUET_LEAD) : 0;
    // Easy test mode (beatIn 0) keeps the glow on the ring; a far-off beat hides it until the lead-in.
    const far = me.duetBeatIn > DUET_LEAD;
    const transform = `translate(-50%, -50%) scale(${(1 + (DUET_PULSE_MAX - 1) * lead).toFixed(3)})`;
    const opacity = far || !beatsLeft ? "0" : String(0.35 + 0.65 * (1 - lead));
    this.paint("pulseTransform", transform, () => (this.duetPulse.style.transform = transform));
    this.paint("pulseOpacity", opacity, () => (this.duetPulse.style.opacity = opacity));
  }

  private update() {
    if (this.area !== "pond") return;
    const state = this.room.state;
    const me = state.players.get(this.room.sessionId);
    if (!me) return;

    this.setText(this.clockEl, `⏱ ${formatClock(state.fishTimeLeft)}`);
    this.setText(this.fishEl, `🐟 ${me.fishCaught}`);
    setMoney(this.moneyEl, me.fishEarned, "💰 ");
    this.setText(this.rodEl, `🎣 ${getRod(me.rodLevel)?.name ?? "Cần tre"}`);

    const next = getRod(me.rodLevel + 1);
    if (!next) {
      this.upgradeBtn.disabled = true;
      this.setText(this.upgradeBtn, "🏆 Cần tối đa");
      this.upgradeBtn.title = "Bạn đã có cần câu cao cấp nhất rồi";
    } else {
      this.setText(this.upgradeBtn, `⬆ ${next.name} · ${formatPrice(next.price)}`);
      this.upgradeBtn.disabled = me.money < next.price;
      this.upgradeBtn.title = me.money < next.price ? `Không đủ tiền (cần ${formatMoneyFull(next.price)})` : [`Nâng cấp lên ${next.name}`, priceTitle(next.price)].filter(Boolean).join(" · ");
    }

    this.startBtn.hidden = state.fishPhase === "fishing";
    if (state.fishPhase !== "ended") this.summaryDismissed = false;
    this.summaryEl.hidden = state.fishPhase !== "ended" || this.summaryDismissed;
    if (!this.summaryEl.hidden) this.updateSummary(state);

    this.reelEl.hidden = me.hookState !== "reel";
    const duet = !this.reelEl.hidden && me.duetActive;
    this.duetEl.hidden = !duet;
    for (const part of this.barParts) part.hidden = duet;
    this.setText(this.holdBtn, duet ? "🎵 NHỊP!" : "🤜 GIỮ để kéo");
    if (this.reelEl.hidden) {
      this.trackEl.classList.remove("reel-jerk");
      this.stopFrame();
    } else {
      // The bar / pulse positions are painted every frame by frame(); start it on the first reel poll.
      if (!this.raf) this.raf = requestAnimationFrame(this.frame);
      if (duet) {
        this.updateDuet(me);
      } else {
        this.updateBars(me);
      }
    }
    // The fish got away / was landed: the hold (pointer) releases with it.
    if (me.hookState !== "reel") this.clearHold();

    if (me.catchSeq !== this.lastCatchSeq) {
      this.lastCatchSeq = me.catchSeq;
      const def = getFish(me.lastCatch);
      this.toast(`🎉 Bắt được: ${def?.name ?? "cá gì đó"} +${formatMoneyFull(def?.price ?? 0)}${me.fishCaught === 1 ? ` · +${FISHING_EXP} EXP` : ""}`);
    }
    if (me.escapeSeq !== this.lastEscapeSeq) {
      this.lastEscapeSeq = me.escapeSeq;
      this.toast("💦 Cá kéo thoát mất rồi!");
    }
    if (me.hookState !== this.lastHookState) {
      this.lastHookState = me.hookState;
      if (me.hookState === "reel") {
        const vipDef = getFish(this.vipHere);
        this.toast(
          me.duetActive
            ? `${vipDef?.emoji ?? "🧜"} ${vipDef?.name ?? "Cá VIP"} cắn câu! Nhấn đúng nhịp khi vòng sáng khớp`
            : "❗ Cá cắn câu! Giữ thanh để kéo ▶ phải, thả ◀ trái (trong vùng xanh)",
        );
      }
    }

    // A VIP showed up in the pond (only its arrival, not what was already there).
    const here = this.vipInPond();
    if (here && here !== this.vipHere) {
      const def = getFish(here);
      this.toast(`${def?.emoji ?? "🧜"} ${def?.name ?? "Cá VIP"} xuất hiện! Thả câu trúng rồi bắt nhịp`);
    }
    this.vipHere = here;
  }

  /** Non-continuous bar state (positions are painted by frame()): zone colour, hint, jerk shake. */
  private updateBars(me: Player) {
    const width = Math.min(1, Math.max(0, me.zoneWidth));
    const center = Math.min(1 - width / 2, Math.max(width / 2, me.zoneCenter));
    const pos = Math.min(1, Math.max(0, me.reelPos));
    // Same in-zone test as the server (updateHookReel): colour the bar, say what to do.
    const inZone = Math.abs(pos - center) <= width / 2;
    this.trackEl.classList.toggle("in-zone", inZone);
    this.trackEl.classList.toggle("out-zone", !inZone);
    this.setText(this.hintEl, inZone ? "✅ Đang kéo cá!" : "⚠️ Cá đang tuột — giữ ▶ phải / thả ◀ trái");
    if (me.jerkSeq > this.lastJerkSeq) this.jerk();
    this.lastJerkSeq = me.jerkSeq;
  }

  /** Species id of the VIP currently in the pond ("" if none; the pond holds at most one). */
  private vipInPond(): string {
    let found = "";
    this.room.state.fish.forEach((fish) => {
      if (getFish(fish.species)?.vip) found = fish.species;
    });
    return found;
  }

  /** Duet score text and the hit / miss ring flash (the glow itself is painted by frame()). */
  private updateDuet(me: Player) {
    this.setText(this.duetScore, `Nhịp ${Math.min(DUET_BEATS, me.duetBeat + 1)}/${DUET_BEATS} · Trúng ${me.duetHits}/${DUET_HITS_NEEDED}`);
    if (me.duetSeq !== this.lastDuetSeq) {
      this.lastDuetSeq = me.duetSeq;
      if (me.duetLast === "hit" || me.duetLast === "miss") this.flashDuet(me.duetLast);
    }
  }

  /** Flash the target ring green (hit) or red (miss) for a moment. */
  private flashDuet(result: "hit" | "miss") {
    this.duetRing.classList.remove("duet-hit", "duet-miss");
    void this.duetRing.offsetWidth; // reflow so back-to-back flashes restart
    this.duetRing.classList.add(result === "hit" ? "duet-hit" : "duet-miss");
    clearTimeout(this.duetFlashTimer);
    this.duetFlashTimer = setTimeout(() => this.duetRing.classList.remove("duet-hit", "duet-miss"), DUET_FLASH_MS);
  }

  /** The fish just jerked the safe zone elsewhere: shake the bar briefly (see jerkSeq). */
  private jerk() {
    this.trackEl.classList.remove("reel-jerk");
    void this.trackEl.offsetWidth; // reflow so a running shake restarts right away
    this.trackEl.classList.add("reel-jerk");
  }

  /** Everyone's catch + earnings and each one's priciest fish (rebuilt only when the numbers change). */
  private updateSummary(state: BobaShopState) {
    const rows: { who: string; got: string; best: string }[] = [];
    for (const [sessionId, player] of state.players.entries()) {
      const me = sessionId === this.room.sessionId;
      const best = getFish(player.bestCatch);
      rows.push({
        who: me ? "🫵 Bạn" : `👤 ${player.name}`,
        got: `: ${player.fishCaught} con · ${formatMoney(player.fishEarned)} · +${player.fishCaught > 0 ? FISHING_EXP : 0} EXP`,
        best: `🏆 Cá to nhất: ${best ? `${best.name} (${formatMoney(best.price)})` : "chưa bắt được con nào"}`,
      });
    }
    const key = JSON.stringify(rows);
    if (key === this.summaryKey) return;
    this.summaryKey = key;
    this.summaryList.replaceChildren(
      ...rows.map(({ who, got, best }) => {
        const line = el("div", "share");
        line.append(el("span", "share-who", who), el("span", "share-got", got));
        const row = el("li");
        row.append(line, el("div", "fish-best", best));
        return row;
      }),
    );
  }

  private toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toastEl.hidden = true), TOAST_MS);
  }
}
