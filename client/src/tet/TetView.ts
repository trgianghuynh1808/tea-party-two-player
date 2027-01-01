import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  areaOf,
  getHouse,
  hasMiniGames,
  houseDoor,
  houseList,
  housePictureBox,
  houseRect,
  houseRoomAt,
  housesOf,
  weatherOfSlot,
  type Area,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { onEventChange, startEventStore } from "../noel/eventStore";
import { overlaps, placedBoxes, type Box } from "../noel/placedBoxes";
import { Fireworks } from "./Fireworks";
import { PetalFall } from "./PetalFall";
import { ATLAS_KEY, PETALS, PETAL_TURNS, frameOf, loadTetArt } from "./tetArt";
import { tetEffects } from "./tetEffects";
import { removeTetHats, updateTetHats } from "./tetHats";
import {
  LIGHTS_ON,
  STRING_WIDTH,
  TET_LAYOUT,
  houseFrontDecor,
  houseRoomDecor,
  miniGameGateDecor,
  type HungPiece,
  type StandingPiece,
  type StringRow,
  type TetLayout,
} from "./tetLayout";
import { isTetFireworksOn, isTetThemeOn } from "./tetRules";

/** Lamp glow texture made by LightView; its layer, above the night tint. */
const GLOW_KEY = "light-glow";
const GLOW_PX = 128;
const GLOW_DEPTH = 9501;
const GLOW_COLOR = 0xff9a55;
const LANTERN_GLOW = { radius: 84, strength: 0.34 };
/** Strings hang side by side and their lights add up: each one only a little, or the wall behind them burns out. */
const STRING_GLOW = { radius: 76, strength: 0.1 };
const STALL_GLOW = { radius: 56, strength: 0.3 };
const NIGHT_FADE_SECONDS = 3;
/** Someone right behind a piece: it turns see-through, so nobody gets lost. */
const BEHIND_ALPHA = 0.4;
const SPACE_CHECK_SECONDS = 0.5;
/** Where nothing falls and nothing flies: under a roof, and in the climb. */
const SHELTERED: readonly Area[] = ["shop", "restaurant", "house", "minigame"];
/** Fallen blossoms lie on the ground, under the doormats and hints. */
const GROUND_DEPTH = -905;
/** A house's decorations fade with it while somebody stands behind it (HouseView.COVERING_ALPHA). */
const COVERING_ALPHA = 0.45;

interface Standing {
  image: Phaser.GameObjects.Image;
  box: Box;
  free: boolean;
}

interface Glow {
  image: Phaser.GameObjects.Image;
  strength: number;
  phase: number;
  /** The piece it shines from: no piece, no light. */
  from?: Standing;
}

