// How a player is drawn: one PlayerBody per player, inside the container that ShopScene moves around. It turns what the
// player is doing into a pose of the fashion art, draws both people of a carry / cradle / hug / kiss in one sprite, and
// tells where the hands and the top of the head are. ShopScene keeps the positions, the names and the props.
import Phaser from "phaser";
import { DANCE_FPS, TANTRUM_FPS, defaultLook, decodeLook, type Look } from "@boba/shared";
import type { Player } from "@boba/shared/schema";
import { FEET_Y } from "../scenes/characterArt";
import type { FashionSheet, PairKind } from "./composer";
import { FashionPerson, sceneFashion, sitPose, walkPose } from "./sceneFashion";

export type { PairKind } from "./composer";

/** Top of an average head above the feet while the clothes are still loading. */
const HEAD_TOP = -66;
const PAIR_FPS = 7;
/** Hands of someone whose pose has none (or is still loading), from the feet: only a fallback for the art's own points. */
const HANDS: readonly [number, number] = [0, -21];

/**
 * In bed the lying figure (head to the right in the art) is turned upright: its head centre goes on the pillow and
 * everything below the shoulders (left of BED_CUT_X in the frame) is under the blanket.
 */
const BED_HEAD = { x: 14, y: -11 };
const BED_CUT_X = 46;
/** How much lower the top of the head (or hat) is than when standing: the same art, turned upright around the pillow. */
const BED_LOWER = 32;

/** Seats that hide the legs (bath tub): height of a seated figure and the row of its feet in the frame. */
const SIT_HEIGHT = 62;
const SIT_FEET_ROW = 81;

/** The look to draw a player with. An older server sends none: a plain character of the old character's gender. */
export const lookOf = (player: Pick<Player, "look" | "gender">): Look =>
  player.look ? decodeLook(player.look) : defaultLook(player.gender === "male" ? "khoa" : "mai");
/** Changes exactly when `lookOf` would. */
const lookKeyOf = (player: Pick<Player, "look" | "gender">) => player.look || player.gender;

/** What one player does right now, for `PlayerBody.show`. */
export type BodyAction =
  | { do: "walk"; direction: string; /** Seconds walking, 0 = standing. */ phase: number; holding: boolean }
  | { do: "fish"; direction: string; /** A fish is pulling. */ pulling: boolean }
  | { do: "sit"; direction: string; /** Px the art stands lower than the container. */ drop: number; /** Share of the figure above the seat's edge; 1 = all. */ share: number }
  | { do: "dance" | "tantrum" | "sleep" | "bed" };

/** The body as drawn, for the test hook. */
export interface BodyInfo {
  /** Frame of the art on screen: "walk_left_0", "sit_down", "carry_1"... */
  pose: string;
  textureKey: string;
  /** Dressed (not the silhouette, and not default clothes instead of a late item). */
  ready: boolean;
  cropHeight: number | null;
  look: Look;
}

interface PairView {
  key: string;
  kind: PairKind;
  sprite: Phaser.GameObjects.Sprite | undefined;
  frame: string;
  sheet: FashionSheet | undefined;
  release(): void;
  /** The sheet of the same pair in other clothes, kept until the new one is ready. */
  before: PairView | undefined;
}

