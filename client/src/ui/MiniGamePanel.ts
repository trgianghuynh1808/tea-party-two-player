import type { Room } from "@colyseus/sdk";
import { CLIMB_LEVEL, CLIMB_LEVELS, GamePhase, MINI_GAMES, Messages, ServerEvents, getClimbLevel, getMiniGame, hasMiniGames, nextClimbLevel, type Area, type ClimbLevel, type MiniGameDef, type MiniGameInvite, type MiniGameMessage, type MiniGameNews } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { isTouchDevice } from "../input/TouchControls";
import { levelViewsUrl } from "../scenes/miniGameArt";
import "./miniGamePanel.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** How often the cards re-read the state. */
const UPDATE_MS = 100;
/** A message about the last click stays this long. */
const NEWS_MS = 5000;
/** The button back to the checkpoint asks for a second click within this time: it takes the friend along. */
const SURE_MS = 3000;

/** What the button of a game does now; `why` tells why it is off. */
type Offer = { do: "invite" | "wait" | "off"; why: string };

/**
 * The mini game gate: the list of games and levels (open while the local player is at the gate, see `setAtGate`) and the popup that
 * asks the invited player, wherever they are. With three or more in the room the inviter picks a friend first. During a
 * game, for the two who play: the side panel's section (time, how to play, "Thoát"), a line
 * while the friend has lost their connection, and the card at the finish. Everything follows `state.minigame`; on a server without it (or with another MINIGAME_PROTOCOL) nothing shows.
 */
export class MiniGamePanel {
  private readonly list = el("div", "invite-popup");
  private readonly rows = new Map<string, { play: HTMLButtonElement; cancel: HTMLButtonElement; why: HTMLElement }>();
  private readonly popup = el("div", "invite-popup");
  private readonly popupText = el("p", "invite-popup-text");
  private readonly answers: HTMLButtonElement[];
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly offNews: () => void;
  /** During a game. */
  private readonly section = el("section", "panel-section minigame-section");
  private readonly clock = el("p", "minigame-clock");
  private readonly who = el("p", "minigame-saves");
  private readonly saves = el("p", "minigame-saves");
  private readonly waiting = el("p", "minigame-waiting");
  /** Over the bottom of the side panel while there is more to scroll to (small phones). */
  private readonly more = el("p", "minigame-more", "▼ Kéo để xem thêm");
  /** In the side panel while standing on the doormat: why no shift can be started there. */
  private readonly shiftNote = el("p", "minigame-shift-note", "Rời thảm cổng để mở ca");
  private readonly levels = new Map<string, { tile: HTMLButtonElement; best: HTMLElement }>();
  private readonly levelText = el("p", "minigame-level-text");
  private chosen: ClimbLevel = CLIMB_LEVEL;
  /** Whom to invite; shown from three people on. */
  private readonly friends = el("div", "minigame-friends");
  private readonly friendButtons = new Map<string, HTMLButtonElement>();
  /** Session id of the friend picked there, "" = nobody yet. */
  private friend = "";
  private readonly title = el("h2");
  private readonly back: HTMLButtonElement;
  private sureUntil = 0;
  private readonly finishTitle = el("h2");
  private readonly record = el("p", "minigame-record");
  private readonly following: HTMLButtonElement;
  private readonly again: HTMLButtonElement;
  private readonly finish = el("div", "invite-popup");
  private readonly result = el("p", "invite-popup-text minigame-result");
  private news = "";
  private newsUntil = 0;
  private atGate = false;

