import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import { GIFT_BOX_DAILY_LIMIT, GIFT_BOX_TAKEN, areaOf, giftBoxEvent, type EventId, type GiftBoxTakenEvent, formatMoneyFull, tetPicture } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { loadImages } from "../noelExtras/lazyImages";

const url = (path: string) => `${import.meta.env.BASE_URL}${path}`;
/** Two pictures per event, taken in turns. */
const ART: Record<EventId, string[]> = {
  noel: [url("assets/items/noel/gift_box_0.png"), url("assets/items/noel/gift_box_1.png")],
  tet: [url(tetPicture("li_xi_0")), url(tetPicture("li_xi_1"))],
};
const WORDS: Record<EventId, { icon: string; one: string; unit: string }> = {
  noel: { icon: "🎁", one: "hộp quà", unit: "hộp" },
  tet: { icon: "🧧", one: "bao lì xì", unit: "bao" },
};
/**
 * Everything drawn for one event's boxes, in one texture painted once when the pictures arrive: on phones every change of
 * texture is one more draw call, and a box with its shine and shadow is a single one this way.
 */
const sheetKey = (event: EventId) => `${event}-gift-boxes`;
const BOX_PX = 64;
const SHINE = { width: 104, height: 92 };
const SHADOW = { width: 60, height: 18 };
const DISC = 54;
const ARROW = { width: 20, height: 22 };
/** Over the night tint and the weather, under the HUD texts (10000). */
const OVER_DEPTH = 9600;
/** The pointer keeps clear of the canvas edges: money, clock and toast on top, the action button below. */
const POINTER_EDGE = { x: 46, top: 96, bottom: 60 };
const DROP_MS = 700;
const DROP_PX = 260;

interface BoxView {
  x: number;
  y: number;
  event: EventId;
  /** Which of the event's pictures it is. */
  art: number;
  /** Missing until the pictures are there. */
  drawn?: { shadow: Phaser.GameObjects.Image; shine: Phaser.GameObjects.Image; image: Phaser.GameObjects.Image };
}

/**
 * The gift boxes lying in the yard (`state.giftBoxes`), drawn on their own: they fall in, bob and shine, and burst when
 * somebody walks onto one. While none is on screen, a pointer at the edge shows the way to the nearest. The server
 * decides everything; the pictures are only fetched when the first box appears.
 */
