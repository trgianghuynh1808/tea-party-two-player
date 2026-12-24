import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  DOCK,
  FISH,
  FISH_TURN_SECONDS,
  HOOK_SPEED,
  POND,
  POND_EXIT_ZONE,
  TIER_LABELS,
  WATER,
  fishMouth,
  getFish,
  rodLineColor,
} from "@boba/shared";
import type { BobaShopState, Fish as FishState, Player } from "@boba/shared/schema";
import { Ticker, gfx, graphicsLevel, type GraphicsLevel } from "../graphics";
import { isTouchDevice } from "../input/TouchControls";
import { FEET_Y } from "./characterArt";
import { FISH_ART, FISH_SWIM_FRAMES, ROD_ART, ROD_SCALE, VIP_SPRITES, VIP_SWIM_FRAMES } from "./pondArt";
import { POND_BACKGROUND, POND_FLOAT, POND_HOOK, POND_SCENERY, type SceneryItem } from "./pondScenery";

/** Phones have no Space key, and only this much fits between the profile chip and the weather. */
const POND_HOW_TO_TOUCH = "Thả câu · giữ để kéo";

/** Same breakpoint as the compact layout in style.css: the enlarged casting sign hangs in the water below this world y,
 *  clear of the players on the dock and their names. */
const COMPACT = window.matchMedia("(max-height: 560px), (max-width: 820px)");
const COMPACT_HOW_TO_TOP = 184;

const GROUND_DEPTH = -1000;
/** Loose scenery on the bottom stays below the fish (whose depth is their y, always positive), so it never hides one. */
const BOTTOM_DEPTH = -990;
const SIGN_DEPTH = -949;
/** Lily pads and glints on the water line: above every fish (depth = y <= WATER.bottom), below the lines. */
const SURFACE_DEPTH = 700;
/** Lines + hooks: always readable, above fish and players, below the HUD. */
const LINE_DEPTH = 8000;

const VIP_SWIM_FPS = 6;

const swimTexture = (species: string) => `fish_${species}_swim`;
const swimAnim = (species: string) => `${species}-swim`;
/** Tail beats follow the species' swim speed (40..118 px/s): about 7 to 14 frames per second. */
const swimFps = (speed: number) => 4 + speed / 12;
/** A hooked fish beats its tail this much faster. */
const HOOKED_SWIM_RATE = 2.2;
/** Seconds to swing onto (or off) the hook. */
const HANG_S = 0.25;
/** A fish that shook the hook off: how long it is startled, how far it darts away, how hard it shakes, its tail beat. */
const DODGE_S = 0.7;
const DODGE_PX = 16;
const DODGE_ANGLE = 0.4;
const DODGE_SWIM_RATE = 3;
/** Side by side "Hụt!" texts of fish missed within this many seconds are stacked. */
const MISS_STACK_S = 0.5;

const rodTexture = (level: number, bent: boolean) => `rod_${level}${bent ? "_bent" : ""}`;
const rodArt = (level: number) => ROD_ART[level] ?? ROD_ART[1];
/** Where the rod is held when the player's hands are unknown, from their position. */
const HAND_FALLBACK = { x: -11, y: FEET_Y - 25 };
/** The float sits this far under WATER.top, on the water line of the background. */
const FLOAT_DY = 14;
/** Straight pieces used to draw the slack line between the rod and the float. */
const LINE_STEPS = 10;

/** Load every fish strip, the pond's scenery and the rods (call from the scene's preload). */
export function preloadPondTextures(scene: Phaser.Scene) {
  for (const [id, { frame }] of Object.entries(VIP_SPRITES)) {
    scene.load.spritesheet(swimTexture(id), `assets/fish/${id}_swim.png`, { frameWidth: frame.width, frameHeight: frame.height });
  }
  for (const [id, { frameWidth, frameHeight }] of Object.entries(FISH_ART)) {
    scene.load.spritesheet(swimTexture(id), `assets/fish/${id}_swim.png`, { frameWidth, frameHeight });
  }
  for (const level of Object.keys(ROD_ART).map(Number)) {
    scene.load.image(rodTexture(level, false), `assets/rod/rod-${level}.png`);
    scene.load.image(rodTexture(level, true), `assets/rod/rod-${level}-bent.png`);
  }
  scene.load.image(POND_BACKGROUND.key, POND_BACKGROUND.file);
  scene.load.image(POND_HOOK.key, POND_HOOK.file);
  scene.load.spritesheet(POND_FLOAT.key, POND_FLOAT.file, { frameWidth: POND_FLOAT.frameWidth, frameHeight: POND_FLOAT.frameHeight });
  const queued = new Set<string>(); // several items share one picture
  for (const { key, file, sheet } of POND_SCENERY) {
    if (queued.has(key)) continue;
    queued.add(key);
    if (sheet) scene.load.spritesheet(key, file, { frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight });
    else scene.load.image(key, file);
  }
}

