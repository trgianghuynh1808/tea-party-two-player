import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import { EMPTY_CUP, INGREDIENTS, PROCESSES, isProcess, type IngredientId } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { CupView } from "./CupView";
import { CHEF_LOOK, STAFF_LOOK, npcHat, withNpcHat } from "../fashion/npcLooks";
import { FashionPerson, walkPose } from "../fashion/sceneFashion";
import { FEET_Y, HEAD_Y } from "./characterArt";
import type { Look } from "../../../shared/src/fashion";

/** Picture of a machine's ingredient for the thought bubble (the station icons in ShopScene). */
export interface StaffBubbleIcon {
  /** Loaded texture key (PNG artwork), or ... */
  textureKey?: string;
  /** ... an emoji shown as text. */
  emoji?: string;
  /** On-screen height in pixels. */
  height: number;
}

/** What the staff member is drawn as right now (read from the sprites, not the schema). */
export interface StaffRenderInfo {
  x: number;
  y: number;
  textureKey: string;
  /** The pose drawn, e.g. "walk_left_0"; "__BASE" while the uniform is still loading. */
  frame: string;
  bubbleVisible: boolean;
  bubbleWant: string;
  bubbleScale: number;
  /** Horizontal offset of the bubble centre from the character (positive = right of the head). */
  bubbleDx: number;
  /** Vertical offset of the bubble centre from the head (HEAD_Y); about 0 means level with the head. */
  bubbleDy: number;
}

/** Which NPC a StaffView draws: the tea shop's staff (cup/ingredient/serve bubbles) or the restaurant's chef. */
export type StaffViewMode = "tea" | "chef";

/** Further than this from the synced position the view snaps instead of sliding (e.g. after a shift reset). */
const SNAP_DISTANCE = 200;
/** Exponential smoothing rate toward the synced position (per second). */
const SMOOTHING = 12;
const HELD_CUP_HEIGHT = 20;
/** The bottom of the cup is this far below the hands: held around its top, clear of the face. */
const CUP_BELOW_HANDS = 12;
/** Hands before the uniform is loaded. */
const HAND_FALLBACK = [0, -21] as const;
const BUBBLE_CUP_HEIGHT = 30;
const BUBBLE_DEPTH = 9000;
const BUBBLE_W = 84;
const BUBBLE_H = 54;
/** The cloud and its contents are drawn around the bubble container's origin (local 0, 0). */
const BUBBLE_CENTER_Y = 0;
/** Bubble centre beside the character (screen px): clear of the cup held above the head. */
const BUBBLE_OFFSET_X = 44;
/** Bubble centre below the head height (screen px): level with the head. */
const BUBBLE_OFFSET_Y = 4;
/** Keep the bubble this far inside the right edge of the view, else it flips to the left side. */
const BUBBLE_EDGE_MARGIN = 4;
/** Scale of the whole thought bubble (cloud + contents), so it fits the 60 px character. */
const BUBBLE_SCALE = 0.6;

/**
 * A staff NPC: a character sprite that follows a `Staff` state (the server walks it), the item in its hand and a
 * thought bubble beside it (to the right, to the left near the right edge of the view) showing what it is about to
 * fetch or do (`want`). Visible to both players.
 * - "tea" (`state.staff`): an empty cup, an ingredient, or the finished drink it carries to serve.
 * - "chef" (`state.chef`): a glass, a food crate, a machine (emoji + name), or the drink it carries to serve.
 */
export class StaffView {
  private readonly staff: BobaShopState["staff"];
  private readonly look: Look;
  private readonly container: Phaser.GameObjects.Container;
  private readonly person: FashionPerson;
  private hat = npcHat();
  private readonly heldCup: CupView;
  private readonly bubble: Phaser.GameObjects.Container;
  private readonly bubbleCup: CupView;
  private readonly tailRight: Phaser.GameObjects.Graphics;
  private readonly tailLeft: Phaser.GameObjects.Graphics;
  private readonly bubbleImage: Phaser.GameObjects.Image;
  private readonly bubbleEmoji: Phaser.GameObjects.Text;
  private readonly bubbleDot: Phaser.GameObjects.Arc;
  private readonly bubbleText: Phaser.GameObjects.Text;
  private bubbleWant = "";
  private side = 1;
  private shownWant = "\0";
  private shownHeld = "\0";
  private placed = false;
  private lastX = 0;
  private lastY = 0;
  private walkPhase = 0;
  private cupBehind = false;

