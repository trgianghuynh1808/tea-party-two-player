import Phaser from "phaser";
import { WORLD_WIDTH } from "@boba/shared";
import { ATLAS_KEY, FIREWORKS, fireworkAnim, frameOf } from "./tetArt";

/** Over the night tint and the lamp glows, under the HUD texts (10000). */
const DEPTH = 9502;
const GLOW_KEY = "light-glow";
const GLOW_PX = 128;
const GLOW_COLORS = { phao_do: 0xff6a4a, phao_vang: 0xffd36a, phao_tia: 0xff9a6a };
/** Rockets in the air at once, at most. */
const ROCKETS = 4;
const RISE_MS = 620;
const RISE_PX = 190;
/** Seconds between two volleys. */
const PAUSE = { min: 2.2, max: 4.6 };
/** Where they open, in the view: the upper part, clear of its edges. */
const SKY = { left: 110, right: WORLD_WIDTH - 110, top: 105, bottom: 250 };

interface Rocket {
  spark: Phaser.GameObjects.Image;
  burst: Phaser.GameObjects.Sprite;
  glow?: Phaser.GameObjects.Image;
  busy: boolean;
}

/**
 * Fireworks over the view: a spark climbs, opens from its middle and goes out. The same few objects every time, so
 * nothing piles up; they do not move with the camera.
 */
export class Fireworks {
  private readonly rockets: Rocket[] = [];
  private nextIn = 0.8;

  /** The atlas must be loaded. */
  constructor(private readonly scene: Phaser.Scene) {
    const { add, textures } = scene;
    for (let i = 0; i < ROCKETS; i++) {
      const spark = add.image(0, 0, ATLAS_KEY, frameOf("phao_vang", 0)).setScale(0.35, 0.7);
      const burst = add.sprite(0, 0, ATLAS_KEY, frameOf("phao_vang", 0));
      const glow = textures.exists(GLOW_KEY) ? add.image(0, 0, GLOW_KEY).setBlendMode(Phaser.BlendModes.ADD) : undefined;
      for (const o of [spark, burst, glow]) o?.setScrollFactor(0).setDepth(DEPTH).setVisible(false);
      glow?.setDepth(DEPTH - 0.1);
      this.rockets.push({ spark, burst, glow, busy: false });
    }
  }

  /** `night` 0..1: how much light they give. */
  update(dt: number, night: number) {
    this.nextIn -= dt;
    if (this.nextIn > 0) return;
    this.nextIn = Phaser.Math.FloatBetween(PAUSE.min, PAUSE.max);
    const count = Phaser.Math.Between(1, 3);
    const first = Phaser.Math.Between(SKY.left, SKY.right);
    for (let i = 0; i < count; i++) {
      // The others of a volley open beside the first.
      const x = Phaser.Math.Wrap(first + i * Phaser.Math.Between(150, 230), SKY.left, SKY.right);
      this.launch(x, Phaser.Math.Between(SKY.top, SKY.bottom), i * 260, night);
    }
  }

  private launch(x: number, y: number, delay: number, night: number) {
    const rocket = this.rockets.find((r) => !r.busy);
    if (!rocket) return;
    rocket.busy = true;
    const { spark, burst, glow } = rocket;
    const art = Phaser.Math.RND.pick([...FIREWORKS]);
    const scale = Phaser.Math.RND.pick([1, 1.5, 1.5, 2]);
    const { tweens } = this.scene;
    spark.setPosition(x, y + RISE_PX).setAlpha(0);
    tweens.add({
      targets: spark,
      y,
      alpha: { from: 1, to: 0.5 },
      delay,
      duration: RISE_MS,
      ease: "Cubic.easeOut",
      onStart: () => spark.setVisible(true),
      onComplete: () => {
        spark.setVisible(false);
        burst.setPosition(x, y).setScale(scale).setAlpha(1).setVisible(true).play(fireworkAnim(art));
        // Sinks a little while it goes out.
        tweens.add({ targets: burst, y: y + 16, alpha: 0.35, duration: 820, ease: "Quad.easeIn" });
        burst.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
          burst.setVisible(false);
          rocket.busy = false;
        });
        if (!glow) return;
        glow.setPosition(x, y).setTint(GLOW_COLORS[art]).setScale((scale * 190) / GLOW_PX).setAlpha(0.22 + 0.4 * night).setVisible(true);
        tweens.add({ targets: glow, alpha: 0, duration: 800, ease: "Quad.easeOut", onComplete: () => glow.setVisible(false) });
      },
    });
  }

  destroy() {
    for (const { spark, burst, glow } of this.rockets) {
      for (const o of [spark, burst, glow]) {
        if (!o) continue;
        this.scene.tweens?.killTweensOf(o);
        o.destroy();
      }
    }
    this.rockets.length = 0;
  }
}
