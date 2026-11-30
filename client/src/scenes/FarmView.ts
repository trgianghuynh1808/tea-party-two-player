import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  FARM,
  FARM_EXIT_ZONE,
  FARM_PLOT_COUNT,
  FARM_PLOT_PRICES,
  FARM_WORKER_TASKS,
  FARM_WORKER_TASK_LABELS,
  FARM_CROPS,
  FARM_PHASE_LABELS,
  farmPhaseSeconds,
  getFarmBird,
  getFarmCrop,
  type FarmCropPhase,
} from "@boba/shared";
import type { BobaShopState, FarmPlot } from "@boba/shared/schema";
import { FARM_SOIL_TILLED_KEY, farmArtKey, farmPotArtKey } from "./farmArt";

const GROUND_DEPTH = -1000;
const SOIL_DEPTH = -960;
/** Labels, plants and marks lie flat on the ground: players always draw on top of them. */
const TAG_DEPTH = -940;
/** Pot / plant art sits just under the tags (and above the soil) so a tall crop never hides the state label. */
const PLANT_DEPTH = TAG_DEPTH - 0.5;

/** One plot's soil patch: 3 columns × 2 rows, with room to walk between them. */
const PLOT_W = 160;
const PLOT_H = 110;
/** The pot / plant sprite stands on this row, above the phase bar. */
const PLANT_BASE_Y = 20;
/** Uniform zoom of the pot / plant art (and the legacy emoji) on the map, anchored at the pot base. */
const PLANT_SCALE = 1.25;
/** Legacy emoji centre, scaled from the pot base like the sprite. */
const PLANT_EMOJI_Y = PLANT_BASE_Y - (PLANT_BASE_Y + 2) * PLANT_SCALE;
const plotSpot = (i: number) => ({
  x: FARM.x + 250 + (i % 3) * 220,
  y: 210 + Math.floor(i / 3) * 170,
});

const ROMAN = ["I", "II", "III"];
/** Fallback art for the legacy crops (they have no sprites in the T64 pack). */
const PHASE_PLANT: Record<FarmCropPhase, string> = { sown: "", seed: "🌰", sprout: "🌱", mature: "🌿", ripe: "🥬" };
const CROP_EMOJI: Record<string, string> = { lettuce: "🥬", carrot: "🥕" };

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
  pest: Phaser.GameObjects.Text;
  barBg: Phaser.GameObjects.Rectangle;
  bar: Phaser.GameObjects.Rectangle;
  left: Phaser.GameObjects.Text;
}

/**
 * The garden's interior, a fixed 960×600 view next to the others: fenced grass with six soil plots
 * (pot, crop by phase, pest mark and a phase progress bar each), the vegetable stock counter, the
 * automation line (hired workers + the bird) and the exit mat. Everything is drawn from state.farm
 * every frame — labelled placeholder art (task file: khối màu có nhãn).
 */