export class GiftBoxes {
  private readonly views = new Map<string, BoxView>();
  /** The pointer at the edge, made with the pictures. */
  private pointer?: { disc: Phaser.GameObjects.Image; icon: Phaser.GameObjects.Image; arrow: Phaser.GameObjects.Image };
  private readonly artAsked = new Set<EventId>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly room: Room<BobaShopState>,
    private readonly toast: (text: string, color: string) => void,
  ) {
    const $ = Callbacks.get(room);
    const offs = [
      $.onAdd("giftBoxes", (box, id) => this.add(id, box.x, box.y)),
      $.onRemove("giftBoxes", (_box, id) => this.remove(id)),
      room.onMessage(GIFT_BOX_TAKEN, (event: GiftBoxTakenEvent) => this.burst(event)),
    ];
    const update = (time: number) => this.update(time);
    // After the scene moved everyone and the camera.
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, update);
    // Leaving the room destroys the whole game, which only tells DESTROY; a stopped scene only tells SHUTDOWN first.
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    const stop = () => {
      scene.events.off(SHUTDOWN, stop).off(DESTROY, stop).off(Phaser.Scenes.Events.POST_UPDATE, update);
      offs.forEach((off) => off());
      for (const id of [...this.views.keys()]) this.remove(id);
      if (this.pointer) for (const o of Object.values(this.pointer)) o.destroy();
      this.pointer = undefined;
    };
    scene.events.once(SHUTDOWN, stop).once(DESTROY, stop);
  }

  private add(id: string, x: number, y: number) {
    const event = giftBoxEvent(id);
    const view: BoxView = { x, y, event, art: (Number(id.split("_")[1]) || 0) % ART[event].length };
    this.views.set(id, view);
    if (this.scene.textures.exists(sheetKey(event))) this.draw(view);
    else this.loadArt(event);
  }

  private draw(view: BoxView) {
    const { x, y } = view;
    const piece = (frame: string, top: number, depth: number) => this.scene.add.image(x, top, sheetKey(view.event), frame).setDepth(depth);
    const shine = piece("shine", y - 24, y - 0.2);
    const shadow = piece("shadow", y - 2, y - 0.1);
    const image = piece(`box-${view.art}`, y - DROP_PX, y).setOrigin(0.5, 1);
    view.drawn = { shadow, shine, image };
    this.scene.tweens.add({
      targets: image,
      y,
      duration: DROP_MS,
      ease: "Bounce.easeOut",
      onComplete: () => this.scene.tweens.add({ targets: image, y: y - 7, duration: 650, yoyo: true, repeat: -1, ease: "Sine.easeInOut" }),
    });
  }

  private loadArt(event: EventId) {
    if (this.artAsked.has(event)) return;
    this.artAsked.add(event);
    loadImages(this.scene, ART[event], (pictures) => {
      if (!this.scene.textures.exists(sheetKey(event))) paintSheet(this.scene, sheetKey(event), pictures);
      for (const view of this.views.values()) if (!view.drawn && view.event === event) this.draw(view);
    });
  }

  private remove(id: string) {
    const drawn = this.views.get(id)?.drawn;
    this.views.delete(id);
    if (!drawn) return;
    this.scene.tweens?.killTweensOf(drawn.image);
    for (const o of Object.values(drawn)) o.destroy();
  }

  /** Coins and the amount fly out of the box; everyone in the room sees who got it. */
  private burst({ event = "noel", by, name, amount, today, x, y }: GiftBoxTakenEvent) {
    const { icon, one, unit } = WORDS[event] ?? WORDS.noel;
    const mine = by === this.room.sessionId;
    if (mine) this.toast(`${icon} Bạn mở ${one}: +${formatMoneyFull(amount)} (${today}/${GIFT_BOX_DAILY_LIMIT} ${unit} hôm nay)`, "#2a9d8f");
    else this.toast(`${icon} ${name} mở ${one}: +${formatMoneyFull(amount)}`, "#2a9d8f");

    const text = this.scene.add
      .text(x, y - 76, `+${formatMoneyFull(amount)}`, { fontFamily: "sans-serif", fontSize: "34px", fontStyle: "bold", color: "#ffd166" })
      .setStroke("#5a2a1a", 7)
      .setOrigin(0.5)
      .setDepth(OVER_DEPTH);
    this.scene.tweens.add({ targets: text, y: y - 136, duration: 1700, ease: "Cubic.easeOut" });
    this.scene.tweens.add({ targets: text, alpha: 0, delay: 1300, duration: 400, onComplete: () => text.destroy() });
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const bit = this.scene.add.star(x, y - 26, 5, 4, 9, [0xffd166, 0xd62839, 0x2a9d5c, 0xffffff][i % 4]).setDepth(OVER_DEPTH - 1);
      this.scene.tweens.add({
        targets: bit,
        x: x + Math.cos(angle) * 78,
        y: y - 26 + Math.sin(angle) * 56,
        angle: 220,
        alpha: 0,
        duration: 900,
        ease: "Cubic.easeOut",
        onComplete: () => bit.destroy(),
      });
    }
  }

  private update(time: number) {
    for (const { drawn } of this.views.values()) drawn?.shine.setScale(1 + 0.12 * Math.sin(time / 260));
    this.updatePointer(time);
  }

  /** The nearest box, unless one is on screen already or the player is not in the yard. */
  private boxToPointAt(view: Phaser.Geom.Rectangle): BoxView | undefined {
    if (!this.views.size) return undefined;
    const me = this.room.state.players.get(this.room.sessionId);
    if (!me || areaOf(me) !== "yard") return undefined;
    let nearest: BoxView | undefined;
    let best = Infinity;
    for (const box of this.views.values()) {
      if (!box.drawn) continue;
      if (view.contains(box.x, box.y - 20)) return undefined;
      const far = Math.hypot(box.x - me.x, box.y - me.y);
      if (far < best) [nearest, best] = [box, far];
    }
    return nearest;
  }

  private updatePointer(time: number) {
    const cam = this.scene.cameras.main;
    const view = cam.worldView;
    const target = this.boxToPointAt(view);
    if (!target) {
      if (this.pointer?.disc.visible) for (const o of Object.values(this.pointer)) o.setVisible(false);
      return;
    }
    const sheet = sheetKey(target.event);
    const { disc, icon, arrow } = (this.pointer ??= this.makePointer(sheet));
    for (const [frame, image] of [["disc", disc], ["box-0", icon], ["arrow", arrow]] as const) {
      if (image.texture.key !== sheet) image.setTexture(sheet, frame);
    }
    const [cx, cy] = [cam.width / 2, cam.height / 2];
    const angle = Math.atan2(target.y - view.centerY, target.x - view.centerX);
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const roomX = (cx - POINTER_EDGE.x) / Math.max(1e-6, Math.abs(dx));
    const roomY = (dy < 0 ? cy - POINTER_EDGE.top : cy - POINTER_EDGE.bottom) / Math.max(1e-6, Math.abs(dy));
    const reach = Math.min(roomX, roomY) + 4 * Math.sin(time / 200);
    const [x, y] = [cx + dx * reach, cy + dy * reach];
    disc.setPosition(x, y).setVisible(true);
    icon.setPosition(x, y).setVisible(true);
    arrow.setPosition(x + dx * 36, y + dy * 36).setRotation(angle).setVisible(true);
  }

  private makePointer(sheet: string) {
    const piece = (frame: string, depth: number) => this.scene.add.image(0, 0, sheet, frame).setDepth(depth).setScrollFactor(0);
    return {
      arrow: piece("arrow", OVER_DEPTH),
      disc: piece("disc", OVER_DEPTH + 0.1),
      icon: piece("box-0", OVER_DEPTH + 0.2).setScale(32 / BOX_PX),
    };
  }
}