export class PlayerBody {
  /** The player alone; hidden while a pair sprite is shown. */
  readonly sprite: Phaser.GameObjects.Sprite;
  private readonly person: FashionPerson;
  private look: Look;
  private lookKey: string;
  private action: BodyAction["do"] = "walk";
  /** Seconds since `action` started. */
  private clock = 0;
  private pair: PairView | undefined;
  /** Someone else's pair sprite draws this player. */
  private drawnByOther = false;
  private cropHeight: number | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    player: Pick<Player, "look" | "gender">,
  ) {
    this.look = lookOf(player);
    this.lookKey = lookKeyOf(player);
    this.person = new FashionPerson(scene, this.look, "full");
    this.sprite = this.person.sprite.setPosition(0, FEET_Y);
    this.sprite.once(Phaser.GameObjects.Events.DESTROY, () => this.endPair());
  }

  /** Follow the synced look; the old clothes stay on until the new ones are ready. */
  sync(player: Pick<Player, "look" | "gender">) {
    const key = lookKeyOf(player);
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.look = lookOf(player);
    this.person.setLook(this.look);
  }

  /** Draw the player alone, doing `action`. Call every frame. `pairComing`: showPair is still waiting for its picture. */
  show(action: BodyAction, dt: number, pairComing = false) {
    if (!pairComing) this.endPair();
    if (action.do === this.action) this.clock += dt;
    else {
      this.action = action.do;
      this.clock = 0;
      this.sprite.setCrop().setAngle(0).setPosition(0, FEET_Y);
      this.cropHeight = null;
    }
    this.sprite.setVisible(!this.drawnByOther);
    switch (action.do) {
      case "walk":
        return this.person.setPose(walkPose(action.direction, action.phase, action.holding));
      case "fish":
        return this.person.setPose(`fish_${action.direction}_${action.pulling ? 1 : 0}`);
      case "dance":
        return this.person.setPose(`dance_${Math.floor(this.clock * DANCE_FPS) % 6}`);
      case "tantrum":
        return this.person.setPose(`cry_${Math.floor(this.clock * TANTRUM_FPS) % 2}`);
      case "sleep":
        return this.person.setPose("sleep_0");
      case "bed":
        this.person.setPose("sleep_0");
        // Only the lying art (wider than tall), not the silhouette or the plain figure.
        if (this.sprite.frame.width > this.sprite.frame.height) {
          this.sprite.setAngle(-90).setPosition(-BED_HEAD.y, BED_HEAD.x).setCrop(BED_CUT_X, 0, 200, 200);
        }
        return;
      case "sit": {
        this.person.setPose(sitPose(action.direction));
        this.sprite.y = FEET_Y + action.drop;
        const crop = action.share < 1 ? SIT_FEET_ROW - (1 - action.share) * SIT_HEIGHT : null;
        if (crop === this.cropHeight) return;
        this.cropHeight = crop;
        if (crop === null) this.sprite.setCrop();
        else this.sprite.setCrop(0, 0, 200, crop);
      }
    }
  }

  /**
   * Draw this player and `other` together, `x` px beside this player's feet. `a` = the one who carries, cradles, or
   * stands on the right. Returns false while the picture is still being made: draw the two apart for now.
   */
  showPair(kind: PairKind, a: PlayerBody, b: PlayerBody, opts: { x: number; phase: number; flip: boolean }): boolean {
    const key = `${kind}|${a.lookKey}|${b.lookKey}`;
    if (this.pair?.key !== key) this.startPair(key, kind, a.look, b.look);
    const pair = this.pair!;
    if (!pair.sprite) return false;
    // Frame 1 is the standing one, as in the walk cycle.
    pair.frame = `${kind}_${kind === "hug" || kind === "kiss" ? 0 : opts.phase > 0 ? [0, 1, 2, 1][Math.floor(opts.phase * PAIR_FPS) % 4] : 1}`;
    // A negative scale mirrors around the feet.
    pair.sprite.setFrame(pair.frame).setPosition(opts.x, FEET_Y).setScale(opts.flip ? -1 : 1, 1);
    this.sprite.setVisible(false);
    return true;
  }

  /** Both people are on screen in this body's pair sprite. */
  get pairShown(): boolean {
    return !!this.pair?.sprite;
  }

  /** This player is in the partner's pair sprite, so the body itself is not drawn. */
  setDrawnByOther(hidden: boolean) {
    if (hidden === this.drawnByOther) return;
    this.drawnByOther = hidden;
    this.sprite.setVisible(!hidden && !this.pairShown);
  }

  /** Top of the head (or hat) in the container; steady while the pose moves. */
  get top(): number {
    if (this.pair?.sprite) return FEET_Y + (this.pair.sheet?.frames[`${this.pair.kind}_0`]?.top ?? HEAD_TOP);
    const { person } = this;
    if (this.action === "bed") return FEET_Y + BED_LOWER + (person.top("walk_down_1") ?? HEAD_TOP);
    const top =
      this.action === "dance"
        ? Math.min(...[0, 1, 2, 3, 4, 5].map((n) => person.top(`dance_${n}`) ?? HEAD_TOP))
        : person.top({ walk: "walk_down_1", fish: "walk_down_1", sit: "sit_down", tantrum: "cry_0", sleep: "sleep_0" }[this.action]);
    return this.sprite.y + (top ?? HEAD_TOP);
  }

  /** Where the hands are, in the container; undefined in poses that hold nothing. */
  get hand(): { x: number; y: number } | undefined {
    if (this.pair?.sprite || (this.action !== "walk" && this.action !== "fish")) return undefined;
    const [x, y] = this.person.hand ?? HANDS;
    return { x, y: this.sprite.y + y };
  }

  info(): BodyInfo {
    const { pair } = this;
    const sprite = pair?.sprite ?? this.sprite;
    return {
      pose: pair?.sprite ? pair.frame : this.person.poseName,
      textureKey: sprite.texture.key,
      ready: this.person.dressed,
      cropHeight: this.cropHeight,
      look: this.look,
    };
  }

  private startPair(key: string, kind: PairKind, a: Look, b: Look) {
    // Same two people in new clothes: the old picture stays until the new one is there.
    const last = this.pair?.kind === kind ? this.pair : undefined;
    if (!last) this.endPair();
    // The one whose picture is on screen: `last`, or the one before if the picture of `last` never came.
    const old = last?.before ?? last;
    if (last && last !== old) {
      last.before = undefined;
      last.release();
    }
    const pair: PairView = { key, kind, sprite: old?.sprite, frame: old?.frame ?? `${kind}_0`, sheet: old?.sheet, release: () => undefined, before: old };
    this.pair = pair;
    const handle = sceneFashion(this.scene).acquirePair(kind, a, b, (texture, sheet) => {
      // The plain figure stands for one person only: two of those, apart, say more than one for both.
      // `pair` may be the old clothes by now: a better picture of them frees the one on screen, so show it.
      const now = this.pair;
      if (sheet.standIn || !now || (now !== pair && now.before !== pair)) return;
      now.sheet = sheet;
      if (!now.sprite) {
        now.sprite = this.scene.add.sprite(0, FEET_Y, texture, now.frame).setVisible(false);
        const { parentContainer } = this.sprite;
        parentContainer?.addAt(now.sprite, parentContainer.getIndex(this.sprite) + 1);
        now.sprite.setVisible(true);
        this.sprite.setVisible(false);
      } else now.sprite.setTexture(texture, now.frame);
      if (now !== pair) return;
      pair.before?.release();
      pair.before = undefined;
    });
    pair.release = () => {
      handle.release();
      pair.before?.release();
    };
  }

  private endPair() {
    const { pair } = this;
    if (!pair) return;
    this.pair = undefined;
    pair.sprite?.destroy();
    pair.release();
  }
}
