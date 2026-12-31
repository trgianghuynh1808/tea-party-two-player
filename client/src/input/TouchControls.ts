import Phaser from "phaser";

/** Fraction of the joystick radius below which the stick counts as centered. */
const DEAD_ZONE = 0.3;
const STICK_RADIUS = 60;
const KNOB_RADIUS = 26;
const BUTTON_RADIUS = 52;
const BUTTON_FONT = 18;
/** Smallest action button and label on screen, in CSS px, however small the canvas is shown. */
const BUTTON_MIN_CSS = 57;
const BUTTON_FONT_MIN_CSS = 14;
/** The extra button: smaller, still a full touch target. */
const EXTRA_RADIUS = 40;
const EXTRA_MIN_CSS = 48;
const EXTRA_FONT = 16;
const EXTRA_GAP = 16;
const UI_DEPTH = 20000;
/** With pictures: size of the icon in its button, and from the button's edge to the middle of the label under it. */
const ICON_SHARE = 1.15;
const CAPTION_GAP = 3;
const LABEL_STROKE = 5;

/** Pictures for the two round buttons: the button itself and the icon on each. */
export interface TouchPictures {
  button: readonly [key: string, frame: string];
  action: readonly [key: string, frame: string];
  extra: readonly [key: string, frame: string];
}

/** `?touch=1` forces touch controls on (handy for testing on a laptop with a mouse). */
export const FORCE_TOUCH_PARAM = "touch";

// Evaluated once at page load: the URL is rewritten later (?room=...), so it must not be re-read.
const TOUCH_DEVICE =
  new URLSearchParams(location.search).get(FORCE_TOUCH_PARAM) === "1" ||
  window.matchMedia("(pointer: coarse)").matches ||
  navigator.maxTouchPoints > 0;

/** Data key marking on-screen buttons: touches on them don't start the joystick or a build drag. */
export const SCREEN_UI = "screen-ui";
export const isScreenUi = (over: Phaser.GameObjects.GameObject[]) => over.some((o) => o.getData?.(SCREEN_UI));

/** True on phones/tablets (or when forced with ?touch=1). */
export function isTouchDevice(): boolean {
  return TOUCH_DEVICE;
}

/**
 * Only presses that begin on the canvas reach the game. Phaser also listens on the window, and its hit test would let
 * a press on a DOM button or in the modal hit the action button, a player or furniture drawn underneath.
 * Moves and releases still go through: a touch keeps its start element as target, so a finger that began on the
 * canvas is always released, wherever it lifts. Palette drags use DOM pointer events and don't need these presses.
 */
export function ignoreDomPresses(game: Phaser.Game) {
  const input = game.input as Phaser.Input.InputManager & {
    onTouchStart: (event: TouchEvent) => void;
    onMouseDown: (event: MouseEvent) => void;
  };
  const touchStart = input.onTouchStart.bind(input);
  const mouseDown = input.onMouseDown.bind(input);
  input.onTouchStart = (event) => {
    if (event.target === game.canvas) touchStart(event);
  };
  input.onMouseDown = (event) => {
    if (event.target === game.canvas) mouseDown(event);
  };
}

/** Shorter and shorter versions of an action label; the highlighted station already tells what it is about. */
function shorterLabels(label: string): string[] {
  const plain = label.replace(/^[^\p{L}]+/u, "");
  const core = plain.replace(/\s*\(.*\)$/, "").replace(/ (vào|ra) .*$/, "");
  return [...new Set([label, plain, core, core.split(" ")[0]])].filter(Boolean);
}

/**
 * On-screen controls for touch devices:
 * - Floating joystick: touch anywhere on the left half to spawn it under your thumb.
 *   Output is snapped to 8 directions (-1/0/1 per axis) to match the movement protocol.
 * - Action button (bottom right) = Space. Its label previews what the action will do; `held` while a finger is on it.
 * - Extra button left of it, only where setExtra gives it a label (mini game: the rope).
 * - setPictures (mini game): both buttons as pictures, their labels underneath.
 */