  constructor(
    private readonly room: Room<BobaShopState>,
    /** Called with true while the player is at the gate, is asked to a game or plays one: other cards keep out of the way. */
    private readonly onBusy: (busy: boolean) => void,
  ) {
    this.list.id = "minigame-panel";
    const card = el("div", "invite-popup-card minigame-card");
    const close = el("button", "tool minigame-close", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Đóng");
    close.addEventListener("click", () => this.close());
    card.append(el("h2", "", "🎮 Mini game"), close, ...MINI_GAMES.map((game) => this.buildGame(game)));
    this.list.append(card);
    this.list.addEventListener("click", (e) => {
      if (e.target === this.list) this.close();
    });

    this.popup.id = "minigame-invite";
    const asked = el("div", "invite-popup-card");
    const accept = this.button("Đồng ý", "btn primary", () => this.answer("accept"));
    accept.id = "minigame-accept";
    const decline = this.button("Từ chối", "btn", () => this.answer("decline"));
    decline.id = "minigame-decline";
    this.answers = [accept, decline];
    const actions = el("div", "invite-popup-actions");
    actions.append(accept, decline);
    asked.append(el("h2", "", "🎮 Lời mời chơi"), this.popupText, actions);
    this.popup.append(asked);

    this.section.id = "minigame-section";
    const leave = this.button("🚪 Thoát", "btn", () => this.send({ action: "leave" }));
    leave.id = "minigame-leave";
    leave.title = "Kết thúc trò chơi cho cả hai";
    this.back = this.button("", "btn minigame-back", () => this.goBack());
    this.back.id = "minigame-checkpoint";
    this.back.title = "Đưa cả hai về điểm lưu gần nhất";
    const help = el("ul", "minigame-help");
    const touch = isTouchDevice();
    help.append(
      el("li", "", touch ? "Kéo bên trái để đi" : "A / D hoặc ← → để đi"),
      el("li", "", touch ? "Giữ Nhảy lâu: cao hơn" : "Space / W: nhảy, giữ lâu nhảy cao hơn"),
      el("li", "", touch ? "Đứng gần để buộc dây" : "E: buộc / tháo dây khi đứng gần nhau"),
      el("li", "", touch ? "Vách cao: đứng lên đầu bạn, rồi buộc dây kéo lên" : "Vách cao: đứng lên đầu bạn để lên, rồi buộc dây, đi xa mép để kéo bạn"),
      el("li", "", touch ? "Treo sát mép: đi về phía vách để trèo" : "Đang treo sát mép thì đi về phía vách để trèo lên"),
    );
    this.section.append(this.title, this.clock, this.who, this.saves, this.back, help, leave, this.more);

    this.waiting.id = "minigame-waiting";
    this.waiting.setAttribute("role", "status");

    this.finish.id = "minigame-finish";
    const done = el("div", "invite-popup-card minigame-finish-card");
    this.following = this.button("Màn tiếp theo ➜", "btn primary", () => {
      const next = nextClimbLevel(this.room.state.minigame.level);
      if (next) this.send({ action: "play", level: next.id });
    });
    this.following.id = "minigame-next";
    this.again = this.button("Chơi lại", "btn", () => this.send({ action: "restart" }));
    this.again.id = "minigame-restart";
    const out = this.button("Thoát", "btn", () => this.send({ action: "leave" }));
    out.id = "minigame-finish-leave";
    const next = el("div", "invite-popup-actions");
    next.append(this.following, this.again, out);
    done.append(this.finishTitle, this.result, this.record, next);
    this.finish.append(done);

    this.shiftNote.id = "minigame-shift-note";
    this.shiftNote.setAttribute("role", "status");

    for (const node of [this.list, this.popup, this.section, this.waiting, this.finish, this.shiftNote]) node.hidden = true;
    document.body.append(this.list, this.popup, this.finish);
    document.querySelector(".side-panel")?.append(this.section);
    document.querySelector(".side-panel .panel-header")?.after(this.shiftNote);
    document.getElementById("game-wrap")?.append(this.waiting);
    window.addEventListener("keydown", this.onKey);
    this.offNews = room.onMessage(ServerEvents.MiniGameNews, (msg: MiniGameNews) => {
      this.news = msg.text;
      this.newsUntil = performance.now() + NEWS_MS;
      for (const b of this.answers) b.disabled = false;
      this.update();
    });
    this.timer = setInterval(() => this.update(), UPDATE_MS);
  }

  /** The local player stepped onto the gate's doormat (true) or walked away from it (false). */
  setAtGate(atGate: boolean) {
    this.atGate = atGate;
    if (atGate) {
      this.news = "";
      this.list.hidden = false;
      // The first one not done yet; after the last one everything is open to be beaten.
      const best = this.room.state.minigame?.best;
      this.chosen = CLIMB_LEVELS.find((l) => !best?.has(l.id)) ?? CLIMB_LEVEL;
      this.update();
    } else this.close();
    this.reportBusy();
  }

  private reportBusy() {
    const { phase } = this.room.state;
    this.shiftNote.hidden = !this.atGate || this.inGame() || phase === GamePhase.Playing;
    this.onBusy(this.atGate || !this.popup.hidden || this.inGame());
  }

  setArea(area: Area) {
    document.body.classList.toggle("in-minigame", area === "minigame");
  }

  destroy() {
    clearInterval(this.timer);
    this.offNews();
    window.removeEventListener("keydown", this.onKey);
    for (const node of [this.list, this.popup, this.section, this.waiting, this.finish, this.shiftNote]) node.remove();
    document.body.classList.remove("in-minigame");
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !this.list.hidden) this.close();
  };

