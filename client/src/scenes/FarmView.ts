import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  FARM,
  FARM_EXIT_ZONE,
  FARM_WORKER_HOME,
  FARM_BIRD_NEST,
  FARM_PLOT_COUNT,
  FARM_PLOT_PRICES,
  FARM_PHASE_LABELS,
  FARM_WORKER_WORK_SECONDS,
  farmPhaseSeconds,
  isFarmToolAction,
  type FarmCropPhase,
} from "@boba/shared";
import type { BobaShopState, FarmBird, FarmPlot, FarmWorker } from "@boba/shared/schema";
import { FARM_SOIL_TILLED_KEY, farmArtKey, farmPestArtKey, farmPotArtKey } from "./farmArt";
import { FARM_BIRD_TEXTURE_KEY, farmBirdTextureKey } from "./farmBirdArt";
import { WORKER_STEP_MS, workerFrameIndex, workerTextureKey, type WorkerFacing } from "./farmWorkerArt";
import { FARM_TOOL_LONG_EDGE_PX, farmToolTextureKey } from "./farmToolArt";

const GROUND_DEPTH = -1000;
/** Static scenery drawn on top of the ground but under everything interactive. */
const HOME_DEPTH = -900;
const SOIL_DEPTH = -960;
/** Labels, plants and marks lie flat on the ground: players always draw on top of them. */
const TAG_DEPTH = -940;
/** Pot / plant art sits just under the tags (and above the soil) so a tall crop never hides the state label. */
const PLANT_DEPTH = TAG_DEPTH - 0.5;

/** One plot's soil patch: 2 columns × 2 rows, with room to walk between them. */
const PLOT_W = 290;
const PLOT_H = 150;
/** The pot / plant sprite stands on this row, a little low in the plot so the canopy keeps its headroom. */
const PLANT_BASE_Y = 44;
/** Uniform zoom of the pot / plant art (and the legacy emoji) on the map, anchored at the pot base. */
const PLANT_SCALE = 2.4;
/** Legacy emoji centre, scaled from the pot base like the sprite. */
const PLANT_EMOJI_Y = PLANT_BASE_Y - (PLANT_BASE_Y + 2) * PLANT_SCALE;
/**
 * Plot labels live in the gap just under each plot's bottom border (inside the gap between the rows):
 * row 1 = "Ô N" + state/price, row 2 = pot name + pest mark, row 3 = phase bar + countdown.
 */
const LABEL_ROW1_Y = PLOT_H / 2 + 9;
const LABEL_ROW2_Y = PLOT_H / 2 + 23;
const LABEL_ROW3_Y = PLOT_H / 2 + 37;
/** Progress bar width, leaving the countdown text its own room on the right, inside the plot width. */
const BAR_W = PLOT_W - 64;
/** Bar's left edge, relative to the plot centre. */
const BAR_X = -PLOT_W / 2 + 4;
const plotSpot = (i: number) => ({
  x: FARM.x + 315 + (i % 2) * 330,
  y: 235 + Math.floor(i / 2) * 225,
});

const BIRD_FLAP_FRAMES = [0, 1, 2, 3, 2, 1];
const BIRD_FRAME_MS = 100;
const BIRD_TARGET_LIFT = 90;

/** The live bird sprite's chest position and frame, in world coordinates. */
export interface BirdRenderInfo {
  x: number;
  y: number;
  frame: number;
  textureKey: string;
}

export interface BirdTripRenderInfo extends BirdRenderInfo {
  plotId: number;
}

interface BirdView {
  sprite: Phaser.GameObjects.Sprite;
  plotId: number;
}

const isBirdTarget = (plotId: number) => Number.isInteger(plotId) && plotId >= 0 && plotId < FARM_PLOT_COUNT;

// ---------------------------------------------------------------- Workers (T85)

/** On-screen height of a hired worker (world px); the sheet frame is WORKER_FRAME_HEIGHT px tall. */
const WORKER_SCALE = 0.85;
/** Where a worker stands to work a plot: just right of the plot, feet on the pot's ground line. */
const workerStand = (i: number) => {
  const at = plotSpot(i);
  return { x: at.x + PLOT_W / 2 + 10, y: at.y + PLANT_BASE_Y };
};
/** The task tool's offset from the worker's feet (source px) and flip, for the side-facing-left work pose. */
const WORKER_TOOL = { x: -12, y: -26, flip: true };