/** Paint an event's sheet: the box pictures next to their shine and shadow and the parts of the pointer. */
function paintSheet(scene: Phaser.Scene, key: string, pictures: HTMLImageElement[]) {
  const pieces: { name: string; width: number; height: number; paint: (g: CanvasRenderingContext2D) => void }[] = [
    ...pictures.map((img, i) => ({
      name: `box-${i}`,
      width: BOX_PX,
      height: BOX_PX,
      paint: (g: CanvasRenderingContext2D) => {
        const scale = Math.min(1, BOX_PX / Math.max(img.width, img.height));
        const [w, h] = [img.width * scale, img.height * scale];
        g.drawImage(img, (BOX_PX - w) / 2, BOX_PX - h, w, h);
      },
    })),
    { name: "shine", ...SHINE, paint: (g) => ellipse(g, SHINE, "rgba(255, 224, 138, 0.4)") },
    { name: "shadow", ...SHADOW, paint: (g) => ellipse(g, SHADOW, "rgba(29, 43, 58, 0.35)") },
    {
      name: "disc",
      width: DISC,
      height: DISC,
      paint: (g) => {
        g.beginPath();
        g.arc(DISC / 2, DISC / 2, 25, 0, Math.PI * 2);
        outlined(g, "rgba(255, 250, 240, 0.95)", "#d62839", 3);
      },
    },
    {
      name: "arrow",
      ...ARROW,
      paint: (g) => {
        g.beginPath();
        g.moveTo(2, 2);
        g.lineTo(18, 11);
        g.lineTo(2, 20);
        g.closePath();
        outlined(g, "#d62839", "#ffffff", 2);
      },
    },
  ];
  const gap = 2; // so that no piece picks up a neighbour's edge
  const width = pieces.reduce((sum, p) => sum + p.width + gap, 0);
  const sheet = scene.textures.createCanvas(key, width, Math.max(...pieces.map((p) => p.height)));
  if (!sheet) return;
  let x = 0;
  for (const p of pieces) {
    sheet.context.save();
    sheet.context.translate(x, 0);
    p.paint(sheet.context);
    sheet.context.restore();
    sheet.add(p.name, 0, x, 0, p.width, p.height);
    x += p.width + gap;
  }
  sheet.refresh();
}

function ellipse(g: CanvasRenderingContext2D, { width, height }: { width: number; height: number }, color: string) {
  g.beginPath();
  g.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}

function outlined(g: CanvasRenderingContext2D, fill: string, line: string, lineWidth: number) {
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = line;
  g.lineWidth = lineWidth;
  g.lineJoin = "round";
  g.stroke();
}
