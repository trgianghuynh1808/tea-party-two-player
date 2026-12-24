// A dressed character in the DOM that can be turned around: spins slowly by itself, follows a sideways drag and stays
// where it is let go. Used by the wardrobe, character creation and both profile popups.
import { toLayout } from "../forceLandscape";
import type { Look } from "../../../shared/src/fashion";
import { WALK_CYCLE, type Direction, type FashionComposer, type FashionSheet, type LookHandle } from "./composer";
import "../ui/fashion.css";

const TURN: readonly Direction[] = ["down", "left", "up", "right"];
const DIR_NAME: Record<Direction, string> = { down: "phía trước", left: "bên trái", up: "phía sau", right: "bên phải" };
const SPIN_MS = 1400;
const WALK_MS = 170;
/** Sideways drag per quarter turn, CSS px. */
const DRAG_STEP = 34;

export interface LookPreviewOptions {
  /** Walk on the spot instead of standing still. */
  walking?: boolean;
  /** Largest zoom (default 6). */
  maxScale?: number;
}

export class LookPreview {
  readonly el: HTMLElement;
  private readonly canvas = document.createElement("canvas");
  private readonly handle: LookHandle;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly resize: ResizeObserver;
  private sheet: FashionSheet | null = null;
  private turn = 0;
  private step = 1;
  private ticks = 0;
  private spinning = !matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    composer: FashionComposer,
    look: Look,
    private readonly opts: LookPreviewOptions = {},
  ) {
    this.el = document.createElement("div");
    this.el.className = "look-preview loading";
    this.el.tabIndex = 0;
    this.el.setAttribute("role", "img");
    this.canvas.width = 72;
    this.canvas.height = 88;
    this.el.append(this.canvas);
    this.label();

    this.handle = composer.acquire(look, "walk", (sheet) => {
      this.sheet = sheet;
      this.el.classList.remove("loading");
      this.draw();
    });
    this.timer = setInterval(() => this.tick(), WALK_MS);
    this.resize = new ResizeObserver(([entry]) => this.fit(entry.contentRect.width, entry.contentRect.height));
    this.resize.observe(this.el);
    this.el.addEventListener("pointerdown", this.onDown);
    this.el.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      this.spinning = false;
      this.face(this.turn + (e.key === "ArrowLeft" ? 1 : -1));
    });
  }

  get direction(): Direction {
    return TURN[this.turn];
  }

  setLook(look: Look) {
    this.handle.setLook(look);
  }

  /** Turn to one side and stay there (e.g. to show wings while they are tried on). */
  show(direction: Direction) {
    this.spinning = false;
    this.face(TURN.indexOf(direction));
  }

  destroy() {
    clearInterval(this.timer);
    this.resize.disconnect();
    this.handle.release();
    this.sheet = null;
    this.el.remove();
  }

  private readonly onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    this.el.focus({ preventScroll: true });
    this.el.setPointerCapture(e.pointerId);
    this.spinning = false;
    this.el.classList.add("dragging");
    const from = toLayout(e.clientX, e.clientY).x;
    const start = this.turn;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.face(start - Math.round((toLayout(ev.clientX, ev.clientY).x - from) / DRAG_STEP));
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.el.classList.remove("dragging");
      this.el.removeEventListener("pointermove", move);
      this.el.removeEventListener("pointerup", up);
      this.el.removeEventListener("pointercancel", up);
    };
    this.el.addEventListener("pointermove", move);
    this.el.addEventListener("pointerup", up);
    this.el.addEventListener("pointercancel", up);
  };

  private tick() {
    this.ticks++;
    if (this.opts.walking) this.step = WALK_CYCLE[this.ticks % WALK_CYCLE.length];
    if (this.spinning && this.ticks % Math.round(SPIN_MS / WALK_MS) === 0) return this.face(this.turn + 1);
    if (this.opts.walking) this.draw();
  }

  private face(turn: number) {
    this.turn = ((turn % 4) + 4) % 4;
    this.label();
    this.draw();
  }

  private label() {
    this.el.setAttribute("aria-label", `Nhân vật nhìn từ ${DIR_NAME[this.direction]}. Kéo ngang để xoay.`);
  }

  private draw() {
    const frame = this.sheet?.frames[`walk_${this.direction}_${this.step}`];
    // While a sheet is replaced its canvas is emptied; the last drawing stays on screen until the next one.
    if (!frame || !this.sheet!.canvas.width) return;
    const ctx = this.canvas.getContext("2d")!;
    if (this.canvas.width !== frame.w || this.canvas.height !== frame.h) {
      this.canvas.width = frame.w;
      this.canvas.height = frame.h;
      this.fit(this.el.clientWidth, this.el.clientHeight);
    }
    ctx.clearRect(0, 0, frame.w, frame.h);
    ctx.drawImage(this.sheet!.canvas, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
  }

  /** Whole-number zoom, so every art pixel stays a square. */
  private fit(width: number, height: number) {
    const { canvas } = this;
    const scale = Math.max(1, Math.min(this.opts.maxScale ?? 6, Math.floor(Math.min(width / canvas.width, height / canvas.height))));
    canvas.style.width = `${canvas.width * scale}px`;
    canvas.style.height = `${canvas.height * scale}px`;
  }
}
