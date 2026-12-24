import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  DOCK,
  FISH,
  HOOK_SPEED,
  POND,
  POND_EXIT_ZONE,
  TIER_LABELS,
  WATER,
  getFish,
  rodLineColor,
  type FishTier,
} from "@boba/shared";
import type { BobaShopState, Fish as FishState, Player } from "@boba/shared/schema";
import { isTouchDevice } from "../input/TouchControls";

/** Phones have no Space key, and only this much fits between the profile chip and the weather. */
const POND_HOW_TO_TOUCH = "Thả câu · giữ để kéo";

/** Same breakpoint as the compact layout in style.css: the enlarged casting sign hangs in the water below this world y,
 *  clear of the players on the dock and their names. */
const COMPACT = window.matchMedia("(max-height: 560px), (max-width: 820px)");
const COMPACT_HOW_TO_TOP = 184;

const GROUND_DEPTH = -1000;
const DOCK_DEPTH = -950;
/** Lines + hooks: always readable, above fish and players, below the HUD. */
const LINE_DEPTH = 8000;
/** Decor rooted on the pond's bottom; it stays below the fish (whose depth is their y,
 *  always positive), so no fish is ever hidden by a decoration. */
const DECOR_DEPTH = -990;

/** How a tier of fish looks: display width (rarer fish are bigger). Colour only tints the fallback body. */
const TIER_LOOK: Record<FishTier, { color: number; width: number; height: number }> = {
  common: { color: 0x9aa5b1, width: 26, height: 11 },
  uncommon: { color: 0x7fb069, width: 30, height: 12 },
  rare: { color: 0x9d6b94, width: 34, height: 14 },
  epic: { color: 0xf4a261, width: 40, height: 16 },
  mythic: { color: 0xe9c46a, width: 46, height: 19 },
  vip: { color: 0xb388eb, width: 40, height: 52 },
};

/** Sprites whose art faces LEFT; every other species' art faces right. `update` combines this
 *  with the swim direction to pick the flip, so a left-facing sprite still swims nose-first. */
const FISH_FACING: Record<string, 1 | -1> = {};

/** The pond's decorations, loaded by `preloadPondTextures` (client-only visuals, no interaction). */
const POND_DECOR = [
  "seaweed_green",
  "starfish",
  "shell",
  "crab",
] as const;

const fishTextureKey = (id: string) => `fish_${id}`;

/** VIP swim strips (cut_mermaid.py: 4 equal frames, head right), per species; `height` = display height in px. */
const VIP_SPRITES: Record<string, { frame: { width: number; height: number }; height: number }> = {
  nang_tien_ca: { frame: { width: 240, height: 267 }, height: 64 },
  chang_tien_ca: { frame: { width: 235, height: 270 }, height: 64 },
};
const vipSwimTexture = (id: string) => `fish_${id}_swim`;
const vipSwimAnim = (id: string) => `${id}-swim`;
const pondTextureKey = (name: string) => `pond_${name}`;

/** The angler's rod sprite: one art for every level, the line colour differs per level. */
const ROD_TEXTURE = "rod";
/** Rod.png px: the grip held in the angler's hands (bottom-right of the art) = the image's origin. */
const ROD_HANDLE = { x: 130, y: 150 };
/** Rod.png px: the bottom-left end of the baked-in short line (task file, step 1); the coloured
 *  line continues from this point down to the hook. */
const ROD_LINE_ANCHOR = { x: 1, y: 139 };
/** Display scale for the rod sprite (art is 151x169 px, shown at ~38x42 px), smaller than the
 *  60 px angler body so the rod fits the hands. */
const ROD_SCALE = 0.25;