/** One player's rod as drawn (e2e). `texture`: "rod_<level>" or "rod_<level>_bent", null when none is shown. */
export interface PondRodInfo {
  visible: boolean;
  lineColor: number;
  texture: string | null;
  bent: boolean;
}

/** The pond as drawn (e2e). `texture`: "fish_<species>_swim", null when the picture is missing; `frame`: index in it. */
export interface PondRenderInfo {
  hookY: number | null;
  /** `x`, `y`: centre of the drawn body; `mouth`: where its mouth is drawn (null for a VIP); `dodging`: shaking a hook off. */
  fish: {
    id: string;
    x: number;
    y: number;
    mouth: { x: number; y: number } | null;
    dodging: boolean;
    species: string;
    texture: string | null;
    frame: number;
  }[];
  biteFx: number;
  /** "Hụt!" effects so far. */
  missFx: number;
}

interface FishView {
  state: FishState;
  container: Phaser.GameObjects.Container;
  /** Holds the fish itself (picture or plain shape), so it can be moved against the hook. */
  shape: Phaser.GameObjects.Container;
  /** The mouth from the body's centre, nose to the right. */
  mouth: { x: number; y: number };
  /** Where the body was from the hook when it was caught: it glides from there until its mouth is on the hook. */
  caughtFrom: { x: number; y: number };
  /** state.hooked of the previous frame. */
  wasHooked: boolean;
  /** Last state.missSeq shown, seconds left of the dodge and the side it darts to. */
  missSeq: number;
  dodge: number;
  dodgeSide: 1 | -1;
  /** The swimming body; undefined while its picture is missing (a plain shape is shown instead). */
  body?: Phaser.GameObjects.Sprite;
  /** Predicted position: swum forward every frame, pulled to the schema's FISH_SYNC_SECONDS updates. */
  x: number;
  y: number;
  /** Swim speed (px/s, from the species) used to predict x between the schema's updates. */
  speed: number;
  vip: boolean;
  /** Displayed size of the body. */
  length: number;
  height: number;
  /** How far above the fish's centre its name is. */
  labelUp: number;
  /** -1 facing left .. 1 facing right; passes through the values between while the fish turns around. */
  turn: number;
  /** 0 swimming .. 1 hanging from the hook by its mouth. */
  hang: number;
  /** Name label shown with every fish so both players can shout about them. */
  label: Phaser.GameObjects.Text;
}

/** What one player holds and has in the water. Made at their first cast, then only shown and hidden. */
interface AnglerView {
  rod: Phaser.GameObjects.Image;
  float: Phaser.GameObjects.Image;
  hook: Phaser.GameObjects.Image;
  /** Whether the hook is out now (rod, line, float and hook drawn). */
  out: boolean;
  /** Side the rod points to: the side of the body the hands are on. */
  side: 1 | -1;
  /** Predicted hook y, drawn instead of the schema's patchy value (see predictHookY). */
  hookY: number;
  /** hookState / hookX the prediction runs for: a change means a new cast, so it restarts. */
  castState: string;
  castX: number;
  /** Last hookState seen: a switch to "reel" means a fish bit, which fires the splash effect. */
  lastState: string;
}

interface SceneryView {
  item: SceneryItem;
  img: Phaser.GameObjects.Image;
  /** Share of a cycle this piece is ahead, so neighbours don't move together. */
  phase: number;
}

/**
 * The fishing pond's interior, a cutaway view: the background picture (dock, water, bottom) with loose
 * scenery moving on it (pondScenery.ts), the fish synced in state.fish (swim strips, swum forward
 * between the schema's 100 ms updates and pulled back to them) and every player's rod, line, float and
 * hook (drawn from the angler's rendered position, the hook's y predicted between patches the same way).
 * Any picture that failed to load is replaced by a plain shape: fishing never depends on the art.
 */