export class TouchControls {
  /** Current joystick direction, each axis in {-1, 0, 1}. */
  dx = 0;
  dy = 0;

  private joystickPointerId: number | null = null;
  private origin = new Phaser.Math.Vector2();
  private readonly base: Phaser.GameObjects.Arc;
  private readonly knob: Phaser.GameObjects.Arc;
  private readonly button: Phaser.GameObjects.Arc;
  private readonly buttonLabel: Phaser.GameObjects.Text;
  private buttonRadius = BUTTON_RADIUS;
  private action: string | null = null;
  private actionQueued = false;
  private enabled = true;
  /** Pointer pressing the action button. */
  private holdPointerId: number | null = null;
  private readonly extra: Phaser.GameObjects.Arc;
  private readonly extraLabel: Phaser.GameObjects.Text;
  private extraText = "";
  private extraQueued = false;
  private pictures: TouchPictures | null = null;
  /** While `pictures`: button and icon of the action, then of the extra button. */
  private images: Phaser.GameObjects.Image[] = [];

  constructor(private readonly scene: Phaser.Scene) {
    // Joystick + button can be held at the same time: allow 2 extra touch pointers.
    scene.input.addPointer(2);

    this.base = scene.add.circle(0, 0, STICK_RADIUS, 0x3d2c29, 0.18).setStrokeStyle(3, 0x3d2c29, 0.4);
    this.knob = scene.add.circle(0, 0, KNOB_RADIUS, 0xffffff, 0.85).setStrokeStyle(3, 0x3d2c29, 0.6);
    this.setStickVisible(false);

    const { width, height } = scene.scale;
    const bx = width - BUTTON_RADIUS - 28;
    const by = height - BUTTON_RADIUS - 56;
    this.button = scene.add
      .circle(bx, by, BUTTON_RADIUS, 0xe76f51, 0.92)
      .setStrokeStyle(4, 0xffffff, 0.9)
      .setInteractive({ useHandCursor: true });
    this.buttonLabel = scene.add
      .text(bx, by, "", {
        fontFamily: "sans-serif",
        fontSize: `${BUTTON_FONT}px`,
        fontStyle: "bold",
        color: "#ffffff",
        align: "center",
        wordWrap: { width: BUTTON_RADIUS * 1.7 },
      })
      .setOrigin(0.5);

    this.extra = scene.add
      .circle(0, 0, EXTRA_RADIUS, 0x457b9d, 0.92)
      .setStrokeStyle(4, 0xffffff, 0.9)
      .setInteractive({ useHandCursor: true })
      .setData(SCREEN_UI, true)
      .setVisible(false);
    this.extraLabel = scene.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: `${EXTRA_FONT}px`, fontStyle: "bold", color: "#ffffff", align: "center" })
      .setOrigin(0.5)
      .setVisible(false);
    this.extra.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
      this.extraQueued = true;
      if ("vibrate" in navigator) navigator.vibrate?.(10);
    });
    this.placeExtra(EXTRA_RADIUS);

    // Screen-space UI: stays put while the camera scrolls around the yard.
    for (const o of [this.base, this.knob, this.button, this.buttonLabel, this.extra, this.extraLabel]) o.setDepth(UI_DEPTH).setScrollFactor(0);

    this.button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      this.actionQueued = true;
      this.holdPointerId = pointer.id;
      this.button.setScale(0.92);
      this.placePictures();
      if ("vibrate" in navigator) navigator.vibrate?.(10);
    });
    const release = () => {
      this.button.setScale(1);
      this.placePictures();
    };
    this.button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_UP, release);
    this.button.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, release);

    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    scene.game.events.on(Phaser.Core.Events.BLUR, this.reset, this);
  }

  /** True once per tap on the action button (consumed on read). */
  consumeAction(): boolean {
    const hit = this.actionQueued;
    this.actionQueued = false;
    return hit;
  }

  /** A finger is on the action button (it may slide off, only lifting it lets go). */
  get held(): boolean {
    return this.holdPointerId !== null;
  }

  /** Show the extra button, dimmed when it can do nothing now; null hides it. */
  setExtra(label: string | null, active = true) {
    const text = label ?? "";
    if (text !== this.extraText) {
      this.extraText = text;
      this.labelExtra();
      this.extraQueued = false;
      this.showExtra();
    }
    const alpha = active ? 1 : 0.5;
    if (this.extra.alpha !== alpha) {
      this.extra.setAlpha(alpha);
      this.extraLabel.setAlpha(alpha);
      this.placePictures();
    }
  }

  /** Show the buttons as pictures with the labels under them; null = the plain round buttons. */
  setPictures(pictures: TouchPictures | null) {
    if (pictures === this.pictures) return;
    this.pictures = pictures;
    for (const image of this.images) image.destroy();
    this.images = pictures
      ? [pictures.button, pictures.action, pictures.button, pictures.extra].map((p) => this.scene.add.image(0, 0, ...p).setDepth(UI_DEPTH).setScrollFactor(0))
      : [];
    // The circles stay as what is touched.
    if (pictures) this.extra.setFillStyle(0x457b9d, 0).setStrokeStyle();
    else this.extra.setFillStyle(0x457b9d, 0.92).setStrokeStyle(4, 0xffffff, 0.9);
    if (pictures) this.button.setStrokeStyle();
    else this.button.setStrokeStyle(4, 0xffffff, 0.9);
    for (const label of [this.buttonLabel, this.extraLabel]) label.setStroke("#3d2c29", pictures ? LABEL_STROKE : 0).setOrigin(0.5, pictures ? 0 : 0.5);
    this.labelExtra();
    this.setAction(this.action);
    this.placeExtra(this.extra.radius);
  }

  private labelExtra() {
    this.extraLabel.setText(this.pictures ? this.extraText : this.extraText.replace(" ", "\n"));
  }

  /** Buttons, icons and labels follow the circles. */
  private placePictures() {
    const under = (circle: Phaser.GameObjects.Arc) => (this.pictures ? circle.radius + CAPTION_GAP : 0);
    this.buttonLabel.setPosition(this.button.x, this.button.y + under(this.button));
    this.extraLabel.setPosition(this.extra.x, this.extra.y + under(this.extra));
    this.images.forEach((image, i) => {
      const circle = i < 2 ? this.button : this.extra;
      const size = circle.radius * circle.scale * (i % 2 ? ICON_SHARE : 2);
      image.setPosition(circle.x, circle.y).setDisplaySize(size, size).setAlpha(circle.alpha).setVisible(circle.visible);
    });
  }

  /** True once per tap on the extra button (consumed on read). */
  consumeExtra(): boolean {
    const hit = this.extraQueued;
    this.extraQueued = false;
    return hit;
  }

  private showExtra() {
    const visible = this.enabled && this.extraText !== "";
    this.extra.setVisible(visible);
    this.extraLabel.setVisible(visible);
    this.placePictures();
  }

  /** Beside the action button, clear of it whatever their sizes. */
  private placeExtra(radius: number) {
    this.extra.setRadius(radius);
    (this.extra.input!.hitArea as Phaser.Geom.Rectangle).setSize(radius * 2, radius * 2);
    const x = this.button.x - this.buttonRadius - radius - EXTRA_GAP;
    this.extra.setPosition(x, this.button.y);
    this.placePictures();
  }

  /** Keep the action button and its label big enough on screen; `scale` = CSS px per world px of the canvas. */
  setDisplayScale(scale: number) {
    const radius = Math.max(BUTTON_RADIUS, Math.ceil(BUTTON_MIN_CSS / 2 / scale));
    this.buttonRadius = radius;
    this.button.setRadius(radius); // same centre: there is room for it up to the canvas edge
    (this.button.input!.hitArea as Phaser.Geom.Rectangle).setSize(radius * 2, radius * 2);
    this.buttonLabel.setFontSize(Math.max(BUTTON_FONT, Math.ceil(BUTTON_FONT_MIN_CSS / scale)));
    this.buttonLabel.setWordWrapWidth(radius * 1.8);
    this.placeExtra(Math.max(EXTRA_RADIUS, Math.ceil(EXTRA_MIN_CSS / 2 / scale)));
    this.extraLabel.setFontSize(Math.max(EXTRA_FONT, Math.ceil(BUTTON_FONT_MIN_CSS / scale)));
    this.setAction(this.action);
  }

  /** The extra button as drawn, in world px of the 960x600 screen; null while hidden (e2e). */
  extraInfo() {
    const { x, y, radius, visible } = this.extra;
    return visible ? { x, y, radius, text: this.extraText, width: this.extraLabel.width } : null;
  }

  /** The action button as drawn, in world px of the 960x600 screen (e2e). */
  buttonInfo() {
    const { x, y, radius } = this.button;
    const label = this.buttonLabel;
    return { x, y, radius, text: label.text, fontSize: parseFloat(String(label.style.fontSize)), width: label.width, height: label.height };
  }

  /** Update the action button: label of what Space would do, dimmed when nothing is possible. */
  setAction(label: string | null) {
    this.action = label;
    const limit = this.buttonRadius * 1.8;
    const labels = label ? shorterLabels(label) : ["•••"];
    // An icon tells it better than the sign in front of the label.
    for (const text of this.pictures ? labels.slice(-1) : labels) {
      this.buttonLabel.setText(text);
      if (this.buttonLabel.width <= limit && this.buttonLabel.height <= limit) break;
    }
    this.button.setAlpha(label ? 0.92 : 0.45);
    // Nothing to do: only a faint ring, so the station underneath stays visible.
    this.button.setFillStyle(this.button.fillColor, this.pictures ? 0 : label ? 0.92 : 0.2);
    this.buttonLabel.setAlpha(label ? 1 : 0.7);
    this.placePictures();
  }

  /** Disable while the screen is used for something else (e.g. dragging furniture). */
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.button.setVisible(enabled);
    this.buttonLabel.setVisible(enabled);
    this.showExtra();
    if (!enabled) this.reset();
  }

  destroy() {
    this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUp, this);
    this.scene.game.events.off(Phaser.Core.Events.BLUR, this.reset, this);
  }

  private onPointerDown(pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    if (!this.enabled || this.joystickPointerId !== null) return;
    if (over.includes(this.button) || isScreenUi(over)) return;
    if (pointer.x > this.scene.scale.width / 2) return;

    this.joystickPointerId = pointer.id;
    this.origin.set(pointer.x, pointer.y);
    this.base.setPosition(pointer.x, pointer.y);
    this.knob.setPosition(pointer.x, pointer.y);
    this.setStickVisible(true);
  }

  private onPointerMove(pointer: Phaser.Input.Pointer) {
    if (pointer.id !== this.joystickPointerId) return;

    const offset = new Phaser.Math.Vector2(pointer.x - this.origin.x, pointer.y - this.origin.y);
    const dist = offset.length();
    if (dist > STICK_RADIUS) offset.scale(STICK_RADIUS / dist);
    this.knob.setPosition(this.origin.x + offset.x, this.origin.y + offset.y);

    if (dist < STICK_RADIUS * DEAD_ZONE) {
      this.dx = 0;
      this.dy = 0;
      return;
    }
    // Snap to one of 8 directions (45° sectors).
    const sector = Math.round(Math.atan2(offset.y, offset.x) / (Math.PI / 4));
    const angle = sector * (Math.PI / 4);
    this.dx = Math.round(Math.cos(angle));
    this.dy = Math.round(Math.sin(angle));
  }

  private onPointerUp(pointer: Phaser.Input.Pointer) {
    if (pointer.id === this.holdPointerId) this.holdPointerId = null;
    if (pointer.id === this.joystickPointerId) this.releaseStick();
  }

  private reset() {
    this.holdPointerId = null;
    this.releaseStick();
    this.button.setScale(1);
    this.placePictures();
  }

  private releaseStick() {
    this.joystickPointerId = null;
    this.dx = 0;
    this.dy = 0;
    this.setStickVisible(false);
  }

  private setStickVisible(visible: boolean) {
    this.base.setVisible(visible);
    this.knob.setVisible(visible);
  }
}
