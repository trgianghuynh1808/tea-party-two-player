import type { Room } from "@colyseus/sdk";
import { MINIGAME_GATE, WEATHER_LOOKS, hasMiniGames, weatherKey, type Area } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the widget re-reads the weather clock (cheap DOM updates). */
const UPDATE_MS = 300;

/** "mm:ss" for a whole number of seconds. */
function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Weather widget (T139): season, day/night, icon and a countdown to the next change, top centre of the
 * game. Display only. Re-renders from room.state.weatherSlot / weatherSecondsLeft every 300 ms.
 */
export class WeatherHud {
  readonly node: HTMLElement;

  private readonly icon: HTMLElement;
  private readonly label: HTMLElement;
  private readonly timer: HTMLElement;
  private readonly next: HTMLElement;
  private readonly interval: ReturnType<typeof setInterval>;
  private lastSlot = Number.NaN;

  constructor(private readonly room: Room<BobaShopState>) {
    this.icon = el("span", "weather-icon");
    this.icon.id = "weather-icon";
    this.label = el("strong", "weather-label");
    this.label.id = "weather-label";
    this.timer = el("span", "weather-timer", "0:00");
    this.timer.id = "weather-timer";
    this.next = el("span", "weather-next");
    this.next.id = "weather-next";

    const main = el("div", "weather-main");
    main.append(this.label, this.timer);
    const text = el("div", "weather-text");
    text.append(main, this.next);

    this.node = el("div", "weather-hud");
    this.node.id = "weather-hud";
    this.node.title = "Thời tiết";
    this.node.append(this.icon, text);

    this.refresh();
    this.interval = setInterval(() => this.refresh(), UPDATE_MS);
  }

  /** In the restaurant it stands under the wall sign instead of over it (style.css). In a mini game there is no weather. */
  setArea(area: Area) {
    this.node.classList.toggle("under-sign", area === "restaurant");
    this.node.hidden = area === "minigame";
  }

  destroy() {
    clearInterval(this.interval);
    this.node.remove();
  }

  /** In front of the mini game gate its sign is at the top centre of the view: stand aside (miniGamePanel.css; phones have room as it is). */
  private avoidGateSign() {
    const me = this.room.state.players?.get(this.room.sessionId);
    const { left, right, top, bottom } = MINIGAME_GATE;
    const atGate = !!me && hasMiniGames(this.room.state.minigame) && me.x > left - 120 && me.x < right + 120 && me.y > top + 220 && me.y < bottom + 300;
    this.node.classList.toggle("beside-gate", atGate);
  }

  private refresh() {
    const state = this.room.state;
    this.avoidGateSign();
    const slot = state.weatherSlot;
    // The constructor runs before the first state patch arrives: wait for a real slot (else the look is undefined).
    if (typeof slot !== "number" || !Number.isFinite(slot)) return;
    if (slot !== this.lastSlot) {
      this.lastSlot = slot;
      const look = WEATHER_LOOKS[weatherKey(slot)];
      const nextLook = WEATHER_LOOKS[weatherKey(slot + 1)];
      this.icon.textContent = look.icon;
      this.label.textContent = look.label;
      this.next.textContent = `Tiếp: ${nextLook.label}`;
    }
    this.timer.textContent = clock(state.weatherSecondsLeft);
  }
}