export class PondView {
  private readonly fishViews = new Map<string, FishView>();
  private readonly anglers = new Map<string, AnglerView>();
  private readonly lines: Phaser.GameObjects.Graphics;
  /** Whether the last `drawLines` left strokes on `lines` (an empty Graphics needs no clear next frame). */
  private linesDrawn = false;
  /** How many bite effects have fired since the view was created (read by the e2e hook). */
  private biteFxCount = 0;
  private missFxCount = 0;
  /** `time` of the last "Hụt!" and how many are stacked under it. */
  private lastMissAt = -1;
  private missStack = 0;
  private readonly scenery: SceneryView[] = [];
  private readonly sceneryTick = new Ticker();
  /** Graphics level the scenery was last set up for. */
  private sceneryLevel?: GraphicsLevel;
  /** Background and signs, only kept to be destroyed with the view. */
  private readonly ground: Phaser.GameObjects.GameObject[] = [];
  private readonly unsubscribers: (() => void)[] = [];
  /** The sign telling how to cast; phones hide it during a session (the action button says the same). */
  private howTo!: Phaser.GameObjects.Text;
  private time = 0;
  /** Seconds since the previous frame, for `drawAngler`. */
  private dt = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Where each player's sprite is drawn this frame (already interpolated by ShopScene) and where its hands are; the
     *  rod and line follow it so they don't lag a patch behind the walking angler. Falls back to the schema. */
    private readonly playerPos: (id: string) => { x: number; y: number; hand?: { x: number; y: number } } | undefined,
    /** Keeps a text readable on phones; `px` = its design size. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => unknown,
  ) {
    // Pixel-art sprites: nearest-neighbour scaling keeps them crisp (text stays smooth).
    for (const key of [
      ...FISH.map((f) => swimTexture(f.id)),
      ...Object.keys(ROD_ART).flatMap((level) => [rodTexture(Number(level), false), rodTexture(Number(level), true)]),
      ...[POND_BACKGROUND, POND_FLOAT, POND_HOOK, ...POND_SCENERY].map((image) => image.key),
    ]) {
      if (this.scene.textures.exists(key)) this.scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }

    this.createGround();
    this.createScenery();
    this.createSigns();
    this.lines = this.scene.add.graphics().setDepth(LINE_DEPTH);

    const $ = Callbacks.get(room);
    this.unsubscribers.push(
      $.onAdd("fish", (fish) => {
        const existing = this.fishViews.get(fish.id);
        if (existing) return; // Colyseus may replay the same add on reconnect
        this.fishViews.set(fish.id, this.createFishView(fish));
      }),
      $.onRemove("fish", (fish) => this.removeFishView(fish.id)),
      $.onRemove("players", (_player, id) => this.removeAngler(id)),
    );
  }

  /** Swim the fish and sink the hooks between the schema's patches, then draw everyone's lines. */
  update(dt: number) {
    this.time += dt;
    this.updateScenery(dt);
    this.howTo.setVisible(!COMPACT.matches || this.room.state.fishPhase !== "fishing");

    // Fish: swim on our own between the schema's FISH_SYNC_SECONDS updates (speed * dir, bounced at
    // the water's edges like the server's updateFishing), then pull gently towards the server's
    // position so prediction errors never pile up. A hooked fish rides the hook: follow the schema.
    const pull = Math.min(1, dt * 8);
    for (const view of this.fishViews.values()) {
      // ">" and not "!==": an older server does not send missSeq at all.
      if (view.state.missSeq > view.missSeq) {
        view.missSeq = view.state.missSeq;
        this.startDodge(view);
      }
      if (view.state.hooked) {
        if (!view.wasHooked) {
          // The body as drawn, seen from the hook in the container's mirrored space.
          const { container } = view;
          view.caughtFrom = { x: (container.x - view.state.x) / container.scaleX, y: container.y - view.state.y };
          view.dodge = 0;
        }
        // An ordinary fish's body glides to the hook inside its container (poseFish); a VIP glides as a whole.
        const glide = view.vip ? Math.min(1, dt * 12) : 1;
        view.x += (view.state.x - view.x) * glide;
        view.y += (view.state.y - view.y) * glide;
      } else {
        view.x += view.state.dir * view.speed * dt;
        if (view.x <= WATER.left) view.x = WATER.left;
        else if (view.x >= WATER.right) view.x = WATER.right;
        view.x += (view.state.x - view.x) * pull;
        view.y += (view.state.y - view.y) * pull;
        view.caughtFrom = { x: 0, y: 0 };
      }
      view.wasHooked = view.state.hooked;
      this.poseFish(view, dt);
    }
    this.drawLines(dt);
  }