  /** Closing the list takes back an invite still waiting: it is the only place that shows it. */
  private close() {
    if (this.list.hidden) return;
    this.list.hidden = true;
    if (this.room.state.minigame?.inviter === this.room.sessionId) this.send({ action: "cancel" });
  }

  private goBack() {
    const now = performance.now();
    const sure = now < this.sureUntil;
    this.sureUntil = sure ? 0 : now + SURE_MS;
    if (sure) this.send({ action: "checkpoint" });
    this.update();
  }

  private send(message: MiniGameMessage) {
    this.news = "";
    this.room.send(Messages.MiniGame, message);
  }

  private invite(game: MiniGameDef) {
    const message: MiniGameInvite = { action: "invite", game: game.id, level: this.chosen.id, to: this.partner()?.[0] };
    this.send(message);
  }

  private answer(action: "accept" | "decline") {
    for (const b of this.answers) b.disabled = true; // until the invite is gone or refused
    this.send({ action });
  }

  private button(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const button = el("button", className, text);
    button.type = "button";
    button.addEventListener("click", () => {
      button.blur(); // keep Space for the game
      onClick();
    });
    return button;
  }

  private buildGame(game: MiniGameDef): HTMLElement {
    const row = el("section", "minigame-game");
    this.friends.setAttribute("role", "group");
    this.friends.setAttribute("aria-label", "Chọn bạn chơi");
    row.dataset.game = game.id;
    const play = this.button("", "btn primary minigame-play", () => this.invite(game));
    const cancel = this.button("Huỷ mời", "btn minigame-cancel", () => this.send({ action: "cancel" }));
    const why = el("p", "minigame-why");
    why.setAttribute("role", "status");
    const buttons = el("div", "minigame-buttons");
    buttons.append(play, cancel);
    row.append(el("h3", "", `🧗 ${game.name}`), el("p", "", `${game.description} (${game.players} người)`), this.buildLevels(), this.levelText, this.friends, buttons, why);
    this.rows.set(game.id, { play, cancel, why });
    return row;
  }

  private buildLevels(): HTMLElement {
    const grid = el("div", "minigame-levels");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-label", "Chọn màn");
    grid.style.setProperty("--level-views", `url("${levelViewsUrl()}")`);
    CLIMB_LEVELS.forEach((level, i) => {
      const tile = this.button("", "minigame-level", () => {
        this.chosen = level;
        this.update();
      });
      tile.dataset.level = level.id;
      const view = el("span", "minigame-level-view");
      view.style.setProperty("--level", String(i));
      const best = el("span", "minigame-level-best");
      tile.append(view, el("span", "minigame-level-name", `${i + 1}. ${level.name}`), best);
      this.levels.set(level.id, { tile, best });
      grid.append(tile);
    });
    return grid;
  }

