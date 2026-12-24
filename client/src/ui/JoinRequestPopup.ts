import { JOIN_REQUEST_EXPIRES_MS, type JoinRequestEvent } from "@boba/shared";

// Popup for lobby players' join requests pushed to the host (ServerEvents.JoinRequest): a fixed overlay
// over the game with Đồng ý / Từ chối. Requests queue up, oldest first, and each one leaves the queue when
// it is answered (Messages.RespondJoin), runs out of time (the server tells the asker) or the asker got in
// another way (ServerEvents.JoinRequestGone).

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** The buttons rest this long when the next request takes over, so a double click can't answer that one too. */
const SWAP_GUARD_MS = 400;

export class JoinRequestPopup {
  private readonly body = el("p", "invite-popup-text");
  private readonly accept = el("button", "btn primary", "Đồng ý");
  private readonly decline = el("button", "btn", "Từ chối");
  /** Askers waiting for an answer, oldest first, each with its expiry timer. The first one is on screen. */
  private readonly queue = new Map<string, ReturnType<typeof setTimeout>>();
  /** Who the popup currently names. */
  private target?: string;
  private guard?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly root: HTMLElement,
    private readonly onRespond: (target: string, accept: boolean) => void,
  ) {
    const card = el("div", "invite-popup-card");
    const title = el("h2", "", "🚪 Xin vào phòng");
    this.accept.id = "join-request-accept";
    this.accept.type = "button";
    this.accept.addEventListener("click", () => this.respond(true));
    this.decline.id = "join-request-decline";
    this.decline.type = "button";
    this.decline.addEventListener("click", () => this.respond(false));
    const actions = el("div", "invite-popup-actions");
    actions.append(this.accept, this.decline);
    card.append(title, this.body, actions);
    root.append(card);
  }

  /** Queue a join request (the same player asking again only restarts their clock). A server older than this client sends no `expiresIn`. */
  show({ from, expiresIn = JOIN_REQUEST_EXPIRES_MS }: Pick<JoinRequestEvent, "from"> & Partial<JoinRequestEvent>) {
    clearTimeout(this.queue.get(from));
    this.queue.set(from, setTimeout(() => this.remove(from), expiresIn));
    this.render();
  }

  /** Forget every request (we left the room). */
  hide() {
    for (const timer of this.queue.values()) clearTimeout(timer);
    this.queue.clear();
    this.render();
  }

  private respond(accept: boolean) {
    const target = this.target;
    if (target === undefined) return;
    this.remove(target);
    this.onRespond(target, accept);
  }

  /** Take one asker off the queue (nothing is sent). */
  remove(name: string) {
    clearTimeout(this.queue.get(name));
    this.queue.delete(name);
    this.render();
  }

  private render() {
    const [next] = this.queue.keys();
    const swapped = this.target !== undefined && next !== undefined && next !== this.target;
    this.target = next;
    this.root.hidden = next === undefined;
    if (next === undefined || swapped) {
      clearTimeout(this.guard);
      this.accept.disabled = this.decline.disabled = swapped;
      if (swapped) this.guard = setTimeout(() => (this.accept.disabled = this.decline.disabled = false), SWAP_GUARD_MS);
    }
    if (next === undefined) return;
    const others = this.queue.size - 1;
    this.body.replaceChildren(
      el("strong", "", next),
      ` xin vào phòng của bạn.${others ? ` (Còn ${others} người đang chờ)` : ""}`,
    );
  }
}
