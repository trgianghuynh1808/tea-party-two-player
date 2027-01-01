import type Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  CLIMB_BODY_HALF_WIDTH,
  CLIMB_BODY_HEIGHT,
  CLIMB_LEVEL,
  CLIMB_ROPE_LENGTH,
  CLIMB_ROPE_TIE_RANGE,
  MINIGAME,
  Messages,
  ServerEvents,
  WORLD_WIDTH,
  climbMoverAt,
  getClimbLevel,
  isClimbGateOpen,
  isOnClimbButton,
  nextClimbLevel,
  type ClimbInput,
  type ClimbLevel,
  type ClimbReport,
  type ClimbSign,
  type ClimbTheme,
  type MiniGameMessage,
} from "@boba/shared";
import type { BobaShopState, Player } from "@boba/shared/schema";
import type { PlayerBody } from "../fashion/playerView";
import { isTouchDevice, type TouchPictures } from "../input/TouchControls";
import { FEET_Y } from "./characterArt";
import { ClimbSim } from "./climbSim";
import {
  COURSE_SCALE,
  FLAG_FRAMES,
  ROPE_STEP,
  SCENERY_SCALE,
  buildGround,
  coursePicture,
  ensureCourseArt,
  extraPicture,
  flagPicture,
  groundPicture,
  isGround,
  removeGround,
  ropePicture,
  themePicture,
  themeStrips,
} from "./miniGameArt";
import { decorOf } from "./miniGameArtDecor";

/** People are drawn smaller than elsewhere: one stands on the other's head (CLIMB_BODY_HEIGHT), feet in the hair. */
const BODY_SCALE = 0.8;
/** The rope is tied this far above the soles. */
const WAIST = 20;
const NAME_GAP = 9;
/** With the friend on their head, somebody's number stands beside the head: this far down from its usual place, this far from the middle. */
const SIDE_NUMBER_DROP = 18;
const SIDE_NUMBER_GAP = 21;

const SKY_DEPTH = -1000;
/** Trees and the like stand behind the ground's edge. */
const DECOR_DEPTH = -510;
/** Behind the ground: an open door sinks into it, and a saw sticks out of it. */
const MACHINE_DEPTH = -505;
const GROUND_DEPTH = -500;
const LIGHTS_DEPTH = -480;
/** In front of what floats through the air, so that no flake covers a letter. */
const SIGN_DEPTH = -470;
/** People keep one depth, player 2 in front: setting it sorts the whole scene. */
const PEOPLE_DEPTH = 600;
const SPIKES_DEPTH = 650;
const ROPE_DEPTH = 700;
const HUD_DEPTH = 9000;

/** The camera rests while we are this near the middle of the view, and glides after us beyond that (share of the way per second). */
const CAMERA_REST = 70;
const CAMERA_PACE = 7;
/** Where in the view we are (share of its width): more to the left on touch screens, whose buttons cover the right. */
const CAMERA_PLACE = isTouchDevice() ? 0.38 : 0.5;
/** From the left of a checkpoint's picture to the middle of its pole. */
const POLE_X = 15;
const FLAG_FPS = 14;
/** One spike of the pictures, world px. */
const SPIKE = { width: 16, height: 14 };

/** The rope as drawn: how thick (share of its picture), and how many pieces go around the waist. */
const ROPE_THICKNESS = 0.75;
const KNOT_PIECES = 3;
const KNOT = { stretch: 0.85, thickness: 0.55 };

/** The hints. Only the one for the place we are at shows, so they neither crowd the start nor cover each other on phones, where the letters are bigger. */
/** Seconds for a hint to come or go; how far it stays from the sides of the view. */
const SIGN_FADE_SECONDS = 0.25;
const SIGN_MARGIN = 10;
/** Fireflies of the first level: where each one hovers. */
const FIREFLIES: readonly [number, number][] = [
  [90, 430], [210, 470], [395, 450], [540, 470], [650, 330], [765, 365], [905, 340], [1050, 500], [1140, 350],
  [1300, 330], [1385, 500], [1555, 500], [1655, 420], [1790, 430], [1940, 290], [2090, 330], [2175, 330], [2380, 340],
];
/** Twinkles at the cup, and at a checkpoint once it is reached. */
const CUP_SPARKLES: readonly [number, number][] = [[-34, -78], [30, -92], [38, -46]];