  private updateLevels(waiting: boolean) {
    const { best } = this.room.state.minigame;
    for (const [id, { tile, best: text }] of this.levels) {
      const time = best?.get(id);
      tile.classList.toggle("done", time !== undefined);
      tile.setAttribute("aria-pressed", String(id === this.chosen.id));
      tile.disabled = waiting;
      setText(text, time === undefined ? "Chưa qua" : `✓ ${clockText(time, true)}`);
    }
    setText(this.levelText, `${titleOf(this.chosen)}: ${this.chosen.idea}.`);
  }

  /** The local player is one of the two in the running game. */
  private inGame(): boolean {
    const { minigame } = this.room.state;
    return !!minigame?.game && [minigame.first, minigame.second].includes(this.room.sessionId);
  }

  private others() {
    return [...this.room.state.players].filter(([id]) => id !== this.room.sessionId);
  }

  /** Who would be invited: the only other one, or the friend picked from several. */
  private partner() {
    const others = this.others();
    return others.length === 1 ? others[0] : others.find(([id]) => id === this.friend);
  }

  private updateFriends(waiting: boolean) {
    const others = this.others();
    this.friends.hidden = others.length < 2;
    if (this.friends.hidden) return;
    if ([...this.friendButtons.keys()].join() !== others.map(([id]) => id).join()) {
      this.friendButtons.clear();
      for (const [id] of others) {
        const button = this.button("", "minigame-friend", () => {
          this.friend = id;
          this.update();
        });
        button.dataset.player = id;
        this.friendButtons.set(id, button);
      }
      this.friends.replaceChildren(el("span", "minigame-friends-title", "Chơi cùng:"), ...this.friendButtons.values());
    }
    for (const [id, player] of others) {
      const button = this.friendButtons.get(id)!;
      setText(button, player.online ? player.name : `💤 ${player.name}`);
      button.setAttribute("aria-pressed", String(id === this.friend));
      button.disabled = waiting;
    }
  }

  /** An invite waits for the local player's answer. Older servers don't say who is asked: there it is the other one. */
  private invited(): boolean {
    const { inviter, invitee } = this.room.state.minigame;
    return !!inviter && inviter !== this.room.sessionId && (!invitee || invitee === this.room.sessionId);
  }

  private offer(game: MiniGameDef): Offer {
    const { phase, minigame, players } = this.room.state;
    const other = this.partner()?.[1];
    if (phase === GamePhase.Playing) return { do: "off", why: "Đang trong ca, chơi sau khi hết ca nhé" };
    if (!this.others().length) return { do: "off", why: "Cần đủ 2 người mới chơi được. Mời một bạn vào phòng nhé" };
    if (minigame.inviter === this.room.sessionId) return minigame.inviteGame === game.id ? { do: "wait", why: "" } : { do: "off", why: "Đang chờ trả lời cho trò khác" };
    const names = [minigame.first, minigame.second].map((id) => players.get(id)?.name ?? "");
    if (minigame.game) return { do: "off", why: `${names.join(" và ")} đang chơi, chờ họ xong nhé` };
    if (minigame.inviter && !this.invited()) return { do: "off", why: "Hai bạn khác đang mời nhau chơi, chờ một chút nhé" };
    if (!other) return { do: "off", why: "Chọn bạn chơi trước nhé" };
    if (!other.online) return { do: "off", why: `${other.name} đang mất kết nối` };
    return { do: "invite", why: "" };
  }

