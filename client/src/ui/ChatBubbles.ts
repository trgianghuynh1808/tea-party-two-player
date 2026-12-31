import { chatLength } from "@boba/shared";
import { layoutRect } from "../forceLandscape";

/** How long a bubble stays: longer for more to read. */
const SHOW_MS = 4000;
const SHOW_PER_CHARACTER_MS = 40;
const SHOW_MAX_MS = 8000;
/** Room (px) between the bubble and the figure, for its tip. */
const GAP = 8;
/** Kept free at the sides of the canvas and around what must stay in view. */
const EDGE = 4;
/** The tip keeps this far from the corners of the bubble. */
const TIP_EDGE = 14;
/** Parts of the page a bubble keeps off. They move seldom: measured again after HUD_MS. */
const HUD = ".weather-hud, .profile-button, .chat-hud-btn, .fishing-hud, .fishing-reel, .stop-action-btn, .action-bar, #chat-panel, #social-toast";
const HUD_MS = 250;

/* Choosing a place: covered px² count, times the weight of what is covered, plus these for a place that is less natural. */
const FIGURE_WEIGHT = 4;
const HUD_WEIGHT = 3;
const BUBBLE_WEIGHT = 4;
const BELOW_COST = 300;
const BESIDE_COST = 600;
const SHIFT_COST = 100;
/** Per px between the speaker and where the tip can point. */
const TIP_COST = 40;
/** A bubble moves elsewhere only when that is this much better, so it doesn't jump to and fro while they walk. */
const MOVE_COST = 800;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A player as drawn, with the name over the head, in layout px (see layoutRect). `x` = middle of the body. */
export interface Figure extends Rect {
  x: number;
}

/** Where the bubble is, seen from the speaker. */
type Side = "above" | "below" | "left" | "right";

interface Spot extends Rect {
  id: string;
  side: Side;
  cost: number;
}

interface Bubble {
  el: HTMLElement;
  width: number;
  height: number;
  until: number;
  /** Id of the spot it is in. */
  spot?: string;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Px² that `a` covers of `b` and the margin around it. */
const covered = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.right, b.right + EDGE) - Math.max(a.left, b.left - EDGE)) *
  Math.max(0, Math.min(a.bottom, b.bottom + EDGE) - Math.max(a.top, b.top - EDGE));

/**
 * Short speech bubbles beside the players of the room: over the head, or below or next to them where that would cover
 * someone or the HUD. They follow the figures and never take a press.
 */
export class ChatBubbles {
  private readonly bubbles = new Map<string, Bubble>();
  private hud: Rect[] = [];
  private hudAt = -Infinity;

  constructor(
    private readonly wrap: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    /** Everyone drawn right now, by session. */
    private readonly figures: () => Map<string, Figure>,
  ) {}

  /** The newest message takes the place of the one before. `secret` = only the two of them see it. */
  say(sessionId: string, text: string, secret: boolean) {
    this.remove(sessionId);
    const el = document.createElement("div");
    el.className = "chat-bubble";
    el.dataset.player = sessionId;
    el.setAttribute("aria-hidden", "true"); // the chat's log tells it
    const line = document.createElement("span");
    line.textContent = secret ? `🔒 ${text}` : text;
    el.append(line);
    el.style.visibility = "hidden";
    this.wrap.append(el);
    const stay = Math.min(SHOW_MAX_MS, SHOW_MS + chatLength(text) * SHOW_PER_CHARACTER_MS);
    this.bubbles.set(sessionId, { el, width: el.offsetWidth, height: el.offsetHeight, until: performance.now() + stay });
  }