/** How long somebody stays squashed after landing. */
const LAND_SECONDS = 0.14;

/** Pictures a second of what moves; the trampoline's jump and the cup's are one round each time. */
const SAW_FPS = 20;
const WHEEL_FPS = 12;
const SPRING_FPS = 20;
const CUP_FPS = 12;
const FRAMES = 8;
/** How fast doors and bridges follow their button (share of the way per second), how much of a bridge shows while it is away. */
const GATE_PACE = 12;
const BRIDGE_AWAY = 0.45;
/** World px between two links of the track under a platform. */
const TRACK_STEP = 20;
/** The sea covers the floor of a pit up to here. */
const SEA = { depth: 655, height: 40, alpha: 0.72 };

/** What floats through the air of a level: falling and drifting px/s, one every so many ms. */
const AIR: Partial<Record<ClimbTheme, { frames: string[]; scale: [number, number]; fall: [number, number]; drift: [number, number]; every: number }>> = {
  blossom: { frames: ["confetti4"], scale: [1, 2], fall: [28, 55], drift: [-34, -8], every: 420 },
  autumn: { frames: ["confetti2", "confetti3", "confetti5"], scale: [1.4, 2.4], fall: [35, 70], drift: [-40, 14], every: 380 },
  snow: { frames: ["dust"], scale: [0.35, 0.9], fall: [40, 85], drift: [-26, 10], every: 110 },
};

/** World px: a box, an end of a ledge, one piece of a door. */
const BOX = 40;
const LEDGE = 32;
const DOOR_PIECE = 64;
const platformFrame = (width: number, i: number) => `platform${width / COURSE_SCALE}-${i}`;
/** How fast each part of the background goes by (1 = like the ground). */
const SCENERY_PACE: Record<string, number> = { far: 0.1, middle: 0.25, near: 0.5, top: 0.5 };

const TOUCH_PICTURES: TouchPictures = { button: extraPicture("button"), action: extraPicture("jump"), extra: extraPicture("rope-icon") };

/** What the view draws of a player (the rest of ShopScene's PlayerView is its own business). */
export interface MiniGamePerson {
  container: Phaser.GameObjects.Container;
  body: PlayerBody;
  nameLabel: Phaser.GameObjects.Text;
  heldCup: { setVisible(visible: boolean): unknown };
  heldLabel: Phaser.GameObjects.Text;
  sessionId: string;
}