/** What hangs on one house, faded with it. */
interface HouseFront {
  objects: (Phaser.GameObjects.Image | Phaser.GameObjects.Text)[];
  box: Box;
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
  private houseFronts: HouseFront[] = [];
  /** What `varying()` was when the area was built. */
  private builtFor?: string;
  private glows: Glow[] = [];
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
      removeTetHats(scene);
    };
    scene.events.once(SHUTDOWN, stop).once(DESTROY, stop);
    this.refresh();
  }

  /** The event or the area changed: put up exactly what should be there now. */
  private refresh() {
    this.stopLoading?.();
    this.stopLoading = undefined;
    this.clear();
    if (!isTetThemeOn()) removeTetHats(this.scene);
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
    // A house bought, moved or sold, or the room grown: build again.
    if (this.builtFor !== undefined && this.builtFor !== this.varying()) {
      this.clear();
      this.build(area);
    }
    this.updateNight(dt);
    this.updateStanding(dt);
    this.updateHouseFronts(dt);
    if (this.artReady && isTetThemeOn()) updateTetHats(this.scene);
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
    for (const { image, strength, phase, from } of this.glows) {
      image.setVisible(shown && (!from || from.free));
      // Candles waver.
      if (shown) image.setAlpha(this.night * strength * (1 + 0.12 * Math.sin(this.clock * 2.3 + phase)));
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
    this.houseFronts = [];
    this.glows = [];
    this.builtFor = undefined;
  }

  // ---------------------------------------------------------------- Putting an area's pieces up

  /** What the dressing of the current area depends on besides the area itself. */
  private varying(): string {
    const houses = houseList(housesOf(this.room.state));
    if (this.area === "yard") {
      const fronts = houses.map((h) => (h ? `${h.kind},${h.cx},${h.cy}` : "")).join(";");
      return `${fronts}|${hasMiniGames(this.room.state.minigame)}`;
    }
    if (this.area !== "house") return "";
    const room = this.myRoom();
    return room ? `${room.x},${room.width},${room.height}` : "";
  }

  private myRoom() {
    const me = this.room.state.players.get(this.room.sessionId);
    return me && houseRoomAt(me, housesOf(this.room.state));
  }

  private build(area: Area) {
    this.builtFor = this.varying();
    this.put(TET_LAYOUT[area]);
    if (area === "yard") {
      if (hasMiniGames(this.room.state.minigame)) this.put(miniGameGateDecor());
      for (const house of houseList(housesOf(this.room.state))) this.dressHouse(house);
    }
    const room = area === "house" ? this.myRoom() : undefined;
    if (room) this.put(houseRoomDecor(room));
    this.spaceCheckIn = 0;
    this.updateNight(0);
    this.updateStanding(0);
  }

  private put({ standing, hung, strings, petals }: TetLayout) {
    for (const p of petals) this.strew(p);
    for (const p of strings) this.string(p);
    for (const p of hung) this.hang(p);
    for (const p of standing) this.stand(p);
  }

  /** The front of one of the players' houses. Its pots stand on the house's own footprint, so they never block anybody. */
  private dressHouse(house: ReturnType<typeof houseList>[number]) {
    const def = house && getHouse(house.kind);
    const rect = houseRect(house);
    const door = houseDoor(house);
    if (!def || !rect || !door) return;
    const { standing, hung, petals } = houseFrontDecor(rect, (door.enter.left + door.enter.right) / 2);
    const from = this.objects.length;
    for (const p of petals) this.strew(p);
    const own = this.objects.length;
    for (const p of hung) this.hang(p);
    for (const p of standing) this.scenery(p).setDepth(rect.bottom + 0.3);
    const objects = this.objects.slice(Math.max(from, own)).filter((o) => !this.glows.some((g) => g.image === o));
    this.houseFronts.push({ objects: objects as HouseFront["objects"], box: housePictureBox(def, rect) });
  }

  private updateHouseFronts(dt: number) {
    const people: { x: number; y: number }[] = [];
    this.room.state.players.forEach((p) => people.push(p));
    for (const { objects, box } of this.houseFronts) {
      const covering = people.some((p) => p.y < box.bottom && p.y > box.top + 6 && p.x > box.left - 8 && p.x < box.right + 8);
      for (const o of objects) o.setAlpha(Phaser.Math.Linear(o.alpha, covering ? COVERING_ALPHA : 1, Math.min(1, dt * 5)));
    }
  }

  private string({ x, y, count, depth }: StringRow) {
    for (let i = 0; i < count; i++) {
      const left = x + i * STRING_WIDTH;
      const image = this.scene.add.image(left, y, ATLAS_KEY, "day_nho").setOrigin(0).setDepth(depth);
      this.objects.push(image);
      this.addGlow(left + STRING_WIDTH / 2, y + image.height * 0.6, STRING_GLOW);
    }
  }

  /** Fallen blossoms over a box; the same places every time. */
  private strew({ left, top, width, height, count }: TetLayout["petals"][number]) {
    for (let i = 0; i < count; i++) {
      // The R2 sequence: these two steps belong together, others line the points up in slanted rows.
      const x = left + ((i * 0.754878 + 0.1) % 1) * width;
      const y = top + ((i * 0.56984 + 0.3) % 1) * height;
      const frame = frameOf(PETALS[(i * 5) % 2], i % (2 * PETAL_TURNS));
      this.objects.push(this.scene.add.image(x, y, ATLAS_KEY, frame).setDepth(GROUND_DEPTH).setAlpha(0.9));
    }
  }

  private hang({ art, x, y, depth, text }: HungPiece) {
    const image = this.scene.add.image(x, y, ATLAS_KEY, art).setOrigin(0.5, 0).setDepth(depth);
    this.objects.push(image);
    if (text) this.write(image, text, art === "cau_doi" || art === "cau_doi_nho");
    else if (art === "long_den" || art === "day_long_den") this.addGlow(x, y + image.height * 0.6, LANTERN_GLOW);
  }

  /** Gold lettering on a blank sign, as big as its frame allows. A couplet reads downwards, a word a line. */
  private write(sign: Phaser.GameObjects.Image, text: string, downwards: boolean) {
    const label = this.scene.add
      .text(sign.x, sign.y + sign.height / 2, downwards ? text.split(" ").join("\n") : text, {
        fontFamily: "sans-serif",
        fontSize: downwards ? "11px" : sign.width < 100 ? "13px" : "17px",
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

  private scenery({ art, x, y, flip }: StandingPiece) {
    const image = this.scene.add.image(x, y, ATLAS_KEY, art).setOrigin(0.5, 1).setDepth(y).setFlipX(!!flip);
    this.objects.push(image);
    return image;
  }

  private stand(piece: StandingPiece) {
    const { x, y } = piece;
    const image = this.scenery(piece);
    const { width: w, height: h } = image;
    const standing = { image, free: true, box: { left: x - w * 0.42, right: x + w * 0.42, top: y - h, bottom: y } };
    this.standing.push(standing);
    for (const [dx, dy] of LIGHTS_ON[piece.art] ?? []) this.addGlow(x + dx, y + dy, STALL_GLOW, standing);
  }

  private addGlow(x: number, y: number, { radius, strength }: { radius: number; strength: number }, from?: Standing) {
    if (!this.scene.textures.exists(GLOW_KEY)) return;
    const image = this.scene.add
      .image(x, y, GLOW_KEY)
      .setTint(GLOW_COLOR)
      .setScale((radius * 2) / GLOW_PX)
      .setDepth(GLOW_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false);
    this.objects.push(image);
    this.glows.push({ image, strength, from, phase: Math.random() * Math.PI * 2 });
  }
}
