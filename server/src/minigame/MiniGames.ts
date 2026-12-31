// The room's mini game: the invite, the running game and who is in it. The rules are in shared/src/minigame.ts; this
// feeds them the players' keys and copies the result into the synced state (state.minigame and Player.x / y).
import {
  CLIMB_NO_INPUT,
  CLIMB_STEP,
  GamePhase,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  MINIGAME_YARD_SPAWNS,
  areaOf,
  climbTimeMs,
  getMiniGame,
  inRect,
  newClimb,
  stepClimb,
  toggleClimbRope,
  type ClimbInput,
  type ClimbPair,
  type ClimbState,
  type MiniGameId,
  type MiniGameNews,
} from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import { RateLimit } from "./RateLimit.js";

/** An unanswered invite goes away after this long. */
const INVITE_SECONDS = 60;
/** No new invite this soon after a "no". */
const DECLINED_PAUSE_MS = 3000;
/** How far from the doormat one may stand to invite (the panel stays open while they shuffle about). */
const GATE_REACH = 80;
/** After a hiccup at most this much game time is made up for. */
const MAX_CATCH_UP_SECONDS = 0.1;

interface MiniGameDeps {
  state: BobaShopState;
  tell(sessionId: string, news: MiniGameNews): void;
  /** Teleport a player, letting go of whatever they were doing. */
  place(sessionId: string, player: Player, at: { x: number; y: number; direction: string }): void;
}

interface Run {
  climb: ClimbState;
  /** Session ids of player 1 and 2. */
  sessions: ClimbPair<string>;
  keys: ClimbPair<ClimbInput>;
  /** Jump was pressed since the last step: a tap shorter than a step still jumps. */
  tapped: ClimbPair<boolean>;
  /** Seconds not stepped yet. */
  due: number;
}

export class MiniGames {
  /** Sessions whose client knows the mini games (JoinOptions.minigame). */
  private readonly sessions = new Set<string>();
  private readonly actions = new RateLimit(10, 5);
  private readonly inputs = new RateLimit(60, 60);
  private run?: Run;
  private inviteLeft = 0;
  private declinedAt = 0;

  constructor(private readonly deps: MiniGameDeps) {
    deps.state.minigame.enabled = true;
  }

  private get mirror() {
    return this.deps.state.minigame;
  }

