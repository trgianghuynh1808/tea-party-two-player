// Popup for a lobby player's join request pushed to the host (ServerEvents.JoinRequest): a fixed
// overlay over the game with Đồng ý / Từ chối. A newer request replaces the one being shown; the
// answer goes back as Messages.RespondJoin.

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

export class JoinRequestPopup {
  private readonly body = el("p", "invite-popup-text");
  private target = "";

  constructor(
    private readonly root: HTMLElement,
    private readonly onRespond: (target: string, accept: boolean) => void,
  ) {
    const card = el("div", "invite-popup-card");
    const title = el("h2", "", "🚪 Xin vào phòng");
    const accept = el("button", "btn primary", "Đồng ý");
    accept.id = "join-request-accept";
    accept.type = "button";
    accept.addEventListener("click", () => {
      const target = this.target;
      this.hide();
      if (target) this.onRespond(target, true);
    });
    const decline = el("button", "btn", "Từ chối");
    decline.id = "join-request-decline";
    decline.type = "button";
    decline.addEventListener("click", () => {
      const target = this.target;
      this.hide();
      if (target) this.onRespond(target, false);
    });
    const actions = el("div", "invite-popup-actions");
    actions.append(accept, decline);
    card.append(title, this.body, actions);
    root.append(card);
  }

  /** Show (or replace with) a join request from `target`. */
  show(target: string) {
    this.target = target;
    this.body.replaceChildren(el("strong", "", target), " xin vào phòng của bạn.");
    this.root.hidden = false;
  }

  hide() {
    this.root.hidden = true;
    this.target = "";
  }
}