  /** After every drawn frame. */
  update() {
    const now = performance.now();
    for (const [sessionId, { until }] of this.bubbles) if (now > until) this.remove(sessionId);
    if (!this.bubbles.size) return;
    const wrap = layoutRect(this.wrap);
    const canvas = layoutRect(this.canvas);
    if (now - this.hudAt > HUD_MS) {
      this.hudAt = now;
      this.hud = [...document.querySelectorAll(HUD)].map(layoutRect).filter((r) => r.width && r.height);
    }
    const figures = this.figures();
    const speaking: { bubble: Bubble; figure: Figure; spots: Spot[] }[] = [];
    for (const [sessionId, bubble] of this.bubbles) {
      const figure = figures.get(sessionId);
      const shown = !!figure && figure.x > canvas.left && figure.x < canvas.right && figure.bottom > canvas.top && figure.top < canvas.bottom;
      bubble.el.style.visibility = shown ? "" : "hidden";
      if (shown) speaking.push({ bubble, figure, spots: this.spots(bubble, figure, [...figures.values()], canvas) });
    }

    // Two people close together: their places are chosen together.
    let best: Spot[] = [];
    let bestCost = Infinity;
    const choose = (chosen: Spot[], cost: number) => {
      if (cost >= bestCost) return;
      const next = speaking[chosen.length];
      if (!next) {
        best = chosen;
        bestCost = cost;
        return;
      }
      for (const spot of next.spots) {
        choose([...chosen, spot], cost + spot.cost + chosen.reduce((sum, other) => sum + covered(spot, other) * BUBBLE_WEIGHT, 0));
      }
    };
    choose([], 0);

    speaking.forEach(({ bubble, figure }, i) => {
      const { el, width, height } = bubble;
      const { id, side, left, top } = best[i];
      bubble.spot = id;
      if (el.dataset.side !== side) el.dataset.side = side;
      const tip =
        side === "above" || side === "below"
          ? clamp(figure.x - left, TIP_EDGE, width - TIP_EDGE)
          : clamp((figure.top + figure.bottom) / 2 - top, TIP_EDGE, height - TIP_EDGE);
      el.style.setProperty("--tip", `${Math.round(tip)}px`);
      el.style.transform = `translate(${Math.round(left - wrap.left)}px, ${Math.round(top - wrap.top)}px)`;
    });
  }

  destroy() {
    for (const sessionId of [...this.bubbles.keys()]) this.remove(sessionId);
  }

  /** The places a bubble may take, all inside the canvas. */
  private spots({ width, height, spot }: Bubble, figure: Figure, figures: Figure[], canvas: Rect): Spot[] {
    const spots: Spot[] = [];
    const add = (id: string, side: Side, wantedLeft: number, wantedTop: number, extra: number) => {
      const left = clamp(wantedLeft, canvas.left + EDGE, Math.max(canvas.left + EDGE, canvas.right - EDGE - width));
      const top = clamp(wantedTop, canvas.top + EDGE, Math.max(canvas.top + EDGE, canvas.bottom - EDGE - height));
      const box = { left, top, right: left + width, bottom: top + height };
      let cost = extra + (spot && spot !== id ? MOVE_COST : 0);
      for (const other of figures) cost += covered(box, other) * FIGURE_WEIGHT;
      for (const part of this.hud) cost += covered(box, part) * HUD_WEIGHT;
      if (side === "above" || side === "below") cost += Math.abs(figure.x - clamp(figure.x, left + TIP_EDGE, box.right - TIP_EDGE)) * TIP_COST;
      spots.push({ id, side, cost, ...box });
    };
    const reach = Math.max(0, width / 2 - TIP_EDGE);
    for (const shift of [0, -0.5, 0.5, -1, 1]) {
      const left = figure.x - width / 2 + shift * reach;
      const extra = Math.abs(shift) * SHIFT_COST;
      add(`above${shift}`, "above", left, figure.top - GAP - height, extra);
      add(`below${shift}`, "below", left, figure.bottom + GAP, BELOW_COST + extra);
    }
    const slack = Math.max(0, height / 2 - TIP_EDGE);
    for (const shift of [0, -1, 1]) {
      const top = (figure.top + figure.bottom - height) / 2 + shift * slack;
      const extra = BESIDE_COST + Math.abs(shift) * SHIFT_COST;
      add(`left${shift}`, "left", figure.left - GAP - width, top, extra);
      add(`right${shift}`, "right", figure.right + GAP, top, extra);
    }
    return spots;
  }

  private remove(sessionId: string) {
    this.bubbles.get(sessionId)?.el.remove();
    this.bubbles.delete(sessionId);
  }
}
