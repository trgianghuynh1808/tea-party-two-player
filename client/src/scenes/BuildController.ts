import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  ERASE_TOOL,
  Messages,
  SHOP_LOT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  YARD,
  YARD_COLS,
  YARD_ROWS,
  FARM,
  FARM_BUILD_COL0,
  FARM_BUILD_COLS,
  FARM_BUILD_ROW0,
  FARM_BUILD_ROWS,
  FARM_NO_BUILD_RECTS,
  buildRefund,
  buildRotationCount,
  cellAt,
  cellRect,
  cellsForTool,
  getBuildTile,
  houseBlocksTile,
  housesOf,
  isFarmCell,
  normalizeTileRotation,
  planCellChange,
  planTileMove,
  propAnchor,
  tileKey,
  type BuildTilesMessage,
  formatMoneyFull,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { propTexture } from "./YardView";
import { ensureDecorTextures, releasedOnCanvas } from "./DecorController";
import { layoutRect, toLayout } from "../forceLandscape";
import { BUILD_PALETTE_DRAG, BUILD_PANEL_PRESS, BUILD_TOOL_DROP, HOUSE_PLACE, type BuildPaletteDrag, type HousePlaceRequest } from "../ui/BuildPanel";
import { HousePlacer } from "./HouseView";
import { isScreenUi } from "../input/TouchControls";

/** A cell on the yard grid or the garden grid (the garden's rows are negative). */
const inGrid = (cx: number, cy: number) => (cx >= 0 && cy >= 0 && cx < YARD_COLS && cy < YARD_ROWS) || isFarmCell(cx, cy);

const UI_DEPTH = 15000;
const OK_COLOR = 0x2a9d8f;
const ERASE_COLOR = 0xe63946;
const SELECT_COLOR = 0xffd166;
/** If the server rejects a move/turn, the synced state doesn't change: re-sync to it after this long. */
const RESYNC_MS = 600;

/** A placed prop selected in build mode (no tool picked), like furniture in decorate mode. */
interface SelectedProp {
  cx: number;
  cy: number;
  /** Structure-layer key of its cell. */
  key: string;
  kind: string;
  rotation: number;
  /** A move / turn was sent and shown right away: where the prop was, and when to stop waiting for the server (scene time). */
  pending?: { cx: number; cy: number; until: number };
}

/**
 * Build mode in the yard (anyone, paid from their own wallet; guests on empty cells only): pick a tool in the
 * DOM panel, then drag over the land. Floors / the eraser fill the dragged rectangle, walls and fences draw
 * its outline, a door goes on one cell. The hover preview only shows with a tool picked; R turns a prop tool's ghost.
 * With no tool picked, it works like decorate mode: tap a placed prop to select it, drag it to move
 * (or onto the 🗑 zone to sell), R / ⟳ to turn it, Delete to sell, Esc or an empty cell to deselect.
 * With a tool picked, Esc gives up the drag, or else drops the tool (like HouseWallBuilder).
 * The preview shows the affected cells and the price; the server re-checks and applies it.
 * While the host picks a spot for their house (HousePlacer), presses on the yard move that house instead.
 */