export class FarmView {
  private readonly plots: PlotView[] = [];
  /** One slot per worker task, in task order. */
  private readonly workerTags: Phaser.GameObjects.Text[] = [];
  private birdTag!: Phaser.GameObjects.Text;
  private storeTag!: Phaser.GameObjects.Text;
  private readonly disposables: Phaser.GameObjects.GameObject[] = [];
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
  ) {
    this.drawGround();
    this.drawStockTag();
    this.drawExit();
    for (const task of FARM_WORKER_TASKS) {
      const tag = this.scene.add
        .text(FARM.x + 36 + this.workerTags.length * 150, 36, "", { fontFamily: "sans-serif", fontSize: "11px", color: "#3d2c29" })
        .setOrigin(0, 0.5)
        .setDepth(TAG_DEPTH);
      this.workerTags.push(tag);
      this.disposables.push(tag);
    }
    this.birdTag = this.scene.add
      .text(FARM.x + 648, 36, "", { fontFamily: "sans-serif", fontSize: "11px", color: "#3d2c29" })
      .setOrigin(0, 0.5)
      .setDepth(TAG_DEPTH);
    this.disposables.push(this.birdTag);
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.plots.push(this.createPlotView(i));
  }

  /** Redraw the synced garden state (cheap: fixed objects, only their fields move). */
  render(dt = 0) {
    this.time += dt;
    const farm = this.room.state.farm;
    const now = Date.now();
    for (let i = 0; i < FARM_PLOT_COUNT; i++) this.renderPlot(i, farm.plots[i], now);

    // The automation line: one slot per task.
    for (let slot = 0; slot < this.workerTags.length; slot++) {
      const task = FARM_WORKER_TASKS[slot];
      const worker = farm.workers.find((w) => w.task === task);
      const tag = this.workerTags[slot];
      tag.setAlpha(worker ? 1 : 0.45);
      tag.setText(worker ? `👷 ${FARM_WORKER_TASK_LABELS[task]}` : `👤 ${FARM_WORKER_TASK_LABELS[task]}: chưa thuê`);
    }
    const bird = getFarmBird(farm.birdLevel);
    this.birdTag.setAlpha(bird ? 1 : 0.45).setText(bird ? `🐦 ${bird.name} · bắt mỗi ${bird.catchSeconds}s` : "🐦 Chưa có chim");

    const stock = FARM_CROPS.map((c) => `${CROP_EMOJI[c.id] ?? "🥗"} ${farm.vegetables.get(c.id) ?? 0}`).join(" · ");
    this.storeTag.setText(stock || "Trống");
  }

  destroy() {
    for (const obj of this.disposables) obj.destroy();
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

  /** The vegetable stock counter (all buying / selling happens in the panel). */
  private drawStockTag() {
    this.storeTag = this.scene.add
      .text(FARM.x + 800, 545, "Trống", { fontFamily: "sans-serif", fontSize: "11px", fontStyle: "bold", color: "#3d2c29", backgroundColor: "#fdf6eccc", padding: { x: 4, y: 2 } })
      .setOrigin(0.5)
      .setDepth(TAG_DEPTH);
    this.disposables.push(this.storeTag);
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
        .text(at.x - PLOT_W / 2 + 8, at.y - PLOT_H / 2 + 6, `Ô ${i + 1}`, {
          fontFamily: "sans-serif",
          fontSize: "12px",
          fontStyle: "bold",
          color: "#3d2c29",
          backgroundColor: "#fdf6eccc",
          padding: { x: 3, y: 1 },
        })
        .setOrigin(0, 0)
        .setDepth(TAG_DEPTH),
    );
    const state = add(
      this.scene.add
        .text(at.x + PLOT_W / 2 - 8, at.y - PLOT_H / 2 + 6, "", {
          fontFamily: "sans-serif",
          fontSize: "11px",
          color: "#3d2c29",
          backgroundColor: "#fdf6eccc",
          padding: { x: 3, y: 1 },
        })
        .setOrigin(1, 0)
        .setDepth(TAG_DEPTH),
    );
    const potTag = add(
      this.scene.add
        .text(at.x - PLOT_W / 2 + 8, at.y + PLOT_H / 2 - 8, "", { fontFamily: "sans-serif", fontSize: "11px", color: "#fdf6ec", backgroundColor: "#3d2c29cc", padding: { x: 3, y: 1 } })
        .setOrigin(0, 1)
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
    const pest = add(this.scene.add.text(at.x, at.y - 38, "🐛", { fontSize: "16px" }).setOrigin(0.5).setDepth(TAG_DEPTH).setVisible(false));
    const barBg = add(this.scene.add.rectangle(at.x - (PLOT_W - 20) / 2, at.y + 30, PLOT_W - 20, 7, 0xf1e6d6).setOrigin(0, 0.5).setDepth(TAG_DEPTH));
    const bar = add(this.scene.add.rectangle(at.x - (PLOT_W - 20) / 2, at.y + 30, 0, 7, 0x2a9d8f).setOrigin(0, 0.5).setDepth(TAG_DEPTH));
    const left = add(
      this.scene.add
        .text(at.x + PLOT_W / 2 - 8, at.y + 30, "", { fontFamily: "sans-serif", fontSize: "11px", color: "#3d2c29", backgroundColor: "#fdf6eccc", padding: { x: 3, y: 1 } })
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

    // The pot's level tag (a legacy pot also names the retired crop its marker unlocks).
    if (potLevel > 0) {
      const marker = plot.potSpecies ? getFarmCrop(plot.potSpecies)?.name ?? plot.potSpecies : "";
      v.potTag.setVisible(true).setText(`🪴 Chậu ${ROMAN[Math.min(Math.max(potLevel, 1), ROMAN.length) - 1]}${marker ? ` (${marker})` : ""}`);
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
    if (!plot.owned) v.state.setText(`— $${FARM_PLOT_PRICES[i] ?? "?"}`).setColor("#8a7a76");
    else if (plot.cropSpecies) v.state.setText(FARM_PHASE_LABELS[phase] ?? "").setColor(phase === "ripe" ? "#e76f51" : "#3d2c29");
    else if (plot.tilled) v.state.setText("Đã sới, chờ gieo").setColor("#3d2c29");
    else v.state.setText("Đất trống").setColor("#8a7a76");

    // The pest: a wiggling bug over the mature plant.
    v.pest.setVisible(plot.pest);
    if (plot.pest) v.pest.setY(plotSpot(i).y - 38 + Math.sin(this.time * 6) * 4);

    // The phase progress bar (absolute deadline, the same maths as the panel).
    if (plot.cropSpecies && (phase === "seed" || phase === "sprout" || phase === "mature") && plot.phaseEndsAt > 0) {
      const dur = farmPhaseSeconds(phase, potLevel) * 1000;
      const left = Math.max(0, plot.phaseEndsAt - now);
      const pct = dur > 0 ? Math.min(1, 1 - left / dur) : 1;
      v.barBg.setVisible(true);
      v.bar.setVisible(true).width = Math.max(3, pct * (PLOT_W - 20));
      v.left.setVisible(true).setText(`còn ${Math.ceil(left / 1000)}s`);
    } else if (plot.cropSpecies && phase === "ripe") {
      v.barBg.setVisible(true);
      v.bar.setVisible(true).width = PLOT_W - 20;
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