/** Load every fish sprite, the pond's decoration art and the rod (call from the scene's preload). */
export function preloadPondTextures(scene: Phaser.Scene) {
  for (const f of FISH) scene.load.image(fishTextureKey(f.id), `assets/fish/${f.id}.png`);
  for (const [id, sprite] of Object.entries(VIP_SPRITES)) {
    scene.load.spritesheet(vipSwimTexture(id), `assets/fish/${id}_swim.png`, {
      frameWidth: sprite.frame.width,
      frameHeight: sprite.frame.height,
    });
  }
  for (const name of POND_DECOR) scene.load.image(pondTextureKey(name), `assets/pond/${name}.png`);
  scene.load.image(ROD_TEXTURE, "assets/rod.png");
}

interface FishView {
  state: FishState;
  container: Phaser.GameObjects.Container;
  /** Predicted position: swum forward every frame, pulled to the schema's FISH_SYNC_SECONDS updates. */
  x: number;
  y: number;
  /** Swim speed (px/s, from the species) used to predict x between the schema's updates. */
  speed: number;
  /** Which way the sprite's nose points by default (FISH_FACING), combined with the swim direction. */
  facing: 1 | -1;
  /** Display height of the body, for the name label's offset. */
  bodyH: number;
  /** Name label shown above every fish so both players can shout about them. */
  label?: Phaser.GameObjects.Text;
}

/**
 * The fishing pond's interior: water, a wooden dock to walk on, the fish synced in state.fish
 * (sprite art, swum forward between the schema's 100 ms updates and pulled back to them) and
 * every player's hook line (drawn from the angler's rendered position, the hook's y predicted
 * between patches the same way). The ground and dock are still code art; the fish and the pond
 * decorations are pixel-art sprites from assets/fish and assets/pond (see the task file).
 */
