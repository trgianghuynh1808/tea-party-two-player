// Thin Phaser wrapper over the composer: one texture per composed sheet, with the feet as each frame's pivot, so
// `sprite.setTexture(key, frame)` also places the sprite's origin. Textures are removed when the composer frees the
// sheet, i.e. never while a handle still shows it.
import Phaser from "phaser";
import type { Look } from "../../../shared/src/fashion";
import type { FashionComposer, FashionSheet, LookHandle, PairKind, PoseSet } from "./composer";

export class FashionTextures {
  private readonly retire = (sheet: FashionSheet) => {
    if (this.textures.exists(sheet.id)) this.textures.remove(sheet.id);
  };

  constructor(
    private readonly textures: Phaser.Textures.TextureManager,
    private readonly composer: FashionComposer,
  ) {
    composer.onRetire.add(this.retire);
  }

  /** `onTexture` runs for the first texture and for every later one; it must move the sprite to the new key at once. */
  acquire(look: Look, poses: PoseSet, onTexture: (key: string, sheet: FashionSheet) => void): LookHandle {
    return this.composer.acquire(look, poses, (sheet) => onTexture(this.ensure(sheet), sheet));
  }

  acquirePair(kind: PairKind, a: Look, b: Look, onTexture: (key: string, sheet: FashionSheet) => void): { release(): void } {
    return this.composer.acquirePair(kind, a, b, (sheet) => onTexture(this.ensure(sheet), sheet));
  }

  /** Call on scene shutdown, after releasing the handles. */
  destroy() {
    this.composer.onRetire.delete(this.retire);
    for (const key of this.textures.getTextureKeys()) if (key.startsWith("fashion-")) this.textures.remove(key);
  }

  private ensure(sheet: FashionSheet): string {
    if (this.textures.exists(sheet.id)) return sheet.id;
    // create() instead of addCanvas(): a CanvasTexture keeps a second copy of the pixels.
    const texture = this.textures.create(sheet.id, sheet.canvas as unknown as HTMLImageElement, sheet.canvas.width, sheet.canvas.height)!;
    texture.add("__BASE", 0, 0, 0, sheet.canvas.width, sheet.canvas.height);
    for (const [name, f] of Object.entries(sheet.frames)) {
      const frame = texture.add(name, 0, f.x, f.y, f.w, f.h);
      if (!frame) continue;
      frame.customPivot = true;
      frame.pivotX = f.ox / f.w;
      frame.pivotY = f.oy / f.h;
    }
    texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return sheet.id;
  }
}
