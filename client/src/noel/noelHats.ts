import Phaser from "phaser";
import { artFrame, hasArt, loadHat, ownHatKey } from "./noelArt";

/** NPC sprites (customers, staff, chef) that wear a Santa hat while the decorations are up. */
const wearers = new Map<Phaser.GameObjects.Sprite, Wearer>();

interface Wearer {
  hat?: Phaser.GameObjects.Sprite;
  facingOf: FacingOf;
  /** The hat sheet of their own: on its way, or settled (there, or failed for now). */
  sheet?: "loading" | "settled";
}

/** Which way a frame of the wearer's sheet looks: 0 down, 1 left, 2 right, 3 up (the frames of hat.png). */
type FacingOf = (frame: number, sprite: Phaser.GameObjects.Sprite) => number;
/** Walk sheets have one row per direction, in that order. */
const facingByRow: FacingOf = (frame, sprite) =>
  Math.floor(frame / Math.max(1, Math.floor(sprite.texture.getSourceImage().width / sprite.frame.realWidth))) % 4;

const CHARACTER_KEY = "char-";
const PLAIN_HAT = "hat";
/** The plain hat covers this share more than the head is wide. */
const HAT_OVERHANG = 1.1;
/** Width of the brim in the plain hat (px). */
const HAT_BRIM_PX = 30;
/** Where the brim sits below the top of the head, as a share of the head's width. */
const BRIM_DROP = 0.32;
const HAT_FEET_Y = 24 / 32;

/**
 * Put a hat on this character sprite whenever the event is on. Call once, after the sprite is in its container (if it
 * has one). `facingOf` is only needed for sheets without the usual row per direction.
 */
export function wearNoelHat(sprite: Phaser.GameObjects.Sprite, facingOf: FacingOf = facingByRow): void {
  wearers.set(sprite, { facingOf });
  sprite.once(Phaser.GameObjects.Events.DESTROY, () => {
    wearers.get(sprite)?.hat?.destroy();
    wearers.delete(sprite);
  });
}

/** Called every frame while the hats are on. */
export function updateNoelHats(scene: Phaser.Scene): void {
  for (const [sprite, wearer] of wearers) {
    if (sprite.scene !== scene) continue;
    wearer.hat ??= createHat(scene, sprite, wearer);
    if (wearer.hat) place(wearer.hat, sprite, wearer.facingOf);
  }
}

/** Take off every hat in this scene. */
export function removeNoelHats(scene: Phaser.Scene): void {
  for (const [sprite, wearer] of wearers) {
    if (sprite.scene && sprite.scene !== scene) continue;
    wearer.hat?.destroy();
    wearer.hat = undefined;
  }
}

/**
 * The character's own hat sheet if it still matches the walk sheet it was drawn for, else the plain hat; undefined
 * while the sheet is on its way.
 */
function hatArtFor(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, wearer: Wearer): ReturnType<typeof artFrame> | undefined {
  const id = sprite.texture.key.slice(CHARACTER_KEY.length);
  const own = ownHatKey(id);
  if (own && !wearer.sheet) {
    wearer.sheet = "loading";
    loadHat(scene, id, () => (wearer.sheet = "settled"));
  }
  if (own && wearer.sheet === "loading") return undefined;
  if (own && scene.textures.exists(own)) {
    const a = scene.textures.get(own).getSourceImage();
    const b = sprite.texture.getSourceImage();
    if (a.width === b.width && a.height === b.height) return [own];
  }
  return hasArt(scene, PLAIN_HAT) ? artFrame(PLAIN_HAT) : undefined;
}

function createHat(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, wearer: Wearer) {
  const art = hatArtFor(scene, sprite, wearer);
  if (!art) return undefined;
  const parent = sprite.parentContainer;
  const hat = new Phaser.GameObjects.Sprite(scene, 0, 0, ...art);
  if (parent) parent.addAt(hat, parent.getIndex(sprite) + 1);
  else scene.add.existing(hat);
  return hat;
}

function place(hat: Phaser.GameObjects.Sprite, sprite: Phaser.GameObjects.Sprite, facingOf: FacingOf) {
  if (!sprite.parentContainer) hat.setDepth(sprite.depth + 0.01);
  if (!sprite.visible) return void hat.setVisible(false);
  const frame = Number(sprite.frame.name);
  if (hat.texture.key !== artFrame(PLAIN_HAT)[0]) {
    // Drawn on the character's own frame grid: the same frame at the same place.
    hat.setOrigin(sprite.originX, sprite.originY).setPosition(sprite.x, sprite.y).setScale(sprite.scaleX, sprite.scaleY);
    hat.setFrame(frame);
  } else {
    const head = headOf(sprite.texture, frame);
    if (!head) return void hat.setVisible(false);
    const scale = ((head.width * HAT_OVERHANG) / HAT_BRIM_PX) * sprite.scaleX;
    hat
      .setOrigin(0.5, HAT_FEET_Y)
      .setScale(scale)
      .setFrame(artFrame(PLAIN_HAT, facingOf(frame, sprite))[1]!)
      .setPosition(
        sprite.x + (head.x - sprite.frame.realWidth * sprite.originX) * sprite.scaleX * (sprite.flipX ? -1 : 1),
        sprite.y + (head.top + head.width * BRIM_DROP - sprite.frame.realHeight * sprite.originY) * sprite.scaleY,
      );
  }
  hat.setVisible(true).setFlipX(sprite.flipX).setAlpha(sprite.alpha);
}

interface Head {
  /** Middle, top row and width of the head, in px of the frame. */
  x: number;
  top: number;
  width: number;
}
const heads = new Map<string, (Head | undefined)[]>();

/** Find the head in every frame of a character sheet from its pixels, once per sheet (any character fits then). */
function headOf(texture: Phaser.Textures.Texture, frame: number): Head | undefined {
  let list = heads.get(texture.key);
  if (!list) {
    list = measureHeads(texture);
    heads.set(texture.key, list);
  }
  return list[frame];
}

function measureHeads(texture: Phaser.Textures.Texture): (Head | undefined)[] {
  const image = texture.getSourceImage() as HTMLImageElement;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return texture.getFrameNames().map((name) => {
    const f = texture.get(name);
    const rows: { left: number; right: number; count: number }[] = [];
    for (let y = 0; y < f.cutHeight; y++) {
      let left = -1;
      let right = -1;
      let count = 0;
      for (let x = 0; x < f.cutWidth; x++) {
        if (data[((f.cutY + y) * canvas.width + f.cutX + x) * 4 + 3] < 128) continue;
        if (left < 0) left = x;
        right = x;
        count++;
      }
      rows.push({ left, right, count });
    }
    // Ears, horns and loose hair tips are thin: the head starts where a row is reasonably full.
    const top = rows.findIndex((r) => r.count >= f.cutWidth * 0.2);
    if (top < 0) return undefined;
    const band = rows.slice(top, top + Math.round(f.cutHeight * 0.14)).filter((r) => r.count > 0);
    const left = Math.min(...band.map((r) => r.left));
    const right = Math.max(...band.map((r) => r.right));
    return { x: (left + right + 1) / 2, top, width: right - left + 1 };
  });
}
