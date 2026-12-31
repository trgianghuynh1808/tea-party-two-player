import type Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  CLIMB_BODY_HALF_WIDTH,
  CLIMB_BODY_HEIGHT,
  CLIMB_LEVEL,
  CLIMB_NO_INPUT,
  CLIMB_ROPE_LENGTH,
  CLIMB_ROPE_TIE_RANGE,
  MINIGAME,
  Messages,
  WORLD_WIDTH,
  type ClimbInput,
  type ClimbRect,
  type MiniGameMessage,
} from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import type { PlayerBody } from "../fashion/playerView";
import { FEET_Y } from "./characterArt";
import { MINIGAME_INTERP_DELAY_MS, positionAt, type PositionSample } from "./remoteMotion";

/** People are drawn smaller than elsewhere: one stands on the other's head (CLIMB_BODY_HEIGHT), feet in the hair. */
const BODY_SCALE = 0.8;
/** The rope is tied this far above the soles. */
const WAIST = 20;
const NAME_GAP = 9;
/** With the friend on their head, somebody's number stands beside the head: this far down from its usual place, this far from the middle. */
const SIDE_NUMBER_DROP = 18;
const SIDE_NUMBER_GAP = 21;

const SKY_DEPTH = -1000;
const GROUND_DEPTH = -500;
const SPIKES_DEPTH = 650;
const ROPE_DEPTH = 700;
const HUD_DEPTH = 9000;

/** The keys are sent again this often even without a change: after a reconnection the server has let go of them. */
const RESEND_MS = 500;
/** How long somebody stays squashed after landing. */
const LAND_SECONDS = 0.14;

/** What the view draws of a player (the rest of ShopScene's PlayerView is its own business). */
export interface MiniGamePerson {
  container: Phaser.GameObjects.Container;
  body: PlayerBody;
  nameLabel: Phaser.GameObjects.Text;
  heldCup: { setVisible(visible: boolean): unknown };
  heldLabel: Phaser.GameObjects.Text;
  samples: PositionSample[];
  isLocal: boolean;
  sessionId: string;
}

/** Drawing state of one person. */
interface Motion {
  /** Soles as drawn, in the course's coordinates. */
  x: number;
  y: number;
  walk: number;
  /** Seconds since the last step sideways. */
  still: number;
  falling: boolean;
  /** Seconds left of the landing squash. */
  landing: number;
  /** Where the number is: 0 = over the head, -1 / 1 = left / right of it (the friend stands on the head). */
  numberSide: -1 | 0 | 1;
}

/** The running mini game as drawn, for the test hook. Positions count from the course's top-left corner. */
export interface MiniGameRenderInfo {
  shown: boolean;
  rope: boolean;
  checkpoint: number;
  respawns: number;
  finished: boolean;
  paused: boolean;
  timeMs: number;
  /** By session id; `number` = player 1 or 2, `y` = soles, `numberSide` = see Motion. */
  players: Record<string, { number: number; x: number; y: number; pose: string; numberSide: number }>;
}

/**
 * The rope climb as drawn: sky, ground, spikes, checkpoint, flag, rope and the two players. The server moves everybody
 * (server/src/minigame), this only follows `state.minigame` and the interpolated positions, and sends the keys held.
 */
