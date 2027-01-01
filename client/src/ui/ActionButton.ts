import type { Room } from "@colyseus/sdk";
import { areaOf, isFreeToPair } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";

/** How often the buttons re-read the local player (label, visibility). */
const UPDATE_MS = 100;

type ActionMessage = Parameters<Room<BobaShopState>["send"]>[0];

/**
 * One button of the action bar: a click toggles an action (dance, sleep, hug...) through a room message, and the label
 * tells how to stop it while it runs. Hidden while lying or sitting, at the pond during a fishing session (unless the
 * action runs: it can always be stopped), and whenever the subclass says the action isn't `available`.
 */
export abstract class ActionButton {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onClick = () => this.room.send(this.message);
  private stopText: string | undefined;

  constructor(
    readonly button: HTMLButtonElement,
    protected readonly room: Room<BobaShopState>,
    private readonly message: ActionMessage,
    private readonly label: string,
  ) {
    button.addEventListener("click", this.onClick);
    this.update();
    this.timer = setInterval(() => this.update(), UPDATE_MS);
  }

  /** Whether this character can do the action now (the shared conditions are checked here already). */
  protected abstract available(me: Player): boolean;

  /** Label while the action runs, or undefined when it doesn't. */
  protected abstract stopLabel(me: Player): string | undefined;

  /** Pair actions: whether `other` is a partner within reach. Actions done alone keep the default. */
  protected partnerNear?(me: Player, other: Player): boolean;

  /** Label of the running action the button would stop, or undefined. */
  get running(): string | undefined {
    return this.button.hidden ? undefined : this.stopText;
  }

  /** Pressing it now does something: a pair action also needs its partner close by. */
  get usable(): boolean {
    return !this.button.hidden && !this.button.classList.contains("away");
  }

  private update() {
    // The schema's `players` map is empty until the first patch arrives, so it can be missing on the first call.
    const state = this.room.state;
    const me = state?.players?.get(this.room.sessionId);
    this.stopText = me && this.stopLabel(me);
    const fishing = state?.fishPhase === "fishing" && !!me && areaOf(me) === "pond";
    this.button.hidden = !me || !!me.bedId || !!me.seatId || (fishing && !this.stopText) || !this.available(me);
    if (!me) return;
    const text = this.stopText ?? this.label;
    if (this.button.textContent !== text) this.button.textContent = text;
    this.button.classList.toggle("away", !this.stopText && !this.hasPartner(me));
  }

  /** Somebody the server would take for it (findPartner). */
  private hasPartner(me: Player): boolean {
    if (!this.partnerNear) return true;
    const fishing = this.room.state.fishPhase === "fishing";
    for (const [id, other] of this.room.state.players) {
      if (id === this.room.sessionId || !isFreeToPair(other, fishing) || areaOf(other) !== areaOf(me)) continue;
      if (this.partnerNear(me, other)) return true;
    }
    return false;
  }

  destroy() {
    clearInterval(this.timer);
    this.button.removeEventListener("click", this.onClick);
    this.button.hidden = true;
  }
}

/** Holding, held, hugging or kissing: the actions done alone are refused then. */
export const paired = (me: Player) => !!(me.carrying || me.carriedBy || me.hugWith || me.kissWith);

export const within = (a: Player, b: Player, reach: number) => Math.hypot(a.x - b.x, a.y - b.y) <= reach;

/**
 * Compact layout: the action bar is a grid opened with the 💃 button, and one stop button above the canvas action
 * button ends whatever runs. Keeps both in step with the action buttons.
 */
export class ActionMenu {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly onStop = () => this.actions.find((a) => a.running)?.button.click();

  constructor(
    private readonly actions: ActionButton[],
    private readonly toggle: HTMLButtonElement,
    private readonly stop: HTMLButtonElement,
    /** Closes the grid (nothing left to pick). */
    private readonly close: () => void,
  ) {
    stop.addEventListener("click", this.onStop);
    this.update();
    this.timer = setInterval(() => this.update(), UPDATE_MS);
  }

  private update() {
    const running = this.actions.find((a) => a.running)?.running;
    this.stop.hidden = !running;
    if (running && this.stop.textContent !== running) this.stop.textContent = running;
    const usable = this.actions.some((a) => a.usable);
    if (!usable && !this.toggle.disabled) this.close();
    this.toggle.disabled = !usable;
  }

  destroy() {
    clearInterval(this.timer);
    this.stop.removeEventListener("click", this.onStop);
    this.stop.hidden = true;
    this.toggle.disabled = true;
    this.close();
    for (const action of this.actions) action.destroy();
  }
}
