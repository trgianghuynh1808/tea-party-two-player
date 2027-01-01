import type { Room } from "@colyseus/sdk";
import { EVENT_GIFT, EVENT_GIFT_SEEN, type EventGiftEvent, type EventGiftSeenMessage, type EventId, tetPicture } from "@boba/shared";
import { setMoney } from "./money";
import type { BobaShopState } from "@boba/shared/schema";
import { layoutRect } from "../forceLandscape";
import { loadPicture } from "../tet/tetPictures";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** The open start-shift board (see ShiftOverlay); the gift card never covers it. */
const BOARD = "#shift-overlay:not([hidden]) .shift-card";
/** Room kept around the card when it stands below the board (its red rim included). */
const BOARD_GAP_PX = 8;

const TITLES: Record<EventId, string> = { noel: "🎄 Quà Giáng sinh", tet: "🧧 Lì xì đầu năm" };

/**
 * The gift card of a running event: a box that opens by itself (at Tet a lucky money envelope) and shows the money (already in the wallet) and the
 * message. A small card at the top of the game, not a modal: the game goes on around it until it is closed. The
 * server repeats EVENT_GIFT until the card was closed (EVENT_GIFT_SEEN), so a repeat of the same gift is normal.
 */
export class EventGift {
  private card?: HTMLElement;
  private shown?: EventGiftEvent;
  private waiting?: EventGiftEvent;
  /** Last closed gift: a repeat that was already on its way must not open it again. */
  private closed = "";
  private isReady = false;
  private covered = false;
  private readonly stopListening: () => void;
  /** Places the card again whenever the board opens, closes or changes, or the game area is resized. */
  private readonly boardWatch = new MutationObserver(() => this.place());
  private readonly sizeWatch = new ResizeObserver(() => this.place());

  constructor(
    private readonly root: HTMLElement,
    private readonly room: Room<BobaShopState>,
  ) {
    this.stopListening = room.onMessage(EVENT_GIFT, (gift: EventGiftEvent) => this.receive(gift));
    const overlay = root.querySelector("#shift-overlay");
    if (overlay) this.boardWatch.observe(overlay, { attributes: true, childList: true, subtree: true });
    this.sizeWatch.observe(root);
  }

  /** The loading overlay is gone: a gift that came meanwhile can open now. */
  ready() {
    this.isReady = true;
    if (this.waiting) this.show(this.waiting);
    this.waiting = undefined;
  }

  /** A mini game, its list or an invite to it has the screen: the card waits until that is over. */
  setCovered(covered: boolean) {
    if (covered === this.covered) return;
    this.covered = covered;
    this.place();
  }

  destroy() {
    this.stopListening();
    this.boardWatch.disconnect();
    this.sizeWatch.disconnect();
    this.removeCard();
  }

  private removeCard() {
    this.card?.remove();
    this.card = undefined;
  }

  /** At the top of the game; while the board is open, below it if there is room, else out of sight until it is gone. Never while covered. */
  private place() {
    const { card, root } = this;
    if (!card) return;
    card.hidden = this.covered;
    if (this.covered) return;
    card.style.top = "";
    const board = root.querySelector(BOARD);
    if (!board) return;
    const area = layoutRect(root);
    const bottom = layoutRect(board).bottom;
    const fits = area.bottom - bottom >= card.offsetHeight + 2 * BOARD_GAP_PX;
    if (fits) card.style.top = `${bottom - area.top + BOARD_GAP_PX}px`;
    // Shown again later, its opening plays from the start.
    else card.hidden = true;
  }

  private receive(gift: EventGiftEvent) {
    const key = keyOf(gift);
    if (this.closed === key) return this.sendSeen(gift); // the first answer got lost
    if (this.shown && keyOf(this.shown) === key) return;
    if (this.isReady) this.show(gift);
    else this.waiting = gift;
  }

  private show(gift: EventGiftEvent) {
    this.removeCard();
    this.shown = gift;
    const isTet = gift.event === "tet";
    const card = el("section", `event-gift${isTet ? " tet" : ""}`);
    card.id = "event-gift";
    card.setAttribute("role", "status");

    const box = el("div", "event-gift-box");
    box.setAttribute("aria-hidden", "true");
    // Built with the app base: the client may be served under a sub-path.
    const art = `${import.meta.env.BASE_URL}${isTet ? tetPicture("li_xi_0") : "assets/noel/gifts.png"}`;
    void loadPicture(art).then((picture) => box.style.setProperty("--gift-art", `url("${picture.src}")`), () => {});
    box.append(el("span", "event-gift-glow"), ...(isTet ? ["envelope"] : ["base", "lid"]).map((part) => el("span", `event-gift-${part}`)));

    const text = el("div", "event-gift-text");
    text.append(el("h2", "", TITLES[gift.event] ?? "🎁 Quà tặng"));
    if (gift.amount > 0) {
      const amount = el("strong", "event-gift-amount");
      setMoney(amount, gift.amount, "+");
      text.append(amount);
    }
    if (gift.message) text.append(el("p", "event-gift-message", gift.message));

    const close = el("button", "btn primary", "Cảm ơn!");
    close.id = "event-gift-close";
    close.type = "button";
    close.addEventListener("click", () => this.close());

    card.append(box, text, close);
    this.root.append(card);
    this.card = card;
    this.place();
  }

  private close() {
    if (!this.shown) return;
    this.closed = keyOf(this.shown);
    this.sendSeen(this.shown);
    this.shown = undefined;
    this.removeCard();
  }

  private sendSeen({ event, round }: EventGiftEvent) {
    this.room.send(EVENT_GIFT_SEEN, { event, round } satisfies EventGiftSeenMessage);
  }
}

const keyOf = (gift: EventGiftEvent) => `${gift.event}:${gift.round}`;