export class MiniGameView {
  private readonly shown: (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible)[] = [];
  private readonly rope: Phaser.GameObjects.Graphics;
  private readonly flags: Phaser.GameObjects.Graphics[] = [];
  /** Points to the friend while they are out of view. */
  private readonly arrow: Phaser.GameObjects.Text;
  private readonly motions = new Map<string, Motion>();
  private visible = true;
  private checkpoint = -1;
  private respawns = 0;
  private sent = "";
  private sentAt = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Registers a text (design size in px) so it stays readable however small the canvas is shown. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
    private readonly say: (text: string, color: string) => void,
  ) {
    this.drawSky();
    for (const solid of CLIMB_LEVEL.solids) this.drawGround(solid);
    for (const spikes of CLIMB_LEVEL.spikes) this.drawSpikes(spikes);
    for (const { x, y } of CLIMB_LEVEL.checkpoints) this.flags.push(this.graphics(x, y, GROUND_DEPTH + 1));
    this.drawFinish();
    this.addSign(190, 400, "Cùng nhau đi tới lá cờ bên phải ➜");
    this.addSign(400, 330, "Vách cao quá! Đứng lên đầu bạn để lên trước,\nrồi buộc dây và đi xa mép để kéo bạn lên");
    this.addSign(880, 232, "Đang buộc dây: lại sát nhau cho dây chùng rồi mới nhảy,\nhoặc tháo dây trước khi nhảy");
    this.addSign(850, 298, "Coi chừng gai!\nChạm vào là cả hai về điểm lưu"); // two lines, a little left: clear of the next sign on phones
    this.addSign(1225, 290, "Điểm lưu: cả hai cùng chạm cờ");
    this.rope = this.graphics(MINIGAME.x, MINIGAME.y, ROPE_DEPTH, false);
    this.arrow = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: "14px", fontStyle: "bold", color: "#fdf6ec", backgroundColor: "#457b9d", padding: { x: 6, y: 3 } })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
    sized(14, this.arrow);
    this.shown.push(this.arrow);
    // The game loop stands still in a hidden tab, so the keys are let go right here.
    window.addEventListener("blur", this.letGo);
    document.addEventListener("visibilitychange", this.letGo);
    scene.events.once("shutdown", () => {
      window.removeEventListener("blur", this.letGo);
      document.removeEventListener("visibilitychange", this.letGo);
    });
    this.setShown(false);
  }

  setShown(shown: boolean) {
    if (shown === this.visible) return;
    this.visible = shown;
    for (const o of this.shown) o.setVisible(shown);
    this.sent = "";
    this.checkpoint = -1;
    this.respawns = this.room.state.minigame?.respawns ?? 0;
    if (shown) this.motions.clear();
  }

  // ---------------------------------------------------------------- Controls

  /** The keys held now; `rope` = its key was just pressed. */
  control(input: ClimbInput, rope: boolean) {
    const now = performance.now();
    const key = `${input.left}|${input.right}|${input.jump}`;
    if (key !== this.sent || now - this.sentAt >= RESEND_MS) {
      this.sent = key;
      this.sentAt = now;
      this.room.send(Messages.MiniGameInput, input);
    }
    if (rope) this.room.send(Messages.MiniGame, { action: "rope" } satisfies MiniGameMessage);
  }

  private letGo = () => {
    if (!this.visible || !this.sent) return;
    this.sent = "";
    this.room.send(Messages.MiniGameInput, CLIMB_NO_INPUT);
  };

  /** What the rope key does now; `near` = close enough to tie. */
  get ropeAction(): { label: string; near: boolean } {
    if (this.room.state.minigame.rope) return { label: "Tháo dây", near: true };
    const [a, b] = this.pair();
    return { label: "Buộc dây", near: !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= CLIMB_ROPE_TIE_RANGE };
  }

  // ---------------------------------------------------------------- People

  /** 1 or 2 in the running game, 0 = not in it. */
  numberOf(sessionId: string): number {
    const { first, second } = this.room.state.minigame;
    return sessionId === first ? 1 : sessionId === second ? 2 : 0;
  }

  /** Move and pose somebody in the game. Call every frame. */
  movePerson(view: MiniGamePerson, player: Player, dt: number) {
    const at = positionAt(view.samples, performance.now() - MINIGAME_INTERP_DELAY_MS) ?? player;
    const x = at.x - MINIGAME.x;
    const y = at.y - MINIGAME.y;
    let m = this.motions.get(view.sessionId);
    if (!m || Math.hypot(x - m.x, y - m.y) > 100) this.motions.set(view.sessionId, (m = { x, y, walk: 0, still: 1, falling: false, landing: 0, numberSide: 0 }));
    const dx = x - m.x;
    const vy = dt > 0 ? (y - m.y) / dt : 0;
    m.x = x;
    m.y = y;

    const number = this.numberOf(view.sessionId);
    const inAir = Math.abs(vy) > 30 || (!!number && !!(this.room.state.minigame.airborne & number));
    if (inAir) {
      m.falling = vy > 60 || (m.falling && vy > -30);
      m.landing = 0;
    } else {
      if (m.falling) m.landing = LAND_SECONDS;
      m.falling = false;
      m.landing = Math.max(0, m.landing - dt);
    }
    m.still = Math.abs(dx) > 0.2 ? 0 : m.still + dt;
    m.walk = m.still < 0.1 && !inAir ? m.walk + dt : 0;

    // No jumping picture: a step held still, stretched by the speed, and squashed for a moment on landing.
    const stretch = inAir ? Math.min(1, Math.abs(vy) / 450) * 0.14 : -0.18 * (m.landing / LAND_SECONDS);
    view.body.show({ do: "walk", direction: player.direction, phase: inAir ? 0.01 : m.walk, holding: false }, dt);
    view.body.sprite.setScale(BODY_SCALE * (1 - stretch * 0.7), BODY_SCALE * (1 + stretch));
    view.container.setPosition(at.x, at.y - FEET_Y);
    if (view.container.depth !== at.y) view.container.setDepth(at.y);
    m.numberSide = this.numberSideOf(number, m);
    const { nameLabel } = view;
    const overhead = FEET_Y + (view.body.top - FEET_Y) * BODY_SCALE - NAME_GAP;
    nameLabel.setPosition(m.numberSide * (SIDE_NUMBER_GAP + nameLabel.width / 2), overhead + (m.numberSide ? SIDE_NUMBER_DROP : 0));
    view.heldCup.setVisible(false);
    view.heldLabel.setVisible(false);
  }

  /** Beside the head while the friend stands on it, on the side they lean away from. */
  private numberSideOf(number: number, m: Motion): Motion["numberSide"] {
    const friend = number ? this.pair()[2 - number] : undefined;
    if (!friend || this.room.state.minigame.airborne & (3 - number)) return 0;
    const dx = friend.x - m.x;
    if (Math.abs(dx) >= 2 * CLIMB_BODY_HALF_WIDTH || Math.abs(m.y - friend.y - CLIMB_BODY_HEIGHT) > 8) return 0;
    if (m.x < 50) return 1; // no room at the left border
    // In the middle it stays where it is.
    return m.numberSide && Math.abs(dx) < 4 ? m.numberSide : dx > 0 ? -1 : 1;
  }

  /** The two players as drawn, player 1 first. */
  private pair(): (Motion | undefined)[] {
    const { first, second } = this.room.state.minigame;
    return [this.motions.get(first), this.motions.get(second)];
  }

  // ---------------------------------------------------------------- Every frame

  update() {
    const game = this.room.state.minigame;
    if (!this.visible || !game?.game) return;
    if (game.checkpoint !== this.checkpoint) {
      if (this.checkpoint >= 0 && game.checkpoint > this.checkpoint) this.say("🚩 Đã lưu điểm này!", "#2a9d8f");
      this.checkpoint = game.checkpoint;
      this.flags.forEach((g, i) => drawFlag(g, 60, i < game.checkpoint ? 0x2a9d8f : 0xb9b2a8));
    }
    if (game.respawns !== this.respawns) {
      if (game.respawns > this.respawns) {
        this.scene.cameras.main.fadeIn(250, 61, 44, 41);
        this.say("Ôi! Cả hai về điểm lưu", "#e76f51");
      }
      this.respawns = game.respawns;
    }
    const [a, b] = this.pair();
    this.rope.clear();
    if (game.rope && a && b) this.drawRope(a, b);
    this.pointToFriend();
  }

  /** From waist to waist, hanging down as far as there is rope to spare. */
  private drawRope(a: Motion, b: Motion) {
    const slack = Math.sqrt(Math.max(0, CLIMB_ROPE_LENGTH ** 2 - (a.x - b.x) ** 2 - (a.y - b.y) ** 2));
    const sag = Math.min(slack * 0.35, 15);
    const points = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - WAIST + 4 * sag * t * (1 - t) };
    });
    this.rope.lineStyle(6, 0x3d2c29).strokePoints(points).lineStyle(3, 0xf4d58d).strokePoints(points);
    this.rope.fillStyle(0x3d2c29).fillCircle(a.x, a.y - WAIST, 4).fillCircle(b.x, b.y - WAIST, 4);
  }

  private pointToFriend() {
    const { sessionId, state } = this.room;
    const number = 3 - this.numberOf(sessionId);
    const friend = this.pair()[number - 1];
    const left = this.scene.cameras.main.scrollX - MINIGAME.x;
    const side = !friend || friend.x < left - 10 ? -1 : friend.x > left + WORLD_WIDTH + 10 ? 1 : 0;
    this.arrow.setVisible(!!friend && side !== 0);
    if (!friend || !side) return;
    const name = state.players.get(number === 1 ? state.minigame.first : state.minigame.second)?.name ?? "";
    const text = side < 0 ? `◀ ${name}` : `${name} ▶`;
    if (this.arrow.text !== text) this.arrow.setText(text);
    this.arrow.setOrigin(side < 0 ? 0 : 1, 0.5).setPosition(side < 0 ? 10 : WORLD_WIDTH - 10, Math.min(380, Math.max(80, friend.y - 40)));
  }

  renderInfo(people: Iterable<MiniGamePerson>): MiniGameRenderInfo | null {
    const game = this.room.state.minigame;
    if (!game) return null;
    const { rope, checkpoint, respawns, finished, paused, timeMs } = game;
    const players: MiniGameRenderInfo["players"] = {};
    for (const { sessionId, body } of people) {
      const m = this.motions.get(sessionId);
      const number = this.numberOf(sessionId);
      if (m && number) players[sessionId] = { number, x: m.x, y: m.y, pose: body.info().pose, numberSide: m.numberSide };
    }
    return { shown: this.visible, rope, checkpoint, respawns, finished, paused, timeMs, players };
  }

  // ---------------------------------------------------------------- The course

  /** Empty drawing with its origin at (x, y) of the course (or of the world with `local` false). */
  private graphics(x: number, y: number, depth: number, local = true): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics({ x: local ? MINIGAME.x + x : x, y: local ? MINIGAME.y + y : y }).setDepth(depth);
    this.shown.push(g);
    return g;
  }

  /** Fixed to the screen, the mountains moving slower than the ground. */
  private drawSky() {
    const { width, height } = MINIGAME;
    const sky = this.graphics(0, 0, SKY_DEPTH);
    const bands = [0x8fcfe6, 0x9bd6ea, 0xa9ddee, 0xb8e4f0, 0xc8ebf2, 0xd8f1f3];
    bands.forEach((color, i) => sky.fillStyle(color).fillRect(0, (i * height) / bands.length, width, height / bands.length));
    const layer = (factor: number, depth: number) => {
      const g = this.graphics(0, 0, depth).setScrollFactor(factor, 1);
      g.x = MINIGAME.x * factor;
      return g;
    };
    const clouds = layer(0.15, SKY_DEPTH + 1);
    for (const [x, y, w] of [[80, 90, 110], [380, 60, 150], [700, 130, 120], [980, 70, 140], [1230, 120, 100]]) {
      clouds.fillStyle(0xffffff, 0.9).fillRect(x, y, w, 16).fillRect(x + 20, y - 12, w - 50, 12).fillRect(x + 12, y + 16, w - 40, 8);
    }
    const peaks = (g: Phaser.GameObjects.Graphics, rock: number, list: number[][]) => {
      for (const [x, top, half] of list) {
        for (let row = 0; top + row * 10 < height; row++) {
          const w = 8 + (row * 10 * half) / (height - top);
          g.fillStyle(row < 5 ? 0xf7fbff : rock).fillRect(x - w, top + row * 10, w * 2, 10);
        }
      }
    };
    peaks(layer(0.3, SKY_DEPTH + 2), 0xa3bccf, [[150, 200, 300], [560, 150, 340], [960, 220, 280], [1360, 170, 320]]);
    peaks(layer(0.5, SKY_DEPTH + 3), 0x86a3ba, [[20, 330, 260], [420, 280, 300], [860, 340, 240], [1220, 270, 300], [1640, 320, 260]]);
  }

  private drawGround({ x, y, width, height }: ClimbRect) {
    const g = this.graphics(x, y, GROUND_DEPTH);
    // The floor of a pit is bare rock.
    if (y >= 560) return void g.fillStyle(0x4b3b39).fillRect(0, 0, width, height);
    g.fillStyle(0x8a5f41).fillRect(0, 0, width, height);
    // Stones, always the same ones.
    let seed = x * 31 + y * 17 + 7;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let i = 0; i < (width * height) / 2600; i++) {
      const w = 8 + random(5) * 4;
      if (width <= w + 24 || height <= 40) break;
      g.fillStyle(i % 3 ? 0x7a5338 : 0x9c7152).fillRect(8 + random(width - w - 16), 22 + random(height - 30), w, 6);
    }
    g.fillStyle(0x6b4630).fillRect(0, 0, 4, height).fillRect(width - 4, 0, 4, height);
    g.fillStyle(0x5a9440).fillRect(0, 0, width, 14);
    g.fillStyle(0x7cc05a).fillRect(0, 0, width, 8);
    for (let i = 6; i < width - 8; i += 18) g.fillStyle(0x5a9440).fillRect(i, 14, 6, 4);
  }

  private drawSpikes({ x, y, width, height }: ClimbRect) {
    const g = this.graphics(x, y, SPIKES_DEPTH);
    const count = Math.round(width / 10);
    const w = width / count;
    for (let i = 0; i < count; i++) {
      g.fillStyle(0x4a5560).fillTriangle(i * w, height, (i + 0.5) * w, -2, (i + 1) * w, height);
      g.fillStyle(0xd5dde3).fillTriangle(i * w + 2, height, (i + 0.5) * w, 2, (i + 0.55) * w, height);
    }
  }

  private drawFinish() {
    const { x, y } = CLIMB_LEVEL.flag;
    const g = this.graphics(x, y, GROUND_DEPTH + 1);
    drawFlag(g, 110, 0xe63946);
    g.fillStyle(0xffd166).fillRect(-6, -118, 12, 10);
    // Checkered mat: both have to stand on it.
    for (let i = 0; i < 6; i++) g.fillStyle(i % 2 ? 0x3d2c29 : 0xfdf6ec).fillRect(-30 + i * 10, 0, 10, 6);
    this.addSign(x, y - 140, "Đích: cả hai cùng đứng đây");
  }

  private addSign(x: number, y: number, text: string) {
    const sign = this.scene.add
      .text(MINIGAME.x + x, MINIGAME.y + y, text, {
        fontFamily: "sans-serif",
        fontSize: "13px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecd9",
        align: "center",
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5)
      .setDepth(GROUND_DEPTH + 2);
    this.sized(13, sign);
    this.shown.push(sign);
  }
}

/** Pole of `height` with a flag, its foot at the origin. */
function drawFlag(g: Phaser.GameObjects.Graphics, height: number, color: number) {
  g.clear();
  g.fillStyle(0x3d2c29).fillRect(-3, -height, 6, height);
  g.fillStyle(color).fillRect(3, -height + 2, 34, 10).fillRect(3, -height + 12, 26, 8).fillRect(3, -height + 20, 34, 6);
  g.fillStyle(0x6b5b57).fillRect(-8, -4, 16, 4);
}
