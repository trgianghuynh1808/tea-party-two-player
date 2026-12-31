import type { Room } from "@colyseus/sdk";
import { levelFromExp, type Area } from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { LookPreview } from "../fashion/LookPreview";
import { lookOf } from "../fashion/playerView";
import { drawUntilComplete } from "../fashion/redraw";
import { fashionComposer } from "../fashion/sceneFashion";
import { setMoney } from "./money";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the button + popup re-read the local player's mirrored progression (cheap DOM updates). */
const UPDATE_MS = 300;

/** Changes exactly when the drawn look does. */
const lookKey = (player: Player) => player.look || player.gender;

/**
 * The profile popup content (T129): the turning character, name, level + EXP bar, turns per activity, wallet and
 * lifetime earnings. `update(player)` re-reads one mirrored Player; it is used for the local player
 * (ProfilePanel) and for another player (OtherProfilePopup).
 */
export class ProfileCard {
  readonly popup: HTMLElement;

  private readonly popAvatar: HTMLElement;
  /** Only while the popup is on the page: it keeps its picture alive and turns. */
  private preview: LookPreview | undefined;
  private shownLook = "";
  private readonly popName: HTMLElement;
  private readonly popLevel: HTMLElement;
  private readonly popExp: HTMLElement;
  private readonly popBar: HTMLElement;
  private readonly popShops: HTMLElement;
  private readonly popRestaurants: HTMLElement;
  private readonly popFishing: HTMLElement;
  private readonly popHarvests: HTMLElement;
  private readonly popMoney: HTMLElement;
  private readonly popEarned: HTMLElement;

  constructor(extraClass = "") {
    this.popAvatar = el("div", "profile-avatar");
    this.popLevel = el("strong", "profile-level", "Cấp 1");
    this.popExp = el("span", "profile-exp", "0 / 50 EXP · tổng 0 EXP");
    this.popBar = el("i");
    const popBarWrap = el("span", "profile-bar");
    popBarWrap.append(this.popBar);
    const meta = el("div", "profile-meta");
    this.popName = el("strong", "profile-name");
    meta.append(this.popName, this.popLevel, this.popExp, popBarWrap);
    const head = el("div", "profile-head");
    head.append(this.popAvatar, meta);

    this.popShops = el("b", "", "0");
    this.popRestaurants = el("b", "", "0");
    this.popFishing = el("b", "", "0");
    this.popHarvests = el("b", "", "0");
    const stat = (label: string, value: HTMLElement) => {
      const li = el("li", "profile-stat");
      li.append(el("span", "", label), value);
      return li;
    };
    const stats = el("ul", "profile-stats");
    stats.append(
      stat("🧋 Ca quán trà", this.popShops),
      stat("🍽️ Ca nhà hàng", this.popRestaurants),
      stat("🎣 Phiên câu cá", this.popFishing),
      stat("🧺 Thu hoạch vườn", this.popHarvests),
    );

    this.popMoney = el("b", "", "$0");
    this.popEarned = el("b", "", "$0");
    const money = (label: string, value: HTMLElement) => {
      const li = el("li", "profile-money");
      li.append(el("span", "", label), value);
      return li;
    };
    const moneyList = el("ul", "profile-money-list");
    moneyList.append(
      money("💰 Số dư ví", this.popMoney),
      money("🪙 Tiền đã kiếm (từ khi ra mắt)", this.popEarned),
    );

    this.popup = el("div", extraClass ? `profile-popup ${extraClass}` : "profile-popup");
    this.popup.append(head, el("h3", "", "Lượt chơi"), stats, el("h3", "", "Tiền"), moneyList);
  }

  update(player: Player | undefined) {
    this.popName.textContent = player?.name ?? "";
    this.updatePreview(player);

    const info = levelFromExp(player?.xp ?? 0);
    const pct = info.needed > 0 ? Math.round((info.into / info.needed) * 100) : 0;
    this.popLevel.textContent = `Cấp ${info.level}`;
    this.popExp.textContent = `${info.into} / ${info.needed} EXP · tổng ${player?.xp ?? 0} EXP`;
    this.popBar.style.width = `${pct}%`;

    this.popShops.textContent = String(player?.shopShifts ?? 0);
    this.popRestaurants.textContent = String(player?.restaurantShifts ?? 0);
    this.popFishing.textContent = String(player?.fishingSessions ?? 0);
    this.popHarvests.textContent = String(player?.harvests ?? 0);
    setMoney(this.popMoney, player?.money ?? 0);
    setMoney(this.popEarned, player?.earnedMoney ?? 0);
  }

  destroy() {
    this.preview?.destroy();
    this.preview = undefined;
  }

