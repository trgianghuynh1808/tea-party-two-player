import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  BUILD_TILE,
  ERASE_TOOL,
  HOUSE_WALL_FIRST_ROW,
  HOUSE_ZOOM,
  Messages,
  PLAYER_RADIUS,
  formatMoneyFull,
  houseCellAt,
  houseCellRect,
  houseWallFreeZone,
  housesOf,
  houseWallsOf,
  planHouseWalls,
  type BuildHouseWallsMessage,
  type HouseRoom,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { isScreenUi } from "../input/TouchControls";
import { pickHouseWallTool } from "../ui/houseWallTool";
import { releasedOnCanvas } from "./DecorController";
import { screenToWorld } from "./HouseView";

const UI_DEPTH = 15000;
/** Where DecorController has its grid: above floor and rugs, below everything standing. */
const GRID_DEPTH = -499;
const OK_COLOR = 0x2a9d8f;
const ERASE_COLOR = 0xe63946;
/** The game changed under a preview that stays on the same cells: worked out again at most this often (ms). */
const REFRESH_MS = 250;

type Cell = { cx: number; cy: number };

/**
 * Drawing partition walls inside a house (decorate mode, a wall tool picked in the panel): the same gestures as
 * BuildController in the yard. Walls draw the outline of the dragged rectangle, a door goes on one cell, the eraser clears
 * the rectangle. The preview shows the cells and the price by the shared rules; the server re-checks and applies it.
 * Esc gives up the drag, or else drops the tool.
 */
