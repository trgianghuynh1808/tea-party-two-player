import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import { areaOf, weatherOfSlot, type Area } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { onEventChange, startEventStore } from "../noel/eventStore";
import { overlaps, placedBoxes, type Box } from "../noel/placedBoxes";
import { Fireworks } from "./Fireworks";
import { PetalFall } from "./PetalFall";
import { ATLAS_KEY, loadTetArt } from "./tetArt";
import { tetEffects } from "./tetEffects";
import { TET_LAYOUT, type HungPiece, type StandingPiece } from "./tetLayout";
import { isTetFireworksOn, isTetThemeOn } from "./tetRules";

/** Lamp glow texture made by LightView; its layer, above the night tint. */
const GLOW_KEY = "light-glow";
const GLOW_PX = 128;
const GLOW_DEPTH = 9501;
const LANTERN_GLOW = { radius: 84, strength: 0.34, color: 0xff9a55 };
const NIGHT_FADE_SECONDS = 3;
/** Someone right behind a piece: it turns see-through, so nobody gets lost. */
const BEHIND_ALPHA = 0.4;
const SPACE_CHECK_SECONDS = 0.5;
/** Where nothing falls and nothing flies: under a roof, and in the climb. */
const SHELTERED: readonly Area[] = ["shop", "restaurant", "house", "minigame"];

interface Standing {
  image: Phaser.GameObjects.Image;
  box: Box;
  free: boolean;
}

/**
 * Tet in the game scene: blossom trees, lanterns, couplets, falling blossoms and fireworks. Purely visual and on its
 * own, like NoelView: it follows the camera's area, the room's clock and the event's switches, and owns every object it
 * adds, so switching the event off takes everything away. Only the area on screen is ever built.
 */