/** Drawing state of one person. */
interface Motion {
  /** Went up this fast at the last frame, px/s. */
  rising: number;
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
 * The rope climb as drawn: sky, ground, spikes, checkpoint, flag, rope and the two players. ClimbSim moves our player and
 * plays back the friend; the rest follows `state.minigame`. The pictures (miniGameArt.ts) may still be on their way when the
 * game starts: the course is put up once they are there.
 */
export class MiniGameView {
  private readonly sim: ClimbSim;
  private readonly shown: (Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible)[] = [];
  /** Pieces along the rope, then those around both waists. */
  private readonly rope: Phaser.GameObjects.Image[] = [];
  private readonly flags: Phaser.GameObjects.Image[] = [];
  private readonly fireflies: Phaser.GameObjects.Image[] = [];
  private readonly sparkles: Phaser.GameObjects.Image[] = [];
  private readonly signs: { sign: ClimbSign; label: Phaser.GameObjects.Text }[] = [];
  private readonly loading: Phaser.GameObjects.Text;
  /** What moves in the level, by its index there. */
  private readonly machines = {
    platforms: [] as Phaser.GameObjects.Image[],
    saws: [] as Phaser.GameObjects.Image[],
    springs: [] as { image: Phaser.GameObjects.Image; since: number }[],
    buttons: [] as Phaser.GameObjects.Image[],
    /** `open`: 0 to 1, as drawn. */
    gates: [] as { images: Phaser.GameObjects.Image[]; open: number }[],
    sea: [] as Phaser.GameObjects.TileSprite[],
  };
  private cup?: Phaser.GameObjects.Image;
  /** Seconds since both reached the cup; -1 = not there yet. */
  private cheering = -1;
  private dust?: Phaser.GameObjects.Particles.ParticleEmitter;
  private confetti?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** How many of `shown` stay from level to level. */
  private readonly lasting: number;
  /** The level that is up. */
  private built?: ClimbLevel;
  private clock = 0;
  /** Points to the friend while they are out of view. */
  private readonly arrow: Phaser.GameObjects.Text;
  private readonly motions = new Map<string, Motion>();
  private visible = true;
  private checkpoint = -1;
  private respawns = 0;
  /** Our Player.teleportSeq the camera has seen: a new one and it jumps there. */
  private epoch = -1;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Registers a text (design size in px) so it stays readable however small the canvas is shown. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => void,
    private readonly say: (text: string, color: string) => void,
  ) {
    this.sim = new ClimbSim(room.sessionId, (report) => room.send(Messages.MiniGameReport, report));
    const offReports = room.onMessage(ServerEvents.MiniGameFriend, (report: ClimbReport) => this.sim.receive(report, performance.now()));
    scene.events.once("shutdown", offReports);
    this.loading = scene.add
      .text(WORLD_WIDTH / 2, 90, "Đang tải hình…", { fontFamily: "sans-serif", fontSize: "16px", fontStyle: "bold", color: "#3d2c29" })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
    sized(16, this.loading);
    this.shown.push(this.loading);
    this.arrow = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: "14px", fontStyle: "bold", color: "#fdf6ec", backgroundColor: "#457b9d", padding: { x: 6, y: 3 } })
      .setScrollFactor(0)
      .setDepth(HUD_DEPTH);
    sized(14, this.arrow);
    this.shown.push(this.arrow);
    this.lasting = this.shown.length;
    this.setShown(false);
  }

  setShown(shown: boolean) {
    if (shown === this.visible) return;
    this.visible = shown;
    for (const o of this.shown) o.setVisible(shown);
    this.hideRope();
    this.checkpoint = -1;
    this.epoch = -1;
    this.respawns = this.room.state.minigame?.respawns ?? 0;
    if (shown) this.motions.clear();
    else this.takeDown();
  }

  /** The level being played. */
  private get level(): ClimbLevel {
    return getClimbLevel(this.room.state.minigame?.level) ?? CLIMB_LEVEL;
  }

  /** The pictures of the two round buttons on touch screens, once they are there. */
  get touchPictures(): TouchPictures | null {
    return ensureCourseArt(this.scene, this.level.theme) ? TOUCH_PICTURES : null;
  }

  // ---------------------------------------------------------------- Controls

  /** The keys held now; `rope` = its key was just pressed. Plays on up to this moment. */
  control(input: ClimbInput, rope: boolean) {
    this.sim.hold(input);
    this.play();
    if (rope) this.room.send(Messages.MiniGame, { action: "rope" } satisfies MiniGameMessage);
  }

  private play() {
    this.sim.update(performance.now(), this.room.state, this.room.connection.isOpen);
  }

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
    if (!this.sim.drawn(view.sessionId)) this.play(); // just arrived
    const at = this.sim.drawn(view.sessionId);
    const x = at?.x ?? player.x - MINIGAME.x;
    const y = at?.y ?? player.y - MINIGAME.y;
    let m = this.motions.get(view.sessionId);
    if (!m || Math.hypot(x - m.x, y - m.y) > 100) this.motions.set(view.sessionId, (m = { x, y, walk: 0, still: 1, falling: false, landing: 0, numberSide: 0, rising: 0 }));
    const dx = x - m.x;
    const vy = dt > 0 ? (y - m.y) / dt : 0;
    m.x = x;
    m.y = y;

    const number = this.numberOf(view.sessionId);
    const inAir = Math.abs(vy) > 30 || (!!at && !at.grounded);
    if (inAir) {
      m.falling = vy > 60 || (m.falling && vy > -30);
      m.landing = 0;
    } else {
      if (m.falling) {
        m.landing = LAND_SECONDS;
        this.dust?.explode(5, MINIGAME.x + x, MINIGAME.y + y - 3);
      }
      m.falling = false;
      m.landing = Math.max(0, m.landing - dt);
    }
    // Thrown by a spring: nothing else starts anybody upwards this fast.
    if (-vy > 330 && m.rising < 330) this.bounce(x, y);
    m.rising = -vy;
    m.still = Math.abs(dx) > 0.2 ? 0 : m.still + dt;
    m.walk = m.still < 0.1 && !inAir ? m.walk + dt : 0;

    // No jumping picture: a step held still, stretched by the speed, and squashed for a moment on landing.
    const stretch = inAir ? Math.min(1, Math.abs(vy) / 450) * 0.14 : -0.18 * (m.landing / LAND_SECONDS);
    view.body.show({ do: "walk", direction: at?.facing ?? player.direction, phase: inAir ? 0.01 : m.walk, holding: false }, dt);
    view.body.sprite.setScale(BODY_SCALE * (1 - stretch * 0.7), BODY_SCALE * (1 + stretch));
    view.container.setPosition(MINIGAME.x + x, MINIGAME.y + y - FEET_Y);
    const depth = PEOPLE_DEPTH + number;
    if (view.container.depth !== depth) view.container.setDepth(depth);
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
    const { first, second } = this.room.state.minigame;
    if (!friend || !this.sim.drawn(number === 1 ? second : first)?.grounded) return 0;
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

  update(dt: number) {
    const game = this.room.state.minigame;
    if (!this.visible || !game?.game) return;
    this.build();
    if (game.checkpoint !== this.checkpoint) {
      if (this.checkpoint >= 0 && game.checkpoint > this.checkpoint) this.say("🚩 Đã lưu điểm này!", "#2a9d8f");
      this.checkpoint = game.checkpoint;
    }
    if (game.respawns !== this.respawns) {
      if (game.respawns > this.respawns) {
        this.scene.cameras.main.fadeIn(250, 61, 44, 41);
        this.say("Ôi! Cả hai về điểm lưu", "#e76f51");
      }
      this.respawns = game.respawns;
    }
    const [a, b] = this.pair();
    if (game.rope && a && b && this.built) this.drawRope(a, b);
    else this.hideRope();
    this.animate(dt);
    this.runMachines(dt);
    this.moveCamera(dt);
    this.showSigns(dt);
    this.pointToFriend();
  }

  /** The hints for the place we are at, whole on the screen however big their letters are. */
  private showSigns(dt: number) {
    const us = this.motions.get(this.room.sessionId);
    const left = this.scene.cameras.main.scrollX;
    for (const { sign, label } of this.signs) {
      const wanted = !!us && us.x >= sign.from && us.x < sign.to;
      const step = dt / SIGN_FADE_SECONDS;
      const alpha = Math.min(1, Math.max(0, label.alpha + (wanted ? step : -step)));
      if (alpha !== label.alpha) label.setAlpha(alpha);
      if (!alpha) continue;
      const room = label.width / 2 + SIGN_MARGIN;
      label.setX(Math.max(left + room, Math.min(left + WORLD_WIDTH - room, MINIGAME.x + sign.x)));
    }
  }

  private moveCamera(dt: number) {
    const us = this.motions.get(this.room.sessionId);
    const epoch = this.room.state.players.get(this.room.sessionId)?.teleportSeq;
    if (!us || epoch === undefined) return;
    const cam = this.scene.cameras.main;
    // The area is as wide as the widest level.
    const { width } = this.level;
    const clampX = (to: number) => Math.min(cam.clampX(to), MINIGAME.x + width - WORLD_WIDTH);
    const x = MINIGAME.x + us.x - WORLD_WIDTH * CAMERA_PLACE;
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      cam.scrollX = clampX(x);
      return;
    }
    const off = x - cam.scrollX;
    const beyond = Math.sign(off) * Math.max(0, Math.abs(off) - CAMERA_REST);
    if (beyond) cam.scrollX = clampX(cam.scrollX + beyond * (1 - Math.exp(-CAMERA_PACE * dt)));
  }

  /** From waist to waist, hanging down as far as there is rope to spare. */
  private drawRope(a: Motion, b: Motion) {
    const slack = Math.sqrt(Math.max(0, CLIMB_ROPE_LENGTH ** 2 - (a.x - b.x) ** 2 - (a.y - b.y) ** 2));
    const sag = Math.min(slack * 0.35, 15);
    const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - WAIST + 4 * sag * t * (1 - t) });
    // Pieces of the same length all along the curve, however much it bends.
    const STEPS = 32;
    const lengths = [0];
    for (let i = 1, from = at(0); i <= STEPS; i++) {
      const to = at(i / STEPS);
      lengths.push(lengths[i - 1] + Math.hypot(to.x - from.x, to.y - from.y));
      from = to;
    }
    const length = lengths[STEPS];
    const count = Math.max(1, Math.ceil(length / ROPE_STEP));
    let used = 0;
    const piece = (x: number, y: number, rotation: number, stretch: number, thickness = ROPE_THICKNESS) => {
      const image = (this.rope[used] ??= this.scene.add.image(0, 0, ...ropePicture(used)).setDepth(ROPE_DEPTH));
      used++;
      image.setPosition(MINIGAME.x + x, MINIGAME.y + y).setRotation(rotation).setScale(stretch, thickness).setVisible(true);
    };
    const place = (share: number) => {
      const want = share * length;
      let i = 1;
      while (i < STEPS && lengths[i] < want) i++;
      return at((i - 1 + (want - lengths[i - 1]) / Math.max(1e-6, lengths[i] - lengths[i - 1])) / STEPS);
    };
    for (let i = 0, from = place(0); i < count && length > 1; i++) {
      const to = place((i + 1) / count);
      piece((from.x + to.x) / 2, (from.y + to.y) / 2, Math.atan2(to.y - from.y, to.x - from.x), length / count / ROPE_STEP);
      from = to;
    }
    for (const p of [a, b]) for (let i = 0; i < KNOT_PIECES; i++) piece(p.x + (i - (KNOT_PIECES - 1) / 2) * ROPE_STEP * KNOT.stretch, p.y - WAIST, 0, KNOT.stretch, KNOT.thickness);
    this.hideRope(used);
  }

  private hideRope(from = 0) {
    for (let i = from; i < this.rope.length; i++) if (this.rope[i].visible) this.rope[i].setVisible(false);
  }

  /** Waving flags, fireflies and twinkles. */
  private animate(dt: number) {
    if (!this.built) return;
    this.clock += dt;
    const wave = Math.floor(this.clock * FLAG_FPS) % FLAG_FRAMES;
    this.flags.forEach((flag, i) => {
      const [, frame] = i < this.checkpoint ? flagPicture(wave) : coursePicture("post");
      if (flag.frame.name !== frame) flag.setFrame(frame);
    });
    this.fireflies.forEach((light, i) => {
      const t = this.clock * 0.6 + i * 2.4;
      const [x, y] = FIREFLIES[i];
      light.setPosition(MINIGAME.x + x + Math.sin(t) * 16, MINIGAME.y + y + Math.sin(t * 1.7) * 10).setAlpha(0.55 + 0.45 * Math.sin(t * 2.3));
    });
    this.sparkles.forEach((light, i) => {
      const glow = Math.max(0, Math.sin(this.clock * 2.2 + i * 2.1));
      light.setAlpha(glow).setScale(0.5 + glow * 0.5);
    });
  }

  /** Somebody was thrown up from about here. */
  private bounce(x: number, y: number) {
    this.built?.springs.forEach((s, i) => {
      if (Math.abs(x - s.x - s.width / 2) > s.width / 2 + 14 || s.y - y > 70 || y > s.y + 4) return;
      this.machines.springs[i].since = 0;
      this.dust?.explode(6, MINIGAME.x + s.x + s.width / 2, MINIGAME.y + s.y - 14);
    });
  }

  /** Platforms and saws by the run's clock, doors, bridges and buttons by who stands where. */
  private runMachines(dt: number) {
    const level = this.built;
    if (!level) return;
    const { platforms, saws, springs, buttons, gates, sea } = this.machines;
    const game = this.room.state.minigame;
    const { clock } = this.sim;
    level.platforms.forEach((p, i) => {
      const at = climbMoverAt(p, clock);
      const image = platforms[i];
      const moved = image.x !== MINIGAME.x + at.x || image.y !== MINIGAME.y + at.y;
      image.setPosition(MINIGAME.x + at.x, MINIGAME.y + at.y);
      if (moved) image.setFrame(platformFrame(p.width, Math.floor(this.clock * WHEEL_FPS) % FRAMES));
    });
    level.saws.forEach((s, i) => {
      const at = climbMoverAt(s, clock);
      saws[i].setPosition(MINIGAME.x + at.x, MINIGAME.y + at.y).setFrame(`saw${Math.floor(this.clock * SAW_FPS) % FRAMES}`);
    });
    for (const spring of springs) {
      if (spring.since < 0) continue;
      const frame = Math.floor(spring.since * SPRING_FPS);
      spring.since = frame < FRAMES ? spring.since + dt : -1;
      spring.image.setFrame(frame < FRAMES ? `spring${frame}` : "spring");
    }
    const people = this.pair();
    buttons.forEach((image, i) => {
      const frame = people.some((p) => p && isOnClimbButton(level, i, p)) ? "button-down" : "button";
      if (image.frame.name !== frame) image.setFrame(frame);
    });
    level.gates.forEach((g, i) => {
      const gate = gates[i];
      const wanted = isClimbGateOpen(game.gates, i) ? 1 : 0;
      if (gate.open === wanted) return;
      // Straight there when the level has just been put up.
      gate.open = gate.open < 0 || Math.abs(wanted - gate.open) < 0.01 ? wanted : gate.open + (wanted - gate.open) * (1 - Math.exp(-GATE_PACE * dt));
      if (g.kind === "door") gate.images.forEach((image, n) => image.setY(MINIGAME.y + g.y + n * DOOR_PIECE + gate.open * g.height));
      else for (const image of gate.images) image.setAlpha(BRIDGE_AWAY + (1 - BRIDGE_AWAY) * gate.open).setY(MINIGAME.y + g.y + (1 - gate.open) * 10);
    });
    const wave = `water${Math.floor(this.clock * 2) % 2}`;
    for (const water of sea) if (water.frame.name !== wave) water.setFrame(wave);

    if (!game.finished) this.cheering = -1;
    else if (this.cheering < 0) this.cheer(level);
    if (this.cheering >= 0) {
      this.cheering += dt;
      const frame = Math.floor(this.cheering * CUP_FPS);
      this.cup?.setFrame(frame < FRAMES * 3 ? `cup${frame % FRAMES}` : "cup");
    }
  }

  /** Both are at the cup. */
  private cheer({ flag }: ClimbLevel) {
    this.cheering = 0;
    for (const dx of [-150, 0, 150]) this.confetti?.explode(40, MINIGAME.x + flag.x + dx, MINIGAME.y + flag.y - 90);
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

  /** Puts up the level being played, as soon as its pictures are there. */
  private build() {
    const { level } = this;
    const following = this.room.state.minigame.finished ? nextClimbLevel(level.id) : undefined;
    if (following) ensureCourseArt(this.scene, following.theme); // no waiting after "Màn tiếp theo"
    if (this.built === level) return;
    if (this.built) this.takeDown();
    const ready = ensureCourseArt(this.scene, level.theme);
    this.loading.setVisible(!ready);
    if (!ready) return;
    this.built = level;
    const theme = (name: string) => themePicture(level.theme, name);
    this.buildScenery(level.theme);
    for (const [name, x, y, scale] of decorOf(level)) this.picture(theme(name), x, y, DECOR_DEPTH, scale).setOrigin(0.5, 1);
    buildGround(this.scene, level);
    level.solids.forEach((s, i) => {
      if (isGround(s)) return void this.picture(groundPicture(level, i), s.x, s.y, GROUND_DEPTH);
      if (s.height === BOX) {
        for (let x = s.x; x < s.x + s.width; x += BOX) this.picture(coursePicture("box"), x, s.y, GROUND_DEPTH).setDisplaySize(BOX, BOX);
        return;
      }
      const end = s.x + s.width - LEDGE;
      for (let x = s.x + LEDGE; x < end; x += LEDGE) this.picture(theme("ledge1"), Math.min(x, end - LEDGE), s.y, GROUND_DEPTH);
      this.picture(theme("ledge0"), s.x, s.y, GROUND_DEPTH);
      this.picture(theme("ledge2"), end, s.y, GROUND_DEPTH);
    });
    for (const r of level.spikes) {
      const count = Math.floor((r.width + 2) / SPIKE.width);
      const left = r.x + Math.round((r.width - count * SPIKE.width) / 2);
      for (let i = 0; i < count; i++) this.picture(coursePicture("spike"), left + i * SPIKE.width, r.y + r.height - SPIKE.height, SPIKES_DEPTH);
      if (level.theme === "beach") this.machines.sea.push(this.addSea(r.x, r.width));
    }
    for (const { x, y } of level.checkpoints) this.flags.push(this.picture(coursePicture("post"), x - POLE_X, y, GROUND_DEPTH + 1).setOrigin(0, 1));
    this.picture(coursePicture("start"), level.spawn.x - 74, level.spawn.y, GROUND_DEPTH + 1).setOrigin(0, 1);
    const { flag } = level;
    this.cup = this.picture(coursePicture("cup"), flag.x, flag.y, GROUND_DEPTH + 1).setOrigin(0.5, 1);
    for (const [x, y] of CUP_SPARKLES) this.sparkles.push(this.picture(extraPicture("sparkle"), flag.x + x, flag.y + y, LIGHTS_DEPTH, 1).setOrigin(0.5).setAlpha(0));
    if (level.theme === "meadow") for (const [x, y] of FIREFLIES) this.fireflies.push(this.picture(extraPicture("glow"), x, y, LIGHTS_DEPTH, 0.7).setOrigin(0.5));
    this.buildMachines(level);
    this.buildParticles(level.theme);
    for (const sign of level.signs) this.addSign(sign);
  }

  /** The level is over, or the players have left. */
  private takeDown() {
    for (const o of this.shown.splice(this.lasting)) o.destroy();
    const { machines } = this;
    for (const list of [this.flags, this.fireflies, this.sparkles, this.signs, ...Object.values(machines)]) list.length = 0;
    this.cup = this.dust = this.confetti = undefined;
    this.cheering = -1;
    this.checkpoint = -1;
    if (this.built) removeGround(this.scene, this.built);
    this.built = undefined;
  }

  private buildMachines(level: ClimbLevel) {
    const { platforms, saws, springs, buttons, gates } = this.machines;
    for (const p of level.platforms) {
      const length = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y);
      const links = Math.round(length / TRACK_STEP);
      for (let i = 0; i <= links; i++) {
        const k = i / links;
        this.picture(coursePicture("chain"), p.from.x + (p.to.x - p.from.x) * k + p.width / 2, p.from.y + (p.to.y - p.from.y) * k + 8, DECOR_DEPTH + 1).setOrigin(0.5);
      }
      platforms.push(this.picture(["climb-course", platformFrame(p.width, 0)], p.from.x, p.from.y, GROUND_DEPTH + 2));
    }
    for (const s of level.saws) {
      // One that hangs over a pit stands on a chain.
      if (!s.travel) for (let y = s.from.y; y < MINIGAME.height; y += 12) this.picture(coursePicture("chain"), s.from.x, y, MACHINE_DEPTH - 1).setOrigin(0.5);
      saws.push(this.picture(coursePicture("saw0"), s.from.x, s.from.y, MACHINE_DEPTH, 1).setOrigin(0.5).setDisplaySize(s.radius * 2 + 8, s.radius * 2 + 8));
    }
    for (const s of level.springs) springs.push({ image: this.picture(coursePicture("spring"), s.x + s.width / 2, s.y, GROUND_DEPTH + 1).setOrigin(0.5, 1), since: -1 });
    for (const b of level.buttons) buttons.push(this.picture(coursePicture("button"), b.x, b.y, GROUND_DEPTH + 1, 3).setOrigin(0.5, 1));
    for (const g of level.gates) {
      const images =
        g.kind === "bridge"
          ? [this.picture(coursePicture("bridge"), g.x, g.y, GROUND_DEPTH + 1)]
          : // The last piece reaches into the ground.
            Array.from({ length: Math.ceil(g.height / DOOR_PIECE) }, (_, n) => this.picture(coursePicture("door"), g.x, g.y + n * DOOR_PIECE, MACHINE_DEPTH));
      gates.push({ images, open: -1 });
    }
  }

  private addSea(x: number, width: number): Phaser.GameObjects.TileSprite {
    const water = this.scene.add
      .tileSprite(MINIGAME.x + x, MINIGAME.y + MINIGAME.height - SEA.height, width, SEA.height, ...themePicture("beach", "water0"))
      .setOrigin(0)
      .setTileScale(COURSE_SCALE)
      .setDepth(SEA.depth)
      .setAlpha(SEA.alpha)
      .setVisible(this.visible);
    this.shown.push(water);
    return water;
  }

  private buildParticles(theme: ClimbTheme) {
    const [key] = coursePicture("dust");
    const emitter = (config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth: number) => {
      const made = this.scene.add.particles(0, 0, key, config).setDepth(depth).setVisible(this.visible);
      this.shown.push(made);
      return made;
    };
    this.dust = emitter({ frame: "dust", emitting: false, lifespan: 380, speedX: { min: -70, max: 70 }, speedY: { min: -45, max: -5 }, scale: { start: 1, end: 0.2 }, alpha: { start: 0.75, end: 0 } }, PEOPLE_DEPTH - 1);
    const colours = Array.from({ length: 6 }, (_, i) => `confetti${i}`);
    this.confetti = emitter(
      { frame: colours, emitting: false, lifespan: { min: 2200, max: 3800 }, speed: { min: 140, max: 430 }, angle: { min: 225, max: 315 }, gravityY: 260, rotate: { min: 0, max: 720 }, scale: { min: 1.5, max: 2.6 } },
      ROPE_DEPTH + 10,
    );
    const air = AIR[theme];
    if (!air) return;
    const [slow, fast] = air.fall;
    const lifespan = (MINIGAME.height / slow) * 1000;
    emitter(
      {
        frame: air.frames,
        x: { min: 0, max: WORLD_WIDTH + 200 },
        y: -10,
        speedX: { min: air.drift[0], max: air.drift[1] },
        speedY: { min: slow, max: fast },
        scale: { min: air.scale[0], max: air.scale[1] },
        rotate: { min: 0, max: 360 },
        alpha: 0.85,
        lifespan,
        frequency: air.every,
        advance: lifespan,
      },
      LIGHTS_DEPTH,
    ).setScrollFactor(0);
  }

  /** Its top-left corner at (x, y) of the course. */
  private picture(picture: readonly [string, string], x: number, y: number, depth: number, scale = COURSE_SCALE): Phaser.GameObjects.Image {
    const image = this.scene.add.image(MINIGAME.x + x, MINIGAME.y + y, ...picture).setOrigin(0).setScale(scale).setDepth(depth).setVisible(this.visible);
    this.shown.push(image);
    return image;
  }

  /**
   * Fixed to the screen, what is further away moving slower. Each strip ends where the one in front covers everything,
   * so hardly a pixel is painted twice: that is what weak phones pay for.
   */
  private buildScenery(theme: ClimbTheme) {
    themeStrips(theme).forEach(([name, row], i) => {
      const factor = SCENERY_PACE[name];
      // Rows of the 288x208 background, whose last row is at the bottom of the view; "top" hangs from its upper edge.
      const y = name === "top" ? 0 : MINIGAME.height - (208 - row) * SCENERY_SCALE;
      this.picture(themePicture(theme, name), 0, y, SKY_DEPTH + i, SCENERY_SCALE).setScrollFactor(factor, 1).setX(MINIGAME.x * factor);
    });
  }

  private addSign(sign: ClimbSign) {
    const label = this.scene.add
      .text(MINIGAME.x + sign.x, MINIGAME.y + sign.y, sign.text, {
        fontFamily: "sans-serif",
        fontSize: "13px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecf0",
        align: "center",
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5)
      .setDepth(SIGN_DEPTH)
      .setAlpha(0);
    this.sized(13, label);
    this.shown.push(label);
    this.signs.push({ sign, label });
  }
}
