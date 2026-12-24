import Phaser from "phaser";
import { artFrame, hasArt } from "./noelArt";

/** Garden workers, who wear a Santa hat while the decorations are up (people drawn from a Look wear the wardrobe's one). */
const wearers = new Map<Phaser.GameObjects.Sprite, Wearer>();

interface Wearer {
  hat?: Phaser.GameObjects.Sprite;
  facingOf: FacingOf;
}

/** Which way a frame of the wearer's sheet looks: 0 down, 1 left, 2 right, 3 up (the frames of hat.png). */
type FacingOf = (frame: number, sprite: Phaser.GameObjects.Sprite) => number;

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
 * has one).
 */
export function wearNoelHat(sprite: Phaser.GameObjects.Sprite, facingOf: FacingOf): void {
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
    wearer.hat ??= createHat(scene, sprite);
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

function createHat(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite) {
  if (!hasArt(scene, PLAIN_HAT)) return undefined;
  const parent = sprite.parentContainer;
  const hat = new Phaser.GameObjects.Sprite(scene, 0, 0, ...artFrame(PLAIN_HAT));
  if (parent) parent.addAt(hat, parent.getIndex(sprite) + 1);
  else scene.add.existing(hat);
  return hat;
}

function place(hat: Phaser.GameObjects.Sprite, sprite: Phaser.GameObjects.Sprite, facingOf: FacingOf) {
  if (!sprite.parentContainer) hat.setDepth(sprite.depth + 0.01);
  if (!sprite.visible) return void hat.setVisible(false);
  const frame = Number(sprite.frame.name);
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