const ROMAN = ["I", "II", "III"];
/** Fallback art for the legacy crops (they have no sprites in the T64 pack). */
const PHASE_PLANT: Record<FarmCropPhase, string> = { sown: "", seed: "🌰", sprout: "🌱", mature: "🌿", ripe: "🥬" };
const CROP_EMOJI: Record<string, string> = { lettuce: "🥬", carrot: "🥕" };

/**
 * Phaser's `Text.setColor` always re-renders the text canvas and re-uploads its texture, even for the
 * same colour (`setText` and `setFontSize` already skip unchanged values), so only call it on a change.
 */
function setTextColorIfChanged(text: Phaser.GameObjects.Text, color: string): void {
  if (text.style.color !== color) text.setColor(color);
}

interface PlotView {
  frame: Phaser.GameObjects.Rectangle;
  soil: Phaser.GameObjects.Rectangle;
  /** Repeating tilled-soil tile over the soil, only shown for owned tilled / planted plots. */
  soilTile?: Phaser.GameObjects.TileSprite;
  /** "Ô N" in the top-left corner. */
  tag: Phaser.GameObjects.Text;
  /** Phase / price / "cần tưới" in the top-right corner. */
  state: Phaser.GameObjects.Text;
  potTag: Phaser.GameObjects.Text;
  /** The pot / plant sprite of the new species, reused every frame (legacy keeps the text below). */
  plantImage: Phaser.GameObjects.Image;
  plant: Phaser.GameObjects.Text;
  pest: Phaser.GameObjects.Image;
  barBg: Phaser.GameObjects.Rectangle;
  bar: Phaser.GameObjects.Rectangle;
  left: Phaser.GameObjects.Text;
}

/** One hired worker's live sprites: the walk body and the task tool shown at the work beat. */
interface WorkerView {
  /** The worker's task ("till" | "sow" | "water" | "harvest"), kept for the test snapshot. */
  task: string;
  sprite: Phaser.GameObjects.Sprite;
  tool: Phaser.GameObjects.Image;
}

/** A snapshot of one worker's sprite as it is actually drawn (read by the test hook, never recomputed). */
export interface WorkerRenderInfo {
  task: string;
  /** Feet position (world px). */
  x: number;
  y: number;
  /** The sheet's texture key ("farm-worker-sunflower" | "farm-worker-mushroom"). */
  textureKey: string;
  /** The sheet frame index currently shown (0..5). */
  frame: number;
  /** The task tool's texture key while it is shown at the plot, else null. */
  tool: string | null;
}

/** Movement direction of a trip leg, as a facing and whether the side frame must be mirrored. */
const workerFacingFor = (from: { x: number; y: number }, to: { x: number; y: number }): { facing: WorkerFacing; flipX: boolean } => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return { facing: "side", flipX: dx > 0 };
  return { facing: dy > 0 ? "front" : "back", flipX: false };
};

type WorkerPoint = { x: number; y: number };

interface WorkerRouteSegment {
  from: WorkerPoint;
  to: WorkerPoint;
  startDistance: number;
  endDistance: number;
  facing: WorkerFacing;
  flipX: boolean;
}

function buildWorkerRoute(points: WorkerPoint[]) {
  const segments: WorkerRouteSegment[] = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    if (distance === 0) continue;
    const startDistance = length;
    length += distance;
    segments.push({ from, to, startDistance, endDistance: length, ...workerFacingFor(from, to) });
  }
  return { segments, length };
}

// The plot layout is static: cache both directions once, including cumulative lengths and facings.
const WORKER_ROUTES = Array.from({ length: FARM_PLOT_COUNT }, (_, plotId) => {
  const home = FARM_WORKER_HOME;
  const stand = workerStand(plotId);
  const laneY = plotId < 2 ? home.y : 372;
  const points = [home, { x: home.x, y: laneY }, { x: stand.x, y: laneY }, stand];
  return { stand, outbound: buildWorkerRoute(points), inbound: buildWorkerRoute(points.reverse()) };
});

/**
 * The garden's interior, a fixed 960×600 view next to the others: fenced grass with four soil plots
 * (pot, crop by phase, pest mark and a phase progress bar each) and the exit mat. Everything is
 * drawn from state.farm every frame — labelled placeholder art (task file: khối màu có nhãn).
 */
