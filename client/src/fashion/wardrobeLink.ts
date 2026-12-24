// The wardrobe inside a room: opens the panel with the server's data and carries its actions over the FASHION message.
import type { Room } from "@colyseus/sdk";
import { FASHION, FASHION_RESULT, type FashionAction, type FashionRequest, type FashionResultEvent } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { WardrobePanel, type FashionResult } from "../ui/WardrobePanel";
import { fashionComposer } from "./sceneFashion";

/** No answer after this long counts as failed; a late answer still updates the panel. */
const ANSWER_MS = 8000;
/** How often the open panel follows the wallet (the partner may end a shift meanwhile). */
const MONEY_MS = 300;

export class WardrobeLink {
  private panel: WardrobePanel | undefined;
  private opening = false;
  private closed = false;
  private lastId = 0;
  private last: FashionResultEvent | undefined;
  private readonly waiting = new Map<number, (r: FashionResultEvent | undefined) => void>();
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly off: () => void;

  constructor(
    private readonly room: Room<BobaShopState>,
    private readonly onToggle: (open: boolean) => void = () => undefined,
  ) {
    this.off = room.onMessage(FASHION_RESULT, (result: FashionResultEvent) => {
      this.last = result;
      this.refresh();
      this.waiting.get(result.requestId ?? -1)?.(result);
    });
    this.timer = setInterval(() => this.refresh(), MONEY_MS);
  }

  /** The server knows fashion: an older one has no look, and would drop us for sending it an unknown message. */
  get supported(): boolean {
    return !!this.me?.look;
  }

  /** Returns false when the wardrobe could not be read. */
  async open(): Promise<boolean> {
    if (this.panel || this.opening || !this.supported) return true;
    this.opening = true;
    const result = await this.ask({ action: "get" });
    this.opening = false;
    if (this.closed) return true;
    if (!result) return false;
    const act = async (action: FashionAction): Promise<FashionResult> => {
      const r = await this.ask(action);
      return r?.ok ? { ok: true } : { ok: false, error: r?.error ?? "failed" };
    };
    this.panel = new WardrobePanel(fashionComposer(), this.data(result), {
      onBuy: (kind, id) => act({ action: "buy", kind, id }),
      onWear: (look) => act({ action: "wear", look }),
      onSaveOutfit: (index) => act({ action: "save_outfit", index }),
      onWearOutfit: (index) => act({ action: "wear_outfit", index }),
      onClose: () => this.close(),
    });
    this.panel.mount();
    window.addEventListener("keydown", this.onKey, true);
    this.onToggle(true);
    return true;
  }

  close() {
    if (!this.panel) return;
    window.removeEventListener("keydown", this.onKey, true);
    this.panel.destroy();
    this.panel = undefined;
    this.onToggle(false);
  }

  destroy() {
    this.closed = true;
    this.close();
    this.off();
    clearInterval(this.timer);
    for (const done of [...this.waiting.values()]) done(undefined);
  }

  /** A button that goes away or turns off loses the focus to the page, where the keys would move the character. */
  private readonly onKey = (e: KeyboardEvent) => {
    if (!this.panel || (e.target instanceof Node && this.panel.el.contains(e.target))) return;
    // An invite or a join request opened over the wardrobe keeps its own keys.
    if (e.target !== document.body) return;
    e.stopPropagation();
    if (e.key === "Escape") this.close();
    else this.panel.el.focus({ preventScroll: true });
  };

  private get me() {
    return this.room.state?.players?.get(this.room.sessionId);
  }

  private data(result: FashionResultEvent) {
    return { wardrobe: result.wardrobe, money: this.me?.money ?? 0, activeEvents: result.activeEvents };
  }

  private refresh() {
    if (this.panel && this.last) this.panel.update(this.data(this.last));
  }

  /** Send one action and wait for its own answer; undefined = none came. */
  private ask(action: FashionAction): Promise<FashionResultEvent | undefined> {
    const requestId = ++this.lastId;
    return new Promise((resolve) => {
      const done = (r: FashionResultEvent | undefined) => {
        clearTimeout(timer);
        this.waiting.delete(requestId);
        resolve(r);
      };
      const timer = setTimeout(() => done(undefined), ANSWER_MS);
      this.waiting.set(requestId, done);
      this.room.send(FASHION, { ...action, requestId } satisfies FashionRequest);
    });
  }
}