export class PondView {
  private readonly fishViews = new Map<string, FishView>();
  private readonly lines: Phaser.GameObjects.Graphics;
  /** Whether the last `drawLines` left strokes on `lines` (an empty Graphics needs no clear next frame). */
  private linesDrawn = false;
  /** Rod image per sessionId, out only while that player's hook is sinking or being reeled. */
  private readonly rods = new Map<string, Phaser.GameObjects.Image>();
  /** Predicted hook y per angler, drawn instead of the schema's patchy value (see predictHookY). */
  private readonly hookYs = new Map<string, number>();
  /** Last hookState/hookX seen per angler: a change means a new cast, so the prediction restarts. */
  private readonly hookCasts = new Map<string, { state: string; x: number }>();
  /** Last hookState seen per player: a switch to "reel" means a fish bit, which fires the splash effect. */
  private readonly lastHookState = new Map<string, string>();
  /** How many bite effects have fired since the view was created (read by the e2e hook). */
  private biteFxCount = 0;
  private readonly ripples: Phaser.GameObjects.Ellipse[] = [];
  private readonly decor: Phaser.GameObjects.Image[] = [];
  private readonly unsubscribers: (() => void)[] = [];
  /** The sign telling how to cast; phones hide it during a session (the action button says the same). */
  private howTo!: Phaser.GameObjects.Text;
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    /** Where each player's sprite is drawn this frame (already interpolated by ShopScene); the
     *  rod and line follow it so they don't lag a patch behind the walking angler. Falls back to the schema. */
    private readonly playerPos: (id: string) => { x: number; y: number } | undefined,
    /** Keeps a text readable on phones; `px` = its design size. */
    private readonly sized: (px: number, text: Phaser.GameObjects.Text) => unknown,
  ) {
    // Pixel-art sprites: nearest-neighbour scaling keeps them crisp (text stays smooth).
    for (const f of FISH) this.scene.textures.get(fishTextureKey(f.id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (const name of POND_DECOR) this.scene.textures.get(pondTextureKey(name)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.scene.textures.get(ROD_TEXTURE).setFilter(Phaser.Textures.FilterMode.NEAREST);

    this.drawWater();
    this.drawDock();
    this.lines = this.scene.add.graphics().setDepth(LINE_DEPTH);

    const $ = Callbacks.get(room);
    this.unsubscribers.push(
      $.onAdd("fish", (fish) => {
        const existing = this.fishViews.get(fish.id);
        if (existing) return; // Colyseus may replay the same add on reconnect
        this.fishViews.set(fish.id, this.createFishView(fish));
      }),
      $.onRemove("fish", (fish) => this.removeFishView(fish.id)),
    );
  }

  /** Swim the fish and sink the hooks between the schema's patches, then draw everyone's lines. */
  update(dt: number) {
    this.time += dt;
    this.updateRipples();
    this.howTo.setVisible(!COMPACT.matches || this.room.state.fishPhase !== "fishing");

    // Fish: swim on our own between the schema's FISH_SYNC_SECONDS updates (speed * dir, bounced at
    // the water's edges like the server's updateFishing), then pull gently towards the server's
    // position so prediction errors never pile up. A hooked fish rides the hook: follow the schema.
    const pull = Math.min(1, dt * 8);
    for (const view of this.fishViews.values()) {
      if (view.state.hooked) {
        view.x = view.state.x;
        view.y = view.state.y;
      } else {
        view.x += view.state.dir * view.speed * dt;
        if (view.x <= WATER.left) view.x = WATER.left;
        else if (view.x >= WATER.right) view.x = WATER.right;
        view.x += (view.state.x - view.x) * pull;
        view.y += (view.state.y - view.y) * pull;
      }
      view.container.setPosition(view.x, view.y).setDepth(view.y);
      view.container.setScale((view.state.dir >= 0 ? 1 : -1) * view.facing, 1);
      // Enlarged on phones, the label grows upwards instead of over the fish.
      if (view.label) view.label.setPosition(view.x, view.y - view.bodyH - 8 - Math.max(0, view.label.height / 2 - 8));
    }
    this.drawLines(dt);
  }

  /** Resume after the pond was off-screen without replaying prediction or bite effects from that time. */
  resumeFromState() {
    for (const view of this.fishViews.values()) {
      view.x = view.state.x;
      view.y = view.state.y;
    }
    this.hookYs.clear();
    this.hookCasts.clear();
    this.lastHookState.clear();
    this.room.state.players.forEach((player, id) => this.lastHookState.set(id, player.hookState));
  }

  destroy() {
    this.unsubscribers.forEach((off) => off());
    for (const view of this.fishViews.values()) {
      view.container.destroy();
      view.label?.destroy();
    }
    this.fishViews.clear();
    this.decor.forEach((img) => img.destroy());
    for (const rod of this.rods.values()) rod.destroy();
    this.rods.clear();
    this.lines.destroy();
    this.ripples.forEach((ripple) => ripple.destroy());
  }

  // ---------------------------------------------------------------- Water, dock and decorations

  private drawWater() {
    const g = this.scene.add.graphics().setDepth(GROUND_DEPTH);
    // Grassy ground strip around the water (the room box).
    g.fillStyle(0x93c56a).fillRect(POND.x, POND.y, POND.width, POND.height);
    // The water itself: darker down the drain.
    g.fillGradientStyle(0x4fa3d1, 0x4fa3d1, 0x1b4965, 0x1b4965, 1).fillRect(WATER.left, WATER.top, WATER.right - WATER.left, WATER.bottom - WATER.top);
    // Sandy edge between the dock and the water.
    g.fillStyle(0xd9c3a0).fillRect(WATER.left - 10, WATER.top - 8, WATER.right - WATER.left + 20, 10);
    // Static ripples (the moving ones are Ellipses, see updateRipples).
    g.lineStyle(2, 0xffffff, 0.25);
    for (let i = 0; i < 8; i++) {
      const x = WATER.left + 40 + ((i * 137) % (WATER.right - WATER.left - 80));
      const y = WATER.top + 30 + ((i * 89) % (WATER.bottom - WATER.top - 60));
      g.strokeEllipse(x, y, 34, 8);
    }
    // The pond's living decorations, drawn on top of the ground art.
    this.drawBottomDecor();

    // Slow-drifting highlight ripples.
    for (let i = 0; i < 4; i++) {
      const ripple = this.scene.add
        .ellipse(WATER.left, WATER.top + 80 + i * 90, 60, 10, 0xffffff, 0.12)
        .setDepth(GROUND_DEPTH + 1);
      this.ripples.push(ripple);
    }
  }

  /** Green seaweed clusters, starfish, shells and a crab rooted along the sandy bottom. */
  private drawBottomDecor() {
    const put = (name: (typeof POND_DECOR)[number], x: number, h: number, flip = false) => {
      const img = this.scene.add
        .image(WATER.left + x, WATER.bottom - 2, pondTextureKey(name))
        .setOrigin(0.5, 1)
        .setDepth(DECOR_DEPTH);
      img.setScale(h / img.height, flip ? -h / img.height : h / img.height);
      this.decor.push(img);
    };
    put("seaweed_green", 60, 56);
    put("seaweed_green", 640, 48, true);
    put("seaweed_green", 860, 50);
    put("starfish", 180, 24);
    put("starfish", 780, 28, true);
    put("shell", 320, 22);
    put("shell", 560, 26);
    put("crab", 380, 30);
  }

  private drawDock() {
    const g = this.scene.add.graphics().setDepth(DOCK_DEPTH);
    const w = DOCK.right - DOCK.left;
    // Planks.
    g.fillStyle(0x9c7457).fillRect(DOCK.left, DOCK.top, w, DOCK.bottom - DOCK.top);
    g.fillStyle(0x8d5a3b);
    for (let y = DOCK.top + 16; y < DOCK.bottom; y += 16) g.fillRect(DOCK.left, y, w, 2);
    for (let x = DOCK.left + 90; x < DOCK.right; x += 140) g.fillRect(x, DOCK.top, 2, DOCK.bottom - DOCK.top);
    g.lineStyle(3, 0x6d4c41).strokeRect(DOCK.left, DOCK.top, w, DOCK.bottom - DOCK.top);
    // Posts sticking into the water.
    for (let x = DOCK.left + 8; x < DOCK.right; x += 120) g.fillStyle(0x6d4c41).fillRect(x, DOCK.bottom, 8, 12);

    // The exit mat at the dock's left end.
    const mat = POND_EXIT_ZONE;
    this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0x457b9d)
      .setStrokeStyle(2, 0x2c5a77)
      .setDepth(DOCK_DEPTH + 1);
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
      .setDepth(DOCK_DEPTH + 1);
    const howTo = this.scene.add
      .text((DOCK.left + DOCK.right) / 2, DOCK.top - 8, isTouchDevice() ? POND_HOW_TO_TOUCH : "Đứng trên bờ · Space: thả câu, giữ để kéo", {
        fontFamily: "sans-serif",
        fontSize: "12px",
        color: "#3d2c29",
        backgroundColor: "#fdf6ecd9",
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0.5)
      .setDepth(DOCK_DEPTH + 1);
    if (COMPACT.matches) howTo.setOrigin(0.5, 0).setY(COMPACT_HOW_TO_TOP);
    this.howTo = howTo;
    this.sized(13, exit);
    this.sized(12, howTo);
  }

  private updateRipples() {
    for (let i = 0; i < this.ripples.length; i++) {
      const ripple = this.ripples[i];
      const span = WATER.right - WATER.left - 80;
      ripple.x = WATER.left + 40 + ((this.time * 18 + i * 220) % span);
    }
  }

  // ---------------------------------------------------------------- Fish (one sprite per schema Fish)

  private createFishView(fish: FishState): FishView {
    const def = getFish(fish.species);
    const tier = def?.tier ?? "common";
    const look = TIER_LOOK[tier];
    const container = this.scene.add.container(fish.x, fish.y);
    let bodyH = look.height;
    const texKey = fishTextureKey(fish.species);
    const vipSprite = def?.vip ? VIP_SPRITES[fish.species] : undefined;
    if (vipSprite && this.scene.textures.exists(vipSwimTexture(fish.species))) {
      // A VIP (mermaid / merman): soft pulsing glow behind a looping 4-frame swim sprite.
      const swimTex = vipSwimTexture(fish.species);
      const swimAnim = vipSwimAnim(fish.species);
      const glow = this.scene.add.ellipse(0, 0, vipSprite.height * 1.1, vipSprite.height * 1.1, 0xe9c9ff, 0.35);
      const pulse = this.scene.tweens.add({ targets: glow, alpha: 0.12, scale: 1.18, duration: 900, yoyo: true, repeat: -1 });
      container.once("destroy", () => pulse.remove());
      if (!this.scene.anims.exists(swimAnim)) {
        this.scene.anims.create({
          key: swimAnim,
          frames: this.scene.anims.generateFrameNumbers(swimTex, { start: 0, end: 3 }),
          frameRate: 6,
          repeat: -1,
        });
      }
      const body = this.scene.add.sprite(0, 0, swimTex).setScale(vipSprite.height / vipSprite.frame.height);
      body.play(swimAnim);
      bodyH = vipSprite.height;
      container.add([glow, body]);
    } else if (def && this.scene.textures.exists(texKey)) {
      // cut_fish.py already levels the sprite (body horizontal, head right); scale to tier width, aspect kept.
      const body = this.scene.add.image(0, 0, texKey);
      body.setScale(look.width / body.width);
      bodyH = body.displayHeight;
      container.add(body);
    } else {
      // A texture should never be missing (preloadPondTextures loads every FISH); keep a code body.
      const body = this.scene.add.ellipse(0, 0, look.width, look.height, look.color).setStrokeStyle(1, 0x3d2c29, 0.35);
      const tail = this.scene.add.triangle(-look.width / 2 - 2, 0, 0, -look.height / 2, 0, look.height / 2, -10, 0, look.color);
      const fin = this.scene.add.triangle(0, -look.height / 2 - 3, 0, 0, 8, -5, 3, 0, look.color, 0.7);
      const eye = this.scene.add.circle(look.width / 4, -look.height / 6, 2.4, 0xffffff);
      const pupil = this.scene.add.circle(look.width / 4 + 1, -look.height / 6, 1.2, 0x3d2c29);
      container.add([tail, body, fin, eye, pupil]);
    }
    container.setDepth(fish.y);

    // Every fish wears its (small) name so both players see what is in the pond; rare and
    // better also show their tier.
    const vip = def?.vip === true;
    const rare = tier === "rare" || tier === "epic" || tier === "mythic";
    const name = def?.name ?? fish.species;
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
      .setDepth(LINE_DEPTH - 1);
    this.sized(vip ? 11 : 9, label);
    return { state: fish, container, x: fish.x, y: fish.y, speed: def?.speed ?? 0, facing: FISH_FACING[fish.species] ?? 1, bodyH, label };
  }

  /** The fish name labels on screen (e2e). */
  fishLabels(): Phaser.GameObjects.Text[] {
    return [...this.fishViews.values()].flatMap((view) => view.label ?? []);
  }

  private removeFishView(id: string) {
    const view = this.fishViews.get(id);
    if (!view) return;
    view.container.destroy();
    view.label?.destroy();
    this.fishViews.delete(id);
  }

  // ---------------------------------------------------------------- Hook lines (every player with a hook out)

  private drawLines(dt: number) {
    const g = this.lines;
    if (this.linesDrawn) {
      g.clear();
      this.linesDrawn = false;
    }
    // A bite: any hook switching to "reel" fires expanding rings + a "❗" at the float.
    this.room.state.players.forEach((player, id) => {
      if (player.hookState === this.lastHookState.get(id)) return;
      this.lastHookState.set(id, player.hookState);
      if (player.hookState === "reel") this.spawnBiteFx(player.hookX, player.hookY);
    });
    const angling = new Set<string>();
    this.room.state.players.forEach((player, id) => {
      if (player.hookState !== "drop" && player.hookState !== "rise" && player.hookState !== "reel") return;
      angling.add(id);
      // The angler's drawn position (their sprite, already interpolated), falling back to the schema.
      const pos = this.playerPos(id) ?? player;
      // The rod: grip in the angler's hands, art leaning away from them, just under the lines.
      let rod = this.rods.get(id);
      if (!rod) {
        rod = this.scene.add.image(pos.x, pos.y + 6, ROD_TEXTURE);
        rod.setScale(ROD_SCALE);
        rod.setOrigin(ROD_HANDLE.x / rod.width, ROD_HANDLE.y / rod.height).setDepth(LINE_DEPTH - 1);
        this.rods.set(id, rod);
      }
      rod.setPosition(pos.x, pos.y + 6);
      // The hook's y is predicted between the schema's patches (see predictHookY).
      const hookY = this.predictHookY(id, player, dt);
      // The level-coloured line continues the baked-in short line down to the hook.
      g.lineStyle(2, rodLineColor(player.rodLevel), 0.95).lineBetween(
        pos.x + (ROD_LINE_ANCHOR.x - ROD_HANDLE.x) * ROD_SCALE,
        pos.y + 6 + (ROD_LINE_ANCHOR.y - ROD_HANDLE.y) * ROD_SCALE,
        player.hookX,
        hookY,
      );
      // The hook: a small ring; a fish on it hides the point (it's in its mouth).
      g.lineStyle(2, 0xe63946, 0.95).strokeCircle(player.hookX, hookY, 3.5);
      this.linesDrawn = true;
    });
    // Rods of players whose hook is gone (or who left the room) come off, along with their predictions.
    for (const [id, rod] of this.rods) {
      if (angling.has(id)) continue;
      rod.destroy();
      this.rods.delete(id);
      this.hookYs.delete(id);
      this.hookCasts.delete(id);
      this.lastHookState.delete(id);
    }
  }

  /** The hook y drawn for `id`: while sinking or rising it advances at HOOK_SPEED like the server
   *  and is pulled towards the schema's value; any other state (or a new cast) follows the schema. */
  private predictHookY(id: string, player: Player, dt: number): number {
    // A state change (bite, retract) or a moved hookX means a new cast: restart from the server's y.
    const cast = this.hookCasts.get(id);
    if (!cast || cast.state !== player.hookState || cast.x !== player.hookX) {
      this.hookCasts.set(id, { state: player.hookState, x: player.hookX });
      this.hookYs.set(id, player.hookY);
      return player.hookY;
    }
    if (player.hookState !== "drop" && player.hookState !== "rise") {
      this.hookYs.set(id, player.hookY);
      return player.hookY;
    }
    const dir = player.hookState === "rise" ? -1 : 1;
    let y = (this.hookYs.get(id) ?? player.hookY) + dir * HOOK_SPEED * dt;
    y += (player.hookY - y) * Math.min(1, dt * 8);
    if (player.hookState === "rise") y = Math.max(WATER.top, y);
    this.hookYs.set(id, y);
    return y;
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

  /** What the e2e hook asks about a player's rod: whether it is held out and its line colour. */
  rodInfo(sessionId: string): { visible: boolean; lineColor: number } | null {
    const player = this.room.state.players.get(sessionId);
    if (!player) return null;
    return { visible: this.rods.has(sessionId), lineColor: rodLineColor(player.rodLevel) };
  }

  /** What the e2e hook asks about the pond's render: the hook's drawn y (null with no hook out),
   *  every fish's drawn x and how many bite effects have fired, so tests can assert smooth motion
   *  frame by frame. */
  renderInfo(sessionId: string): { hookY: number | null; fish: { id: string; x: number }[]; biteFx: number } {
    const player = this.room.state.players.get(sessionId);
    const hookOut = !!player && (player.hookState === "drop" || player.hookState === "rise" || player.hookState === "reel");
    const hookY = hookOut ? (this.hookYs.get(sessionId) ?? player!.hookY) : null;
    const fish: { id: string; x: number }[] = [];
    this.fishViews.forEach((view) => fish.push({ id: view.state.id, x: view.x }));
    return { hookY, fish, biteFx: this.biteFxCount };
  }
}