  knows(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  add(sessionId: string): void {
    this.sessions.add(sessionId);
  }

  // ---------------------------------------------------------------- Messages

  handle(sessionId: string, payload: unknown): void {
    if (!this.sessions.has(sessionId) || !this.deps.state.players.has(sessionId)) return;
    if (!this.actions.take(sessionId, Date.now())) return;
    const { action, game } = (typeof payload === "object" && payload !== null ? payload : {}) as { action?: unknown; game?: unknown };
    switch (action) {
      case "invite":
        return this.invite(sessionId, game);
      case "cancel":
        if (this.mirror.inviter === sessionId) this.closeInvite();
        return;
      case "accept":
        return this.accept(sessionId);
      case "decline": {
        const { inviter } = this.mirror;
        if (!inviter || inviter === sessionId) return;
        this.closeInvite();
        this.declinedAt = Date.now();
        this.deps.tell(inviter, { type: "declined", text: `${this.nameOf(sessionId)} chưa muốn chơi lúc này` });
        return;
      }
      case "leave":
        if (this.indexOf(sessionId) >= 0) return this.end(`${this.nameOf(sessionId)} đã thoát trò chơi`, sessionId);
        return this.bringOut(sessionId);
      case "restart":
        if (this.indexOf(sessionId) >= 0 && this.run!.climb.finished) this.start(this.run!.sessions, this.mirror.game as MiniGameId);
        return;
      case "rope":
        return this.rope(sessionId);
    }
  }

  /** Which keys a player holds now. */
  input(sessionId: string, payload: unknown): void {
    const i = this.indexOf(sessionId);
    if (i < 0 || !this.inputs.take(sessionId, Date.now())) return;
    if (typeof payload !== "object" || payload === null) return;
    const { left, right, jump } = payload as Partial<Record<keyof ClimbInput, unknown>>;
    const run = this.run!;
    if (jump === true && !run.keys[i].jump) run.tapped[i] = true;
    run.keys[i] = { left: left === true, right: right === true, jump: jump === true };
  }

  private invite(sessionId: string, gameId: unknown) {
    const refuse = (text: string) => this.deps.tell(sessionId, { type: "refused", text });
    const game = getMiniGame(gameId);
    if (!game) return refuse("Không có trò này");
    if (this.run) return refuse("Đang chơi rồi");
    const { players, phase } = this.deps.state;
    const player = players.get(sessionId)!;
    if (areaOf(player) !== "yard" || !inRect(player, MINIGAME_ENTER_ZONE, GATE_REACH)) return refuse("Hãy đến cổng Mini game trước");
    if (phase === GamePhase.Playing) return refuse("Đang trong ca, chơi sau khi hết ca nhé");
    const otherId = [...players.keys()].find((id) => id !== sessionId);
    const other = otherId ? players.get(otherId) : undefined;
    if (!otherId || !other) return refuse("Cần đủ 2 người mới chơi được");
    if (!other.online) return refuse(`${other.name} đang mất kết nối`);
    if (!this.sessions.has(otherId)) return refuse(`${other.name} cần tải lại trang mới chơi được`);
    // Both asked: that is a yes.
    if (this.mirror.inviter === otherId && this.mirror.inviteGame === game.id) return this.accept(sessionId);
    if (this.mirror.inviter) return refuse("Đang có một lời mời chờ trả lời");
    if (Date.now() - this.declinedAt < DECLINED_PAUSE_MS) return refuse("Chờ một chút rồi mời lại nhé");
    this.mirror.inviteGame = game.id;
    this.mirror.inviter = sessionId;
    this.inviteLeft = INVITE_SECONDS;
  }

  private accept(sessionId: string) {
    const { inviter, inviteGame } = this.mirror;
    const refuse = (text: string) => this.deps.tell(sessionId, { type: "refused", text });
    if (!inviter) return refuse("Lời mời không còn nữa");
    if (inviter === sessionId || this.run) return;
    const { players, phase } = this.deps.state;
    if (phase === GamePhase.Playing) return refuse("Đang trong ca, chơi sau khi hết ca nhé");
    if (!players.get(inviter)?.online) return refuse("Người mời đang mất kết nối");
    this.start([inviter, sessionId], inviteGame as MiniGameId);
  }

  private rope(sessionId: string) {
    if (this.indexOf(sessionId) < 0 || this.mirror.paused) return;
    const { climb } = this.run!;
    if (toggleClimbRope(climb)) this.mirror.rope = climb.rope;
    else if (!climb.finished) this.deps.tell(sessionId, { type: "refused", text: "Lại gần nhau hơn rồi buộc dây nhé" });
  }

  // ---------------------------------------------------------------- Connections

  /** Lost connection, seat kept: the game waits for them, their own invite does not. */
  drop(sessionId: string): void {
    if (this.mirror.inviter === sessionId) this.closeInvite();
    this.releaseKeys(sessionId);
  }

  /** The player goes on under a new session. A client that can't show the game ends it. Call before the old one is removed. */
  rejoin(oldId: string, newId: string, knows: boolean): void {
    if (!knows) return this.leave(oldId);
    this.releaseKeys(oldId);
    if (this.mirror.inviter === oldId) this.mirror.inviter = newId;
    const i = this.indexOf(oldId);
    if (i < 0) return;
    this.run!.sessions[i] = newId;
    this.mirrorSessions();
  }

  /** Gone for good (or this session is): ends the invite and the game they were in. Call before the player is removed. */
  leave(sessionId: string): void {
    const invited = this.mirror.inviter && this.deps.state.players.has(sessionId);
    if (this.mirror.inviter === sessionId) this.closeInvite();
    else if (invited) {
      this.deps.tell(this.mirror.inviter, { type: "cancelled", text: `${this.nameOf(sessionId)} đã rời phòng` });
      this.closeInvite();
    }
    if (this.indexOf(sessionId) >= 0) this.end(`${this.nameOf(sessionId)} đã rời đi, trò chơi kết thúc`, sessionId);
    this.sessions.delete(sessionId);
    this.actions.forget(sessionId);
    this.inputs.forget(sessionId);
  }

  // ---------------------------------------------------------------- The game

  /** Whatever is going on is over, both are outside again. */
  stop(text: string): void {
    if (this.mirror.inviter) {
      this.deps.tell(this.mirror.inviter, { type: "cancelled", text: "Ca bán hàng bắt đầu, lời mời đã huỷ" });
      this.closeInvite();
    }
    this.end(text);
  }

  update(dt: number): void {
    if (this.mirror.inviter) {
      this.inviteLeft -= dt;
      if (this.inviteLeft <= 0) {
        this.deps.tell(this.mirror.inviter, { type: "cancelled", text: "Chưa thấy trả lời, thử mời lại nhé" });
        this.closeInvite();
      }
    }
    const { run } = this;
    if (!run) return;
    const players = run.sessions.map((id) => this.deps.state.players.get(id));
    const paused = !players.every((p) => p?.online);
    if (this.mirror.paused !== paused) this.mirror.paused = paused;
    if (paused || run.climb.finished) return;
    const { respawns } = run.climb;
    run.due = Math.min(MAX_CATCH_UP_SECONDS, run.due + dt);
    // The timer runs at the same rate as the steps: half a step of slack keeps it from alternating between 0 and 2.
    while (run.due >= CLIMB_STEP / 2) {
      run.due -= CLIMB_STEP;
      const keys = run.keys.map((k, i) => (run.tapped[i] ? { ...k, jump: true } : k)) as ClimbPair<ClimbInput>;
      run.tapped = [false, false];
      stepClimb(run.climb, keys);
    }
    this.show(run, run.climb.respawns !== respawns);
  }

  /** Test-only (debug_warp): a player of the game is put down there inside it; anywhere else it ends first. */
  warp(sessionId: string, x: number, y: number): boolean {
    const i = this.indexOf(sessionId);
    if (i < 0) return false;
    if (areaOf({ x, y }) !== "minigame") {
      this.end("");
      return false;
    }
    Object.assign(this.run!.climb.players[i], { x: x - MINIGAME.x, y: y - MINIGAME.y, vx: 0, vy: 0, onHead: false, ledge: undefined });
    this.show(this.run!, true);
    return true;
  }

  private start(sessions: ClimbPair<string>, game: MiniGameId) {
    this.closeInvite();
    this.run = { climb: newClimb(), sessions: [...sessions], keys: [CLIMB_NO_INPUT, CLIMB_NO_INPUT], tapped: [false, false], due: 0 };
    this.mirror.game = game;
    this.mirror.paused = false;
    this.mirrorSessions();
    this.show(this.run, true);
  }

  /** Both go back in front of the gate. `text` is told to everyone in the game but `except`. */
  private end(text: string, except = "") {
    const { run } = this;
    if (!run) return;
    this.run = undefined;
    Object.assign(this.mirror, { game: "", first: "", second: "", rope: false, airborne: 0, checkpoint: 0, respawns: 0, finished: false, timeMs: 0, paused: false });
    run.sessions.forEach((id, i) => {
      const player = this.deps.state.players.get(id);
      if (player) this.deps.place(id, player, { ...MINIGAME_YARD_SPAWNS[i], direction: "down" });
      if (text && id !== except) this.deps.tell(id, { type: "ended", text });
    });
  }

  /** Copy the game into the synced state. `jumped` = the players did not get there by moving. */
  private show({ climb, sessions }: Run, jumped: boolean) {
    let airborne = 0;
    climb.players.forEach((p, i) => {
      if (!p.grounded) airborne |= 1 << i;
      const player = this.deps.state.players.get(sessions[i]);
      if (!player) return;
      const at = { x: round(MINIGAME.x + p.x), y: round(MINIGAME.y + p.y), direction: p.facing };
      if (jumped) this.deps.place(sessions[i], player, at);
      else Object.assign(player, at);
    });
    const timeMs = climb.finished ? climbTimeMs(climb) : Math.floor(climbTimeMs(climb) / 1000) * 1000;
    const { rope, checkpoint, respawns, finished } = climb;
    Object.assign(this.mirror, { airborne, rope, checkpoint, respawns, finished, timeMs });
  }

  private mirrorSessions() {
    [this.mirror.first, this.mirror.second] = this.run!.sessions;
  }

  /** Player number - 1 in the running game, -1 = not in one. */
  private indexOf(sessionId: string): number {
    return this.run?.sessions.indexOf(sessionId) ?? -1;
  }

  private releaseKeys(sessionId: string) {
    const i = this.indexOf(sessionId);
    if (i < 0) return;
    this.run!.keys[i] = CLIMB_NO_INPUT;
    this.run!.tapped[i] = false;
  }

  private closeInvite() {
    this.mirror.inviteGame = "";
    this.mirror.inviter = "";
  }

  /** Somebody in the area without a game (it can only be a leftover): back to the gate. */
  private bringOut(sessionId: string) {
    const player = this.deps.state.players.get(sessionId);
    if (player && areaOf(player) === "minigame") this.deps.place(sessionId, player, { ...MINIGAME_YARD_SPAWNS[0], direction: "down" });
  }

  private nameOf(sessionId: string): string {
    return this.deps.state.players.get(sessionId)?.name ?? "Bạn của bạn";
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