  /** Resume after the pond was off-screen without replaying prediction or bite effects from that time. */
  resumeFromState() {
    for (const view of this.fishViews.values()) {
      view.x = view.state.x;
      view.y = view.state.y;
      view.wasHooked = view.state.hooked;
      view.caughtFrom = { x: 0, y: 0 };
      view.missSeq = view.state.missSeq ?? 0;
      view.dodge = 0;
    }
    this.room.state.players.forEach((player, id) => {
      const angler = this.anglers.get(id) ?? (player.hookState ? this.createAngler() : undefined);
      if (!angler) return;
      this.anglers.set(id, angler);
      angler.castState = "";
      angler.lastState = player.hookState;
    });
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
    for (const id of [...this.fishViews.keys()]) this.removeFishView(id);
    for (const id of [...this.anglers.keys()]) this.removeAngler(id);
    this.scenery.forEach(({ img }) => img.destroy());
    this.ground.forEach((o) => o.destroy());
    this.lines.destroy();
  }

  // ---------------------------------------------------------------- Background, scenery and signs

  private createGround() {
    if (this.scene.textures.exists(POND_BACKGROUND.key)) {
      this.ground.push(this.scene.add.image(POND.x, POND.y, POND_BACKGROUND.key).setOrigin(0).setDepth(GROUND_DEPTH));
      return;
    }
    // No picture: plain areas, enough to see where to stand, where the water is and where the exit is.
    const g = this.scene.add.graphics().setDepth(GROUND_DEPTH);
    g.fillStyle(0x5c9a2c).fillRect(POND.x, POND.y, POND.width, POND.height);
    g.fillStyle(0x3a90b7).fillRect(WATER.left, WATER.top, WATER.right - WATER.left, WATER.bottom - WATER.top);
    g.fillStyle(0x9c7457).fillRect(DOCK.left, DOCK.top, DOCK.right - DOCK.left, DOCK.bottom - DOCK.top);
    const mat = POND_EXIT_ZONE;
    g.fillStyle(0x457b9d).fillRect(mat.left, mat.top, mat.right - mat.left, mat.bottom - mat.top);
    this.ground.push(g);
  }

  private createScenery() {
    POND_SCENERY.forEach((item, i) => {
      if (!this.scene.textures.exists(item.key)) return;
      const img = this.scene.add
        .image(POND.x + item.x, POND.y + item.y, item.key)
        .setOrigin(item.originX, item.originY)
        .setScale(item.scale)
        .setDepth(item.layer === "bottom" ? BOTTOM_DEPTH : SURFACE_DEPTH);
      this.scenery.push({ item, img, phase: (i * 0.37) % 1 });
    });
  }

  /** Bubbles and glints come and go, the plants stay whatever the level. */
  private applySceneryLevel() {
    const { pondExtras } = gfx();
    let extras = 0;
    for (const { item, img } of this.scenery) {
      const extra = item.motion === "rise" || item.key === "pond_glint";
      // Spread evenly over the pond: every second one at 0.5.
      img.setVisible(!extra || Math.floor(++extras * pondExtras) > Math.floor((extras - 1) * pondExtras));
    }
  }

  private updateScenery(dt: number) {
    const changed = this.sceneryLevel !== graphicsLevel();
    if (changed) {
      this.sceneryLevel = graphicsLevel();
      this.applySceneryLevel();
    }
    // A still background keeps the pose it has when the level changes.
    if (!this.sceneryTick.due(dt, gfx().backgroundFps) && !changed) return;
    for (const { item, img, phase } of this.scenery) {
      const cycle = this.time / item.period + phase;
      const wave = Math.sin(cycle * Math.PI * 2);
      if (item.motion === "sway") {
        img.setAngle(wave * item.amplitude);
      } else if (item.motion === "drift") {
        img.x = POND.x + item.x + wave * item.amplitude;
      } else if (item.motion === "rise") {
        const risen = cycle % 1;
        img.y = POND.y + item.y - risen * item.amplitude;
        img.setAlpha(Math.min(1, risen * 6, (1 - risen) * 6));
      } else if (item.sheet) {
        const { frames, fps } = item.sheet;
        img.setFrame(Math.floor(this.time * fps + phase * frames) % frames, false, false);
      }
    }
  }