  private updateGame() {
    const { players, minigame } = this.room.state;
    const { first, second, finished, paused, timeMs, respawns, checkpoint } = minigame;
    const game = this.inGame(); // the others in the room go on as always
    this.section.hidden = !game;
    this.waiting.hidden = !game || !paused || finished;
    this.finish.hidden = !game || !finished;
    if (!game) return;
    const level = getClimbLevel(minigame.level) ?? CLIMB_LEVEL;
    setText(this.title, `🧗 ${titleOf(level)}`);
    setText(this.back, performance.now() < this.sureUntil ? "Cả hai cùng về? Bấm lần nữa" : "↩ Về điểm lưu");
    this.back.classList.toggle("sure", performance.now() < this.sureUntil);
    this.back.disabled = finished || paused;
    setText(this.clock, `⏱ ${clockText(timeMs)}`);
    const named = [first, second].map((id, i) => `${i + 1}: ${players.get(id)?.name ?? ""}${id === this.room.sessionId ? " (bạn)" : ""}`);
    setText(this.who, named.join("\n"));
    setText(this.saves, `🚩 Điểm lưu ${checkpoint}/${level.checkpoints.length} · Rơi ${respawns} lần`);
    const panel = this.section.parentElement;
    this.more.classList.toggle("on", !!panel && panel.scrollHeight - panel.scrollTop - panel.clientHeight > 4);
    if (!this.waiting.hidden) {
      const away = [first, second].map((id) => players.get(id)).find((p) => p && !p.online);
      setText(this.waiting, `⏸ ${away?.name ?? "Bạn của bạn"} mất kết nối, đang chờ quay lại…`);
    }
    if (!finished) return;
    const next = nextClimbLevel(level.id);
    this.following.hidden = !next;
    this.again.classList.toggle("primary", !next);
    setText(this.finishTitle, next ? "🎉 Cả hai đã tới đích!" : "🏆 Lên tới đỉnh, hết cả 6 màn!");
    const best = minigame.best?.get(level.id);
    setText(this.record, minigame.newBest ? "⭐ Kỷ lục mới của quán!" : best === undefined ? "" : `Kỷ lục của quán: ${clockText(best, true)}`);
    this.record.classList.toggle("new", minigame.newBest);
    setText(this.result, `${titleOf(level)}\nThời gian ${clockText(timeMs, true)}, ${respawns ? `rơi ${respawns} lần` : "không rơi lần nào"}.`);
  }

  private update() {
    // Empty until the first patch arrives; no `minigame` on older servers.
    const { state } = this.room;
    if (!state?.players || !hasMiniGames(state.minigame)) return;
    const { inviter, inviteGame, inviteLevel } = state.minigame;
    const from = this.invited() ? state.players.get(inviter) : undefined;
    if (this.popup.hidden === !!from) {
      this.popup.hidden = !from;
      for (const b of this.answers) b.disabled = false;
    }
    if (from) {
      const level = getClimbLevel(inviteLevel);
      setText(this.popupText, `${from.name} mời bạn chơi “${getMiniGame(inviteGame)?.name ?? "Mini game"}” cùng nhau${level ? `.\n${titleOf(level)}: ${level.idea}` : ""}.`);
    }

    this.updateGame();
    this.reportBusy();

    if (this.list.hidden) return;
    const news = performance.now() < this.newsUntil ? this.news : "";
    for (const game of MINI_GAMES) {
      const { play, cancel, why } = this.rows.get(game.id)!;
      const offer = this.offer(game);
      this.updateLevels(offer.do === "wait");
      this.updateFriends(offer.do === "wait");
      play.disabled = offer.do !== "invite";
      cancel.hidden = offer.do !== "wait";
      setText(play, offer.do === "wait" ? "Đang chờ trả lời…" : "Mời chơi");
      setText(why, offer.why || news);
    }
  }
}

/** "Màn 2: Đồi hoa lò xo". */
const titleOf = (level: ClimbLevel) => `Màn ${CLIMB_LEVELS.indexOf(level) + 1}: ${level.name}`;

/** "1:05", or "1:05,3" with tenths. */
function clockText(ms: number, tenths = false): string {
  const t = Math.floor(ms / 100);
  const s = Math.floor(t / 10);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}${tenths ? `,${t % 10}` : ""}`;
}

function setText(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
