import { Callbacks, type Room } from "@colyseus/sdk";
import {
  GamePhase,
  FISH_SECONDS,
  MISSED_ORDER_PENALTY,
  Messages,
  SHIFT_EXP,
  ServerEvents,
  VENUES,
  venueFor,
  levelFromExp,
  venueStars,
  type StartShiftMessage,
  type Venue,
  type VenueDef,
  formatMoney,
  formatMoneyFull,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { setMoney } from "./money";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/**
 * Overlay on top of the game canvas:
 * - Waiting: shift intro + "Bắt đầu ca" button (players can still walk around and practice behind it).
 * - Ended: star rating and shift stats + "Chơi ca mới" button.
 * Hidden while a shift is being played.
 */
export class ShiftOverlay {
  private unsubscribers: (() => void)[] = [];
  private collapsed = false;
  /** The card's "start a shift" buttons, off from a click until the shift starts or the server refuses. */
  private startButtons: HTMLButtonElement[] = [];
  /** Area of the local player: the pond has its own panel, the garden shows only a shift that ends while there. */
  private area = "";
  /** The mini game gate's list or an invite to a game has the screen (see `setCovered`). */
  private covered = false;
  /** The shift ended while we were in the room, so its results are news. */
  private sawShiftEnd = false;
  /** Who was in the room when that shift ended: each of them got SHIFT_EXP. */
  private rewarded = new Set<string>();
  /** How many they were: the stars and the split on the results are theirs, whoever comes or goes later. */
  private team = 0;
  /** The level that EXP took the local player to, 0 = no level-up. */
  private levelUp = 0;
  /** Venue suggested first: where the local player is standing (the restaurant, or else the tea shop). */
  private here: Venue = "shop";

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
    /** Compact layout's "☀️ Mở ca" button: opens and closes the card (there is no button on the canvas there). */
    private readonly toggleBtn: HTMLButtonElement,
  ) {
    const $ = Callbacks.get(room);
    const render = () => this.render();
    this.unsubscribers.push(
      $.listen("phase", (phase, previous) => {
        this.sawShiftEnd = phase === GamePhase.Ended && previous === GamePhase.Playing;
        this.collapsed = false;
        this.rewarded = new Set(this.sawShiftEnd ? room.state.players.keys() : []);
        this.team = this.rewarded.size;
        // The reward arrives in the same patch as the phase.
        const xp = room.state.players.get(room.sessionId)?.xp ?? 0;
        const { level } = levelFromExp(xp);
        this.levelUp = this.sawShiftEnd && level > levelFromExp(xp - SHIFT_EXP).level ? level : 0;
        render();
      }),
      $.onAdd("players", (player) => {
        render();
        this.unsubscribers.push($.listen(player, "shiftShare", render));
      }),
      $.onRemove("players", render),
      room.onMessage(ServerEvents.InteractFailed, this.enableStart),
      $.listen("fishPhase", this.enableStart),
    );
    toggleBtn.addEventListener("click", this.onToggle);
  }

  private enableStart = () => {
    for (const b of this.startButtons) b.disabled = false;
  };

  private onToggle = () => {
    this.collapsed = !this.collapsed;
    this.toggleBtn.blur(); // keep Space for the game
    this.render();
  };

  destroy() {
    this.toggleBtn.removeEventListener("click", this.onToggle);
    this.toggleBtn.disabled = true;
    this.unsubscribers.forEach((off) => off());
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  /** The local player moved to another area: offer to open the place they're in first (hidden at the pond, in the garden, in the house and in a mini game). */
  setArea(area: string) {
    this.area = area;
    const here: Venue = area === "restaurant" ? "restaurant" : area === "shop" ? "shop" : this.here;
    this.here = here;
    this.render();
  }

  /** Out of the way while the local player is at the mini game gate or is asked to a game; back as it was afterwards. */
  setCovered(covered: boolean) {
    if (covered === this.covered) return;
    this.covered = covered;
    this.render();
  }

  /** Shrink the card to the small "show" button (e.g. so the shop is visible while decorating). */
  collapse() {
    if (this.collapsed) return;
    this.collapsed = true;
    this.render();
  }

  private render() {
    const state = this.room.state;
    const phase = state.phase as GamePhase;
    const away = this.area === "pond" || this.area === "house" || this.area === "livestock" || this.area === "minigame" || (this.area === "farm" && !(this.sawShiftEnd && !this.collapsed));
    this.root.hidden = away || this.covered || phase === GamePhase.Playing;
    this.toggleBtn.disabled = this.root.hidden;
    if (this.root.hidden) return;

    const card = el("div", "shift-card");
    if (phase === GamePhase.Ended) this.renderResults(card, state);
    else this.renderWaiting(card, state);

    // Let players hide the card to look at / walk around the shop.
    this.root.classList.toggle("collapsed", this.collapsed);
    this.root.replaceChildren(this.collapsed ? this.expandButton() : card);
  }

  private renderWaiting(card: HTMLElement, state: BobaShopState) {
    const players = state.players.size;
    card.append(
      el("h2", "", "☀️ Sẵn sàng mở quán?"),
      el("p", "long", "Chọn nơi mở ca, làm đúng món khách gọi trước khi họ bỏ về."),
      el(
        "p",
        "hint long",
        `Khách bỏ về −${formatMoney(MISSED_ORDER_PENALTY)} và mất combo. Ly để quên bị tràn, đồ ăn để quên bị cháy. ` +
          "Coi chừng khách 👑 VIP, 🧐 khó tính, 👨‍👩‍👧 nhóm!",
      ),
      el("p", "hint long", `Nội thất của ${state.hostName || "chủ phòng"} · doanh thu chia đều khi hết ca (rời giữa ca thì mất phần).`),
      ...(players >= 2 ? [el("p", "ready", `✅ Có ${players} người rồi!`)] : []),
      this.actions("Bắt đầu ca"),
    );
  }

  private renderResults(card: HTMLElement, state: BobaShopState) {
    const team = this.team || state.players.size;
    const venue = venueFor(state.venue, team);
    const stars = venueStars(venue.id, state.shiftEarnings, team);
    const starRow = el("div", "stars");
    for (let i = 0; i < 3; i++) starRow.append(el("span", i < stars ? "on" : "off", "★"));

    const next = venue.stars.find((t) => state.shiftEarnings < t);
    const stats = el("ul", "stats");
    stats.append(
      el("li", "", `💰 Doanh thu ca: ${formatMoney(state.shiftEarnings)}`),
      el("li", "", `${venue.icon} Đã giao: ${state.servedCount} ${venue.unit}`),
      el("li", "", `😤 Khách bỏ về: ${state.missedCount}${state.missedCount ? ` (−${formatMoney(state.missedCount * MISSED_ORDER_PENALTY)})` : ""}`),
      el("li", "", `🔥 Combo cao nhất: ${state.bestCombo}`),
    );

    // Each player's part of the split (already added to their wallet by the server).
    const shares = el("ul", "stats");
    state.players.forEach((player, sessionId) => {
      const me = sessionId === this.room.sessionId;
      const amount = player.shiftShare >= 0 ? `+${formatMoneyFull(player.shiftShare)}` : `−${formatMoneyFull(-player.shiftShare)}`;
      const wallet = el("span");
      setMoney(wallet, player.money);
      // One line each: a long name gives way.
      const row = el("li", "share");
      const got = el("span", "share-got", `: ${amount} → ví `);
      got.append(wallet, this.rewarded.has(sessionId) ? ` · +${SHIFT_EXP} EXP` : "");
      row.append(el("span", "share-who", me ? "🫵 Bạn" : `👤 ${player.name}`), got);
      shares.append(row);
    });

    // Compact screens put the two lists side by side and drop the venue details, so the buttons fit.
    card.classList.add("results");
    const lists = el("div", "shift-lists");
    const split = el("div");
    split.append(el("p", "", `👥 Chia đều cho ${team} người:`), shares);
    lists.append(stats, split);

    card.append(
      el("h2", "", `${venue.icon} ${stars === 3 ? "Ca làm tuyệt vời!" : stars > 0 ? "Hết ca rồi!" : "Hết ca... cố lên lần sau!"}`),
      starRow,
      ...(this.levelUp ? [el("p", "level-up", `🎉 Lên cấp ${this.levelUp}!`)] : []),
      lists,
      el("p", "hint", next ? `Cần ${formatMoneyFull(next - state.shiftEarnings)} nữa để lên ${stars + 1} sao` : "Đạt tối đa 3 sao!"),
      this.actions("Chơi ca mới"),
    );
  }

  /** One compact card per venue (the one the player is standing in is highlighted), then a small "hide" link. */
  private actions(startLabel: string): HTMLElement {
    const row = el("div", "actions");
    const picks = el("div", "venue-picks");
    const players = this.room.state.players.size;
    const buttons = Object.values(VENUES).map(({ id }) => {
      const v = venueFor(id, players);
      const start = el("button", `venue-pick${v.id === this.here ? " here" : ""}`);
      start.type = "button";
      start.title = `${startLabel}: ${v.name} (${v.shiftSeconds / 60} phút, ${goals(v)})`;
      start.append(
        el("span", "venue-icon", v.icon),
        el("span", "venue-name", v.name),
        el("span", "venue-meta", `⏱ ${v.shiftSeconds / 60} phút`),
        el("span", "venue-meta", `⭐ ${v.stars.map(formatMoney).join(" · ")}`),
        el("span", "venue-go", `▶ ${startLabel}`),
      );
      start.addEventListener("click", () => {
        for (const b of buttons) b.disabled = true;
        start.blur(); // keep Space from re-clicking the button while playing
        const message: StartShiftMessage = { venue: v.id };
        this.room.send(Messages.StartShift, message);
      });
      return start;
    });

    this.startButtons = buttons;

    // Fishing is the third pick: the server walks the player to the pond and opens a session.
    const fish = el("button", "venue-pick fish");
    fish.id = "shift-fish-pick";
    fish.type = "button";
    fish.title = `${startLabel}: câu cá (${FISH_SECONDS / 60} phút)`;
    fish.append(
      el("span", "venue-icon", "🎣"),
      el("span", "venue-name", "Câu cá"),
      el("span", "venue-meta", `⏱ ${FISH_SECONDS / 60} phút`),
      el("span", "venue-meta", "🐟 Cá & cần câu"),
      el("span", "venue-go", "▶ Bắt đầu câu"),
    );
    fish.addEventListener("click", () => {
      fish.blur(); // keep Space from re-clicking the button while playing
      this.room.send(Messages.StartFishing);
    });

    picks.append(...buttons, fish);
    row.append(picks);

    const hide = el("button", "link-btn", "Ẩn bảng để đi dạo");
    hide.type = "button";
    hide.addEventListener("click", () => {
      this.collapsed = true;
      this.render();
    });

    row.append(hide);
    return row;
  }

  private expandButton(): HTMLElement {
    const btn = el("button", "btn small", "Hiện bảng ca làm");
    btn.type = "button";
    btn.addEventListener("click", () => {
      this.collapsed = false;
      btn.blur();
      this.render();
    });
    return btn;
  }
}

const goals = (v: VenueDef) => `mục tiêu ⭐ ${formatMoney(v.stars[0])} · ⭐⭐ ${formatMoney(v.stars[1])} · ⭐⭐⭐ ${formatMoney(v.stars[2])}`;