  constructor(
    private readonly scene: Phaser.Scene,
    room: Room<BobaShopState>,
    private readonly mode: StaffViewMode,
    private readonly iconFor: (ingredient: string) => StaffBubbleIcon | undefined,
  ) {
    this.staff = mode === "chef" ? room.state.chef : room.state.staff;
    this.look = mode === "chef" ? CHEF_LOOK : STAFF_LOOK;
    const shadow = scene.add.ellipse(0, FEET_Y, 44, 16, 0x6d4c41, 0.35);
    this.person = new FashionPerson(scene, withNpcHat(this.look, this.hat), "guest");
    this.person.sprite.setY(FEET_Y);
    this.heldCup = new CupView(scene, 0, 0, HELD_CUP_HEIGHT);
    this.container = scene.add.container(this.staff?.x ?? 0, this.staff?.y ?? 0, [shadow, this.person.sprite, this.heldCup]);

    // Thought bubble: its own container on top of everything so furniture and players never hide it.
    const cloud = scene.add.graphics();
    cloud.fillStyle(0x3d2c29, 0.18).fillEllipse(2, BUBBLE_CENTER_Y + 3, BUBBLE_W, BUBBLE_H);
    cloud.fillStyle(0xffffff).lineStyle(2, 0x8d6e63);
    cloud.fillEllipse(0, BUBBLE_CENTER_Y, BUBBLE_W, BUBBLE_H).strokeEllipse(0, BUBBLE_CENTER_Y, BUBBLE_W, BUBBLE_H);
    // Two little dots lead toward the character: the bubble sits to its right, so the tail goes lower-left. A mirrored
    // set serves the flipped (left-side) bubble; the text itself is never mirrored.
    const makeTail = (dir: number) => {
      const tail = scene.add.graphics();
      tail.fillStyle(0xffffff).lineStyle(2, 0x8d6e63);
      const x1 = dir * (BUBBLE_W / 2 - 2);
      const x2 = dir * (BUBBLE_W / 2 + 6);
      tail.fillCircle(x1, BUBBLE_CENTER_Y + 12, 5).strokeCircle(x1, BUBBLE_CENTER_Y + 12, 5);
      tail.fillCircle(x2, BUBBLE_CENTER_Y + 18, 3).strokeCircle(x2, BUBBLE_CENTER_Y + 18, 3);
      return tail;
    };
    this.tailLeft = makeTail(-1);
    this.tailRight = makeTail(1).setVisible(false);
    this.bubbleCup = new CupView(scene, 0, BUBBLE_CENTER_Y + BUBBLE_CUP_HEIGHT / 2, BUBBLE_CUP_HEIGHT);
    this.bubbleImage = scene.add.image(0, BUBBLE_CENTER_Y, "__MISSING").setVisible(false);
    this.bubbleEmoji = scene.add.text(0, BUBBLE_CENTER_Y, "", { fontFamily: "sans-serif", fontSize: "30px" }).setOrigin(0.5).setVisible(false);
    this.bubbleDot = scene.add.circle(0, BUBBLE_CENTER_Y, 12, 0xffffff).setStrokeStyle(2, 0x3d2c29).setVisible(false);
    this.bubbleText = scene.add
      .text(0, BUBBLE_CENTER_Y, "", { fontFamily: "sans-serif", fontSize: "12px", fontStyle: "bold", color: "#3d2c29" })
      .setOrigin(0.5)
      .setVisible(false);
    this.bubble = scene.add.container(0, 0, [cloud, this.tailLeft, this.tailRight, this.bubbleCup, this.bubbleImage, this.bubbleEmoji, this.bubbleDot, this.bubbleText]);
    this.bubble.setDepth(BUBBLE_DEPTH).setScale(BUBBLE_SCALE).setVisible(false);
  }

  /** Call once per frame. */
  update(dt: number) {
    const staff = this.staff;
    if (!staff) return;
    const c = this.container;
    const dist = Math.hypot(staff.x - c.x, staff.y - c.y);
    if (!this.placed || dist > SNAP_DISTANCE) {
      c.setPosition(staff.x, staff.y);
      this.lastX = staff.x;
      this.lastY = staff.y;
      this.placed = true;
    } else {
      const k = 1 - Math.exp(-SMOOTHING * dt);
      c.setPosition(c.x + (staff.x - c.x) * k, c.y + (staff.y - c.y) * k);
    }
    c.setDepth(c.y);

    // Walk cycle while the drawn position changes, like animateWalk for players.
    const moving = Math.hypot(c.x - this.lastX, c.y - this.lastY) > 0.3;
    this.lastX = c.x;
    this.lastY = c.y;
    this.walkPhase = moving ? this.walkPhase + dt : 0;
    this.person.setPose(walkPose(staff.direction, this.walkPhase, staff.held !== ""));
    const hat = npcHat();
    if (hat !== this.hat) {
      this.hat = hat;
      this.person.setLook(withNpcHat(this.look, hat));
    }

    if (staff.held !== this.shownHeld) {
      this.shownHeld = staff.held;
      this.heldCup.setItem(staff.held);
    }
    this.placeHeldCup(staff.direction === "up");
    this.updateBubble(staff.want, staff.held);
    if (this.bubble.visible) {
      // Right of the head by default; flip to the left when the bubble would cross the right edge of the view.
      const halfWidth = (BUBBLE_W / 2) * BUBBLE_SCALE;
      const right = this.scene.cameras.main.worldView.right;
      this.side = c.x + BUBBLE_OFFSET_X + halfWidth > right - BUBBLE_EDGE_MARGIN ? -1 : 1;
      this.tailLeft.setVisible(this.side === 1);
      this.tailRight.setVisible(this.side === -1);
      this.bubble.setPosition(c.x + this.side * BUBBLE_OFFSET_X, c.y + HEAD_Y + BUBBLE_OFFSET_Y);
    }
  }