export class TetView {
  private area?: Area;
  private stopLoading?: () => void;
  private artReady = false;
  private objects: Phaser.GameObjects.GameObject[] = [];
  private standing: Standing[] = [];
  private glows: { image: Phaser.GameObjects.Image; phase: number }[] = [];
  private petals?: PetalFall;
  private fireworks?: Fireworks;
  private night = -1;
  private clock = 0;
  private spaceCheckIn = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    startEventStore();
    const off = onEventChange("tet", () => this.refresh());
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
      this.stopEffects();
    };
    scene.events.once(SHUTDOWN, stop).once(DESTROY, stop);
    this.refresh();
  }

  /** The event or the area changed: put up exactly what should be there now. */
  private refresh() {
    this.stopLoading?.();
    this.stopLoading = undefined;
    this.clear();
    if (!isTetThemeOn() && !isTetFireworksOn()) {
      this.night = -1; // switched on again, it starts at the light of that moment
      return;
    }
    const { area } = this;
    if (!area) return;
    this.stopLoading = loadTetArt(this.scene, () => {
      this.artReady = true;
      if (isTetThemeOn()) this.build(area);
    });
  }

  private update(dt: number) {
    const cam = this.scene.cameras.main;
    const area = areaOf({ x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2 });
    if (area !== this.area) {
      this.area = area;
      this.refresh();
    }
    if (!isTetThemeOn() && !isTetFireworksOn()) return this.stopEffects();
    this.clock += dt;
    this.updateNight(dt);
    this.updateStanding(dt);
    this.updateEffects(dt, !SHELTERED.includes(area));
  }

  private updateEffects(dt: number, outdoor: boolean) {
    const effects = tetEffects();
    const on = isTetFireworksOn() && outdoor && this.artReady;
    const petals = on ? effects.petals : 0;
    if (this.petals && this.petals.count !== petals) {
      this.petals.destroy();
      this.petals = undefined;
    }
    if (petals > 0) (this.petals ??= new PetalFall(this.scene, petals)).update(dt);
    if (on && effects.fireworks) (this.fireworks ??= new Fireworks(this.scene)).update(dt, Math.max(0, this.night));
    else this.stopFireworks();
  }

  private stopFireworks() {
    this.fireworks?.destroy();
    this.fireworks = undefined;
  }

  private stopEffects() {
    this.stopFireworks();
    this.petals?.destroy();
    this.petals = undefined;
  }

  private updateNight(dt: number) {
    const target = weatherOfSlot(this.room.state.weatherSlot).phase === "night" ? 1 : 0;
    const step = dt / NIGHT_FADE_SECONDS;
    this.night = this.night < 0 ? target : target > this.night ? Math.min(target, this.night + step) : Math.max(target, this.night - step);
    const shown = this.night > 0 && tetEffects().glow;
    for (const { image, phase } of this.glows) {
      image.setVisible(shown);
      // Candles waver.
      if (shown) image.setAlpha(this.night * LANTERN_GLOW.strength * (1 + 0.12 * Math.sin(this.clock * 2.3 + phase)));
    }
  }

  private updateStanding(dt: number) {
    if (!this.standing.length || !this.area) return;
    this.spaceCheckIn -= dt;
    if (this.spaceCheckIn <= 0) {
      this.spaceCheckIn = SPACE_CHECK_SECONDS;
      const taken = placedBoxes(this.room, this.area);
      for (const s of this.standing) s.free = !taken.some((box) => overlaps(box, s.box));
    }
    const people: { x: number; y: number }[] = [];
    this.room.state.players.forEach((p) => people.push(p));
    for (const { image, box, free } of this.standing) {
      const hidesSomeone = people.some((p) => p.y < box.bottom && p.y > box.top + 20 && p.x > box.left && p.x < box.right);
      image.setVisible(free).setAlpha(Phaser.Math.Linear(image.alpha, hidesSomeone ? BEHIND_ALPHA : 1, Math.min(1, dt * 8)));
    }
  }

  private clear() {
    for (const o of this.objects) o.destroy();
    this.objects = [];
    this.standing = [];
    this.glows = [];
  }

  // ---------------------------------------------------------------- Putting an area's pieces up

  private build(area: Area) {
    const { standing, hung } = TET_LAYOUT[area];
    for (const p of hung) this.hang(p);
    for (const p of standing) this.stand(p);
    this.spaceCheckIn = 0;
    this.updateNight(0);
    this.updateStanding(0);
  }

  private hang({ art, x, y, depth, text }: HungPiece) {
    const image = this.scene.add.image(x, y, ATLAS_KEY, art).setOrigin(0.5, 0).setDepth(depth);
    this.objects.push(image);
    if (text) this.write(image, text, art === "cau_doi");
    else this.addGlow(x, y + image.height * 0.6);
  }

  /** Gold lettering on a blank sign, as big as its frame allows. A couplet reads downwards, a word a line. */
  private write(sign: Phaser.GameObjects.Image, text: string, downwards: boolean) {
    const label = this.scene.add
      .text(sign.x, sign.y + sign.height / 2, downwards ? text.split(" ").join("\n") : text, {
        fontFamily: "sans-serif",
        fontSize: downwards ? "11px" : "17px",
        fontStyle: "bold",
        color: "#ffe9a8",
        align: "center",
        lineSpacing: downwards ? 4 : 0,
      })
      .setStroke("#7a1020", 3)
      .setResolution(2)
      .setOrigin(0.5)
      .setDepth(sign.depth + 0.1);
    label.setScale(Math.min(1, (sign.width - (downwards ? 4 : 20)) / label.width));
    this.objects.push(label);
  }

  private stand({ art, x, y, flip }: StandingPiece) {
    const image = this.scene.add.image(x, y, ATLAS_KEY, art).setOrigin(0.5, 1).setDepth(y).setFlipX(!!flip);
    this.objects.push(image);
    const { width: w, height: h } = image;
    this.standing.push({ image, free: true, box: { left: x - w * 0.42, right: x + w * 0.42, top: y - h, bottom: y } });
  }

  private addGlow(x: number, y: number) {
    if (!this.scene.textures.exists(GLOW_KEY)) return;
    const image = this.scene.add
      .image(x, y, GLOW_KEY)
      .setTint(LANTERN_GLOW.color)
      .setScale((LANTERN_GLOW.radius * 2) / GLOW_PX)
      .setDepth(GLOW_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false);
    this.objects.push(image);
    this.glows.push({ image, phase: Math.random() * Math.PI * 2 });
  }
}