export class FarmView {
  private readonly plots: PlotView[] = [];
  private readonly disposables: Phaser.GameObjects.GameObject[] = [];
  /** Worker sprites, keyed by the worker's index in state.farm.workers. */
  private readonly workers = new Map<number, WorkerView>();
  /** Bird sprites, keyed by the bird's index in state.farm.birds (only birds mid-trip are visible). */
  private readonly birds = new Map<number, BirdView>();
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    this.drawGround();
    this.drawWorkerHome();
    this.drawBirdNest();
    this.drawExit();
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.plots.push(this.createPlotView(i));
  }

  private createBirdView(): BirdView {
    const sprite = this.scene.add.sprite(0, 0, FARM_BIRD_TEXTURE_KEY, 0)
      .setOrigin(0.5, 0.57)
      .setScale(0.7)
      .setDepth(HOME_DEPTH + 1)
      .setVisible(false);
    return { sprite, plotId: -1 };
  }

  /** Redraw the synced garden state (cheap: fixed objects, only their fields move). */
  render(dt = 0) {
    this.time += dt;
    const farm = this.room.state.farm;
    const now = Date.now();
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.renderPlot(i, farm.plots[i], now);
    this.renderWorkers(farm.workers, now);
    this.renderBirds(farm.birds, now);
  }

  /** One sprite per bought bird; each follows its own absolute trip milestones. */
  private renderBirds(birds: FarmBird[], now: number) {
    const seen = new Set<number>();
    birds.forEach((bird, index) => {
      seen.add(index);
      let view = this.birds.get(index);
      if (!view) {
        view = this.createBirdView();
        this.birds.set(index, view);
      }
      this.renderBird(view, bird, now);
    });
    for (const [index, view] of this.birds) {
      if (seen.has(index)) continue;
      view.sprite.destroy();
      this.birds.delete(index);
    }
  }

  private renderBird(view: BirdView, bird: FarmBird, now: number) {
    const { plotId, departAt, workAt, returnAt } = bird;
    const valid = isBirdTarget(plotId) && departAt > 0 && workAt > departAt && returnAt > workAt;
    if (!valid || now < departAt || now >= returnAt) {
      view.sprite.setVisible(false);
      return;
    }

    const workEnd = Math.min(workAt + FARM_WORKER_WORK_SECONDS * 1000, returnAt);
    const returning = now >= workEnd;
    const progress = now < workAt
      ? (now - departAt) / (workAt - departAt)
      : returning ? (returnAt - now) / (returnAt - workEnd) : 1;
    const frame = BIRD_FLAP_FRAMES[Math.floor((now - departAt) / BIRD_FRAME_MS) % BIRD_FLAP_FRAMES.length];
    this.renderBirdSprite(view, plotId, farmBirdTextureKey(bird.level), frame, progress, returning);
  }

  private renderBirdSprite(view: BirdView, plotId: number, textureKey: string, frame: number, progress: number, returning: boolean) {
    // Keep each endpoint fixed even if the pest is removed or the crop changes mid-flight.
    view.plotId = plotId;
    const target = plotSpot(plotId);
    const dx = target.x - FARM_BIRD_NEST.x;
    const { sprite } = view;
    if (sprite.texture.key !== textureKey) {
      sprite.setTexture(textureKey, frame);
    } else {
      sprite.setFrame(frame);
    }
    sprite
      .setPosition(FARM_BIRD_NEST.x + dx * progress, FARM_BIRD_NEST.y + (target.y - BIRD_TARGET_LIFT - FARM_BIRD_NEST.y) * progress)
      .setFlipX(returning ? dx > 0 : dx < 0)
      .setVisible(true);
  }

  hideBird(): void {
    for (const view of this.birds.values()) view.sprite.setVisible(false);
  }

  /** The first visible bird (lowest index), or null when none is flying. */
  birdRenderInfo(): BirdRenderInfo | null {
    return this.birdsRenderInfo()[0] ?? null;
  }

  /** Every visible bird in farm.birds order. */
  birdsRenderInfo(): BirdTripRenderInfo[] {
    const out: BirdTripRenderInfo[] = [];
    const indexes = [...this.birds.keys()].sort((a, b) => a - b);
    for (const index of indexes) {
      const { sprite, plotId } = this.birds.get(index)!;
      const info = this.readBirdSprite(sprite);
      if (info) out.push({ plotId, ...info });
    }
    return out;
  }

  private readBirdSprite(sprite: Phaser.GameObjects.Sprite): BirdRenderInfo | null {
    if (!sprite.visible) return null;
    return { x: sprite.x, y: sprite.y, frame: Number(sprite.frame.name), textureKey: sprite.texture.key };
  }

  // ---------------------------------------------------------------- Workers (T85)

  private renderWorkers(workers: FarmWorker[], now: number) {
    const seen = new Set<number>();
    workers.forEach((worker, index) => {
      seen.add(index);
      let view = this.workers.get(index);
      if (!view) {
        view = this.createWorkerView();
        this.workers.set(index, view);
      }
      this.renderWorker(view, worker, now);
    });
    for (const [index, view] of this.workers) {
      if (seen.has(index)) continue;
      view.sprite.destroy();
      view.tool.destroy();
      this.workers.delete(index);
    }
  }

  private createWorkerView(): WorkerView {
    const sprite = this.scene.add.sprite(0, 0, "__DEFAULT").setOrigin(0.5, 1).setVisible(false);
    const tool = this.scene.add.image(0, 0, "__DEFAULT").setOrigin(0.5).setVisible(false);
    return { task: "", sprite, tool };
  }

  /** Snapshots of every worker sprite that is currently on screen, read from the sprites themselves. */
  workerRenderInfo(): WorkerRenderInfo[] {
    const out: WorkerRenderInfo[] = [];
    for (const view of this.workers.values()) {
      if (!view.sprite.visible) continue;
      out.push({
        task: view.task,
        x: view.sprite.x,
        y: view.sprite.y,
        textureKey: view.sprite.texture.key,
        frame: Number(view.sprite.frame.name),
        tool: view.tool.visible ? view.tool.texture.key : null,
      });
    }
    return out;
  }

  /**
   * Recompute one worker from absolute time every frame (never from patch arrival, so a player who
   * joins mid-trip lands on the right leg immediately): hidden before `departAt` and from `returnAt`
   * on; follows the grass route to the plot before `workAt`, pauses for the work beat (wiggling
   * the task's tool), then follows the reverse route. Invalid plots / milestones hide it.
   */
  private renderWorker(view: WorkerView, worker: FarmWorker, now: number) {
    view.task = worker.task;
    const { plotId, departAt, workAt, returnAt } = worker;
    const valid =
      Number.isInteger(plotId) && plotId >= 0 && plotId < FARM_PLOT_COUNT && departAt > 0 && workAt > departAt && returnAt > workAt;
    if (!valid || now < departAt || now >= returnAt) {
      view.sprite.setVisible(false);
      view.tool.setVisible(false);
      return;
    }

    const { stand, outbound, inbound } = WORKER_ROUTES[plotId];
    const key = workerTextureKey(worker.appearance === "mushroom" ? "mushroom" : "sunflower");
    if (view.sprite.texture.key !== key) view.sprite.setTexture(key);

    // Use the stored window even for trips created before the timing change.
    const workEnd = Math.min(workAt + FARM_WORKER_WORK_SECONDS * 1000, returnAt);

    const isOutbound = now < workAt;
    const walking = isOutbound || now >= workEnd;
    let x: number;
    let y: number;
    let facing: WorkerFacing;
    let flipX: boolean;
    if (walking) {
      const route = isOutbound ? outbound : inbound;
      const progress = isOutbound ? (now - departAt) / (workAt - departAt) : (now - workEnd) / (returnAt - workEnd);
      const distance = progress * route.length;
      const segment = route.segments.find(({ endDistance }) => distance < endDistance) ?? route.segments[route.segments.length - 1];
      const p = (distance - segment.startDistance) / (segment.endDistance - segment.startDistance);
      x = segment.from.x + (segment.to.x - segment.from.x) * p;
      y = segment.from.y + (segment.to.y - segment.from.y) * p;
      ({ facing, flipX } = segment);
    } else {
      x = stand.x;
      y = stand.y;
      facing = "side"; // standing beside the plot, facing it (on the worker's left)
      flipX = false;
    }

    const stepping = walking && Math.floor(now / WORKER_STEP_MS) % 2 === 1;
    view.sprite
      .setFrame(workerFrameIndex(facing, stepping))
      .setFlipX(flipX)
      .setPosition(x, y)
      .setScale(WORKER_SCALE)
      .setDepth(y)
      .setVisible(true);

    if (walking) {
      view.tool.setVisible(false);
      return;
    }
    // Work beat only: the task's tool at the standing spot, wiggling (gesture only, no work result).
    if (!isFarmToolAction(worker.task)) {
      view.tool.setVisible(false);
      return;
    }
    const toolKey = farmToolTextureKey(worker.task);
    if (view.tool.texture.key !== toolKey) view.tool.setTexture(toolKey);
    const frame = view.tool.frame;
    view.tool
      .setScale(FARM_TOOL_LONG_EDGE_PX / Math.max(frame.realWidth, frame.realHeight))
      .setFlipX(WORKER_TOOL.flip)
      .setPosition(x + WORKER_TOOL.x * WORKER_SCALE, y + WORKER_TOOL.y * WORKER_SCALE)
      .setRotation(Math.sin(((now - workAt) / 1000) * 14) * 0.3)
      .setDepth(y + 1)
      .setVisible(true);
  }

  destroy() {
    for (const view of this.birds.values()) view.sprite.destroy();
    this.birds.clear();
    for (const obj of this.disposables) obj.destroy();
    for (const view of this.workers.values()) {
      view.sprite.destroy();
      view.tool.destroy();
    }
    this.workers.clear();
    for (const v of this.plots) {
      v.frame.destroy();
      v.soil.destroy();
      v.soilTile?.destroy();
      v.tag.destroy();
      v.state.destroy();
      v.potTag.destroy();
      v.plantImage.destroy();
      v.plant.destroy();
      v.pest.destroy();
      v.barBg.destroy();
      v.bar.destroy();
      v.left.destroy();
    }
    this.plots.length = 0;
  }

  // ---------------------------------------------------------------- Static scenery

  /** Fenced lawn with mowing stripes. */
  private drawGround() {
    const g = this.scene.add.graphics().setDepth(GROUND_DEPTH);
    g.fillStyle(0x93c56a).fillRect(FARM.x, FARM.y, FARM.width, FARM.height);
    for (let y = FARM.y; y < FARM.y + FARM.height; y += 44) g.fillStyle(0x84b65c, 0.4).fillRect(FARM.x, y, FARM.width, 22);
    g.lineStyle(4, 0x6d4c41, 0.9).strokeRect(FARM.x + 8, FARM.y + 8, FARM.width - 16, FARM.height - 16);
    for (const [px, py] of [
      [FARM.x + 6, FARM.y + 6],
      [FARM.x + FARM.width - 12, FARM.y + 6],
      [FARM.x + 6, FARM.y + FARM.height - 12],
      [FARM.x + FARM.width - 12, FARM.y + FARM.height - 12],
    ] as const) {
      g.fillStyle(0x8d5a3b).fillRect(px, py, 6, 10);
    }
    this.disposables.push(g);
  }

  /**
   * The workers' little wooden house on the left of the garden, facing the open lawn in front of the
   * plots. Purely decorative for now: anchored by the door's foot on FARM_WORKER_HOME so T85 can walk
   * workers in and out of the same spot. No collision or interaction (see task file).
   */
  private drawWorkerHome() {
    const g = this.scene.add.graphics().setDepth(HOME_DEPTH);
    const doorX = FARM_WORKER_HOME.x;
    const doorY = FARM_WORKER_HOME.y;

    const wall = 0x9c7457;
    const roof = 0x8d5a3b;
    const edge = 0x3d2c29;
    const doorFill = 0x6d4c41;

    // Walls: the body of the house, its bottom edge flush with the door foot.
    const left = doorX - 48;
    const right = doorX + 48;
    const wallTop = doorY - 70;
    g.fillStyle(wall).fillRect(left, wallTop, right - left, doorY - wallTop);
    g.lineStyle(3, edge).strokeRect(left, wallTop, right - left, doorY - wallTop);

    // Stepped roof: three tiers shrinking upward with a dark overhang edge.
    const tiers = [
      { x: doorX - 56, y: wallTop - 8, w: 112 },
      { x: doorX - 50, y: wallTop - 16, w: 100 },
      { x: doorX - 44, y: wallTop - 24, w: 88 },
    ] as const;
    for (const t of tiers) {
      g.fillStyle(roof).fillRect(t.x, t.y, t.w, 8);
      g.lineStyle(2, edge).strokeRect(t.x, t.y, t.w, 8);
    }

    // The door, centred on the shared anchor with its foot on doorY.
    const doorW = 26;
    const doorH = 40;
    g.fillStyle(doorFill).fillRect(doorX - doorW / 2, doorY - doorH, doorW, doorH);
    g.lineStyle(2, edge).strokeRect(doorX - doorW / 2, doorY - doorH, doorW, doorH);
    g.fillStyle(0xe8c25a).fillCircle(doorX + doorW / 2 - 5, doorY - doorH / 2, 2.5);

    this.disposables.push(g);
  }

  /**
   * The birds' nest on the top-right corner of the garden, across the plots from the worker house: a
   * wooden post topped by a straw nest with a few eggs. Anchored on FARM_BIRD_NEST (the nest's mouth),
   * where the birds take off and land. Drawn under the bird sprites, with no collision or interaction.
   */
  private drawBirdNest() {
    const g = this.scene.add.graphics().setDepth(HOME_DEPTH);
    const cx = FARM_BIRD_NEST.x;
    const cy = FARM_BIRD_NEST.y;
    const edge = 0x3d2c29;
    const wood = 0x8d6e63;
    const straw = 0xc9a45c;
    const strawDark = 0x9a7b3a;

    // Post: from a small mound on the ground up to the underside of the nest.
    const footY = FARM.y + 140;
    g.fillStyle(0x5f8f4a).fillEllipse(cx, footY, 40, 10);
    g.fillStyle(wood).fillRect(cx - 5, cy + 6, 10, footY - cy - 6);
    g.lineStyle(2, edge).strokeRect(cx - 5, cy + 6, 10, footY - cy - 6);
    // A short side branch with a leaf.
    g.lineStyle(4, wood).lineBetween(cx - 4, cy + 22, cx - 18, cy + 14);
    g.fillStyle(0x7cb342).fillEllipse(cx - 20, cy + 12, 10, 6);

    // Nest: a straw bowl whose rim sits on the take-off point.
    g.fillStyle(strawDark).fillEllipse(cx, cy + 6, 46, 20);
    g.fillStyle(straw).fillEllipse(cx, cy + 3, 42, 14);
    g.lineStyle(2, edge).strokeEllipse(cx, cy + 3, 42, 14);
    g.fillStyle(0xf5efe0).fillEllipse(cx - 8, cy + 1, 8, 6).fillEllipse(cx + 2, cy, 8, 6).fillEllipse(cx + 11, cy + 2, 8, 6);
    g.lineStyle(1, edge).strokeEllipse(cx - 8, cy + 1, 8, 6).strokeEllipse(cx + 2, cy, 8, 6).strokeEllipse(cx + 11, cy + 2, 8, 6);
    // Straw ends sticking out of the rim.
    g.lineStyle(2, strawDark).lineBetween(cx - 22, cy + 6, cx - 28, cy + 8).lineBetween(cx + 22, cy + 6, cx + 28, cy + 9);
    this.disposables.push(g);
  }

  /** The exit mat on the bottom-left (doorAt picks it up, same as every other interior). */
  private drawExit() {
    const mat = FARM_EXIT_ZONE;
    const rect = this.scene.add
      .rectangle((mat.left + mat.right) / 2, (mat.top + mat.bottom) / 2 + 2, mat.right - mat.left, mat.bottom - mat.top - 4, 0x2a9d8f)
      .setStrokeStyle(2, 0x1f6f66)
      .setDepth(TAG_DEPTH);
    const label = this.scene.add
      .text(mat.right + 12, (mat.top + mat.bottom) / 2, "⬅ Ra về", {
        fontFamily: "sans-serif",
        fontSize: "13px",
        fontStyle: "bold",
        color: "#fdf6ec",
        backgroundColor: "#3d2c29cc",
        padding: { x: 5, y: 2 },
      })
      .setOrigin(0, 0.5)
      .setDepth(TAG_DEPTH);
    this.disposables.push(rect, label);
  }

  // ---------------------------------------------------------------- Plots (fixed objects, updated per frame)

  private createPlotView(i: number): PlotView {
    const at = plotSpot(i);
    const add = <T extends Phaser.GameObjects.GameObject>(obj: T): T => {
      this.disposables.push(obj);
      return obj;
    };
    const frame = add(this.scene.add.rectangle(at.x, at.y, PLOT_W, PLOT_H).setStrokeStyle(3, 0x3d2c29).setDepth(SOIL_DEPTH));
    const soil = add(this.scene.add.rectangle(at.x, at.y, PLOT_W - 6, PLOT_H - 6, 0x9c7457).setDepth(SOIL_DEPTH));
    // The tilled-soil tile, repeated over the inner area with one uniform scale on both axes so
    // the furrows stay crisp. The flat soil colour above stays as the fallback / other states.
    let soilTile: Phaser.GameObjects.TileSprite | undefined;
    if (this.scene.textures.exists(FARM_SOIL_TILLED_KEY)) {
      this.scene.textures.get(FARM_SOIL_TILLED_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);
      soilTile = add(
        this.scene.add
          .tileSprite(at.x, at.y, PLOT_W - 6, PLOT_H - 6, FARM_SOIL_TILLED_KEY)
          .setTileScale(2, 2)
          .setVisible(false)
          .setDepth(SOIL_DEPTH),
      );
    }
    const tag = add(
      this.scene.add
        .text(at.x - PLOT_W / 2 + 2, at.y + LABEL_ROW1_Y, `Ô ${i + 1}`, {
          fontFamily: "sans-serif",
          fontSize: "11px",
          fontStyle: "bold",
          color: "#3d2c29",
          backgroundColor: "#fdf6eccc",
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0, 0.5)
        .setDepth(TAG_DEPTH),
    );
    const state = add(
      this.scene.add
        .text(at.x + PLOT_W / 2 - 2, at.y + LABEL_ROW1_Y, "", {
          fontFamily: "sans-serif",
          fontSize: "10px",
          color: "#3d2c29",
          backgroundColor: "#fdf6eccc",
          padding: { x: 3, y: 1 },
        })
        .setOrigin(1, 0.5)
        .setDepth(TAG_DEPTH),
    );
    const potTag = add(
      this.scene.add
        .text(at.x - PLOT_W / 2 + 2, at.y + LABEL_ROW2_Y, "", { fontFamily: "sans-serif", fontSize: "10px", color: "#fdf6ec", backgroundColor: "#3d2c29cc", padding: { x: 3, y: 1 } })
        .setOrigin(0, 0.5)
        .setDepth(TAG_DEPTH),
    );
    // One reused image per plot: the pot / plant sprite, bottom-anchored (pot base on PLANT_BASE_Y).
    const plantImage = add(
      this.scene.add
        .image(at.x, at.y + PLANT_BASE_Y, "__DEFAULT")
        .setOrigin(0.5, 1)
        .setScale(PLANT_SCALE)
        .setVisible(false)
        .setDepth(PLANT_DEPTH),
    );
    const plant = add(this.scene.add.text(at.x, at.y + PLANT_EMOJI_Y, "", { fontSize: "24px" }).setOrigin(0.5).setDepth(PLANT_DEPTH));
    const pest = add(this.scene.add.image(at.x, at.y + PLANT_BASE_Y, "__DEFAULT").setOrigin(0.5).setDepth(TAG_DEPTH).setVisible(false));
    const barBg = add(this.scene.add.rectangle(at.x + BAR_X, at.y + LABEL_ROW3_Y, BAR_W, 6, 0xf1e6d6).setOrigin(0, 0.5).setDepth(TAG_DEPTH));
    const bar = add(this.scene.add.rectangle(at.x + BAR_X, at.y + LABEL_ROW3_Y, 0, 6, 0x2a9d8f).setOrigin(0, 0.5).setDepth(TAG_DEPTH));
    const left = add(
      this.scene.add
        .text(at.x + PLOT_W / 2 - 2, at.y + LABEL_ROW3_Y, "", { fontFamily: "sans-serif", fontSize: "10px", color: "#3d2c29", backgroundColor: "#fdf6eccc", padding: { x: 3, y: 1 } })
        .setOrigin(1, 0.5)
        .setDepth(TAG_DEPTH),
    );
    return { frame, soil, soilTile, tag, state, potTag, plantImage, plant, pest, barBg, bar, left };
  }

  private renderPlot(i: number, plot: FarmPlot | undefined, now: number) {
    const v = this.plots[i];
    if (!plot) {
      for (const obj of [v.soil, v.soilTile, v.state, v.potTag, v.plantImage, v.plant, v.pest, v.barBg, v.bar, v.left]) obj?.setVisible(false);
      v.frame.setVisible(false);
      v.tag.setVisible(false);
      return;
    }
    v.frame.setVisible(true);
    v.tag.setVisible(true);
    v.soil.setVisible(true);
    v.state.setVisible(true);

    const potLevel = plot.potLevel;

    // Soil: unbought lots are pale, tilled soil is darker.
    if (!plot.owned) v.soil.setFillStyle(0xb5ad9c, 0.45);
    else if (plot.cropSpecies) v.soil.setFillStyle(0x6d4c41, 1);
    else if (plot.tilled) v.soil.setFillStyle(0x7d5641, 1);
    else v.soil.setFillStyle(0x9c7457, 1);
    v.soilTile?.setVisible(plot.owned && (plot.tilled || !!plot.cropSpecies));
    v.frame.setStrokeStyle(3, plot.owned ? 0x3d2c29 : 0x8a7a76, plot.owned ? 1 : 0.5);

    // The pot's level tag.
    if (potLevel > 0) {
      v.potTag.setVisible(true).setText(`🪴 Chậu ${ROMAN[Math.min(Math.max(potLevel, 1), ROMAN.length) - 1]}`);
    } else {
      v.potTag.setVisible(plot.owned).setText("Chưa có chậu");
    }

    // The pot / plant picture, bottom-anchored over the soil: the growing crop's own sprite when
    // it has one, else the shared pot in the level's colour with the crop's emoji on top (legacy
    // species have no sprites). No crop or "sown" (waiting for water) shows the empty pot, so
    // harvesting returns the pot image.
    const phase = (plot.cropPhase || "") as FarmCropPhase;
    const growing = !!plot.cropSpecies && phase !== "sown";
    const cropKey = growing ? farmArtKey(plot.cropSpecies, phase, potLevel) : undefined;
    const hasCropArt = !!cropKey && this.scene.textures.exists(cropKey);
    const artKey = hasCropArt ? cropKey : potLevel > 0 ? farmPotArtKey(potLevel) : undefined;
    if (artKey) {
      if (v.plantImage.texture.key !== artKey) v.plantImage.setTexture(artKey);
      v.plantImage.setVisible(true);
    } else {
      v.plantImage.setVisible(false);
    }
    if (growing && !hasCropArt) {
      const emoji = phase === "ripe" ? CROP_EMOJI[plot.cropSpecies] ?? "🥗" : PHASE_PLANT[phase] ?? "";
      v.plant.setVisible(true).setText(emoji || "•").setFontSize((phase === "seed" ? 14 : phase === "sprout" ? 18 : 24) * PLANT_SCALE);
    } else {
      v.plant.setVisible(false);
    }

    // Top-right state line.
    let stateText: string;
    let stateColor: string;
    if (!plot.owned) {
      stateText = `— $${FARM_PLOT_PRICES[i] ?? "?"}`;
      stateColor = "#8a7a76";
    } else if (plot.cropSpecies) {
      stateText = FARM_PHASE_LABELS[phase] ?? "";
      stateColor = phase === "ripe" ? "#e76f51" : "#3d2c29";
    } else if (plot.tilled) {
      stateText = "Đã sới, chờ gieo";
      stateColor = "#3d2c29";
    } else {
      stateText = "Đất trống";
      stateColor = "#8a7a76";
    }
    v.state.setText(stateText);
    setTextColorIfChanged(v.state, stateColor);

    // The pest: a wiggling bug on the plant's leaves (not on the label row), only while a crop is drawn.
    const at = plotSpot(i);
    const pestKey = plot.pest && growing ? farmPestArtKey(plot.cropSpecies) : undefined;
    if (pestKey && this.scene.textures.exists(pestKey)) {
      if (v.pest.texture.key !== pestKey) {
        v.pest.setTexture(pestKey);
        v.pest.setScale(22 / Math.max(v.pest.width, v.pest.height));
      }
      v.pest.setVisible(true);
      const wobble = Math.sin(this.time * 6) * 2;
      if (hasCropArt) {
        const w = v.plantImage.displayWidth;
        const h = v.plantImage.displayHeight;
        v.pest.setPosition(at.x + w * 0.12 + wobble, at.y + PLANT_BASE_Y - h * 0.5);
      } else {
        v.pest.setPosition(v.plant.x + wobble, v.plant.y - v.plant.displayHeight * 0.15);
      }
    } else {
      v.pest.setVisible(false);
    }

    // The phase progress bar (absolute deadline, the same maths as the panel).
    if (plot.cropSpecies && (phase === "seed" || phase === "sprout" || phase === "mature") && plot.phaseEndsAt > 0) {
      const dur = farmPhaseSeconds(phase, potLevel, plot.cropSpecies) * 1000;
      const left = Math.max(0, plot.phaseEndsAt - now);
      const pct = dur > 0 ? Math.min(1, 1 - left / dur) : 1;
      v.barBg.setVisible(true);
      v.bar.setVisible(true).width = Math.max(3, pct * BAR_W);
      v.left.setVisible(true).setText(`còn ${Math.ceil(left / 1000)}s`);
    } else if (plot.cropSpecies && phase === "ripe") {
      v.barBg.setVisible(true);
      v.bar.setVisible(true).width = BAR_W;
      v.left.setVisible(true).setText("Thu!");
    } else if (plot.cropSpecies && phase === "sown") {
      v.barBg.setVisible(false);
      v.bar.setVisible(false);
      v.left.setVisible(true).setText("chờ tưới");
    } else {
      v.barBg.setVisible(false);
      v.bar.setVisible(false);
      v.left.setVisible(false);
    }
  }
}
