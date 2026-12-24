import type Phaser from "phaser";

/**
 * All places of the world live in one scene, and Phaser submits every visible object to WebGL however far off screen it
 * is. `cullOffscreen` leaves out what certainly lies outside the camera's view; anything it can't measure is drawn.
 * Only types are imported from Phaser, so the maths also runs in unit tests.
 */

/** World px drawn beyond the view: outlines, camera rounding, and touch areas larger than the picture they belong to. */
const MARGIN = 32;

/** The fields read here; every game object has some of them. */
interface Drawable {
  type: string;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  visible: boolean;
  scrollFactorX: number;
  scrollFactorY: number;
  width: number;
  height: number;
  displayOriginX: number;
  displayOriginY: number;
  flipX?: boolean;
  flipY?: boolean;
  isStroked?: boolean;
  lineWidth?: number;
  list?: Drawable[];
  commandBuffer?: number[];
  hasPostPipeline?: boolean;
  preFX?: { list: unknown[] } | null;
}

interface View {
  x: number;
  y: number;
  right: number;
  bottom: number;
}

/** Objects whose whole picture is their width x height around the origin. */
const BOXED = new Set(["Image", "Sprite", "Text", "TileSprite", "NineSlice", "Rectangle", "Ellipse", "Arc", "RenderTexture"]);

/** Numbers each Graphics command takes in the buffer, itself included (Phaser's gameobjects/graphics/Commands.js). */
const COMMAND_SIZE: Record<number, number> = { 0: 8, 1: 1, 2: 1, 3: 5, 4: 3, 5: 3, 6: 4, 7: 3, 8: 1, 9: 1, 10: 7, 11: 7, 21: 9, 22: 7 };

// The box measured last. Module variables instead of an object per call: this runs for every object on every frame.
let left = 0;
let top = 0;
let right = 0;
let bottom = 0;

/** Box of the drawing commands in the Graphics' own space; false = empty or not measurable (it moves its own origin). */
function measureCommands(c: number[]): boolean {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  let line = 1;
  for (let i = 0; i < c.length; ) {
    const command = c[i];
    const size = COMMAND_SIZE[command];
    if (!size) return false;
    if (command === 0) {
      const radius = Math.abs(c[i + 3]);
      l = Math.min(l, c[i + 1] - radius);
      r = Math.max(r, c[i + 1] + radius);
      t = Math.min(t, c[i + 2] - radius);
      b = Math.max(b, c[i + 2] + radius);
    } else if (command === 3) {
      l = Math.min(l, c[i + 1], c[i + 1] + c[i + 3]);
      r = Math.max(r, c[i + 1], c[i + 1] + c[i + 3]);
      t = Math.min(t, c[i + 2], c[i + 2] + c[i + 4]);
      b = Math.max(b, c[i + 2], c[i + 2] + c[i + 4]);
    } else if (command === 4 || command === 5 || command === 10 || command === 11) {
      for (let k = i + 1; k < i + size; k += 2) {
        l = Math.min(l, c[k]);
        r = Math.max(r, c[k]);
        t = Math.min(t, c[k + 1]);
        b = Math.max(b, c[k + 1]);
      }
    } else if (command === 6 || command === 22) {
      line = Math.max(line, c[i + 1]);
    }
    i += size;
  }
  if (l > r) return false;
  left = l - line;
  top = t - line;
  right = r + line;
  bottom = b + line;
  return true;
}

/** Box of `o` in the space it is placed in (the world, or its container); false = unknown. */
function measure(o: Drawable): boolean {
  if (o.hasPostPipeline || o.preFX?.list.length) return false; // effects may reach outside the picture
  if (o.type === "Graphics") {
    if (!measureCommands(o.commandBuffer!)) return false;
  } else if (o.type === "Container") {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (const child of o.list!) {
      if (!child.visible) continue;
      if (child.scrollFactorX !== 1 || child.scrollFactorY !== 1 || !measure(child)) return false;
      l = Math.min(l, left);
      t = Math.min(t, top);
      r = Math.max(r, right);
      b = Math.max(b, bottom);
    }
    if (l > r) return false;
    left = l;
    top = t;
    right = r;
    bottom = b;
  } else if (BOXED.has(o.type)) {
    const edge = o.isStroked ? o.lineWidth! : 0;
    left = -o.displayOriginX - edge;
    top = -o.displayOriginY - edge;
    right = o.width - o.displayOriginX + edge;
    bottom = o.height - o.displayOriginY + edge;
    // Mirrored inside its box, or around the origin when the frame brings its own pivot: hold both.
    if (o.flipX) left = -(right = Math.max(-left, right));
    if (o.flipY) top = -(bottom = Math.max(-top, bottom));
  } else {
    return false;
  }
  if (o.rotation) {
    const reach = Math.hypot(Math.max(-left, right) * o.scaleX, Math.max(-top, bottom) * o.scaleY);
    left = o.x - reach;
    right = o.x + reach;
    top = o.y - reach;
    bottom = o.y + reach;
    return true;
  }
  const x1 = o.x + left * o.scaleX;
  const x2 = o.x + right * o.scaleX;
  const y1 = o.y + top * o.scaleY;
  const y2 = o.y + bottom * o.scaleY;
  left = Math.min(x1, x2);
  right = Math.max(x1, x2);
  top = Math.min(y1, y2);
  bottom = Math.max(y1, y2);
  return true;
}

/** False only when `o` certainly lies outside `view`. Things fixed to the screen, and unknown sizes, always count as seen. */
export function mayShow(o: Phaser.GameObjects.GameObject, view: View): boolean {
  const d = o as unknown as Drawable;
  if (d.scrollFactorX !== 1 || d.scrollFactorY !== 1 || !measure(d)) return true;
  return !(right < view.x - MARGIN || left > view.right + MARGIN || bottom < view.y - MARGIN || top > view.bottom + MARGIN);
}

/** Whole-px box around everything a Graphics draws, in its own space; undefined = empty or not measurable. */
export function graphicsBox(g: Phaser.GameObjects.Graphics): { x: number; y: number; width: number; height: number } | undefined {
  if (!measureCommands(g.commandBuffer as number[])) return undefined;
  const x = Math.floor(left);
  const y = Math.floor(top);
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
}

let drawn = 0;
/** Top-level objects handed to the renderer in the last frame, all cameras together. */
export const drawnObjects = (): number => drawn;

/**
 * Draw only what each camera of `scene` can see. Asked per camera right after it moved for this frame, so fast objects,
 * a jump to another place, any zoom and several cameras all work, and nobody's `visible` changes.
 */
export function cullOffscreen(scene: Phaser.Scene): void {
  // One list for every frame: the renderer goes through it before the next camera asks.
  const seen: Phaser.GameObjects.GameObject[] = [];
  scene.events.on("prerender", () => (drawn = 0));
  scene.cameras.getVisibleChildren = (children, camera) => {
    let n = 0;
    const view = camera.worldView;
    const upright = !(camera as unknown as { rotation: number }).rotation; // worldView ignores a turned camera
    for (const child of children) if (child.willRender(camera) && (!upright || mayShow(child, view))) seen[n++] = child;
    seen.length = n;
    drawn += n;
    return seen;
  };
}
