// The room's mini game: the invite, the running game and who is in it. Every client moves its own player and reports
// where it is; this checks the report, passes it on to the friend at once and referees: rope, spikes, checkpoints, the
// finish, the clock (rules in shared/src/minigame.ts; results in state.minigame and Player.x / y).
import {
  CLIMB_LEVEL,
  CLIMB_MAX_STEP,
  CLIMB_TICK_RATE,
  GamePhase,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  MINIGAME_PROTOCOL,
  MINIGAME_YARD_SPAWNS,
  areaOf,
  climbCourse,
  climbMoverAt,
  climbRespawnPoint,
  getClimbLevel,
  getMiniGame,
  inRect,
  isClimberPlace,
  judgeClimb,
  newClimb,
  parseClimbReport,
  toggleClimbRope,
  updateClimbGates,
  type ClimbBest,
  type ClimbLevel,
  type ClimbLevelId,
  type ClimbPair,
  type ClimbPoint,
  type ClimbReport,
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
/**
 * Steps a client may save up to be ahead of the server's clock: reports held up by the network arrive all at once. More
 * only after hearing nothing for longer than that, and then never more than fit into that time.
 */
const MAX_TICKS_AHEAD = 10 * CLIMB_TICK_RATE;
/** Clocks differ a little: this much faster than ours is still fine. */
const TICKS_PER_MS = (CLIMB_TICK_RATE * 1.1) / 1000;
/** The first report of a client counts for this many steps. */
const FIRST_TICKS = 30;
/** Pixels a player may be further than their steps allow (a report is not sent on every step). */
const MOVE_SLACK = 40;
/** How often the clients are told the run's clock. */
const CLOCK_NEWS_MS = 500;
/** A client's clock runs behind ours by the way through the network; ahead only a little, after a pause. */
const CLOCK_AHEAD_MS = 1000;
/** Going back in time: a clock that was too far ahead gives in slowly, so hardly. */
const CLOCK_BACK_MS = 2000;
/** Somebody in a doorway this long after the door closed didn't just miss the news. */
const DOOR_NEWS_MS = 3000;

interface MiniGameDeps {
  state: BobaShopState;
  tell(sessionId: string, news: MiniGameNews): void;
  /** Pass a player's report on to the other one. */
  forward(sessionId: string, report: ClimbReport): void;
  /** Teleport a player, letting go of whatever they were doing. */
  place(sessionId: string, player: Player, at: { x: number; y: number; direction: string }): void;
  /** A level was finished in `ms`; returns whether that is the host's best time. The new times come through `showBest`. */
  record?(level: ClimbLevelId, ms: number): boolean;
  /** Milliseconds; for tests. */
  now?(): number;
}

/** What a player's reports have used up. */
interface Track {
  /** Of the last report; undefined = none yet. */
  tick?: number;
  /** Steps they may still make, as of `at`: the last accepted report. */
  ticks: number;
  at: number;
}

interface Run {
  climb: ClimbState;
  level: ClimbLevel;
  /** Milliseconds since the start, without pauses: platforms and saws go by it. */
  clock: number;
  /** When each gate closed, by `clock`. */
  closed: number[];
  /** The platform each player stands on, -1 = none. */
  rides: ClimbPair<number>;
  /** Session ids of player 1 and 2. */
  sessions: ClimbPair<string>;
  tracks: ClimbPair<Track>;
  /** Milliseconds played. */
  timeMs: number;
}

export class MiniGames {
  /** Sessions whose client knows the mini games (MINIGAME_PROTOCOL in JoinOptions.minigame). */
  private readonly sessions = new Set<string>();
  private readonly actions = new RateLimit(10, 5);
  private readonly reports = new RateLimit(90, 60);
  private run?: Run;
  private inviteLeft = 0;
  /** The latest "no": whoever said it is left alone for a moment. */
  private declined = { by: "", at: 0 };

  constructor(private readonly deps: MiniGameDeps) {
    deps.state.minigame.protocol = MINIGAME_PROTOCOL;
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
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
    const { action, game, level, to } = (typeof payload === "object" && payload !== null ? payload : {}) as { action?: unknown; game?: unknown; level?: unknown; to?: unknown };
    switch (action) {
      case "invite":
        return this.invite(sessionId, game, level, to);
      case "cancel":
        if (this.mirror.inviter === sessionId) this.closeInvite();
        return;
      case "accept":
        return this.accept(sessionId);
      case "decline": {
        const { inviter, invitee } = this.mirror;
        if (!inviter || invitee !== sessionId) return;
        this.closeInvite();
        this.declined = { by: sessionId, at: Date.now() };
        this.deps.tell(inviter, { type: "declined", text: `${this.nameOf(sessionId)} chưa muốn chơi lúc này` });
        return;
      }
      case "leave":
        if (this.indexOf(sessionId) >= 0) return this.end(`${this.nameOf(sessionId)} đã thoát trò chơi`, sessionId);
        return this.bringOut(sessionId);
      case "restart":
        if (this.indexOf(sessionId) >= 0 && this.run!.climb.finished) this.start(this.run!.sessions, this.mirror.game as MiniGameId, this.run!.level);
        return;
      case "play": {
        const next = getClimbLevel(level);
        if (next && this.indexOf(sessionId) >= 0 && this.run!.climb.finished) this.start(this.run!.sessions, this.mirror.game as MiniGameId, next);
        return;
      }
      case "checkpoint":
        return this.backToCheckpoint(sessionId);
      case "rope":
        return this.rope(sessionId);
    }
  }

  /** Where a player is by their own client. */
  report(sessionId: string, payload: unknown): void {
    const i = this.indexOf(sessionId);
    const now = this.now();
    if (i < 0 || !this.reports.take(sessionId, now)) return;
    const run = this.run!;
    const player = this.deps.state.players.get(sessionId);
    const report = parseClimbReport(payload);
    // An older epoch: sent before they saw our last teleport.
    if (!player || !report || report.epoch !== player.teleportSeq || run.climb.finished || this.isPaused(run)) return;
    const track = run.tracks[i];
    // The time since the last accepted report counts in full. Were it cut off, whoever was held up for longer (or lost
    // reports to the rate limit when they all came at once) would be refused for good: their steps go on as fast as time.
    const earned = (now - track.at) * TICKS_PER_MS;
    const ticks = track.tick === undefined ? FIRST_TICKS : report.tick - track.tick;
    if (ticks <= 0 || ticks > track.ticks + earned) return;
    const most = Math.max(MAX_TICKS_AHEAD, track.ticks, earned);
    track.tick = report.tick;
    track.ticks = Math.min(most, track.ticks + earned) - ticks;
    track.at = now;

    const { climb, level } = run;
    const clock = Math.min(run.clock + CLOCK_AHEAD_MS, Math.max(climb.clocks[i] - CLOCK_BACK_MS, report.clock));
    const from = climb.players[i];
    const ride = level.platforms[report.ride] ? report.ride : -1;
    // Somebody standing on a platform gets as far as it does, also when their clock leaps.
    const carried = { x: 0, y: 0 };
    if (ride >= 0 && ride === run.rides[i]) {
      const [was, is] = [climbMoverAt(level.platforms[ride], climb.clocks[i]), climbMoverAt(level.platforms[ride], clock)];
      Object.assign(carried, { x: is.x - was.x, y: is.y - was.y });
    }
    const far = Math.hypot(report.x - from.x - carried.x, report.y - from.y - carried.y);
    if (!isClimberPlace(report, this.solidFor(run, i)) || far > ticks * CLIMB_MAX_STEP + MOVE_SLACK) {
      // Nobody gets there: back to where they were.
      this.put(run, i);
      return;
    }
    climb.players[i] = { x: report.x, y: report.y };
    climb.clocks[i] = clock;
    run.rides[i] = ride;
    Object.assign(player, inArea(report), { direction: report.facing });
    const bit = 1 << i;
    this.mirror.airborne = report.grounded ? this.mirror.airborne & ~bit : this.mirror.airborne | bit;
    this.deps.forward(run.sessions[1 - i], { ...report, clock, ride });
    if (judgeClimb(climb, level)) run.sessions.forEach((_, n) => this.put(run, n));
    this.updateGates(run, 0);
    if (climb.finished) this.mirror.newBest = this.deps.record?.(level.id, Math.round(run.timeMs)) ?? false;
    this.show(run);
  }

  /** The level with the doors that have been closed for long: only those are sure to be closed for everybody. */
  private solidFor({ climb, level, clock, closed }: Run, i: number): ClimbLevel {
    let open = climb.gates;
    level.gates.forEach((gate, g) => {
      const inside = !isClimberPlace(climb.players[i], { ...level, solids: [gate] });
      if (gate.kind === "bridge") open &= ~(1 << g); // nobody is refused for a bridge they stand on or fall past
      else if (clock - closed[g] < DOOR_NEWS_MS || inside) open |= 1 << g;
    });
    return climbCourse(level, open);
  }

  private updateGates(run: Run, ms: number) {
    const before = run.climb.gates;
    if (!updateClimbGates(run.climb, ms, run.level)) return;
    run.level.gates.forEach((_, g) => {
      if (before & ~run.climb.gates & (1 << g)) run.closed[g] = run.clock;
    });
    this.mirror.gates = run.climb.gates;
  }

  /** Asked for by a player: nobody can be stuck. */
  private backToCheckpoint(sessionId: string) {
    const { run } = this;
    if (!run || this.indexOf(sessionId) < 0 || run.climb.finished || this.isPaused(run)) return;
    const { climb, level } = run;
    climb.players = [climbRespawnPoint(climb.checkpoint, 0, level), climbRespawnPoint(climb.checkpoint, 1, level)];
    climb.respawns++;
    run.sessions.forEach((_, n) => this.put(run, n));
    this.show(run);
  }

  private invite(sessionId: string, gameId: unknown, levelId: unknown, to: unknown) {
    const refuse = (text: string) => this.deps.tell(sessionId, { type: "refused", text });
    const game = getMiniGame(gameId);
    if (!game) return refuse("Không có trò này");
    const level = levelId === undefined ? CLIMB_LEVEL : getClimbLevel(levelId);
    if (!level) return refuse("Không có màn này");
    if (this.run) return refuse("Đang chơi rồi");
    const { players, phase } = this.deps.state;
    const player = players.get(sessionId)!;
    if (areaOf(player) !== "yard" || !inRect(player, MINIGAME_ENTER_ZONE, GATE_REACH)) return refuse("Hãy đến cổng Mini game trước");
    if (phase === GamePhase.Playing) return refuse("Đang trong ca, chơi sau khi hết ca nhé");
    const others = [...players.keys()].filter((id) => id !== sessionId);
    if (!others.length) return refuse("Cần đủ 2 người mới chơi được");
    if (to === undefined && others.length > 1) return refuse("Chọn bạn chơi trước nhé");
    const otherId = to === undefined ? others[0] : others.find((id) => id === to);
    const other = otherId ? players.get(otherId) : undefined;
    if (!otherId || !other) return refuse("Bạn đó không còn trong phòng");
    if (!other.online) return refuse(`${other.name} đang mất kết nối`);
    if (!this.sessions.has(otherId)) return refuse(`${other.name} cần tải lại trang mới chơi được`);
    // Both asked: that is a yes.
    if (this.mirror.inviter === otherId && this.mirror.invitee === sessionId && this.mirror.inviteGame === game.id && this.mirror.inviteLevel === level.id) return this.accept(sessionId);
    if (this.mirror.inviter) return refuse("Đang có một lời mời chờ trả lời");
    if (this.declined.by === otherId && Date.now() - this.declined.at < DECLINED_PAUSE_MS) return refuse("Chờ một chút rồi mời lại nhé");
    this.mirror.inviteGame = game.id;
    this.mirror.inviteLevel = level.id;
    this.mirror.invitee = otherId;
    this.mirror.inviter = sessionId;
    this.inviteLeft = INVITE_SECONDS;
  }

  private accept(sessionId: string) {
    const { inviter, invitee, inviteGame, inviteLevel } = this.mirror;
    const refuse = (text: string) => this.deps.tell(sessionId, { type: "refused", text });
    if (!inviter) return refuse("Lời mời không còn nữa");
    if (inviter === sessionId || this.run) return;
    if (invitee !== sessionId) return refuse("Lời mời này dành cho bạn khác");
    const { players, phase } = this.deps.state;
    if (phase === GamePhase.Playing) return refuse("Đang trong ca, chơi sau khi hết ca nhé");
    if (!players.get(inviter)?.online) return refuse("Người mời đang mất kết nối");
    this.start([inviter, sessionId], inviteGame as MiniGameId, getClimbLevel(inviteLevel) ?? CLIMB_LEVEL);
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
  }

  /** The player goes on under a new session. A client that can't show the game ends it. Call before the old one is removed. */
  rejoin(oldId: string, newId: string, knows: boolean): void {
    if (!knows) return this.leave(oldId);
    if (this.mirror.inviter === oldId) this.mirror.inviter = newId;
    if (this.mirror.invitee === oldId) this.mirror.invitee = newId;
    const i = this.indexOf(oldId);
    if (i < 0) return;
    this.run!.sessions[i] = newId;
    this.run!.tracks[i] = this.newTrack(); // their client counts from zero again
    this.mirrorSessions();
  }

  /** Gone for good (or this session is): ends the invite and the game they were in. Call before the player is removed. */
  leave(sessionId: string): void {
    if (this.mirror.inviter === sessionId) this.closeInvite();
    else if (this.mirror.invitee === sessionId) {
      this.deps.tell(this.mirror.inviter, { type: "cancelled", text: `${this.nameOf(sessionId)} đã rời phòng` });
      this.closeInvite();
    }
    if (this.indexOf(sessionId) >= 0) this.end(`${this.nameOf(sessionId)} đã rời đi, trò chơi kết thúc`, sessionId);
    this.sessions.delete(sessionId);
    this.actions.forget(sessionId);
    this.reports.forget(sessionId);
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
    const paused = this.isPaused(run);
    if (this.mirror.paused !== paused) this.mirror.paused = paused;
    if (paused) return;
    run.clock += dt * 1000;
    if (run.clock - this.mirror.clock >= CLOCK_NEWS_MS) this.mirror.clock = Math.round(run.clock);
    if (run.climb.finished) return;
    this.updateGates(run, dt * 1000);
    run.timeMs += dt * 1000;
    this.show(run);
  }

  private isPaused(run: Run): boolean {
    return !run.sessions.every((id) => this.deps.state.players.get(id)?.online);
  }

  /** Test-only (debug_warp): a player of the game is put down there inside it; anywhere else it ends first. */
  warp(sessionId: string, x: number, y: number): boolean {
    const i = this.indexOf(sessionId);
    if (i < 0) return false;
    if (areaOf({ x, y }) !== "minigame") {
      this.end("");
      return false;
    }
    this.run!.climb.players[i] = { x: x - MINIGAME.x, y: y - MINIGAME.y };
    this.put(this.run!, i);
    return true;
  }

  private start(sessions: ClimbPair<string>, game: MiniGameId, level: ClimbLevel) {
    this.closeInvite();
    const run: Run = {
      climb: newClimb(level),
      level,
      clock: 0,
      closed: level.gates.map(() => -DOOR_NEWS_MS),
      rides: [-1, -1],
      sessions: [...sessions],
      tracks: [this.newTrack(), this.newTrack()],
      timeMs: 0,
    };
    this.run = run;
    this.mirror.game = game;
    Object.assign(this.mirror, { paused: false, level: level.id, clock: 0, gates: 0, newBest: false });
    this.mirrorSessions();
    run.sessions.forEach((_, i) => this.put(run, i));
    this.show(run);
  }

  private newTrack(): Track {
    return { ticks: 2 * CLIMB_TICK_RATE, at: this.now() };
  }

  /** Both go back in front of the gate. `text` is told to everyone in the game but `except`. */
  private end(text: string, except = "") {
    const { run } = this;
    if (!run) return;
    this.run = undefined;
    Object.assign(this.mirror, { game: "", level: "", clock: 0, gates: 0, newBest: false, first: "", second: "", rope: false, airborne: 0, checkpoint: 0, respawns: 0, finished: false, timeMs: 0, paused: false });
    run.sessions.forEach((id, i) => {
      const player = this.deps.state.players.get(id);
      if (player) this.deps.place(id, player, { ...MINIGAME_YARD_SPAWNS[i], direction: "down" });
      if (text && id !== except) this.deps.tell(id, { type: "ended", text });
    });
  }

  /** Teleport player `i` + 1 to where the game has them. Their client goes on from there, reports from before are ignored. */
  private put({ climb, sessions, rides }: Run, i: number) {
    rides[i] = -1;
    const player = this.deps.state.players.get(sessions[i]);
    this.mirror.airborne &= ~(1 << i);
    if (player) this.deps.place(sessions[i], player, { ...inArea(climb.players[i]), direction: "right" });
  }

  /** The host's best times, for the list of levels. */
  showBest(best: ClimbBest): void {
    const shown = this.mirror.best;
    for (const id of [...shown.keys()]) if (!(id in best)) shown.delete(id);
    for (const [id, ms] of Object.entries(best)) if (shown.get(id) !== ms) shown.set(id, ms);
  }

  /** Copy the game into the synced state. */
  private show({ climb, timeMs }: Run) {
    const { rope, checkpoint, respawns, finished } = climb;
    Object.assign(this.mirror, { rope, checkpoint, respawns, finished, timeMs: finished ? Math.round(timeMs) : Math.floor(timeMs / 1000) * 1000 });
  }

  private mirrorSessions() {
    [this.mirror.first, this.mirror.second] = this.run!.sessions;
  }

  /** Player number - 1 in the running game, -1 = not in one. */
  private indexOf(sessionId: string): number {
    return this.run?.sessions.indexOf(sessionId) ?? -1;
  }

  private closeInvite() {
    this.mirror.inviteGame = "";
    this.mirror.inviteLevel = "";
    this.mirror.inviter = "";
    this.mirror.invitee = "";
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
/** A place in the course as world px, short enough for the patches. */
const inArea = (p: ClimbPoint) => ({ x: round(MINIGAME.x + p.x), y: round(MINIGAME.y + p.y) });