export class HouseWallBuilder {
  private enabled = false;
  private tool = "";
  private room?: HouseRoom;
  private drag?: { pointerId: number; from: Cell };
  private shown = "";
  /** Cells of the preview on screen, and whether people, furniture, walls or money may have changed since. */
  private over?: { from: Cell; to: Cell };
  private stale = false;
  private nextRefresh = 0;
  private readonly grid: Phaser.GameObjects.Graphics;
  private readonly preview: Phaser.GameObjects.Graphics;
  private readonly costLabel: Phaser.GameObjects.Text;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly client: Room<BobaShopState>,
    sized: (px: number, text: Phaser.GameObjects.Text) => void,
  ) {
    this.grid = scene.add.graphics().setDepth(GRID_DEPTH).setVisible(false);
    this.preview = scene.add.graphics().setDepth(UI_DEPTH - 2);
    this.costLabel = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: "14px", fontStyle: "bold", color: "#ffffff", padding: { x: 5, y: 2 } })
      .setDepth(UI_DEPTH - 1)
      .setScale(1 / HOUSE_ZOOM) // as large on the screen as the yard's
      .setVisible(false);
    sized(14, this.costLabel);
    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.stopDrag, this);
    scene.events.on(Phaser.Scenes.Events.UPDATE, this.refresh, this);
    client.onStateChange(this.onState);
    window.addEventListener("keydown", this.onKeyDown);
  }

  destroy() {
    this.scene.events.off(Phaser.Scenes.Events.UPDATE, this.refresh, this);
    this.client.onStateChange.remove(this.onState);
    this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.stopDrag, this);
    window.removeEventListener("keydown", this.onKeyDown);
  }

  private onState = () => {
    this.stale = true;
  };

  /** Keep the preview true while the pointer rests: somebody walks there, builds, or the piece just drawn arrives. */
  private refresh() {
    const { over } = this;
    if (!over || !this.stale || this.scene.time.now < this.nextRefresh) return;
    this.shown = "";
    this.showPreview(over.from, over.to);
  }

  /** The preview's text, "" = none (test hook). */
  get previewText() {
    return this.costLabel.visible ? this.costLabel.text : "";
  }

  /** What is picked; "" = nothing. */
  get picked() {
    return this.tool;
  }

  setTool(tool: string) {
    this.tool = tool;
    this.endDrag();
  }

  /** The house's room we are in (undefined = not in a house). */
  setRoom(room: HouseRoom | undefined) {
    this.room = room;
    this.endDrag();
    this.drawGrid();
  }

  /** `enabled`: presses draw. `showGrid` alone = a tool is picked, but the finger walks now (phones). */
  setEnabled(enabled: boolean, showGrid = enabled) {
    this.enabled = enabled;
    this.grid.setVisible(showGrid);
    this.endDrag();
  }

  private onDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[] = []) {
    // One drag at a time: a second finger is ignored until the first one lets go.
    if (!this.enabled || this.drag || !this.room || isScreenUi(over)) return;
    const from = this.cellAt(pointer);
    if (!this.inRoom(from)) return;
    this.drag = { pointerId: pointer.id, from };
    this.showPreview(from, from);
  }

  private onMove(pointer: Phaser.Input.Pointer) {
    if (!this.enabled || !this.room) return;
    const cell = this.cellAt(pointer);
    if (this.drag) {
      if (pointer.id === this.drag.pointerId) this.showPreview(this.drag.from, cell);
    } else if (!pointer.isDown) {
      // Hover: what a single click would do.
      if (this.inRoom(cell)) this.showPreview(cell, cell);
      else this.clearPreview();
    }
  }

  private onUp(pointer: Phaser.Input.Pointer) {
    const { drag, room } = this;
    if (!drag || !room || pointer.id !== drag.pointerId) return;
    this.endDrag();
    // Let go off the canvas (e.g. over the panel): nothing changes.
    if (!releasedOnCanvas(this.scene, pointer)) return;
    const { from } = drag;
    const to = this.cellAt(pointer);
    const plan = this.plan(from, to);
    // Sent even when it doesn't fit: nothing is built then, and the server's answer tells the player why.
    if (!plan || (!plan.changes.length && !plan.reason)) return;
    const msg: BuildHouseWallsMessage = { slot: room.slot, tool: this.tool, x0: from.cx, y0: from.cy, x1: to.cx, y1: to.cy };
    this.client.send(Messages.BuildHouseWalls, msg);
  }

  /** The finger ended somewhere else: nothing changes. */
  private stopDrag(pointer: Phaser.Input.Pointer) {
    if (pointer.id === this.drag?.pointerId) this.endDrag();
  }

  private endDrag() {
    this.drag = undefined;
    this.clearPreview();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== "Escape" || !this.tool || !this.room) return;
    if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    if (this.drag) this.endDrag();
    else pickHouseWallTool("");
  };

  private cellAt(pointer: Phaser.Input.Pointer): Cell {
    const at = screenToWorld(this.scene.cameras.main, pointer.x, pointer.y);
    return houseCellAt(this.room!, at.x, at.y);
  }

  private inRoom({ cx, cy }: Cell) {
    const { width, height } = this.room!;
    return cx >= 0 && cy >= HOUSE_WALL_FIRST_ROW && cx < width / BUILD_TILE && cy < height / BUILD_TILE;
  }

  private plan(from: Cell, to: Cell) {
    const { state, sessionId } = this.client;
    if (!this.room || !this.tool) return undefined;
    const people: { x: number; y: number }[] = [];
    state.players.forEach((p) => people.push({ x: p.x, y: p.y }));
    return planHouseWalls(this.tool, from.cx, from.cy, to.cx, to.cy, {
      walls: houseWallsOf(housesOf(state)) ?? new Map<string, string>(),
      room: this.room,
      furniture: state.decorations,
      people,
      radius: PLAYER_RADIUS,
      onlyEmpty: !state.players.get(sessionId)?.host,
    });
  }

  /** The cells the drag would change and the price (or the refund); red where nothing can be done. */
  private showPreview(from: Cell, to: Cell) {
    const key = [this.tool, from.cx, from.cy, to.cx, to.cy].join();
    if (key === this.shown) return; // still the same cells: checking who gets shut in takes a while
    this.clearPreview();
    const plan = this.plan(from, to);
    if (!plan || !this.room) return;
    this.shown = key;
    this.over = { from, to };
    this.stale = false;
    this.nextRefresh = this.scene.time.now + REFRESH_MS;
    const g = this.preview;
    const color = this.tool === ERASE_TOOL ? ERASE_COLOR : OK_COLOR;
    for (const { cx, cy } of plan.cells) {
      const r = houseCellRect(this.room, cx, cy);
      g.fillStyle(color, 0.35).fillRect(r.left, r.top, BUILD_TILE, BUILD_TILE);
      g.lineStyle(1, color, 0.9).strokeRect(r.left + 0.5, r.top + 0.5, BUILD_TILE - 1, BUILD_TILE - 1);
    }
    const r = houseCellRect(this.room, to.cx, to.cy);
    const { cost } = plan;
    const count = plan.cells.length;
    if (!count) {
      g.lineStyle(2, ERASE_COLOR, 0.8).strokeRect(r.left, r.top, BUILD_TILE, BUILD_TILE);
      return;
    }
    const money = this.client.state.players.get(this.client.sessionId)?.money ?? 0;
    this.costLabel
      .setText(cost >= 0 ? `${count} ô · ${formatMoneyFull(cost)}` : `${count} ô · hoàn ${formatMoneyFull(-cost)}`)
      .setBackgroundColor(cost > 0 && cost > money ? "#e63946" : "#3d2c29")
      .setVisible(true);
    // Beside the cell, on the side where the view has room for it.
    const { right } = this.scene.cameras.main.worldView;
    const fits = r.right + 4 + this.costLabel.displayWidth <= right;
    this.costLabel.setOrigin(fits ? 0 : 1, 1).setPosition(fits ? r.right + 4 : r.left - 4, r.top);
  }

  private clearPreview() {
    this.shown = "";
    this.over = undefined;
    this.preview.clear();
    this.costLabel.setVisible(false);
  }

  /** Cell grid over the floor, with the way in tinted (nothing can be built there). */
  private drawGrid() {
    const g = this.grid.clear();
    const { room } = this;
    if (!room) return;
    const { x, y, width, height } = room;
    const top = y + HOUSE_WALL_FIRST_ROW * BUILD_TILE;
    g.fillStyle(0xffffff, 0.35).fillRect(x, top, width, y + height - top);
    g.lineStyle(1, 0x3d2c29, 0.35);
    for (let cx = 0; cx <= width / BUILD_TILE; cx++) g.lineBetween(x + cx * BUILD_TILE, top, x + cx * BUILD_TILE, y + height);
    for (let cy = HOUSE_WALL_FIRST_ROW; cy <= height / BUILD_TILE; cy++) g.lineBetween(x, y + cy * BUILD_TILE, x + width, y + cy * BUILD_TILE);
    // Every cell touching the zone is refused.
    const free = houseWallFreeZone(room);
    const [a, b] = [houseCellAt(room, free.left, free.top), houseCellAt(room, free.right - 1, free.bottom - 1)];
    g.fillStyle(ERASE_COLOR, 0.12).fillRect(x + a.cx * BUILD_TILE, y + a.cy * BUILD_TILE, (b.cx - a.cx + 1) * BUILD_TILE, (b.cy - a.cy + 1) * BUILD_TILE);
  }
}