  /** The cup stands in the hands; seen from behind, the body hides the lower part of it. */
  private placeHeldCup(behind: boolean) {
    const [x, y] = this.person.hand ?? HAND_FALLBACK;
    this.heldCup.setPosition(x, FEET_Y + y + CUP_BELOW_HANDS);
    if (behind === this.cupBehind) return;
    this.cupBehind = behind;
    if (behind) this.container.moveBelow<Phaser.GameObjects.GameObject>(this.heldCup, this.person.sprite);
    else this.container.moveAbove<Phaser.GameObjects.GameObject>(this.heldCup, this.person.sprite);
  }

  private updateBubble(want: string, held: string) {
    const visible = want !== "";
    this.bubble.setVisible(visible);
    this.bubbleWant = visible ? want : "";
    if (!visible) {
      this.shownWant = "\0";
      return;
    }
    const content = `${want}|${want === "serve" ? held : ""}`;
    if (content === this.shownWant) return;
    this.shownWant = content;

    this.bubbleCup.setVisible(false);
    this.bubbleImage.setVisible(false);
    this.bubbleEmoji.setVisible(false);
    this.bubbleDot.setVisible(false);
    this.bubbleText.setVisible(false);
    const cy = BUBBLE_CENTER_Y;
    this.bubbleEmoji.setFontSize(30).setPosition(0, cy);
    if (this.mode === "chef") {
      this.updateChefBubble(want, held);
      return;
    }
    if (want === "cup") {
      this.bubbleCup.setItem(EMPTY_CUP);
      this.bubbleCup.setX(0);
      return;
    }
    if (want === "serve") {
      this.bubbleCup.setItem(held || EMPTY_CUP);
      this.bubbleCup.setX(-16);
      this.bubbleText.setText("Giao").setPosition(18, cy).setVisible(true);
      return;
    }
    const icon = this.iconFor(want);
    if (icon?.textureKey && this.scene.textures.exists(icon.textureKey)) {
      this.bubbleImage.setTexture(icon.textureKey);
      this.bubbleImage.setScale(icon.height / this.bubbleImage.height).setPosition(0, cy).setVisible(true);
    } else if (icon?.emoji) {
      this.bubbleEmoji.setText(icon.emoji).setVisible(true);
    } else if (want in INGREDIENTS) {
      // No icon: a coloured dot with the ingredient's short name.
      const def = INGREDIENTS[want as IngredientId];
      this.bubbleDot.setFillStyle(def.color).setPosition(-22, cy).setVisible(true);
      this.bubbleText.setText(def.short).setPosition(14, cy).setVisible(true);
    }
  }

  /** Chef bubble: "glass", "food:<id>" (a cup item), "process:<id>" (machine emoji + name) or "serve" (carried drink). */
  private updateChefBubble(want: string, held: string) {
    const cy = BUBBLE_CENTER_Y;
    if (want === "serve") {
      this.bubbleCup.setItem(held || EMPTY_CUP);
      this.bubbleCup.setX(-16);
      this.bubbleText.setText("Giao").setPosition(18, cy).setVisible(true);
      return;
    }
    if (want.startsWith("process:")) {
      const id = want.slice("process:".length);
      if (!isProcess(id)) return;
      this.bubbleEmoji.setFontSize(24).setText(PROCESSES[id].icon).setPosition(0, cy - 8).setVisible(true);
      this.bubbleText.setText(PROCESSES[id].station).setPosition(0, cy + 14).setVisible(true);
      return;
    }
    // "glass" and "food:<id>" are items the cup view already draws.
    this.bubbleCup.setX(0);
    this.bubbleCup.setItem(want);
  }

  renderInfo(): StaffRenderInfo {
    return {
      x: this.container.x,
      y: this.container.y,
      textureKey: this.person.sprite.texture.key,
      frame: String(this.person.sprite.frame.name),
      bubbleVisible: this.bubble.visible,
      bubbleWant: this.bubbleWant,
      bubbleScale: this.bubble.scaleX,
      bubbleDx: this.bubble.x - this.container.x,
      bubbleDy: this.bubble.y - (this.container.y + HEAD_Y),
    };
  }

  destroy() {
    this.container.destroy();
    this.bubble.destroy();
  }
}
