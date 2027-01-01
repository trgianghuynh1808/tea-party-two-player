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
/** How much further down the lower row under a crowd is: past a bubble of one line or the names under the feet. */
const LOWER = 34;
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
const LOWER_COST = 700;
const BESIDE_COST = 600;
const SHIFT_COST = 100;
/** Per px between the speaker and where the tip can point. */
const TIP_COST = 40;
/** A bubble moves elsewhere only when that is this much better, so it doesn't jump to and fro while they walk. */
const MOVE_COST = 800;
/** Most times per frame the bubbles are rearranged two by two; what is left goes on in the next frame. */
const MAX_ROUNDS = 4;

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

export interface Spot extends Rect {
  id: string;
  side: Side;
  cost: number;
}

/** What choosing a place needs to know of a bubble. */
export interface BubbleBox {
  width: number;
  height: number;
  /** Id of the spot it is in. */
  spot?: string;
}

interface Bubble extends BubbleBox {
  el: HTMLElement;
  until: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Px² that `a` covers of `b` and the margin around it. */
const covered = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.right, b.right + EDGE) - Math.max(a.left, b.left - EDGE)) *
  Math.max(0, Math.min(a.bottom, b.bottom + EDGE) - Math.max(a.top, b.top - EDGE));

/** The places a bubble may take, all inside the canvas. */
function spotsOf({ width, height, spot }: BubbleBox, figure: Figure, figures: readonly Figure[], hud: readonly Rect[], canvas: Rect): Spot[] {
  const spots: Spot[] = [];
  const add = (id: string, side: Side, wantedLeft: number, wantedTop: number, extra: number) => {
    const left = clamp(wantedLeft, canvas.left + EDGE, Math.max(canvas.left + EDGE, canvas.right - EDGE - width));
    const top = clamp(wantedTop, canvas.top + EDGE, Math.max(canvas.top + EDGE, canvas.bottom - EDGE - height));
    const box = { left, top, right: left + width, bottom: top + height };
    let cost = extra + (spot && spot !== id ? MOVE_COST : 0);
    for (const other of figures) cost += covered(box, other) * FIGURE_WEIGHT;
    for (const part of hud) cost += covered(box, part) * HUD_WEIGHT;
    if (side === "above" || side === "below") cost += Math.abs(figure.x - clamp(figure.x, left + TIP_EDGE, box.right - TIP_EDGE)) * TIP_COST;
    spots.push({ id, side, cost, ...box });
  };
  const reach = Math.max(0, width / 2 - TIP_EDGE);
  for (const shift of [0, -0.5, 0.5, -1, 1]) {
    const left = figure.x - width / 2 + shift * reach;
    const extra = Math.abs(shift) * SHIFT_COST;
    add(`above${shift}`, "above", left, figure.top - GAP - height, extra);
    add(`below${shift}`, "below", left, figure.bottom + GAP, BELOW_COST + extra);
    add(`lower${shift}`, "below", left, figure.bottom + GAP + LOWER, LOWER_COST + extra);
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

/**
 * A place for every bubble (same order as `speaking`), cheap enough for every frame with a full room. Each one starts
 * where it is and takes its best place beside the others; then two at a time move together while that is better. Every
 * move must win MOVE_COST, so the places stay put while nobody moves.
 */
export function placeBubbles(
  speaking: readonly { bubble: BubbleBox; figure: Figure }[],
  figures: readonly Figure[],
  hud: readonly Rect[],
  canvas: Rect,
): Spot[] {
  const options = speaking.map(({ bubble, figure }) => spotsOf(bubble, figure, figures, hud, canvas));
  const chosen = options.map((spots, i) => spots.find(({ id }) => id === speaking[i].bubble.spot));
  /** Always asked the same way round: `covered` is not quite the same both ways. */
  const meeting = (i: number, a: Rect, j: number, b: Rect) => (i < j ? covered(b, a) : covered(a, b)) * BUBBLE_WEIGHT;
  /** Cost of bubble `i` in `spot` beside the others; `but` is left out. */
  const costBeside = (i: number, spot: Spot, but = -1) =>
    chosen.reduce((sum, other, j) => (!other || j === i || j === but ? sum : sum + meeting(i, spot, j, other)), spot.cost);
  options.forEach((spots, i) => {
    let bestCost = Infinity;
    for (const spot of spots) {
      const cost = costBeside(i, spot);
      if (cost >= bestCost) continue;
      bestCost = cost;
      chosen[i] = spot;
    }
  });
  const placed = chosen as Spot[];
  const cheapest = options.map((spots) => Math.min(...spots.map(({ cost }) => cost)));
  for (let round = 0, moved = true; moved && round < MAX_ROUNDS; round++) {
    // Nearly always: everyone has the place they like best and no two bubbles meet.
    if (placed.every((spot, i) => costBeside(i, spot) === cheapest[i])) break;
    moved = false;
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const costsI = options[i].map((spot) => costBeside(i, spot, j));
        const costsJ = options[j].map((spot) => costBeside(j, spot, i));
        const [atI, atJ] = [options[i].indexOf(placed[i]), options[j].indexOf(placed[j])];
        let bestCost = costsI[atI] + costsJ[atJ] + meeting(i, placed[i], j, placed[j]);
        options[i].forEach((a, m) => {
          if (costsI[m] >= bestCost) return;
          options[j].forEach((b, n) => {
            const apart = costsI[m] + costsJ[n];
            if (apart >= bestCost) return;
            const cost = apart + meeting(i, a, j, b);
            if (cost >= bestCost) return;
            bestCost = cost;
            placed[i] = a;
            placed[j] = b;
            moved = true;
          });
        });
      }
    }
  }
  return placed;
}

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
    const speaking: { bubble: Bubble; figure: Figure }[] = [];
    for (const [sessionId, bubble] of this.bubbles) {
      const figure = figures.get(sessionId);
      const shown = !!figure && figure.x > canvas.left && figure.x < canvas.right && figure.bottom > canvas.top && figure.top < canvas.bottom;
      bubble.el.style.visibility = shown ? "" : "hidden";
      if (shown) speaking.push({ bubble, figure });
    }
    const places = placeBubbles(speaking, [...figures.values()], this.hud, canvas);

    speaking.forEach(({ bubble, figure }, i) => {
      const { el, width, height } = bubble;
      const { id, side, left, top } = places[i];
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

  private remove(sessionId: string) {
    this.bubbles.get(sessionId)?.el.remove();
    this.bubbles.delete(sessionId);
  }
}
