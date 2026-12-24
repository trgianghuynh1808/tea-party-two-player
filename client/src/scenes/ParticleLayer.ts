import Phaser from "phaser";
import { WORLD_HEIGHT } from "@boba/shared";

const TEXTURE_KEY = "weather-particles";
/** Two sizes of dot: shrinking the big one to a snowflake would leave a ragged edge. `cell` = its square on the texture. */
const DOTS = {
  small: { x: 2, cell: 10, diameter: 8 },
  big: { x: 14, cell: 24, diameter: 20 },
};
/** A 1 px wide stroke with a clear column on both sides, which keeps it smooth when slanted. */
const LINE = { x: 42, width: 3, length: 16 };

function ensureTexture(scene: Phaser.Scene) {
  if (scene.textures.exists(TEXTURE_KEY)) return;
  const texture = scene.textures.createCanvas(TEXTURE_KEY, 48, 28);
  if (!texture) return;
  const ctx = texture.getContext();
  ctx.fillStyle = "#ffffff";
  for (const [name, { x, cell, diameter }] of Object.entries(DOTS)) {
    ctx.beginPath();
    ctx.arc(x + cell / 2, 2 + cell / 2, diameter / 2, 0, Math.PI * 2);
    ctx.fill();
    texture.add(name, 0, x, 2, cell, cell);
  }
  ctx.fillRect(LINE.x + 1, 2, 1, LINE.length);
  texture.add("line", 0, LINE.x, 2, LINE.width, LINE.length);
  texture.refresh();
}

/**
 * Screen-space particles as tinted copies of one small texture (a single draw call), placed anew on every frame between
 * `begin` and `end`. The same circles on a Graphics cost about a hundred points each, every frame.
 */
export class ParticleLayer {
  private readonly box: Phaser.GameObjects.Container;
  private readonly images: Phaser.GameObjects.Image[] = [];
  private readonly beams: Phaser.GameObjects.Triangle[] = [];
  private usedImages = 0;
  private usedBeams = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    ensureTexture(scene);
    this.box = scene.add.container(0, 0).setScrollFactor(0).setDepth(depth).setVisible(false);
  }

  begin() {
    this.usedImages = 0;
    this.usedBeams = 0;
  }

  /** An ellipse of `width` x `height` px centred on (x, y). */
  dot(x: number, y: number, width: number, height: number, color: number, alpha: number) {
    const name = width > 10 ? "big" : "small";
    const { diameter } = DOTS[name];
    this.next(name).setPosition(x, y).setRotation(0).setScale(width / diameter, height / diameter).setTint(color).setAlpha(alpha);
  }

  /** A 1 px wide line. */
  line(x1: number, y1: number, x2: number, y2: number, color: number, alpha: number) {
    this.next("line")
      .setPosition((x1 + x2) / 2, (y1 + y2) / 2)
      .setRotation(Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2)
      .setScale(1, Math.hypot(x2 - x1, y2 - y1) / LINE.length)
      .setTint(color)
      .setAlpha(alpha);
  }

  /** A ray of light: `width` px wide from `x` on at the top edge, down to a point at `tipX` on the bottom edge. */
  beam(x: number, width: number, tipX: number, color: number, alpha: number) {
    let beam = this.beams[this.usedBeams];
    if (!beam) {
      beam = new Phaser.GameObjects.Triangle(this.scene).setOrigin(0);
      this.beams.push(beam);
      this.box.add(beam);
    }
    this.usedBeams += 1;
    beam.setTo(x, 0, x + width, 0, tipX, WORLD_HEIGHT).setFillStyle(color, alpha).setVisible(true);
  }

  end() {
    for (let i = this.usedImages; i < this.images.length; i++) this.images[i].setVisible(false);
    for (let i = this.usedBeams; i < this.beams.length; i++) this.beams[i].setVisible(false);
    this.box.setVisible(this.usedImages + this.usedBeams > 0);
  }

  private next(frame: string): Phaser.GameObjects.Image {
    let image = this.images[this.usedImages];
    if (!image) {
      image = new Phaser.GameObjects.Image(this.scene, 0, 0, TEXTURE_KEY);
      this.images.push(image);
      this.box.add(image);
    }
    this.usedImages += 1;
    if (image.frame.name !== frame) image.setFrame(frame);
    return image.setVisible(true);
  }
}