export class BuildController {
  private enabled = false;
  private tool = "";
  /** A furniture item being dragged out of the panel (the tool is set to it only while the drag lasts). */
  private palette?: { pointerId: number; cleanup: () => void };
  /** Which way a prop placed with the current tool faces (R turns the ghost). */
  private ghostRotation = 0;
  private dragStart?: { cx: number; cy: number };
  private dragPointerId = -1;
  /** Dragging the selected prop (no tool picked). */
  private dragProp?: { pointerId: number };
  private selected?: SelectedProp;
  /** Cell the pointer last hovered (redrawn after a ghost turn). */
  private hoverCell?: { cx: number; cy: number };
  private readonly grid: Phaser.GameObjects.Graphics;
  private readonly preview: Phaser.GameObjects.Graphics;
  private readonly costLabel: Phaser.GameObjects.Text;
  /** Props: see-through preview of the object where it would stand. */
  private readonly ghost: Phaser.GameObjects.Image;
  /** Highlight around the selected prop's cell. */
  private readonly selection: Phaser.GameObjects.Rectangle;
  private readonly sellZone: Phaser.GameObjects.Container;
  private readonly sellZoneBg: Phaser.GameObjects.Rectangle;
  private readonly house: HousePlacer;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    this.house = new HousePlacer(scene, room);
    this.grid = scene.add.graphics().setDepth(-850).setVisible(false);
    this.drawGrid();
    this.preview = scene.add.graphics().setDepth(UI_DEPTH - 2);
    this.costLabel = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: "14px", fontStyle: "bold", color: "#ffffff", padding: { x: 5, y: 2 } })
      .setOrigin(0, 1)
      .setDepth(UI_DEPTH - 1)
      .setVisible(false);
    this.ghost = scene.add.image(0, 0, "__DEFAULT").setOrigin(0.5, 1).setAlpha(0.65).setDepth(UI_DEPTH - 3).setVisible(false);
    this.selection = scene.add.rectangle(0, 0, 1, 1).setStrokeStyle(3, SELECT_COLOR).setOrigin(0).setDepth(UI_DEPTH - 2).setVisible(false);

    this.sellZoneBg = scene.add.rectangle(0, 0, 260, 56, ERASE_COLOR, 0.18).setStrokeStyle(3, ERASE_COLOR, 0.7);
    const sellText = scene.add
      .text(0, 0, "🗑 Thả vào đây để bán", { fontFamily: "sans-serif", fontSize: "15px", fontStyle: "bold", color: "#b3261e" })
      .setOrigin(0.5);
    // Fixed on screen (the yard's camera scrolls): hit-tested with screen coordinates.
    this.sellZone = scene.add
      .container(WORLD_WIDTH / 2, WORLD_HEIGHT - 40, [this.sellZoneBg, sellText])
      .setDepth(UI_DEPTH)
      .setScrollFactor(0, 0, true)
      .setVisible(false);

    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUpOutside, this);
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.syncSelected, this);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener(BUILD_PALETTE_DRAG, this.onPaletteEvent);
    window.addEventListener(BUILD_PANEL_PRESS, this.onPanelPress);
    window.addEventListener(HOUSE_PLACE, this.onHousePlace);
  }

  /** The panel starts (or, without a detail, ends) picking a spot for the house. */
  private onHousePlace = (e: Event) => {
    const request = (e as CustomEvent<HousePlaceRequest | undefined>).detail;
    if (!request) return this.house.cancel();
    if (!this.enabled || this.palette || this.dragProp || this.dragStart) return;
    this.setTool("");
    this.house.start(request);
  };

  /** The spot being picked for the house (test hook). */
  housePlacing() {
    return this.house.info();
  }

  private onPaletteEvent = (e: Event) => this.startPaletteDrag((e as CustomEvent<BuildPaletteDrag>).detail);

  /** A second finger on the panel must not touch the drag in progress (nor change its tool). */
  private onPanelPress = (e: Event) => {
    if (this.otherDrag((e as CustomEvent<number>).detail)) e.preventDefault();
  };

  /** One drag at a time: whether a drag not started by `pointerId` on the panel is in progress. */
  private otherDrag(pointerId: number): boolean {
    return this.palette ? this.palette.pointerId !== pointerId : !!(this.dragProp || this.dragStart || this.house.dragging);
  }

  /**
   * Drag a furniture piece out of the panel (no tool picked): the ghost follows the cell under the pointer, dropping
   * it on a valid empty cell buys and places it (BuildTiles, one cell), dropping off the grid or Esc cancels.
   */
  startPaletteDrag(event: BuildPaletteDrag) {
    const def = getBuildTile(event.tool);
    if (!def || def.shape !== "prop" || !this.enabled) return;
    if (this.otherDrag(event.pointerId)) return;
    this.cancelPalette();
    this.house.cancel();
    this.select(undefined);
    this.tool = event.tool;
    this.ghostRotation = 0;
    this.hoverCell = undefined;
    let last = { x: event.clientX, y: event.clientY };
    if (def.decor) ensureDecorTextures(this.scene, def.decor, () => this.paletteUpdate(last));
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      last = { x: e.clientX, y: e.clientY };
      this.paletteUpdate(last);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const cell = e.type === "pointerup" ? this.paletteCell(e.clientX, e.clientY) : undefined;
      const tool = this.tool;
      const rotation = this.ghostRotation;
      this.cancelPalette();
      // Sent even when it doesn't fit: nothing is bought then, and the server's answer tells the player why.
      if (cell) {
        this.room.send(Messages.BuildTiles, { tool, x0: cell.cx, y0: cell.cy, x1: cell.cx, y1: cell.cy, rotation } satisfies BuildTilesMessage);
      }
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    this.palette = { pointerId: event.pointerId, cleanup };
    this.paletteUpdate(last);
  }

  /** The yard cell under a page position, or undefined when the pointer is outside the game canvas. */
  private paletteCell(clientX: number, clientY: number): { cx: number; cy: number } | undefined {
    const rect = layoutRect(this.scene.game.canvas);
    const p = toLayout(clientX, clientY);
    if (p.x < rect.left || p.x > rect.right || p.y < rect.top || p.y > rect.bottom) return undefined;
    const cam = this.scene.cameras.main;
    const wx = cam.scrollX + ((p.x - rect.left) / rect.width) * WORLD_WIDTH;
    const wy = cam.scrollY + ((p.y - rect.top) / rect.height) * WORLD_HEIGHT;
    const cell = cellAt(wx, wy);
    if (!inGrid(cell.cx, cell.cy)) return undefined;
    return cell;
  }

  private paletteUpdate(at: { x: number; y: number }) {
    if (!this.palette) return;
    const cell = this.paletteCell(at.x, at.y);
    if (!cell) return this.clearPreview();
    this.hoverCell = cell;
    this.showPreview(cell, cell);
  }

  private cancelPalette() {
    if (!this.palette) return;
    this.palette.cleanup();
    this.palette = undefined;
    this.tool = "";
    this.ghostRotation = 0;
    this.hoverCell = undefined;
    this.clearPreview();
  }

  /** `showGrid`: keep the cell grid on while input is paused (phones walking around in build mode). */
  setEnabled(enabled: boolean, showGrid = enabled) {
    this.enabled = enabled;
    this.grid.setVisible(showGrid);
    this.dragStart = undefined;
    this.cancelPalette();
    if (showGrid) this.house.release();
    else this.house.cancel();
    this.cancelPropDrag();
    this.select(undefined);
    this.clearPreview();
  }

  setTool(tool: string) {
    this.cancelPalette();
    this.house.cancel();
    this.tool = tool;
    this.ghostRotation = 0;
    this.hoverCell = undefined;
    this.cancelPropDrag();
    this.select(undefined);
    this.clearPreview();
  }

  destroy() {
    this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUpOutside, this);
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.syncSelected, this);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener(BUILD_PALETTE_DRAG, this.onPaletteEvent);
    window.removeEventListener(BUILD_PANEL_PRESS, this.onPanelPress);
    window.removeEventListener(HOUSE_PLACE, this.onHousePlace);
    this.cancelPalette();
    this.house.destroy();
  }

  private onDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[] = []) {
    if (!this.enabled || this.palette || this.dragStart || this.dragProp || isScreenUi(over)) return;
    if (this.house.active) return this.house.down(pointer);
    const cell = cellAt(pointer.worldX, pointer.worldY);
    if (!inGrid(cell.cx, cell.cy)) return;
    if (this.tool) {
      this.dragStart = cell;
      this.dragPointerId = pointer.id;
      this.showPreview(cell, cell);
      return;
    }
    // No tool picked: pick up a placed prop (like decorate mode).
    const hit = this.propAt(cell);
    if (!hit) return this.select(undefined); // empty cell: deselect
    this.select(hit);
    this.dragProp = { pointerId: pointer.id };
    this.sellZone.setVisible(true);
    this.previewPropDrag(pointer);
  }

  private onMove(pointer: Phaser.Input.Pointer) {
    if (!this.enabled) return;
    if (this.house.active) return this.house.move(pointer);
    const cell = cellAt(pointer.worldX, pointer.worldY);
    if (this.dragStart) {
      if (pointer.id === this.dragPointerId) this.showPreview(this.dragStart, cell);
    } else if (this.dragProp) {
      if (pointer.id === this.dragProp.pointerId) this.previewPropDrag(pointer);
    } else if (this.tool && !this.palette && !pointer.isDown) {
      // Hover (with a tool picked): show what a single click would do.
      this.hoverCell = cell;
      this.showPreview(cell, cell);
    }
  }

  private onUp(pointer: Phaser.Input.Pointer) {
    if (this.house.active) return this.house.up(pointer);
    // Phaser only tells the mouse apart here: a finger let go over the panel also ends up in onUp.
    if (!releasedOnCanvas(this.scene, pointer)) return this.onUpOutside(pointer);
    if (this.dragStart && pointer.id === this.dragPointerId) {
      const end = cellAt(pointer.worldX, pointer.worldY);
      const start = this.dragStart;
      this.dragStart = undefined;
      this.clearPreview();
      if (!cellsForTool(this.tool, start.cx, start.cy, end.cx, end.cy).length) return;
      const msg: BuildTilesMessage = { tool: this.tool, x0: start.cx, y0: start.cy, x1: end.cx, y1: end.cy, rotation: this.ghostRotation };
      this.room.send(Messages.BuildTiles, msg);
      return;
    }
    if (!this.dragProp || pointer.id !== this.dragProp.pointerId) return;
    this.dragProp = undefined;
    this.sellZone.setVisible(false);
    this.clearPreview();
    const selected = this.selected;
    if (!selected) return;
    if (this.isOverSellZone(pointer.x, pointer.y)) {
      this.room.send(Messages.SellTile, { cx: selected.cx, cy: selected.cy });
      this.select(undefined);
      return;
    }
    const cell = cellAt(pointer.worldX, pointer.worldY);
    if (cell.cx === selected.cx && cell.cy === selected.cy) return; // dropped on itself: keep the selection
    const plan = this.planMove(selected.key, cell);
    // Sent even when it doesn't fit: nothing moves then, and the server's answer tells the player why.
    this.room.send(Messages.MoveTile, { cx: selected.cx, cy: selected.cy, toCx: cell.cx, toCy: cell.cy });
    if (!plan) return;
    // Optimistic: stay selected at the target cell until the server confirms (or rejects) the move.
    this.select({ cx: cell.cx, cy: cell.cy, key: plan.to, kind: plan.kind, rotation: selected.rotation, pending: this.pendingFrom(selected) });
  }

  /** Let go off the canvas (e.g. over the panel): the drag ends and nothing changes. */
  private onUpOutside(pointer: Phaser.Input.Pointer) {
    if (this.house.active) return this.house.up(pointer);
    if (this.dragStart ? pointer.id !== this.dragPointerId : pointer.id !== this.dragProp?.pointerId) return;
    this.dragStart = undefined;
    this.cancelPropDrag();
    this.clearPreview();
  }

  /** planTileMove, with the house and its doorway in the way. */
  private planMove(key: string, to: { cx: number; cy: number }) {
    if (houseBlocksTile(housesOf(this.room.state), to.cx, to.cy, "structure")) return undefined;
    return planTileMove(this.room.state.tiles ?? new Map(), key, to.cx, to.cy);
  }

  /** Highlight the cells the drag would change and show the price (or the refund). */
  private showPreview(from: { cx: number; cy: number }, to: { cx: number; cy: number }) {
    const g = this.preview.clear();
    this.ghost.setVisible(false);
    const erase = this.tool === ERASE_TOOL;
    const def = getBuildTile(this.tool);
    const tiles = this.room.state.tiles;
    let cost = 0;
    let count = 0;
    for (const { cx, cy } of cellsForTool(this.tool, from.cx, from.cy, to.cx, to.cy)) {
      const change = tiles && planCellChange(tiles, this.tool, cx, cy, !this.isHost());
      if (!change) continue;
      if (!erase && houseBlocksTile(housesOf(this.room.state), cx, cy, def?.shape === "floor" ? "floor" : "structure")) continue;
      const oldDef = getBuildTile(change.old);
      cost += (def?.price ?? 0) - (oldDef ? buildRefund(oldDef) : 0);
      count++;
      const r = cellRect(cx, cy);
      g.fillStyle(erase ? ERASE_COLOR : OK_COLOR, 0.35).fillRect(r.left, r.top, BUILD_TILE, BUILD_TILE);
      g.lineStyle(1, erase ? ERASE_COLOR : OK_COLOR, 0.9).strokeRect(r.left + 0.5, r.top + 0.5, BUILD_TILE - 1, BUILD_TILE - 1);
    }
    if (!count) {
      // Nothing to do here (shop lot, outside, or already built): outline the hovered cell in red.
      const r = cellRect(to.cx, to.cy);
      g.lineStyle(2, ERASE_COLOR, 0.8).strokeRect(r.left, r.top, BUILD_TILE, BUILD_TILE);
      this.costLabel.setVisible(false);
      return;
    }
    const tex = def?.shape === "prop" ? propTexture(this.scene, def, this.ghostRotation) : undefined;
    if (tex) {
      const at = propAnchor(to.cx, to.cy);
      this.ghost.setTexture(tex.key).setScale(tex.scale).setPosition(at.x, at.y + 2).setVisible(true);
    }
    const r = cellRect(to.cx, to.cy);
    const text = cost >= 0 ? `${count} ô · ${formatMoneyFull(cost)}` : `${count} ô · hoàn ${formatMoneyFull(-cost)}`;
    this.costLabel
      .setText(text)
      .setBackgroundColor(cost > 0 && cost > this.money() ? "#e63946" : "#3d2c29")
      .setPosition(r.right + 4, r.top)
      .setVisible(true);
  }

  /** Ghost + target-cell highlight while dragging the selected prop (no tool picked). */
  private previewPropDrag(pointer: Phaser.Input.Pointer) {
    const selected = this.selected;
    if (!selected) return;
    const def = getBuildTile(selected.kind);
    if (!def) return;
    const cell = cellAt(pointer.worldX, pointer.worldY);
    const inside = inGrid(cell.cx, cell.cy);
    const plan = inside ? this.planMove(selected.key, cell) : undefined;
    const overSell = this.isOverSellZone(pointer.x, pointer.y);
    const ok = overSell || !!plan;
    const g = this.preview.clear();
    if (inside) {
      const r = cellRect(cell.cx, cell.cy);
      g.fillStyle(ok ? OK_COLOR : ERASE_COLOR, 0.35).fillRect(r.left, r.top, BUILD_TILE, BUILD_TILE);
      g.lineStyle(2, ok ? OK_COLOR : ERASE_COLOR, 0.9).strokeRect(r.left + 0.5, r.top + 0.5, BUILD_TILE - 1, BUILD_TILE - 1);
    }
    if (overSell || inside) {
      const tex = propTexture(this.scene, def, selected.rotation);
      if (tex) {
        const at = propAnchor(cell.cx, cell.cy);
        this.ghost.setTexture(tex.key).setScale(tex.scale).setPosition(at.x, at.y + 2).setVisible(true);
      }
    }
    this.sellZoneBg.setFillStyle(ERASE_COLOR, overSell ? 0.4 : 0.18);
    this.costLabel
      .setText(`Bán hoàn ${formatMoneyFull(buildRefund(def))}`)
      .setBackgroundColor("#3d2c29")
      .setPosition(cellRect(selected.cx, selected.cy).right + 4, cellRect(selected.cx, selected.cy).top)
      .setVisible(overSell);
  }

  private clearPreview() {
    this.preview.clear();
    this.ghost.setVisible(false);
    this.costLabel.setVisible(false);
  }

  // ---------------------------------------------------------------- Prop selection + keyboard (build parity with decorate)

  /** R turns the current piece: a prop tool's ghost, or the selected placed prop (saved right away). */
  rotate() {
    if (!this.enabled) return;
    if (this.tool) {
      const def = getBuildTile(this.tool);
      if (!def || buildRotationCount(def) < 2) return;
      this.ghostRotation = (this.ghostRotation + 1) % buildRotationCount(def);
      if (this.hoverCell) this.showPreview(this.hoverCell, this.hoverCell);
      return;
    }
    const selected = this.selected;
    if (!selected) return;
    const def = getBuildTile(selected.kind);
    if (!def || buildRotationCount(def) < 2) return;
    const next = (selected.rotation + 1) % buildRotationCount(def);
    // Turn in place: same cell, new facing (see moveTile's rotateOnly).
    this.room.send(Messages.MoveTile, { cx: selected.cx, cy: selected.cy, toCx: selected.cx, toCy: selected.cy, rotation: next });
    this.select({ ...selected, rotation: next, pending: this.pendingFrom(selected) });
  }

  /** R turns, Delete sells, Esc deselects or puts the material down. Physical key codes, so Vietnamese IMEs don't swallow them. */
  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable]")) return;
    if (e.code === "KeyR" && !e.repeat) {
      e.preventDefault();
      this.rotate();
      return;
    }
    if (e.code === "Escape" && this.house.active) {
      e.preventDefault();
      this.house.cancel();
      return;
    }
    if (e.code === "Escape" && this.palette) {
      e.preventDefault();
      this.cancelPalette();
      return;
    }
    if (e.code === "Escape" && this.tool) {
      e.preventDefault();
      if (!this.dragStart) return void window.dispatchEvent(new Event(BUILD_TOOL_DROP));
      this.dragStart = undefined;
      this.clearPreview();
      return;
    }
    if (e.code === "Escape" && this.selected) {
      e.preventDefault();
      this.cancelPropDrag();
      this.select(undefined);
      this.clearPreview();
      return;
    }
    if (e.code === "Delete" && !e.repeat && this.selected && !this.tool) {
      e.preventDefault();
      const { cx, cy } = this.selected;
      this.cancelPropDrag();
      this.select(undefined);
      this.clearPreview();
      this.room.send(Messages.SellTile, { cx, cy });
    }
  };

  /** Select (or deselect) a placed prop: shows the highlight around its cell. */
  private select(selected: SelectedProp | undefined) {
    this.selected = selected;
    if (!selected) return this.selection.setVisible(false);
    const r = cellRect(selected.cx, selected.cy);
    this.selection.setPosition(r.left, r.top).setSize(BUILD_TILE, BUILD_TILE).setVisible(true);
  }

  /** Drop a prop drag in progress (Esc / mode change): hides the sell zone too. */
  private cancelPropDrag() {
    this.dragProp = undefined;
    this.sellZone.setVisible(false);
  }

  /** The prop standing on `cell`, if any (used to select / drag it). */
  private propAt(cell: { cx: number; cy: number }): SelectedProp | undefined {
    const tiles = this.room.state.tiles;
    if (!tiles) return undefined;
    const key = tileKey(cell.cx, cell.cy, "structure");
    const kind = tiles.get(key);
    const def = kind ? getBuildTile(kind) : undefined;
    if (!kind || def?.shape !== "prop") return undefined;
    return { cx: cell.cx, cy: cell.cy, key, kind, rotation: normalizeTileRotation(def, this.room.state.tileRotations?.get(key)) };
  }

  /** Start waiting for the server's answer to a move / turn of `selected` (an earlier unanswered one keeps its origin). */
  private pendingFrom({ cx, cy, pending }: SelectedProp): SelectedProp["pending"] {
    return { cx: pending?.cx ?? cx, cy: pending?.cy ?? cy, until: this.scene.time.now + RESYNC_MS };
  }

  /**
   * Every frame: keep the selection on what the synced state holds. A prop sold (or moved away) by the other player is
   * deselected and its drag cancelled; a move / turn the server didn't accept in time goes back to where the prop is.
   */
  private syncSelected() {
    const selected = this.selected;
    if (!selected) return;
    const { kind, rotation, pending } = selected;
    const here = this.propAt(selected);
    if (here?.kind === kind && here.rotation === rotation) {
      if (pending) this.select(here);
      return;
    }
    if (pending && this.scene.time.now < pending.until) return; // no answer yet: keep the optimistic selection
    const actual = here?.kind === kind ? here : pending && this.propAt(pending);
    if (actual?.kind === kind) return this.select(actual);
    if (this.dragProp) this.clearPreview();
    this.cancelPropDrag();
    this.select(undefined);
  }

  /** (x, y) = screen position (the zone doesn't scroll with the camera). */
  private isOverSellZone(x: number, y: number) {
    const z = this.sellZone;
    return Math.abs(x - z.x) <= this.sellZoneBg.width / 2 && Math.abs(y - z.y) <= this.sellZoneBg.height / 2;
  }

  /** Whether the local player is the host (guests build on empty cells only; see planCellChange's onlyEmpty). */
  private isHost(): boolean {
    return !!this.room.state.players?.get(this.room.sessionId)?.host;
  }

  private money(): number {
    const me = this.room.state.players?.get(this.room.sessionId);
    return me?.money ?? 0;
  }

  /** Light cell grid over the yard, with the shop's lot tinted (nothing can be built there). */
  private drawGrid() {
    const g = this.grid;
    g.lineStyle(1, 0xffffff, 0.35);
    for (let c = 0; c <= YARD_COLS; c++) g.lineBetween(YARD.x + c * BUILD_TILE, YARD.y, YARD.x + c * BUILD_TILE, YARD.y + YARD.height);
    for (let r = 0; r <= YARD_ROWS; r++) g.lineBetween(YARD.x, YARD.y + r * BUILD_TILE, YARD.x + YARD.width, YARD.y + r * BUILD_TILE);
    g.fillStyle(ERASE_COLOR, 0.12).fillRect(SHOP_LOT.left, SHOP_LOT.top, SHOP_LOT.right - SHOP_LOT.left, SHOP_LOT.bottom - SHOP_LOT.top);
    // The garden's grid (negative rows, over the FARM box) with the lands, buildings and doormat tinted.
    for (let c = 0; c <= FARM_BUILD_COLS; c++) {
      const x = (FARM_BUILD_COL0 + c) * BUILD_TILE;
      g.lineBetween(x, FARM.y, x, FARM.y + FARM.height);
    }
    for (let r = 0; r <= FARM_BUILD_ROWS; r++) {
      const y = YARD.y + (FARM_BUILD_ROW0 + r) * BUILD_TILE;
      g.lineBetween(FARM.x, y, FARM.x + FARM.width, y);
    }
    g.fillStyle(ERASE_COLOR, 0.12);
    for (const z of FARM_NO_BUILD_RECTS) {
      const left = Math.max(z.left, FARM.x);
      const top = Math.max(z.top, FARM.y);
      g.fillRect(left, top, Math.min(z.right, FARM.x + FARM.width) - left, Math.min(z.bottom, FARM.y + FARM.height) - top);
    }
  }
}