  private createSigns() {
    const mat = POND_EXIT_ZONE;
    const exit = this.scene.add
      .text(mat.right + 14, (mat.top + mat.bottom) / 2, "⬅ Ra về", {
        fontFamily: "sans-serif",
        fontSize: "13px",
        fontStyle: "bold",
        color: "#fdf6ec",
        backgroundColor: "#3d2c29cc",
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0, 0.5)
      .setDepth(SIGN_DEPTH);
    const howTo = this.scene.add
      .text((DOCK.left + DOCK.right) / 2, DOCK.top - 8, isTouchDevice() ? POND_HOW_TO_TOUCH : "Đứng trên bờ · Space: thả câu, giữ để kéo", {
        fontFamily: "sans-serif",
        fontSize: "12px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecd9",
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(SIGN_DEPTH);
    if (COMPACT.matches) howTo.setOrigin(0.5, 0).setY(COMPACT_HOW_TO_TOP);
    this.howTo = howTo;
    this.ground.push(exit, howTo);
    this.sized(13, exit);
    this.sized(12, howTo);
  }

  // ---------------------------------------------------------------- Fish (one sprite per schema Fish)

  private createFishView(fish: FishState): FishView {
    const { species } = fish;
    const def = getFish(species);
    const vip = def?.vip === true;
    const tier = def?.tier ?? "common";
    const speed = def?.speed ?? 0;
    const container = this.scene.add.container(fish.x, fish.y).setDepth(fish.y);
    const vipSprite = VIP_SPRITES[species];
    const art = FISH_ART[species];
    const shape = this.scene.add.container(0, 0);
    let length = 52;
    let height = 24;
    let body: Phaser.GameObjects.Sprite | undefined;
    if ((vipSprite || art) && this.scene.textures.exists(swimTexture(species))) {
      if (vipSprite) {
        // A VIP (mermaid / merman) has a soft pulsing glow behind.
        const glow = this.scene.add.ellipse(0, 0, vipSprite.height * 1.1, vipSprite.height * 1.1, 0xe9c9ff, 0.35);
        const pulse = this.scene.tweens.add({ targets: glow, alpha: 0.12, scale: 1.18, duration: 900, yoyo: true, repeat: -1 });
        container.once("destroy", () => pulse.remove());
        container.add(glow);
      }
      const anim = swimAnim(species);
      if (!this.scene.anims.exists(anim)) {
        const end = (vipSprite ? VIP_SWIM_FRAMES : FISH_SWIM_FRAMES) - 1;
        this.scene.anims.create({
          key: anim,
          frames: this.scene.anims.generateFrameNumbers(swimTexture(species), { start: 0, end }),
          frameRate: vipSprite ? VIP_SWIM_FPS : swimFps(speed),
          repeat: -1,
        });
      }
      body = this.scene.add.sprite(0, 0, swimTexture(species));
      body.setScale(vipSprite ? vipSprite.height / vipSprite.frame.height : art.scale).play(anim);
      length = body.displayWidth;
      height = body.displayHeight;
      shape.add(body);
    } else {
      // The picture is missing: a plain fish, so it can still be seen and caught.
      shape.add([
        this.scene.add.triangle(-length / 2, 0, 0, 0, 0, height, 14, height / 2, 0xf4a261),
        this.scene.add.ellipse(0, 0, length * 0.8, height, 0xf4a261).setStrokeStyle(2, 0x3d2c29, 0.6),
      ]);
    }

    container.add(shape);

    // Every fish wears its (small) name so both players see what is in the pond; rare and
    // better also show their tier.
    const rare = tier === "rare" || tier === "epic" || tier === "mythic";
    const name = def?.name ?? species;
    const label = this.scene.add
      .text(0, 0, vip ? `${def?.emoji ?? "🧜"} ${name} · ${TIER_LABELS[tier]}` : rare ? `${name} · ${TIER_LABELS[tier]}` : name, {
        fontFamily: "sans-serif",
        fontSize: vip ? "11px" : "9px",
        fontStyle: "bold",
        color: vip ? "#7a4b00" : "#3d2c29",
        backgroundColor: vip ? "#ffd84dee" : "#fdf6eccc",
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5)
      .setDepth(LINE_DEPTH - 2);
    this.sized(vip ? 11 : 9, label);
    // The strips have a few empty px above the body, so an ordinary fish's label sits close to its frame.
    const labelUp = vip ? height + 8 : height / 2 + 5;
    const turn = fish.dir >= 0 ? 1 : -1;
    return {
      state: fish,
      container,
      shape,
      mouth: (body && fishMouth(species)) || { x: length * 0.4, y: 0 },
      caughtFrom: { x: 0, y: 0 },
      wasHooked: fish.hooked,
      missSeq: fish.missSeq ?? 0,
      dodge: 0,
      dodgeSide: 1,
      body,
      x: fish.x,
      y: fish.y,
      speed,
      vip,
      length,
      height,
      labelUp,
      turn,
      hang: 0,
      label,
    };
  }

  /** A hook touched this fish but did not catch it: the fish darts away shaking, and "Hụt!" pops up beside that hook. */
  private startDodge(view: FishView) {
    const player = this.room.state.players.get(view.state.missBy);
    const hookX = player?.hookX ?? view.x;
    const angler = this.anglers.get(view.state.missBy);
    const hookY = angler?.out ? angler.hookY : (player?.hookY ?? view.y);
    view.dodge = DODGE_S;
    view.dodgeSide = view.x === hookX ? (view.state.dir >= 0 ? 1 : -1) : view.x > hookX ? 1 : -1;
    this.spawnMissFx(hookX, hookY);
  }

  /** Place a fish: nose first where it swims, or hanging from the hook by its mouth and struggling. VIPs stay upright. */
  private poseFish(view: FishView, dt: number) {
    const dir = view.state.dir >= 0 ? 1 : -1;
    const fighting = view.state.hooked && !view.vip;
    view.turn = Phaser.Math.Clamp(view.turn + (dir * 2 * dt) / FISH_TURN_SECONDS, -1, 1);
    view.hang = Phaser.Math.Clamp(view.hang + ((fighting ? 1 : -1) * dt) / HANG_S, 0, 1);
    // Never edge-on: the fish would vanish for a frame.
    const flip = Math.abs(view.turn) < 0.2 ? 0.2 * dir : view.turn;

    // Hanging: straight down, or tilted as far as the depth left under the hook allows.
    let angle = 0;
    if (view.hang > 0) {
      const room = Phaser.Math.Clamp((WATER.bottom - view.y) / view.length, 0, 1);
      angle = view.hang * (Math.asin(room) + Math.sin(this.time * 24) * 0.13);
    }
    // Dodging: a quick dart away from the hook, easing back while the body shakes.
    view.dodge = Math.max(0, view.dodge - dt);
    const startled = view.dodge / DODGE_S;
    const dart = view.dodgeSide * DODGE_PX * startled * Math.min(1, (1 - startled) * 6);
    const shake = Math.sin(this.time * 45) * DODGE_ANGLE * startled;
    view.container
      .setPosition(view.x + dart, view.y)
      .setDepth(view.y)
      .setScale(flip, 1)
      .setRotation(-dir * angle + shake);
    // From where the body was when it was caught to where its mouth sits on the hook.
    const { hang, caughtFrom, mouth } = view;
    if (!view.vip) view.shape.setPosition(caughtFrom.x * (1 - hang) - mouth.x * hang, caughtFrom.y * (1 - hang) - mouth.y * hang);
    if (view.body) view.body.anims.timeScale = fighting ? HOOKED_SWIM_RATE : view.dodge > 0 ? DODGE_SWIM_RATE : 1;

    // The name: above a swimming fish (enlarged on phones it grows upwards, not over the fish), beside
    // a hanging one so the line and the hook stay clear.
    const { label } = view;
    const above = view.y - view.labelUp - Math.max(0, label.height / 2 - 8);
    const beside = view.y + (Math.sin(angle) * view.length) / 2;
    const besideX = view.x + dir * (view.height / 2 + label.width / 2 + 8);
    const half = label.width / 2 + 2;
    label.setPosition(
      Phaser.Math.Clamp(view.x + (besideX - view.x) * view.hang, POND.x + half, POND.x + POND.width - half),
      above + (beside - above) * view.hang,
    );
  }

  /** The fish name labels on screen (e2e). */
  fishLabels(): Phaser.GameObjects.Text[] {
    return [...this.fishViews.values()].map((view) => view.label);
  }

  private removeFishView(id: string) {
    const view = this.fishViews.get(id);
    if (!view) return;
    view.container.destroy();
    view.label.destroy();
    this.fishViews.delete(id);
  }

  // ---------------------------------------------------------------- Rods, lines, floats and hooks

  private createAngler(): AnglerView {
    return {
      rod: this.scene.add.image(0, 0, rodTexture(1, false)).setVisible(false),
      float: this.scene.add.image(0, 0, POND_FLOAT.key).setScale(POND_FLOAT.scale).setDepth(LINE_DEPTH).setVisible(false),
      hook: this.scene.add
        .image(0, 0, POND_HOOK.key)
        .setOrigin(POND_HOOK.originX, POND_HOOK.originY)
        .setScale(POND_HOOK.scale)
        .setDepth(LINE_DEPTH)
        .setVisible(false),
      out: false,
      side: -1,
      hookY: 0,
      castState: "",
      castX: 0,
      lastState: "",
    };
  }

  private removeAngler(id: string) {
    const angler = this.anglers.get(id);
    if (!angler) return;
    angler.rod.destroy();
    angler.float.destroy();
    angler.hook.destroy();
    this.anglers.delete(id);
  }

  private drawLines(dt: number) {
    if (this.linesDrawn) {
      this.lines.clear();
      this.linesDrawn = false;
    }
    this.dt = dt;
    this.room.state.players.forEach(this.drawAngler);
  }

  /** One player's rod, line, float and hook this frame; hidden while they have no hook out. */
  private readonly drawAngler = (player: Player, id: string) => {
    let angler = this.anglers.get(id);
    if (player.hookState !== "drop" && player.hookState !== "rise" && player.hookState !== "reel") {
      if (!angler?.out) return;
      angler.out = false;
      angler.lastState = "";
      angler.castState = "";
      angler.rod.setVisible(false);
      angler.float.setVisible(false);
      angler.hook.setVisible(false);
      return;
    }
    if (!angler) {
      angler = this.createAngler();
      this.anglers.set(id, angler);
    }
    const { rod, float, hook } = angler;
    const { textures } = this.scene;
    const g = this.lines;
    const bent = player.hookState === "reel";
    if (bent && angler.lastState !== "reel") this.spawnBiteFx(player.hookX, player.hookY);
    angler.lastState = player.hookState;
    angler.out = true;
    this.linesDrawn = true;

    // The rod: gripped in the hands, pointing to the side they are on, behind the angler when their back is turned.
    const at = this.playerPos(id);
    const pos = at ?? player;
    const hand = at?.hand ?? HAND_FALLBACK;
    angler.side = hand.x < 0 ? -1 : 1;
    const { side } = angler;
    const pose = rodArt(player.rodLevel)[bent ? "bent" : "straight"];
    const key = rodTexture(player.rodLevel, bent);
    const handX = pos.x + hand.x;
    const handY = pos.y + hand.y;
    const hasRod = textures.exists(key);
    if (hasRod && rod.texture.key !== key) rod.setTexture(key);
    rod
      .setVisible(hasRod)
      .setOrigin(pose.grip.x / pose.width, pose.grip.y / pose.height)
      .setPosition(handX, handY)
      // A negative scale mirrors around the grip (flipX would mirror inside the picture and move the grip).
      .setScale(side * ROD_SCALE, ROD_SCALE)
      .setDepth(player.direction === "up" ? pos.y - 1 : LINE_DEPTH - 1);
    const tipX = handX + side * (pose.tip.x - pose.grip.x) * ROD_SCALE;
    const tipY = handY + (pose.tip.y - pose.grip.y) * ROD_SCALE;

    // The float bobs on the water line above the hook; a fish pulls it under in jerks.
    const floatX = player.hookX;
    const floatY = WATER.top + FLOAT_DY + (bent ? 5 + Math.sin(this.time * 18) * 3 : Math.sin(this.time * 3) * 1.5);
    const hasFloat = textures.exists(POND_FLOAT.key);
    float.setVisible(hasFloat).setPosition(floatX, floatY);
    if (hasFloat) float.setFrame(Math.floor(this.time * POND_FLOAT.fps) % POND_FLOAT.frames, false, false);
    else g.fillStyle(0xe63946).fillCircle(floatX, floatY, 5);

    // The hook is drawn exactly where the server tests it (its y predicted between patches).
    const hookY = this.predictHookY(angler, player);
    const hasHook = textures.exists(POND_HOOK.key);
    hook.setVisible(hasHook).setPosition(player.hookX, hookY);
    if (!hasHook) g.lineStyle(2, 0xe63946, 0.95).strokeCircle(player.hookX, hookY, 3.5);

    // The line: rod tip to float (slack, or tight with a fish on), then straight down to the hook.
    g.lineStyle(2, rodLineColor(player.rodLevel), 0.95);
    const sag = bent ? 0 : 14;
    let x0 = tipX;
    let y0 = tipY;
    for (let i = 1; i <= LINE_STEPS; i++) {
      const t = i / LINE_STEPS;
      const x = tipX + (floatX - tipX) * t;
      const y = tipY + (floatY - tipY) * t + 4 * sag * t * (1 - t);
      g.lineBetween(x0, y0, x, y);
      x0 = x;
      y0 = y;
    }
    if (hookY > floatY) g.lineBetween(floatX, floatY, player.hookX, hookY);
  };

  /** The hook y drawn for `angler`: while sinking or rising it advances at HOOK_SPEED like the server
   *  and is pulled towards the schema's value; any other state (or a new cast) follows the schema. */
  private predictHookY(angler: AnglerView, player: Player): number {
    const { hookState } = player;
    // A state change (bite, retract) or a moved hookX means a new cast: restart from the server's y.
    const restart = angler.castState !== hookState || angler.castX !== player.hookX;
    angler.castState = hookState;
    angler.castX = player.hookX;
    if (restart || hookState === "reel") {
      angler.hookY = player.hookY;
    } else {
      const dir = hookState === "rise" ? -1 : 1;
      let y = angler.hookY + dir * HOOK_SPEED * this.dt;
      y += (player.hookY - y) * Math.min(1, this.dt * 8);
      angler.hookY = hookState === "rise" ? Math.max(WATER.top, y) : y;
    }
    return angler.hookY;
  }

  /** A fish took the bait: white-blue rings spread out from the float and a "❗" pops above it,
   *  both tweened away and destroyed (short-lived, they die with the scene if cut short). */
  private spawnBiteFx(x: number, y: number) {
    this.biteFxCount++;
    for (let i = 0; i < 3; i++) {
      const ring = this.scene.add
        .circle(x, y, 6 + i * 3, 0xffffff, 0)
        .setStrokeStyle(2, i === 0 ? 0xffffff : 0x9bd4f5, 0.9)
        .setDepth(LINE_DEPTH);
      this.scene.tweens.add({
        targets: ring,
        radius: 24 + i * 8,
        alpha: { from: 0.9, to: 0 },
        duration: 500,
        delay: i * 80,
        ease: "Sine.easeOut",
        onComplete: () => ring.destroy(),
      });
    }
    const mark = this.scene.add
      .text(x, y - 14, "❗", {
        fontFamily: "sans-serif",
        fontSize: "18px",
        fontStyle: "bold",
        color: "#e63946",
        stroke: "#ffffff",
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(LINE_DEPTH);
    this.scene.tweens.add({
      targets: mark,
      y: y - 34,
      alpha: { from: 1, to: 0 },
      duration: 700,
      ease: "Sine.easeOut",
      onComplete: () => mark.destroy(),
    });
  }

  /** The hook touched a fish that got away: "Hụt!" beside the hook, floating up. Several at once are stacked.
   *  Solid background: it often lies over a fish's name. Near the right bank it goes left, clear of the touch button. */
  private spawnMissFx(x: number, y: number) {
    this.missFxCount++;
    this.missStack = this.time - this.lastMissAt < MISS_STACK_S ? this.missStack + 1 : 0;
    this.lastMissAt = this.time;
    const left = x > POND.x + POND.width * 0.75;
    const text = this.scene.add
      .text(left ? x - 10 : x + 10, y, "Hụt!", {
        fontFamily: "sans-serif",
        fontSize: "16px",
        fontStyle: "bold",
        color: "#ffffff",
        backgroundColor: "#c0392b",
        padding: { x: 6, y: 2 },
      })
      .setOrigin(left ? 1 : 0, 0.5)
      .setDepth(LINE_DEPTH + 1);
    this.sized(16, text);
    text.y -= this.missStack * (text.height + 2);
    this.scene.tweens.add({ targets: text, y: text.y - 22, duration: 900, ease: "Sine.easeOut" });
    this.scene.tweens.add({ targets: text, alpha: 0, delay: 550, duration: 350, onComplete: () => text.destroy() });
  }

  /** What the e2e hook asks about a player's rod: whether it is held out, its line colour and the picture shown. */
  rodInfo(sessionId: string): PondRodInfo | null {
    const player = this.room.state.players.get(sessionId);
    if (!player) return null;
    const angler = this.anglers.get(sessionId);
    const lineColor = rodLineColor(player.rodLevel);
    if (!angler?.out) return { visible: false, lineColor, texture: null, bent: false };
    return { visible: true, lineColor, texture: angler.rod.visible ? angler.rod.texture.key : null, bent: angler.lastState === "reel" };
  }

  /** What the e2e hook asks about the pond's render: the hook's drawn y (null with no hook out),
   *  every fish's drawn place and swim frame and how many bite and miss effects have fired, so tests can assert
   *  smooth motion frame by frame. */
  renderInfo(sessionId: string): PondRenderInfo {
    const angler = this.anglers.get(sessionId);
    const fish: PondRenderInfo["fish"] = [];
    this.fishViews.forEach(({ state, vip, container, shape, mouth, dodge, body }) => {
      const at = container.getLocalTransformMatrix();
      const centre = at.transformPoint(shape.x, shape.y);
      fish.push({
        id: state.id,
        x: centre.x,
        y: centre.y,
        mouth: vip ? null : { ...at.transformPoint(shape.x + mouth.x, shape.y + mouth.y) },
        dodging: dodge > 0,
        species: state.species,
        texture: body?.texture.key ?? null,
        frame: Number(body?.frame.name ?? 0),
      });
    });
    return { hookY: angler?.out ? angler.hookY : null, fish, biteFx: this.biteFxCount, missFx: this.missFxCount };
  }
}