  private updatePreview(player: Player | undefined) {
    if (!this.popup.isConnected) return this.destroy();
    if (!player) return;
    const key = lookKey(player);
    if (!this.preview) {
      this.preview = new LookPreview(fashionComposer(), lookOf(player));
      this.popAvatar.append(this.preview.el);
    } else if (key !== this.shownLook) this.preview.setLook(lookOf(player));
    this.shownLook = key;
  }
}

/** Another player's profile in the shared modal (T129); refreshes every UPDATE_MS while open. */
export class OtherProfilePopup {
  readonly popup: HTMLElement;

  private readonly card: ProfileCard;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly room: Room<BobaShopState>,
    private readonly sessionId: string,
  ) {
    this.card = new ProfileCard("other");
    this.popup = this.card.popup;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), UPDATE_MS);
  }

  /** Current name of the shown player ("" once they left). */
  name() {
    return this.room.state?.players?.get(this.sessionId)?.name ?? "";
  }

  destroy() {
    clearInterval(this.timer);
    this.card.destroy();
  }

  /** Read the player again; call it once the popup is on the page. */
  refresh() {
    this.card.update(this.room.state?.players?.get(this.sessionId));
  }
}

/**
 * The local player's identity + progression HUD (T81): a compact button in the top-left corner
 * (avatar, level, EXP bar) that opens a popup with the full profile — EXP inside the level + total,
 * turns per activity, wallet and lifetime earnings. The button and the popup re-render from the
 * mirrored Player fields, so they keep updating even while the popup is open.
 */
export class ProfilePanel {
  readonly button: HTMLButtonElement;
  readonly popup: HTMLElement;

  private readonly btnAvatar: HTMLCanvasElement;
  private readonly btnLevel: HTMLElement;
  private readonly btnBar: HTMLElement;
  private readonly btnName: HTMLElement;

  private readonly card: ProfileCard;
  private readonly timer: ReturnType<typeof setInterval>;
  /** Look drawn on the button (drawn again only on change, or while its art could not be loaded). */
  private shownLook = "";
  private closed = false;

  constructor(private readonly room: Room<BobaShopState>) {
    // Corner button: avatar + name on top, "Lv N" + a thin EXP bar below.
    this.btnAvatar = el("canvas", "profile-avatar");
    this.btnAvatar.width = 72;
    this.btnAvatar.height = 80;
    this.btnName = el("span", "profile-name");
    this.btnName.id = "profile-name";
    this.btnLevel = el("span", "profile-level", "Lv 1");
    this.btnBar = el("i");
    const btnBarWrap = el("span", "profile-bar");
    btnBarWrap.append(this.btnBar);
    this.button = el("button", "profile-button") as HTMLButtonElement;
    this.button.id = "profile-button";
    this.button.type = "button";
    this.button.title = "Hồ sơ nhân vật";
    this.button.setAttribute("aria-haspopup", "dialog");
    const btnRow = el("span", "profile-row");
    btnRow.append(this.btnLevel, btnBarWrap);
    const btnText = el("span", "profile-text");
    btnText.append(this.btnName, btnRow);
    this.button.append(this.btnAvatar, btnText);

    // Popup content (shown in the shared modal; the same nodes update while it is open).
    this.card = new ProfileCard();
    this.popup = this.card.popup;

    this.render();
    this.timer = setInterval(() => this.render(), UPDATE_MS);
  }

  /** The fishing HUD owns the top-left corner at the pond, so the button drops below it there; a mini game needs the whole view. */
  setArea(area: Area) {
    this.button.classList.toggle("pond", area === "pond");
    this.button.hidden = area === "minigame";
  }

  destroy() {
    this.closed = true;
    clearInterval(this.timer);
    this.card.destroy();
    this.button.remove();
  }

  /** Read the player again; call it once the popup is on the page. */
  render() {
    // The panel is built as soon as the room is joined; the first state patch can still be on its way.
    const me = this.room.state?.players?.get(this.room.sessionId);
    this.btnName.textContent = me?.name ?? "";
    if (me && lookKey(me) !== this.shownLook) {
      const key = (this.shownLook = lookKey(me));
      const look = lookOf(me);
      const stale = () => key !== this.shownLook || this.closed;
      void drawUntilComplete(() => fashionComposer().snapshot(look, this.btnAvatar, { x: 36, y: 78, scale: 1, stale }), stale);
    }

    const info = levelFromExp(me?.xp ?? 0);
    const pct = info.needed > 0 ? Math.round((info.into / info.needed) * 100) : 0;
    this.btnLevel.textContent = `Lv ${info.level}`;
    this.btnBar.style.width = `${pct}%`;

    this.card.update(me);
  }
}
