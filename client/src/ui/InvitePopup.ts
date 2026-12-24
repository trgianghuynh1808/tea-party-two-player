import type { InvitePayload } from "@boba/shared";

// Popup for an invite pushed through the presence room (ServerEvents.Invite): a fixed overlay over
// both the lobby and the game with Đồng ý / Từ chối. A newer invite replaces the one being shown;
// Từ chối just closes it (the invitee's join never happens). It comes back with the reason when an
// accepted invite didn't get us in.

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

export class InvitePopup {
  private readonly body = el("p", "invite-popup-text");
  private readonly accept = el("button", "btn primary");
  private readonly decline = el("button", "btn");
  private payload?: InvitePayload;

  constructor(
    private readonly root: HTMLElement,
    private readonly onAccept: (payload: InvitePayload) => void,
    private readonly onDecline: () => void,
  ) {
    const card = el("div", "invite-popup-card");
    const title = el("h2", "", "🤝 Lời mời vào phòng");
    this.accept.id = "invite-accept";
    this.accept.type = "button";
    this.accept.addEventListener("click", () => {
      const payload = this.payload;
      this.hide();
      if (payload) this.onAccept(payload);
    });
    this.decline.id = "invite-decline";
    this.decline.type = "button";
    this.decline.addEventListener("click", () => {
      this.hide();
      this.onDecline();
    });
    const actions = el("div", "invite-popup-actions");
    actions.append(this.accept, this.decline);
    card.append(title, this.body, actions);
    root.append(card);
  }

  /** Show (or replace with) an incoming invite; `auto` = the host said yes to our own earlier request. */
  show(payload: InvitePayload) {
    this.open(
      payload,
      [
        el("strong", "", payload.from),
        payload.auto ? " đã đồng ý cho bạn vào phòng " : " mời bạn vào phòng ",
        el("strong", "", payload.roomName),
        payload.auto ? ". Vào ngay chứ?" : ".",
      ],
      "Đồng ý",
      "Từ chối",
    );
  }

  /** The accepted invite didn't get us in: say why, and offer another try while the invite still works. */
  showFailure(payload: InvitePayload, reason: string, canRetry: boolean) {
    this.open(payload, ["Chưa vào được phòng ", el("strong", "", payload.roomName), `: ${reason}`], canRetry ? "Thử lại" : "", "Đóng");
  }

  hide() {
    this.root.hidden = true;
    this.payload = undefined;
  }

  /** An empty `accept` label leaves only the closing button. */
  private open(payload: InvitePayload, text: (string | Node)[], accept: string, decline: string) {
    this.payload = payload;
    this.body.replaceChildren(...text);
    this.accept.textContent = accept;
    this.accept.hidden = !accept;
    this.decline.textContent = decline;
    this.root.hidden = false;
  }
}
