import type { Player } from "@boba/shared/schema";
import { lookOf } from "../../fashion/playerView";
import { drawUntilComplete } from "../../fashion/redraw";
import { fashionComposer } from "../../fashion/sceneFashion";

/** Pixels of a face picture: the head of a character at its own size. */
const FACE_PX = 44;

/** Round portrait of a player: their own character, as dressed now. */
export class MapFace {
  readonly el = document.createElement("span");
  private readonly canvas = Object.assign(document.createElement("canvas"), { width: FACE_PX, height: FACE_PX });
  private shown = "";
  private closed = false;

  constructor(mine: boolean, tag?: string) {
    this.el.className = `map-face${mine ? " mine" : ""}`;
    this.el.append(this.canvas);
    if (tag) this.el.append(Object.assign(document.createElement("b"), { textContent: tag }));
  }

  show(player: Player) {
    const key = player.look || player.gender;
    if (key === this.shown) return;
    this.shown = key;
    const look = lookOf(player);
    const stale = () => this.closed || this.shown !== key;
    void drawUntilComplete(() => fashionComposer().snapshot(look, this.canvas, { x: FACE_PX / 2, y: 78, scale: 1, stale }), stale);
  }

  remove() {
    this.closed = true;
    this.el.remove();
  }
}
