import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  areaOf,
  cellRect,
  getBuildTile,
  getDecorationDef,
  houseBox,
  houseList,
  housesOf,
  parseTileKey,
  weatherOfSlot,
  type Area,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { SnowFall } from "./SnowFall";
import { onNoelChange, startEventStore } from "./eventStore";
import { ATLAS_KEY, animKey, artFrame, hasArt, loadAreaArt } from "./noelArt";
import { BULB_SHINE, STRING_GLOW, TREE_GLOW, TWINKLE, noelEffects } from "./noelEffects";
import { removeNoelHats, updateNoelHats } from "./noelHats";
import { NOEL_LAYOUT, STRING_PIECE, type FlatPiece, type StandingPiece } from "./noelLayout";
import { isNoelSnowOn, isNoelThemeOn } from "./noelRules";

/** Lamp glow texture made by LightView; its layer, above the night tint. */
const GLOW_KEY = "light-glow";
const GLOW_PX = 128;
const GLOW_DEPTH = 9501;
/** Shining bulbs go over all glows, never in between: every switch between the two textures is a draw call. */
const SHINE_DEPTH = GLOW_DEPTH + 0.1;
const NIGHT_FADE_SECONDS = 3;
/** Someone right behind a tree: it turns see-through, like a curtain, so nobody gets lost. */
const BEHIND_ALPHA = 0.4;
const SPACE_CHECK_SECONDS = 0.5;
/** About the tallest outdoor prop (tree) as drawn. */
const OUTDOOR_PROP_PX = 80;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** A standing piece, with what goes with it (a tree's glow). */
interface Standing {
  image: Phaser.GameObjects.Sprite;
  glow?: Phaser.GameObjects.Image;
  box: Box;
  free: boolean;
}

/**
 * Noel in the game scene: snow on the ground, trees, lights, falling snow, Santa hats on the NPCs. Purely visual and
 * on its own: it follows the camera's area, the room's clock and the event switch, and owns every object it adds, so
 * switching the event off takes everything away. Only the area on screen is ever built.
 */
export class NoelView {
  private area?: Area;
  /** The area's pictures are in (or failed for now). */
  private artReady = false;
  private stopLoading?: () => void;
  private objects: Phaser.GameObjects.GameObject[] = [];
  private standing: Standing[] = [];
  /** Things that only show at night, with their opacity at full night. */
  private nightLights: { image: Phaser.GameObjects.Image; part: "glow" | "bulbShine"; strength: number; phase: number }[] = [];
  /** Everything with an animation, and whether it runs. */
  private blinking: Phaser.GameObjects.Sprite[] = [];
  private twinkling = true;
  private snow?: SnowFall;
  private night = -1;
  private clock = 0;
  private spaceCheckIn = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    startEventStore();
    const off = onNoelChange(() => this.refresh());
    const update = (_time: number, deltaMs: number) => this.update(deltaMs / 1000);
    // After the scene moved everyone and the camera.
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, update);
    // Leaving the room destroys the whole game, which only tells DESTROY; a stopped scene only tells SHUTDOWN first.
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    const stop = () => {
      scene.events.off(SHUTDOWN, stop).off(DESTROY, stop).off(Phaser.Scenes.Events.POST_UPDATE, update);
      off();
      this.stopLoading?.();
      this.clear();
      this.snow?.destroy();
      this.snow = undefined;
      removeNoelHats(scene);
    };
    scene.events.once(SHUTDOWN, stop).once(DESTROY, stop);
    this.refresh();
  }

  /** The event, the area or the pictures changed: put up exactly what should be there now. */
  private refresh() {
    this.stopLoading?.();
    this.stopLoading = undefined;
    this.artReady = false;
    this.clear();
    if (!isNoelThemeOn()) {
      this.night = -1; // switched on again, it starts at the light of that moment
      removeNoelHats(this.scene);
      return;
    }
    const { area } = this;
    if (!area) return;
    this.stopLoading = loadAreaArt(this.scene, area, () => {
      this.artReady = true;
      this.clear();
      this.build(area);
    });
  }

  private update(dt: number) {
    const cam = this.scene.cameras.main;
    const area = areaOf({ x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2 });
    if (area !== this.area) {
      this.area = area;
      this.refresh();
    }
    this.updateSnow(dt, area !== "shop" && area !== "restaurant" && area !== "house");
    if (!isNoelThemeOn()) return;
    this.clock += dt;
    this.updateNight(dt);
    this.updateStanding(dt);
    if (this.artReady) updateNoelHats(this.scene);
  }

  private updateSnow(dt: number, outdoor: boolean) {
    const flakes = isNoelSnowOn() && outdoor ? noelEffects().flakes : 0;
    if (this.snow && this.snow.count !== flakes) {
      this.snow.destroy();
      this.snow = undefined;
    }
    if (flakes > 0) (this.snow ??= new SnowFall(this.scene, flakes)).update(dt);
  }

  private updateNight(dt: number) {
    const target = weatherOfSlot(this.room.state.weatherSlot).phase === "night" ? 1 : 0;
    const step = dt / NIGHT_FADE_SECONDS;
    this.night = this.night < 0 ? target : target > this.night ? Math.min(target, this.night + step) : Math.max(target, this.night - step);
    const effects = noelEffects();
    for (const { image, part, strength, phase } of this.nightLights) {
      const shown = this.night > 0 && effects[part];
      image.setVisible(shown);
      if (!shown) continue;
      const wave = effects.twinkle ? 1 + TWINKLE.share * Math.sin(this.clock * TWINKLE.speed + phase) : 1;
      image.setAlpha(this.night * strength * wave);
    }
    if (effects.twinkle === this.twinkling) return;
    this.twinkling = effects.twinkle;
    for (const { anims } of this.blinking) this.twinkling ? anims.resume() : anims.pause();
  }

  private updateStanding(dt: number) {
    this.spaceCheckIn -= dt;
    if (this.spaceCheckIn <= 0) {
      this.spaceCheckIn = SPACE_CHECK_SECONDS;
      const taken = this.placedBoxes();
      for (const s of this.standing) s.free = !taken.some((box) => overlaps(box, s.box));
    }
    const people: { x: number; y: number }[] = [];
    this.room.state.players.forEach((p) => people.push(p));
    for (const { image, glow, box, free } of this.standing) {
      const hidesSomeone = people.some((p) => p.y < box.bottom && p.y > box.top + 20 && p.x > box.left && p.x < box.right);
      const alpha = Phaser.Math.Linear(image.alpha, hidesSomeone ? BEHIND_ALPHA : 1, Math.min(1, dt * 8));
      image.setVisible(free).setAlpha(alpha);
      if (glow && !free) glow.setVisible(false);
    }
  }

  /** Everything players have placed in this area, as big as it is drawn: Noel pieces keep clear of it. */
  private placedBoxes(): Box[] {
    const boxes: Box[] = [];
    const { decorations, tiles } = this.room.state;
    if (this.area === "shop" || this.area === "restaurant") {
      decorations?.forEach((d) => {
        const def = getDecorationDef(d.kind);
        if (!def || def.layer === "wall" || areaOf(d) !== this.area) return;
        const bottom = d.y + def.height / 2;
        const height = Math.max(def.height, def.imageHeight ?? 0);
        boxes.push({ left: d.x - def.width / 2, right: d.x + def.width / 2, top: bottom - height, bottom });
      });
    } else if (this.area === "yard") {
      // Nothing can be built on the lots, but a tall house beside or below the shop's lot reaches over it.
      boxes.push(...houseList(housesOf(this.room.state)).flatMap((house) => houseBox(house) ?? []));
    } else if (this.area === "farm") {
      tiles?.forEach((kind, key) => {
        const cell = parseTileKey(key);
        if (!cell) return;
        const r = cellRect(cell.cx, cell.cy);
        if (areaOf({ x: r.left, y: r.top }) !== "farm") return;
        const def = getBuildTile(kind);
        const decor = def?.decor ? getDecorationDef(def.decor) : undefined;
        const height = decor ? (decor.imageHeight ?? decor.height) : def?.shape === "prop" ? OUTDOOR_PROP_PX : 0;
        boxes.push({ left: r.left, right: r.right, top: Math.min(r.top, r.bottom - height), bottom: r.bottom });
      });
    }
    return boxes;
  }

  private clear() {
    for (const o of this.objects) o.destroy();
    this.objects = [];
    this.standing = [];
    this.nightLights = [];
    this.blinking = [];
    this.twinkling = true;
  }

  // ---------------------------------------------------------------- Putting an area's pieces up

  private build(area: Area) {
    const layout = NOEL_LAYOUT[area];
    const { add } = this.scene;
    for (const p of layout.flat) {
      if (!this.has(p.art)) continue;
      const piece = p.tile ? this.tiled(p, p.tile) : add.image(p.x, p.y, ...artFrame(p.art)).setOrigin(0).setFlipX(!!p.flip);
      this.objects.push(piece.setDepth(p.depth).setAlpha(p.alpha ?? 1));
    }
    for (const p of layout.hung) {
      if (this.has(p.art)) this.objects.push(add.image(p.x, p.y, ...artFrame(p.art)).setOrigin(0.5, 0).setDepth(p.depth));
    }
    for (const p of layout.strings) {
      if (!this.has(p.art)) continue;
      for (let i = 0; i < p.count; i++) {
        const x = p.x + i * STRING_PIECE;
        const make = () => this.blink(add.sprite(x, p.y, ...artFrame(p.art)).setOrigin(0).setDepth(p.depth), p.art);
        this.objects.push(make());
        // The same bulbs again above the night tint: they shine while everything around gets dark.
        this.addNightLight("bulbShine", make().setDepth(SHINE_DEPTH).setBlendMode(Phaser.BlendModes.ADD), BULB_SHINE);
        this.addGlow(x + STRING_PIECE / 2, p.y + 16, STRING_GLOW);
      }
    }
    for (const p of layout.standing) this.addStanding(p);
    this.spaceCheckIn = 0;
    this.updateNight(0);
    this.updateStanding(0);
  }

  private addStanding(p: StandingPiece) {
    if (!this.has(p.art)) return;
    const scale = p.scale ?? 1;
    const image = this.scene.add.sprite(p.x, p.y, ...artFrame(p.art, p.frame)).setOrigin(0.5, 1).setScale(scale).setDepth(p.y).setFlipX(!!p.flip);
    if (this.scene.anims.exists(animKey(p.art))) this.blink(image, p.art);
    this.objects.push(image);
    const { displayWidth: w, displayHeight: h } = image;
    const glow =
      p.art === "tree" ? this.addGlow(p.x, p.y - h * 0.48, { ...TREE_GLOW, radius: TREE_GLOW.radius * scale }) : undefined;
    this.standing.push({ image, glow, free: true, box: { left: p.x - w * 0.42, right: p.x + w * 0.42, top: p.y - h, bottom: p.y } });
  }

  private addGlow(x: number, y: number, { radius, strength, color }: { radius: number; strength: number; color: number }) {
    if (!this.scene.textures.exists(GLOW_KEY)) return undefined;
    const glow = this.scene.add
      .image(x, y, GLOW_KEY)
      .setTint(color)
      .setScale((radius * 2) / GLOW_PX)
      .setDepth(GLOW_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD);
    this.addNightLight("glow", glow, strength);
    return glow;
  }

  private addNightLight(part: "glow" | "bulbShine", image: Phaser.GameObjects.Image, strength: number) {
    this.objects.push(image);
    this.nightLights.push({ image, part, strength, phase: Math.random() * Math.PI * 2 });
  }

  private blink(sprite: Phaser.GameObjects.Sprite, art: string): Phaser.GameObjects.Sprite {
    this.blinking.push(sprite);
    return sprite.play(animKey(art));
  }

  /** An atlas picture side by side over a box, cut off at its edges (a TileSprite would need a texture of its own). */
  private tiled({ art, x, y }: FlatPiece, box: { width: number; height: number }): Phaser.GameObjects.Blitter {
    const texture = this.scene.textures.get(ATLAS_KEY);
    const whole = texture.get(art);
    const blitter = this.scene.add.blitter(x, y, ATLAS_KEY);
    for (let top = 0; top < box.height; top += whole.height) {
      for (let left = 0; left < box.width; left += whole.width) {
        const width = Math.min(whole.width, box.width - left);
        const height = Math.min(whole.height, box.height - top);
        const part = `${art}/${width}x${height}`;
        if (!texture.has(part)) texture.add(part, 0, whole.cutX, whole.cutY, width, height);
        blitter.create(left, top, part);
      }
    }
    return blitter;
  }

  private has(art: string): boolean {
    return hasArt(this.scene, art);
  }
}
