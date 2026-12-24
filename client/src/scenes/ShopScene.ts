import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  EMPTY_HAND,
  CHARACTERS,
  CHEF_CHARACTER,
  STAFF_CHARACTER,
  FARM,
  FARM_TOOL_ACTIONS,
  GamePhase,
  StationType,
  Messages,
  POND,
  POSITION_SEND_INTERVAL_MS,
  ALL_STATIONS,
  BURNT_ITEM,
  OUTDOOR,
  PROCESSES,
  HOUSE_EXIT_ZONE,
  HOUSE_ZOOM,
  RESTAURANT,
  ServerEvents,
  WALL_BOTTOM,
  WALL_SKIRTING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  directionFromInput,
  areaOf,
  isRaining,
  doorAt,
  doorsWith,
  isProcess,
  getVenue,
  SHOP_EXIT_ZONE,
  findInteractTarget,
  footprintBox,
  pendingDrinksAt,
  planInteraction,
  planLieDown,
  planSit,
  planServeTable,
  bedSpots,
  findBedSpot,
  seatSpots,
  findSeatSpot,
  isPlayerSeatEnabled,
  getBuildTile,
  getDecorationDef,
  seatSitLift,
  GET_UP_LABEL,
  STAND_UP_LABEL,
  tablesWaiting,
  stepMovement,
  describeAnyItem,
  pendingOrderDrinkIds,
  comboBonusRate,
  DECORATION_CATALOG,
  DANCE_FPS,
  DANCE_SHEETS,
  SLEEP_SHEETS,
  sleepFrame,
  CARRY_SHEETS,
  carryFrame,
  CRADLE_SHEET,
  CRADLE_CARRIER_ID,
  cradleFrame,
  HUG_SHEET,
  HUG_GAP,
  hugFrame,
  KISS_SHEET,
  KISS_GAP,
  kissFrame,
  SIT_SHEETS,
  sitColumn,
  TANTRUM_FPS,
  TANTRUM_SHEETS,
  type DeliveredEvent,
  type FarmToolAction,
  type FarmToolUsedEvent,
  type NoticeEvent,
  levelFromExp,
  type MachineOverflowEvent,
  type OrderExpiredEvent,
  type Area,
  type CharacterDef,
  type Direction,
  type Rect,
  type StationDef,
} from "@boba/shared";
import { isTestMode, type CanvasUiInfo, type FrameStats, type MapFrameStats, type PlayerRenderInfo } from "../testHook";
import { isPageRotated, layoutRect } from "../forceLandscape";
import { KeyboardState } from "../input/KeyboardState";
import { SCREEN_UI, TouchControls, isTouchDevice } from "../input/TouchControls";
import { DECOR_ROTATE, PALETTE_DRAG_START, type PaletteDragStart } from "../ui/DecorPanel";
import { BUILD_ROTATE } from "../ui/BuildPanel";
import { CupView, foodTextureKey, preloadCupTextures } from "./CupView";
import {
  DecorController,
  allDecorTextureKeys,
  type DrawnPiece,
  bedPillowPoint,
  ensureDecorTextures,
  loadRemainingDecorTextures,
  preloadDecorTextures,
  usedDecorKinds,
} from "./DecorController";
import { CustomerController } from "./CustomerController";
import { YardView, preloadBuildTextures } from "./YardView";
import { PondView, preloadPondTextures } from "./PondView";
import { LightView, type LightRenderInfo } from "./LightView";
import { WeatherView, type WeatherRenderInfo } from "./WeatherView";
import { StaffView, type StaffBubbleIcon, type StaffRenderInfo } from "./StaffView";
import { FarmView, preloadFarmSceneTextures, type BirdRenderInfo, type BirdTripRenderInfo, type WorkerRenderInfo } from "./FarmView";
import { preloadFarmTextures } from "./farmArt";
import { preloadFarmBirdTexture } from "./farmBirdArt";
import { preloadFarmWorkerTextures } from "./farmWorkerArt";
import { PetCare, preloadPetTextures } from "./petArt";
import type { PetRenderInfo } from "./DecorController";
import { UMBRELLA_PLACEMENT, UMBRELLA_TEXTURE_KEY, UMBRELLA_WIDTH_PX, preloadUmbrellaTexture, type UmbrellaMode } from "./umbrellaArt";
import { FARM_TOOL_LONG_EDGE_PX, FARM_TOOL_SECONDS, farmToolTextureKey, preloadFarmToolTextures } from "./farmToolArt";
import { RestaurantView, ensureTileTexture } from "./RestaurantView";
import { KITCHEN_ART_RISE, kitchenStationTexture, makeKitchenStationTextures } from "./KitchenArt";
import { makeTeaStationTextures, teaStationTexture } from "./TeaArt";
import { BuildController } from "./BuildController";
import { HOUSE_VIEW_BOX, HouseView, ZoomedView, worldToScreen, type HouseRenderInfo } from "./HouseView";
import { bake } from "./bake";
import { cullOffscreen } from "./offscreen";
import { REMOTE_INTERP_DELAY_MS, positionAt, pushSample, type PositionSample } from "./remoteMotion";
import { NoelView } from "../noel/NoelView";
import { GiftBoxes } from "../noel/GiftBoxes";
import { CHARACTER_BODY_PX, DIRECTION_ROW, FEET_Y, HEAD_Y, WALK_COLUMNS, WALK_FPS, WALK_GRACE_S, characterKey, characterOf, danceKey, carryKey, cradleKey, sitKey, sleepKey, tantrumKey, hugKey, kissKey } from "./characterArt";

import type { BobaShopState, Player } from "@boba/shared/schema";
import { Ticker, countDrawing, countRedraws, gfx, graphicsStats, onGraphicsChange, type GraphicsStats } from "../graphics";

const PLAYER_COLORS = [0xe76f51, 0x457b9d];

/** Test mode only: running count of Phaser Text canvas redraws (see `mapFrameStats`). */
let textRedraws = 0;
let textRedrawCounterInstalled = false;

/** Wrap `Text.prototype.updateText` once (the scene may restart) so e2e tests can count text redraws. */
function installTextRedrawCounter() {
  if (!isTestMode || textRedrawCounterInstalled) return;
  textRedrawCounterInstalled = true;
  const proto = Phaser.GameObjects.Text.prototype;
  const original = proto.updateText;
  proto.updateText = function (this: Phaser.GameObjects.Text) {
    textRedraws += 1;
    return original.call(this);
  };
}

/** Phones render the 960×600 world at ~0.6× scale, so in-game text is enlarged on touch devices. */
const FONT_SCALE = isTouchDevice() ? 1.3 : 1;
/** Same breakpoint as the compact layout in style.css, where .hud-row covers the canvas down to this many CSS px. */
const COMPACT = window.matchMedia("(max-height: 560px), (max-width: 820px)");
const HUD_ROW_BOTTOM_CSS = 38;
/** Smallest in-game text and touch target on phones, in CSS px. */
const MIN_TEXT_CSS = 11;
const MIN_TOUCH_CSS = 40;
/** CSS px per world px of the canvas as shown right now (kept by ShopScene.fitToDisplay). */
let displayScale = 1;
/** World px that show as at least `css` px on this phone; 0 on desktop, where sizes stay as designed. */
const atLeast = (css: number) => (isTouchDevice() ? Math.ceil(css / displayScale) : 0);
/** Thin light outline that keeps dark texts without a tag readable on dark ground (grass, roofs, night). */
const TEXT_OUTLINE = "#fdf6ec";
const fontPx = (px: number) => Math.max(Math.round(px * FONT_SCALE), atLeast(MIN_TEXT_CSS));
const fs = (px: number) => `${fontPx(px)}px`;

/** Time a station needs for its work, 0 = none. */
const stationSeconds = (def: StationDef) =>
  def.processSeconds || (def.process && isProcess(def.process) ? PROCESSES[def.process].seconds : 0);
const isTimed = (def: StationDef) => stationSeconds(def) > 0;
/** Shown under a machine whose cup is done; phones have no Space key (the action button lights up). */
const READY_TEXT = isTouchDevice() ? "Xong!" : "Xong! Space để lấy";

/** Phones: names for stations whose label doesn't fit its place in the row. */
const SHORT_STATION_LABELS: Record<string, string> = {
  pearl: "T.châu",
  cheese_foam: "Kem",
  passion: "Ch.dây",
  r_crate_lettuce: "Xà lách",
};
/** A station label may be condensed to this share of its width before a shorter version is tried. */
const LABEL_MIN_SQUEEZE = 0.85;
/** Two lines of roughly equal length; undefined for a single word. */
function twoLines(label: string): string | undefined {
  const words = label.split(" ");
  const splits = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const longest = (lines: string[]) => Math.max(...lines.map((l) => l.length));
  return splits.sort((a, b) => longest(a) - longest(b))[0]?.join("\n");
}

/** game.events event from the DOM 🪑 button: payload = true (enter decorate mode) / false (leave). */
export const DECORATE_MODE_EVENT = "decorate-mode";
/** game.events event from the DOM 🔨 button: payload = true (enter build mode) / false (leave). */
export const BUILD_MODE_EVENT = "build-mode";
/** game.events event from the build panel: payload = tool (tile kind or ERASE_TOOL). */
export const BUILD_TOOL_EVENT = "build-tool";
/** game.events event from the scene: payload = Area the local player is in ("shop" | "restaurant" | "yard"). */
export const AREA_EVENT = "area-changed";
/** game.events event from the scene's loader: payload = progress 0..1 (T146 loading overlay). */
export const LOAD_PROGRESS_EVENT = "load-progress";
/** game.events event from the scene: `create()` finished, the first frame is built (T146 hides the loading overlay). */
export const SCENE_READY_EVENT = "scene-ready";
/** game.events event from the scene: the local player clicked another player's character; payload = that player's sessionId. */
export const PLAYER_PROFILE_EVENT = "player-profile";
/** Clickable box around another player's body (T129): width and extra margin above the head / below the feet. */
const PROFILE_HIT_WIDTH = 50;
const PROFILE_HIT_MARGIN = 10;
/** The name of a carrier rises by this many px above the usual spot (the rider's head is above theirs). */
const CARRY_NAME_LIFT = 14;
/** The corner message ("Đủ 2 người...") goes away after this long: it lies over the restaurant's shelves. */
const STATUS_SHOW_MS = 4000;
/** Don't send UseDoor again while waiting for the server's teleport. */
const DOOR_RESEND_MS = 700;
/** Fade in after walking through the house's door. */
const DOOR_FADE_MS = 220;
/** Don't send LeaveBed again while waiting for the server to get us up. */
const LEAVE_BED_RESEND_MS = 500;
/** Don't send LeaveSeat again while waiting for the server to stand us up. */
const LEAVE_SEAT_RESEND_MS = 500;
/** Lying in bed: only the head and shoulders show above the blanket (share of the body height, from the top). */
const SLEEPER_VISIBLE_SHARE = 0.42;
/** Lying in bed: the pillow point is this share of the body height below the top of the head (≈ head centre). */
const SLEEPER_HEAD_CENTER_SHARE = 0.2;
/** Sitting on a chair: the seat hides the lower body (share of the body height kept, from the top). */
const SITTER_VISIBLE_SHARE = 0.7;

export interface ShopSceneData {
  room: Room<BobaShopState>;
}

interface PlayerView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Sprite;
  /** Coloured ring at the feet (hidden in bed). */
  ring: Phaser.GameObjects.Ellipse;
  /** "💤" floating above a sleeper. */
  zzz: Phaser.GameObjects.Text;
  /** Bed (decoration id) this player is drawn lying in; "" = standing. */
  bedId: string;
  /** Seat (decoration id) this player is drawn sitting on; "" = standing. */
  seatId: string;
  /** Which place of the seat (SeatSpot.slots index) this player is drawn at. */
  seatSlot: number;
  /** Share of the body currently shown while sitting (see SITTER_VISIBLE_SHARE / sitVisibleShare). */
  sitShare: number;
  /** Height (texture px) of the crop cropSitter applied to the sprite; null when a seat sets no crop. */
  cropHeight: number | null;
  /** Whether the sprite currently shows the sit sheet (only while seated and the character has one). */
  sitActive: boolean;
  /** Seconds since the sit sheet started showing (picks the blink frame). */
  sitClock: number;
  /** Facing of the sit sheet, fixed when the player sat down ("up" turns to "down": seats face the viewer). */
  sitDirection: string;
  heldCup: CupView;
  heldLabel: Phaser.GameObjects.Text;
  nameLabel: Phaser.GameObjects.Text;
  // Remote players: timestamped server positions for buffered interpolation.
  samples: PositionSample[];
  // Last Player.teleportSeq applied to this view (a change means "snap, don't interpolate").
  teleportSeq: number;
  isLocal: boolean;
  character: CharacterDef;
  direction: string;
  // Walk animation: frame cycle for multi-frame sheets, a small hop for single-frame ones.
  lastX: number;
  lastY: number;
  walkPhase: number;
  /** Seconds since the drawn position last moved (> 0.3 px); the walk pose holds until WALK_GRACE_S. */
  idleFor: number;
  /** Whether animateWalk drew the walking pose this frame (after the grace period). */
  moving: boolean;
  /** Player.dancing as last synced from the server. */
  dancing: boolean;
  /** Whether the sprite currently shows the dance texture (only while dancing, standing still and upright). */
  danceActive: boolean;
  /** Seconds spent in the current dance (picks the frame). */
  danceClock: number;
  /** Player.tantrum as last synced from the server. */
  tantrum: boolean;
  /** Whether the sprite currently shows the tantrum texture (only while in a tantrum, standing still and upright). */
  tantrumActive: boolean;
  /** Seconds spent in the current tantrum (picks the frame). */
  tantrumClock: number;
  /** Player.sleeping as last synced from the server. */
  sleeping: boolean;
  /** Whether the sprite currently shows the sleep texture (only while sleeping, standing still and upright). */
  sleepActive: boolean;
  /** Seconds since the sleep started (picks the frame: intro once, then the loop). */
  sleepClock: number;
  /** Player.carrying as last synced: sessionId of the player on this player's back ("" = none). */
  carrying: string;
  /** Player.carryArms as last synced: this player holds the other one in the arms (cradle) instead of on the back. */
  carryArms: boolean;
  /** Player.carriedBy as last synced: sessionId of the carrier ("" = walking). While set, this view is hidden and follows the carrier. */
  carriedBy: string;
  /** Whether the sprite currently shows the carry sheet (both people in one sprite). */
  carryActive: boolean;
  /** Which sheet the active carry sprite uses: true = cradle (arms), false = piggyback. */
  carryActiveArms: boolean;
  /** Seconds since the carry started (picks the intro frames). */
  carryClock: number;
  /** Seconds spent walking while carrying (picks the walk loop frame). */
  carryWalk: number;
  /** This view's own sessionId (the hug anchor is the smaller sessionId of the pair). */
  sessionId: string;
  /** Player.hugWith as last synced: sessionId of the player hugged ("" = not hugging). */
  hugWith: string;
  /** Whether this view is the hug anchor and its sprite currently shows the hug sheet (both people in one sprite). */
  hugActive: boolean;
  /** Whether this view is the other half of a hug: its body (sprite and ring) is hidden while the anchor draws both. */
  hugHidden: boolean;
  /** Seconds since the hug sprite started showing (picks the intro frames). */
  hugClock: number;
  /** Player.kissWith as last synced: sessionId of the player kissged ("" = not kissging). */
  kissWith: string;
  /** Whether this view is the kiss anchor and its sprite currently shows the kiss sheet (both people in one sprite). */
  kissActive: boolean;
  /** Whether this view is the other half of a kiss: its body (sprite and ring) is hidden while the anchor draws both. */
  kissHidden: boolean;
  /** Seconds since the kiss sprite started showing (picks the intro frames). */
  kissClock: number;
  /** Garden tool briefly held after a successful tending action (hidden until FarmToolUsed). */
  farmTool: Phaser.GameObjects.Image;
  /** Which tending action the shown tool belongs to; "" while nothing is shown. */
  farmToolAction: FarmToolAction | "";
  /** performance.now() when the shown tool goes back into the shed. */
  farmToolUntil: number;
  /** Umbrella held while it rains outdoors (T142); on a carrier's view it sits over the carried player's head. */
  umbrella: Phaser.GameObjects.Image;
  /** Which placement the visible umbrella uses; "" while hidden. */
  umbrellaMode: UmbrellaMode | "";
}

/**
 * Where the held tool sits in the player's container (origin = the feet's collision centre) per
 * facing. The artwork faces right, so looking left flips it; up lifts it a little over the head.
 */
const FARM_TOOL_PLACEMENT: Record<string, { x: number; y: number; flip: boolean }> = {
  down: { x: 12, y: FEET_Y - 26, flip: false },
  up: { x: 11, y: FEET_Y - 38, flip: false },
  left: { x: -15, y: FEET_Y - 30, flip: true },
  right: { x: 15, y: FEET_Y - 30, flip: false },
};


/**
 * Stations drawn with an image instead of a coloured rectangle (client/public/assets/stations/).
 * The image is scaled to the station height and centred, keeping its aspect ratio.
 */
const STATION_TEXTURES: Partial<Record<string, string>> = {
  cup_shelf: "assets/stations/cup_shelf.png",
  cup_shelf_2: "assets/stations/cup_shelf.png",
  black_tea: "assets/stations/black_tea.png",
  green_tea: "assets/stations/green_tea.png",
  milk: "assets/stations/milk.png",
  pearl: "assets/stations/pearl.png",
  cheese_foam: "assets/stations/cheese_foam.png",
  passion: "assets/stations/passion.png",
  trash: "assets/stations/trash.png",
};
/**
 * Counters are drawn as 9-slice images so any station size keeps crisp corners and the same
 * front-face thickness: only the flat table top in the middle is stretched.
 * Insets are in source pixels; SLICE_SCALE maps source pixels to screen pixels.
 */
const SLICE_SCALE = 58 / 123; // a 58 px table shows the small counter art at its natural height
/**
 * Look of the counters. "art" = checkered tablecloth images, "counter" = the previous wooden counters (9-slice).
 * Switch back by setting a style to "counter" (all images are kept in assets/stations/).
 */
const COUNTER_STYLE = "art" as "art" | "counter"; // "Bàn": round checkered tables
const DELIVERY_STYLE = "art" as "art" | "counter"; // "Giao hàng": checkered market stall
/**
 * Checkered art drawn to fit the station box (aspect kept). `topCentre` = where cups stand on the table top,
 * as a fraction of the image height.
 */
const FITTED_ART: Partial<Record<StationType, { url: string; topCentre: number }>> = {
  ...(COUNTER_STYLE === "art" && { [StationType.Counter]: { url: "assets/stations/table_checkered.png", topCentre: 0.25 } }),
  ...(DELIVERY_STYLE === "art" && { [StationType.DeliveryCounter]: { url: "assets/stations/stall_checkered.png", topCentre: 0.45 } }),
};
const fittedArtKey = (type: string) => `station-art-${type}`;

const SLICED_STATIONS: Partial<Record<StationType, { url: string; left: number; right: number; top: number; bottom: number }>> = {
  ...(COUNTER_STYLE === "counter" && {
    [StationType.Counter]: { url: "assets/stations/counter.png", left: 12, right: 12, top: 12, bottom: 37 },
  }),
  ...(DELIVERY_STYLE === "counter" && {
    [StationType.DeliveryCounter]: { url: "assets/stations/counter_long.png", left: 12, right: 16, top: 12, bottom: 35 },
  }),
};
const slicedTextureKey = (type: string) => `station-sliced-${type}`;


/** Ingredient icons drawn on top of a station so it reads at a glance (height in screen px). */
interface StationIcon {
  height: number;
  /** PNG artwork (client/public/assets/). */
  url?: string;
  /** Emoji shown as text instead of artwork (nothing to load). */
  emoji?: string;
}
const STATION_ICONS: Partial<Record<string, StationIcon>> = {
  cup_shelf: { url: "assets/cups/empty.png", height: 40 },
  cup_shelf_2: { url: "assets/cups/empty.png", height: 40 },
  black_tea: { url: "assets/items/icons/tea_leaves.png", height: 36 },
  milk: { url: "assets/items/icons/milk_carton.png", height: 42 },
  green_tea: { url: "assets/items/icons/tea_leaves.png", height: 36 },
  pearl: { url: "assets/items/icons/coffee_beans.png", height: 36 },
  cheese_foam: { url: "assets/items/icons/whipped_cream.png", height: 36 },
  passion: { url: "assets/items/icons/passion_seeds.png", height: 32 },
  orange: { emoji: "🍊", height: 34 },
  watermelon: { emoji: "🍉", height: 34 },
  lemon: { emoji: "🍋", height: 34 },
};
const stationIconKey = (id: string) => `station-icon-${id}`;
/** Picture of an ingredient for the staff thought bubble (same art as its machine's icon). */
const staffBubbleIcon = (id: string): StaffBubbleIcon | undefined => {
  const icon = STATION_ICONS[id];
  if (!icon) return undefined;
  return icon.url ? { textureKey: stationIconKey(id), height: icon.height } : { emoji: icon.emoji, height: icon.height };
};

const FLOOR_TEXTURE = "floor-wood";

/** Back wall look (drawn, no texture): striped wallpaper, crown moulding, skirting board, shadow on the floor. */
const WALL_DEPTH = -900; // above the floor, below wall art (DecorController) and everything on the floor
const WALL = {
  paper: 0xf6e7d2,
  stripe: 0xefdcc2,
  stripeWidth: 14,
  stripeGap: 34,
  moulding: 0xb98b64,
  mouldingHeight: 5,
  skirting: 0x9c7457,
  skirtingTop: 0xc29a78,
  shadowHeight: 12,
};

/** On-screen cup heights: sitting on a station / carried above the head. */
const STATION_CUP_HEIGHT = 32;
const HELD_CUP_HEIGHT = 26;
/** Restaurant stations: smaller items so the station art stays visible around them. */
const KITCHEN_STATION_ITEM_HEIGHT = 22;
/** Progress bar inset from the station's visible edges (images have a thicker dark border). */
const BAR_INSET = { rect: { x: 6, bottom: 8 }, image: { x: 9, bottom: 11 } };
const stationTextureKey = (id: string) => `station-${id}`;

interface StationView {
  def: StationDef;
  rect: Phaser.GameObjects.Rectangle | Phaser.GameObjects.Image | Phaser.GameObjects.NineSlice;
  itemCup: CupView;
  progressBar: Phaser.GameObjects.Rectangle;
  /** Progress bar length at 100%: fits inside the visible station (an image may be narrower than def.width). */
  progressMaxWidth: number;
  highlight: Phaser.GameObjects.Rectangle;
  readyLabel: Phaser.GameObjects.Text;
}

export class ShopScene extends Phaser.Scene {
  private room?: Room<BobaShopState>;
  private players = new Map<string, PlayerView>();
  private stations = new Map<string, StationView>();
  /** Station label texts by id; counters have no label, so they never get an entry. */
  private readonly stationLabels = new Map<string, Phaser.GameObjects.Text>();
  /** Doormats at the bottom edge of the shop and the restaurant, grown to hold their label (see fitExitMats). */
  private houseExit?: Phaser.GameObjects.Text;
  /** The house's room is seen closer than the other places. */
  private zoomed?: ZoomedView;
  private exitMats: { mat: Phaser.GameObjects.Rectangle; width: number; label: Phaser.GameObjects.Text; bottom: number }[] = [];
  /** Texts sized with `fs` (design size in `px`), resized with the canvas; `bottom` = lowest world y they may reach. */
  private readonly sizedTexts = new Map<Phaser.GameObjects.Text, { px: number; y: number; bottom?: number }>();
  private decor?: DecorController;
  private customers?: CustomerController;
  private yard?: YardView;
  private houseView?: HouseView;
  private petCare?: PetCare;
  /** True from create() until the background load of the rest of the decor catalog has finished (T146). */
  private decorLoadPending = false;
  private pond?: PondView;
  private farmView?: FarmView;
  private staffView?: StaffView;
  private weatherView?: WeatherView;
  private lightView?: LightView;
  private chefView?: StaffView;
  private build?: BuildController;
  /** Area the camera currently shows (undefined until the local player exists). */
  private area?: Area;
  private pondUpdates = 0;
  private updateCount = 0;
  private slowFrameCount = 0;
  private farmRenders = 0;
  private lastDoorAt = 0;
  private lastLeaveBedAt = 0;
  private lastLeaveSeatAt = 0;
  /** Walls in the yard for movement prediction (same rule as the server). */
  private readonly tiles = { get: (key: string) => this.room?.state.tiles?.get(key) };
  /** Facings of yard props (shared seat maths reads them, see findSeatSpot). */
  private readonly tileRotations = { get: (key: string) => this.room?.state.tileRotations?.get(key) };
  /** Outline around the table the action key would serve. */
  private tableHighlight!: Phaser.GameObjects.Rectangle;

  /** Build mode on (🔨 button). Phones also pick between building and walking (buildWalking) with buildToggle. */
  private building = false;
  private buildWalking = false;
  private buildToggle?: Phaser.GameObjects.Text;

  private keys!: KeyboardState;
  private touch?: TouchControls;
  private actionHint!: Phaser.GameObjects.Text;
  private lastActionKey = "";
  private readonly spotsTick = new Ticker();
  private beds: ReturnType<typeof bedSpots> = [];
  private seats: ReturnType<typeof seatSpots> = [];
  private highlightedStationId?: string;
  /** Last Reel { holding } we sent (the pond sends it only when the hold changes). */
  private lastReelHeld = false;
  private lastSent = { x: NaN, y: NaN, direction: "", at: 0 };
  private localDirection: Direction = "down";

  private moneyText!: Phaser.GameObjects.Text;
  private shiftText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  /** Real time, not the scene's clock: that one runs slow while a phone drops frames. */
  private statusTimer?: ReturnType<typeof setTimeout>;
  private toastText!: Phaser.GameObjects.Text;

  constructor() {
    super("ShopScene");
  }

  preload() {
    this.load.on(Phaser.Loader.Events.PROGRESS, (p: number) => this.game.events.emit(LOAD_PROGRESS_EVENT, p));
    // Custom furniture art is served by the game server, possibly another origin in dev: allow CORS loads.
    if (DECORATION_CATALOG.some((d) => d.image && new URL(d.image, location.href).origin !== location.origin)) {
      this.load.crossOrigin = "anonymous";
    }
    for (const c of CHARACTERS) {
      this.load.spritesheet(characterKey(c.id), c.sheet, { frameWidth: c.frameWidth, frameHeight: c.frameHeight });
    }
    for (const [id, t] of Object.entries(TANTRUM_SHEETS)) {
      this.load.spritesheet(tantrumKey(id), t.sheet, { frameWidth: t.frameWidth, frameHeight: t.frameHeight });
    }
    for (const [id, s] of Object.entries(SLEEP_SHEETS)) {
      this.load.spritesheet(sleepKey(id), s.sheet, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
    }
    for (const [id, s] of Object.entries(CARRY_SHEETS)) {
      this.load.spritesheet(carryKey(id), s.sheet, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
    }
    this.load.spritesheet(cradleKey(), CRADLE_SHEET.sheet, { frameWidth: CRADLE_SHEET.frameWidth, frameHeight: CRADLE_SHEET.frameHeight });
    this.load.spritesheet(hugKey(), HUG_SHEET.sheet, { frameWidth: HUG_SHEET.frameWidth, frameHeight: HUG_SHEET.frameHeight });
    this.load.spritesheet(kissKey(), KISS_SHEET.sheet, { frameWidth: KISS_SHEET.frameWidth, frameHeight: KISS_SHEET.frameHeight });
    for (const [id, s] of Object.entries(SIT_SHEETS)) {
      this.load.spritesheet(sitKey(id), s.sheet, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
    }
    for (const [id, d] of Object.entries(DANCE_SHEETS)) {
      this.load.spritesheet(danceKey(id), d.sheet, { frameWidth: d.frameWidth, frameHeight: d.frameHeight });
    }
    this.load.spritesheet(characterKey(STAFF_CHARACTER.id), STAFF_CHARACTER.sheet, {
      frameWidth: STAFF_CHARACTER.frameWidth,
      frameHeight: STAFF_CHARACTER.frameHeight,
    });
    this.load.spritesheet(characterKey(CHEF_CHARACTER.id), CHEF_CHARACTER.sheet, {
      frameWidth: CHEF_CHARACTER.frameWidth,
      frameHeight: CHEF_CHARACTER.frameHeight,
    });
    for (const [id, url] of Object.entries(STATION_TEXTURES)) {
      if (url) this.load.image(stationTextureKey(id), url);
    }
    for (const [type, art] of Object.entries(FITTED_ART)) {
      if (art) this.load.image(fittedArtKey(type), art.url);
    }
    for (const [type, slice] of Object.entries(SLICED_STATIONS)) {
      if (slice) this.load.image(slicedTextureKey(type), slice.url);
    }
    for (const [id, icon] of Object.entries(STATION_ICONS)) {
      if (icon?.url) this.load.image(stationIconKey(id), icon.url);
    }
    this.load.image(FLOOR_TEXTURE, "assets/floor/wood.jpg");
    preloadCupTextures(this);
    // Only the furniture the room shows now; the rest of the catalog loads in the background after create() (T146).
    preloadDecorTextures(this, usedDecorKinds(this.room!.state));
    preloadBuildTextures(this);
    preloadPondTextures(this);
    preloadFarmTextures(this);
    preloadFarmSceneTextures(this);
    preloadFarmToolTextures(this);
    preloadUmbrellaTexture(this);
    preloadPetTextures(this);
    preloadFarmWorkerTextures(this);
    preloadFarmBirdTexture(this);
  }

  init(data: ShopSceneData) {
    this.room = data.room;
  }

  create() {
    this.highlightedStationId = undefined;
    installTextRedrawCounter();
    cullOffscreen(this);
    if (isTestMode) {
      countDrawing(this);
      countRedraws(Phaser.GameObjects.Graphics.prototype);
    }
    // Pixel-art sprites: nearest-neighbour scaling for these textures only (text stays smooth).
    for (const c of [...CHARACTERS, STAFF_CHARACTER, CHEF_CHARACTER]) {
      if (this.textures.exists(characterKey(c.id))) this.textures.get(characterKey(c.id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    for (const id of Object.keys(TANTRUM_SHEETS)) {
      if (this.textures.exists(tantrumKey(id))) this.textures.get(tantrumKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    for (const id of Object.keys(SLEEP_SHEETS)) {
      if (this.textures.exists(sleepKey(id))) this.textures.get(sleepKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    for (const id of Object.keys(CARRY_SHEETS)) {
      if (this.textures.exists(carryKey(id))) this.textures.get(carryKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    if (this.textures.exists(cradleKey())) this.textures.get(cradleKey()).setFilter(Phaser.Textures.FilterMode.NEAREST);
    if (this.textures.exists(hugKey())) this.textures.get(hugKey()).setFilter(Phaser.Textures.FilterMode.NEAREST);
    if (this.textures.exists(kissKey())) this.textures.get(kissKey()).setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (const id of Object.keys(SIT_SHEETS)) {
      if (this.textures.exists(sitKey(id))) this.textures.get(sitKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    for (const id of Object.keys(DANCE_SHEETS)) {
      if (this.textures.exists(danceKey(id))) this.textures.get(danceKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    for (const action of FARM_TOOL_ACTIONS) this.textures.get(farmToolTextureKey(action)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.textures.get(UMBRELLA_TEXTURE_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);

    this.drawFloor();
    this.drawWall();
    this.exitMats = [];
    this.drawExit();
    this.houseExit = this.drawExit(HOUSE_EXIT_ZONE);
    makeKitchenStationTextures(this);
    makeTeaStationTextures(this);
    // It creates its texts through this callback, in order: pair them up so they follow the canvas size too.
    const restaurantPx: number[] = [];
    const drawnBefore = this.children.length;
    new RestaurantView(this, (px) => (restaurantPx.push(px), fs(px)), FLOOR_TEXTURE);
    this.children.list
      .slice(drawnBefore)
      .filter((o): o is Phaser.GameObjects.Text => o instanceof Phaser.GameObjects.Text)
      .forEach((text, i) => {
        const bottom = RESTAURANT.y + RESTAURANT.height;
        this.sized(restaurantPx[i], text, bottom);
        const mat = this.children.list.find(
          (o): o is Phaser.GameObjects.Rectangle => o instanceof Phaser.GameObjects.Rectangle && o.x === text.x && o.y === text.y,
        );
        if (mat) this.exitMats.push({ mat, width: mat.width, label: text, bottom });
      });
    this.createStations();
    this.createHud();
    this.zoomed = new ZoomedView(this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, onGraphicsChange(() => this.fitCloseTexts()));
    this.tableHighlight = this.add.rectangle(0, 0, 1, 1).setStrokeStyle(3, 0xffd166).setVisible(false);

    // Use physical key codes so Vietnamese IMEs (Telex: D/W/S...) don't swallow movement keys.
    // Space and arrows are prevented from scrolling the page.
    this.keys = new KeyboardState(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
    if (isTouchDevice()) {
      this.touch = new TouchControls(this);
      this.actionHint.setVisible(false); // the action button shows the label instead
      this.fitToDisplay();
      this.scale.on(Phaser.Scale.Events.RESIZE, this.fitToDisplay, this);
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, this.fitToDisplay, this));
    }
    // e2e: what the scene has to draw now (visible top-level objects), and the furniture / built pieces among them.
    if (isTestMode && window.__GAME__) {
      Object.assign(window.__GAME__, {
        shownObjects: () => ({
          total: this.children.list.filter((o) => (o as Phaser.GameObjects.Image).visible).length,
          decor: this.decor?.shownCount() ?? 0,
          tiles: this.yard?.shownCount() ?? 0,
        }),
      });
    }
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.touch?.destroy());

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.keys.destroy());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => clearTimeout(this.statusTimer));

    // Decorate mode is toggled from the DOM (🪑 button); catalog drags start in the DOM panel.
    const onDecorateMode = (enabled: boolean) => {
      this.decor?.setEnabled(enabled);
      this.touch?.setEnabled(!enabled); // joystick would fight with dragging furniture
    };
    const onPaletteDrag = (e: PaletteDragStart) => this.decor?.startPaletteDrag(e);
    const onRotate = () => this.decor?.rotate();
    const onBuildRotate = () => this.build?.rotate();
    const onBuildMode = (enabled: boolean) => {
      this.building = enabled;
      this.yard?.setBuilding(enabled);
      this.buildWalking = false;
      this.applyBuildInput();
    };
    const onBuildTool = (tool: string) => {
      this.build?.setTool(tool);
      // A prop made from catalog furniture may still be loading in the background: fetch it, the ghost shows on the next move.
      const decorKind = getBuildTile(tool)?.decor;
      if (decorKind) ensureDecorTextures(this, decorKind, () => this.yard?.refreshProps());
      // Picking a material on a phone means "build now".
      if (this.building && this.buildWalking) {
        this.buildWalking = false;
        this.applyBuildInput();
      }
    };
    this.game.events.on(DECORATE_MODE_EVENT, onDecorateMode);
    this.game.events.on(PALETTE_DRAG_START, onPaletteDrag);
    this.game.events.on(DECOR_ROTATE, onRotate);
    this.game.events.on(BUILD_ROTATE, onBuildRotate);
    this.game.events.on(BUILD_MODE_EVENT, onBuildMode);
    this.game.events.on(BUILD_TOOL_EVENT, onBuildTool);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off(DECORATE_MODE_EVENT, onDecorateMode);
      this.game.events.off(PALETTE_DRAG_START, onPaletteDrag);
      this.game.events.off(DECOR_ROTATE, onRotate);
      this.game.events.off(BUILD_ROTATE, onBuildRotate);
      this.game.events.off(BUILD_MODE_EVENT, onBuildMode);
      this.game.events.off(BUILD_TOOL_EVENT, onBuildTool);
      this.decor?.destroy();
      this.lightView?.destroy();
      this.lightView = undefined;
      this.customers?.destroy();
      this.yard?.destroy();
      this.houseView?.destroy();
      this.pond?.destroy();
      this.farmView?.destroy();
      this.staffView?.destroy();
      this.chefView?.destroy();
      this.build?.destroy();
      this.highlightedStationId = undefined;
    });

    if (this.room) this.bindRoom(this.room);
  }

  // ---------------------------------------------------------------- Networking

  private bindRoom(room: Room<BobaShopState>) {
    this.updateStatus();
    const $ = Callbacks.get(room);

    // The yard outside the shop and building on it.
    this.yard = new YardView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.houseView = new HouseView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.build = new BuildController(this, room);
    // Noel gift boxes in the yard (self-contained, see client/src/noel/GiftBoxes.ts).
    new GiftBoxes(this, room, (text, color) => this.toast(text, color, 2500));
    // The fishing pond's interior (fish + hook lines), drawn from the synced state; the rod and
    // line follow each player's rendered position so they don't lag a patch behind the walking angler.
    this.pond = new PondView(
      this,
      room,
      (id) => {
        const view = this.players.get(id);
        return view ? { x: view.container.x, y: view.container.y } : undefined;
      },
      (px, text) => this.sized(px / FONT_SCALE, text),
    );
    // The garden's interior (plots, pots, crops, pests, automation), redrawn from state.farm.
    this.farmView = new FarmView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.staffView = new StaffView(this, room, "tea", STAFF_CHARACTER, staffBubbleIcon);
    this.chefView = new StaffView(this, room, "chef", CHEF_CHARACTER, staffBubbleIcon);
    // Global weather overlay (T139): colour tint and particles, driven by state.weatherSlot.
    this.weatherView = new WeatherView(this);
    // Night glow of lamps (visual only): Decorate pieces (DecorController) plus Build lamp props (YardView).
    // Only the lamps of the area on screen: the others are hidden with their furniture.
    this.lightView = new LightView(this, () =>
      [...(this.decor?.lightSources() ?? []), ...(this.yard?.lightSources() ?? [])].filter((l) => !this.area || areaOf(l) === this.area),
    );

    // Noel decorations over every area while the event is on (self-contained, see client/src/noel).
    new NoelView(this, room);

    $.onAdd("players", (player, sessionId) => {
      const view = this.createPlayerView(player, sessionId === room.sessionId, sessionId);
      this.players.set(sessionId, view);
      this.fitCloseTexts();
      // The camera follows us around the yard (inside the shop it can't scroll: the bounds equal the view).
      if (view.isLocal) this.cameras.main.startFollow(view.container, true);
      this.updateStatus();

      $.onChange(player, () => this.onPlayerChanged(view, player));
      $.listen(player, "direction", (dir) => {
        if (!view.isLocal) this.applyFacing(view, dir);
      });
      $.listen(player, "heldItem", (item) => this.applyHeldItem(view, item));
      $.listen(player, "name", () => this.applyName(view, player));
      $.listen(player, "online", () => this.applyName(view, player));
      if (view.isLocal) {
        // The first call only tells what we came with.
        $.listen(player, "xp", (xp, before) => {
          const { level } = levelFromExp(xp);
          if (before !== undefined && level > levelFromExp(before).level) this.toast(`🎉 Lên cấp ${level}!`, "#2a9d8f", 3000);
        });
      }
      // HUD: my own wallet (shift earnings are split between players when the shift ends).
      if (view.isLocal) $.listen(player, "money", (money) => this.moneyText.setText(`💰 $${money}`));
    });

    $.onRemove("players", (_player, sessionId) => {
      this.players.get(sessionId)?.container.destroy();
      this.players.delete(sessionId);
      this.updateStatus();
    });

    $.onAdd("stations", (station, id) => {
      const view = this.stations.get(id);
      if (!view) return;
      const apply = () => this.applyStationItem(view, station.item, station.progress, station.overflow);
      $.listen(station, "item", apply);
      $.listen(station, "progress", apply);
      $.listen(station, "overflow", apply);
    });

    $.listen("phase", () => this.updateShiftText(room.state));
    $.listen("shiftTimeLeft", () => this.updateShiftText(room.state));
    $.listen("combo", () => this.updateShiftText(room.state));

    const decor = new DecorController(this, room, fs);
    this.decor = decor;
    this.petCare = new PetCare(
      this,
      room,
      () => [...(this.yard?.petSpots() ?? []), ...decor.petSpots()],
      () => !this.building && !decor.isEnabled,
    );
    $.onAdd("decorations", (deco) => {
      decor.add(deco);
      $.listen(deco, "x", () => decor.syncPosition(deco.id));
      $.listen(deco, "y", () => decor.syncPosition(deco.id));
      $.listen(deco, "rotation", () => decor.syncRotation(deco.id));
    });
    $.onRemove("decorations", (deco) => decor.remove(deco.id));

    // Customers sitting at the tables (take-away orders are only shown in the orders panel).
    const customers = new CustomerController(this, room);
    this.customers = customers;
    $.onAdd("orders", (order) => {
      customers.addOrder(order);
      $.listen(order, "servedMask", () => customers.syncServed(order.id));
    });
    $.onRemove("orders", (order) => customers.removeOrder(order.id));

    room.onMessage(ServerEvents.Delivered, (msg: DeliveredEvent) => {
      // Arrives before the order's removal: the last servedMask change of a removed order isn't synced.
      if (msg.served >= msg.total) this.customers?.markServed(msg.orderId);
      const who =
        msg.by === room.sessionId ? "Bạn" : msg.by === "staff" ? "Nhân viên" : room.state.players.get(msg.by)?.name || "Đồng đội";
      if (msg.served < msg.total) {
        this.toast(`${who} giao ${msg.drinkName} (${msg.served}/${msg.total}) · nhóm khách chờ đủ món`, "#2a9d8f");
        return;
      }
      const notes = msg.notes.length ? ` (${msg.notes.join(", ")})` : "";
      this.toast(`${who} giao ${msg.drinkName}! +$${msg.amount}${notes}`, "#2a9d8f");
    });
    room.onMessage(ServerEvents.OrderExpired, (msg: OrderExpiredEvent) => {
      this.toast(`Khách bỏ về (${msg.label}) −$${msg.penalty} · mất combo`, "#e76f51");
    });
    room.onMessage(ServerEvents.MachineOverflow, (msg: MachineOverflowEvent) => {
      this.toast(msg.burnt ? `${msg.machine}: đồ ăn bị cháy! Bỏ vào thùng rác` : `Máy ${msg.machine} bị tràn, mất ly!`, "#e63946");
    });
    room.onMessage(ServerEvents.InteractFailed, (msg: { reason: string }) => {
      this.toast(msg.reason, "#e63946");
    });
    room.onMessage(ServerEvents.Notice, (msg: NoticeEvent) => this.toast(msg.text, "#2a9d8f"));
    // A successful tending action briefly shows the matching tool on the doer's hand, for
    // everyone in the room (the server broadcasts it, sender included). Refused actions,
    // panel transactions and automated work never send this event.
    const offFarmTool = room.onMessage(ServerEvents.FarmToolUsed, (msg: FarmToolUsedEvent) => {
      const view = this.players.get(msg.sessionId);
      if (view) this.showFarmTool(view, msg.action);
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => offFarmTool());
    this.game.events.emit(SCENE_READY_EVENT);
    // The rest of the catalog's artwork loads now; pieces already shown as placeholders are redrawn as it lands.
    this.decorLoadPending = true;
    loadRemainingDecorTextures(this, (finished) => {
      if (finished) this.decorLoadPending = false;
      decor.refreshArt();
      this.yard?.refreshProps();
    });
  }

  /**
   * Who gets the touches in build mode. Desktop: the mouse builds, WASD walks. Phones: either the drag builds
   * (joystick off) or the joystick walks (building off), switched with buildToggle.
   */
  private applyBuildInput() {
    const walking = this.building && !!this.touch && this.buildWalking;
    this.build?.setEnabled(this.building && !walking, this.building);
    this.touch?.setEnabled(!this.building || walking);
    if (this.buildToggle) {
      this.buildToggle
        .setVisible(this.building)
        .setText(walking ? "🔨 Xây tiếp" : "🚶 Đi lại")
        .setBackgroundColor(walking ? "#e76f51" : "#457b9d");
    }
  }

  // ---------------------------------------------------------------- Game loop

  update(_time: number, deltaMs: number) {
    this.updateCount += 1;
    if (deltaMs > 25) this.slowFrameCount += 1;
    const dt = deltaMs / 1000;
    this.handleInput(dt);

    const renderAt = performance.now() - REMOTE_INTERP_DELAY_MS;
    for (const view of this.players.values()) {
      const c = view.container;
      if ((view.hugActive || view.hugHidden) && (!view.hugWith || view.bedId || view.seatId || !this.players.has(view.hugWith))) this.stopHug(view);
      if ((view.kissActive || view.kissHidden) && (!view.kissWith || view.bedId || view.seatId || !this.players.has(view.kissWith))) this.stopKiss(view);
      if (view.danceActive && (view.bedId || view.seatId)) this.stopDance(view);
      if (view.tantrumActive && (view.bedId || view.seatId)) this.stopTantrum(view);
      if (view.sleepActive && (view.bedId || view.seatId)) this.stopSleep(view);
      if (view.carriedBy) continue; // hidden, follows its carrier below
      if (view.bedId && this.placeSleeper(view)) continue;
      if (view.seatId && this.placeSitter(view, dt)) continue;
      // Local player is moved directly in handleInput(); remote players follow the snapshot buffer.
      if (!view.isLocal) this.interpolateRemote(view, renderAt);
      if (c.depth !== c.y) c.setDepth(c.y); // setting it sorts the whole scene again
      this.animateWalk(view, dt);
      this.updateFarmTool(view);
    }
    // Carried players: hidden, and wherever their carrier is (the carrier's view draws both).
    for (const view of this.players.values()) {
      if (!view.carriedBy) continue;
      const carrier = this.players.get(view.carriedBy);
      view.container.setVisible(false);
      if (!carrier) continue;
      view.container.setPosition(carrier.container.x, carrier.container.y);
      view.container.setDepth(carrier.container.y);
      view.lastX = carrier.container.x;
      view.lastY = carrier.container.y;
    }
    for (const view of this.players.values()) this.syncUmbrella(view);
    {
      const people: { x: number; y: number }[] = [];
      this.room?.state.players.forEach((p) => {
        if (p.online) people.push({ x: p.x, y: p.y });
      });
      this.decor?.update(Date.now(), people);
      this.yard?.update(Date.now(), people);
      this.petCare?.update();
    }
    this.houseView?.update(dt, [...this.players.values()].map((v) => v.container));
    this.customers?.update(dt);
    this.staffView?.update(dt);
    this.chefView?.update(dt);
    const areaChanged = this.updateArea();
    if (this.weatherView && this.room) {
      this.weatherView.setWeather(this.room.state.weatherSlot);
      this.weatherView.update(dt);
      this.lightView?.update(dt, this.room.state.weatherSlot);
    }
    if (this.pond && this.area === "pond") {
      if (areaChanged) this.pond.resumeFromState();
      this.pond.update(areaChanged ? 0 : dt);
      this.pondUpdates += 1;
    }
    if (this.farmView && this.area === "farm") {
      this.farmView.render(dt);
      this.farmRenders += 1;
    }

    this.updateStationHighlight();
  }

  private handleInput(dt: number) {
    if (!this.room) return;
    const k = this.keys;
    let dx = (k.isDown("KeyD", "ArrowRight") ? 1 : 0) - (k.isDown("KeyA", "ArrowLeft") ? 1 : 0);
    let dy = (k.isDown("KeyS", "ArrowDown") ? 1 : 0) - (k.isDown("KeyW", "ArrowUp") ? 1 : 0);
    // Touch joystick is used when the keyboard isn't steering.
    if (this.touch && dx === 0 && dy === 0) {
      dx = this.touch.dx;
      dy = this.touch.dy;
    }

    const local = this.players.get(this.room.sessionId);
    if (local && (local.bedId || local.seatId)) {
      // In bed or on a chair: walking gets up (the server steps us out in front of it).
      const now = performance.now();
      if (dx !== 0 || dy !== 0) {
        if (local.bedId && now - this.lastLeaveBedAt > LEAVE_BED_RESEND_MS) {
          this.lastLeaveBedAt = now;
          this.room.send(Messages.LeaveBed);
        } else if (local.seatId && now - this.lastLeaveSeatAt > LEAVE_SEAT_RESEND_MS) {
          this.lastLeaveSeatAt = now;
          this.room.send(Messages.LeaveSeat);
        }
      }
    } else if (local && local.carriedBy) {
      // Carried: the carrier decides where we go (put down with the "⬇ Xuống" button).
    } else if (local) {
      const moving = dx !== 0 || dy !== 0;
      if (moving) {
        const next = stepMovement(local.container, dx, dy, dt, this.tiles, this.room.state.house);
        local.container.setPosition(next.x, next.y);
        this.localDirection = directionFromInput(dx, dy, this.localDirection);
        this.applyFacing(local, this.localDirection);
      }
      this.sendPosition(local, moving);
      this.checkDoor(local);
    }

    // Always consume both so a stale tap doesn't fire later.
    const pressedSpace = k.justPressed("Space");
    const tappedAction = this.touch?.consumeAction() ?? false;
    if (this.area === "pond") {
      // At the pond the action key works the rod (touch reels with the fishing panel's hold button).
      this.handlePondAction(k.isDown("Space"), pressedSpace || tappedAction);
    } else if (this.area === "farm") {
      // In the garden every action lives in the farm panel: the action key does nothing here.
    } else if (pressedSpace || tappedAction) {
      this.room.send(Messages.Interact);
    }
  }

  /**
   * The rod at the pond: a tap casts (no hook out) or retracts (hook sinking); while the hook is
   * rising or a fish is on the line nothing more is sent (holding the key reels a hooked fish).
   */
  private handlePondAction(held: boolean, pressed: boolean) {
    const room = this.room!;
    const player = room.state.players.get(room.sessionId);
    if (!player) return;
    if (player.hookState === "reel") {
      if (held !== this.lastReelHeld) {
        this.lastReelHeld = held;
        room.send(Messages.Reel, { holding: held });
      }
      return;
    }
    // Between fish: forget the old hold so the next bite starts from the current key state.
    this.lastReelHeld = false;
    if (!pressed) return;
    if (player.hookState === "") room.send(Messages.Cast);
    else if (player.hookState === "drop") room.send(Messages.Retract);
  }

  /** Standing on a doormat (outside) or at an exit (inside): ask the server to go through the door. */
  private checkDoor(local: PlayerView) {
    const now = performance.now();
    if (!doorAt(local.container, 0, doorsWith(this.room!.state.house)) || now - this.lastDoorAt < DOOR_RESEND_MS) return;
    this.lastDoorAt = now;
    this.room!.send(Messages.UseDoor);
  }

  /** Point the camera at the area the local player is in (shop and pond: fixed view; restaurant and yard: scroll with the player). */
  private updateArea(): boolean {
    const local = this.room ? this.players.get(this.room.sessionId) : undefined;
    if (!local) return false;
    const area = areaOf(local.container);
    if (area === this.area) return false;
    const throughHouseDoor = !!this.area && (area === "house" || this.area === "house");
    this.area = area;
    this.decor?.setArea(area);
    this.yard?.setArea(area);
    this.houseView?.setArea(area);
    this.weatherView?.setOutdoor(area !== "shop" && area !== "restaurant" && area !== "house");
    if (area !== "farm") this.farmView?.hideBird();
    this.showStatus();
    const cam = this.cameras.main;
    const box =
      area === "yard"
        ? OUTDOOR
        : area === "restaurant"
          ? RESTAURANT
          : area === "pond"
            ? POND
            : area === "farm"
              ? FARM
              : area === "house"
                ? HOUSE_VIEW_BOX
                : { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT };
    this.zoomed?.setZoom(area === "house" ? HOUSE_ZOOM : 1);
    this.fitCloseTexts();
    if (throughHouseDoor) cam.fadeIn(DOOR_FADE_MS, 61, 44, 41); // hides the jump to another zoom
    cam.setBounds(box.x, box.y, box.width, box.height);
    cam.centerOn(local.container.x, local.container.y);
    this.lastActionKey = ""; // refresh the action hint
    if (this.shiftText && this.room) this.updateShiftText(this.room.state);
    this.game.events.emit(AREA_EVENT, area);
    return true;
  }


  // ---------------------------------------------------------------- Views

  /** Wood floor art, pre-cropped to the world size (client/assets-src/floor/build_floor.py). */
  private drawFloor() {
    this.add.image(0, 0, FLOOR_TEXTURE).setOrigin(0).setDisplaySize(WORLD_WIDTH, WORLD_HEIGHT).setDepth(-1000);
    // Checkered strip along the back counters (like the restaurant's tiled edge), added after the wood
    // floor so it sits on top; a thin brown border line closes it off at the bottom edge.
    this.add.tileSprite(0, WALL_BOTTOM, WORLD_WIDTH, 95, ensureTileTexture(this)).setOrigin(0).setDepth(-1000);
    this.add.rectangle(0, WALL_BOTTOM + 91, WORLD_WIDTH, 4, 0x8d5a3b, 0.6).setOrigin(0).setDepth(-1000);
  }

  /** Back wall strip at the top of the shop (y 0..WALL_BOTTOM): paintings hang on it, machines stand against it. */
  private drawWall() {
    const g = this.add.graphics().setDepth(WALL_DEPTH);
    const paperBottom = WALL_BOTTOM - WALL_SKIRTING;
    g.fillStyle(WALL.paper).fillRect(0, 0, WORLD_WIDTH, paperBottom);
    g.fillStyle(WALL.stripe);
    for (let x = WALL.stripeGap / 2; x < WORLD_WIDTH; x += WALL.stripeGap) g.fillRect(x, 0, WALL.stripeWidth, paperBottom);
    g.fillStyle(WALL.moulding).fillRect(0, 0, WORLD_WIDTH, WALL.mouldingHeight);
    g.fillStyle(WALL.skirting).fillRect(0, paperBottom, WORLD_WIDTH, WALL_SKIRTING);
    g.fillStyle(WALL.skirtingTop).fillRect(0, paperBottom, WORLD_WIDTH, 3);
    bake(g, "shop-wall");
    // Soft contact shadow where the wall meets the floor.
    const shadow = this.add.graphics().setDepth(WALL_DEPTH);
    shadow.fillGradientStyle(0x3d2c29, 0x3d2c29, 0x3d2c29, 0x3d2c29, 0.28, 0.28, 0, 0);
    shadow.fillRect(0, WALL_BOTTOM, WORLD_WIDTH, WALL.shadowHeight);
  }

  /** Doormat at the bottom of the shop floor (or of the same-sized room at `roomX`): stepping on it goes out to the yard. */
  private drawExit(z: Rect = SHOP_EXIT_ZONE): Phaser.GameObjects.Text {
    const cx = (z.left + z.right) / 2;
    const mat = this.add.rectangle(cx, z.bottom - 10, z.right - z.left, 20, 0xe76f51).setStrokeStyle(2, 0x9a4432).setDepth(-890);
    const label = this.add
      .text(cx, z.bottom - 10, "⬇ Ra sân", { fontFamily: "sans-serif", fontSize: fs(11), fontStyle: "bold", color: "#fdf6ec" })
      .setOrigin(0.5)
      .setDepth(-889);
    this.sized(11, label, z.bottom);
    this.exitMats.push({ mat, width: mat.width, label, bottom: z.bottom });
    return label;
  }

  /** Phones: the enlarged "Ra sân" is bigger than the doormat, so the mat grows around it. */
  private fitExitMats() {
    if (!COMPACT.matches || !isTouchDevice()) return;
    for (const { mat, width, label, bottom } of this.exitMats) {
      const height = Math.max(20, label.height + 8);
      mat.setSize(Math.max(width, label.width + 14), height).setOrigin(0.5).setY(bottom - height / 2);
      label.setY(mat.y);
    }
  }

  /** Keep `text` at its design size `px` (see fs) when the canvas is resized. */
  private sized(px: number, text: Phaser.GameObjects.Text, bottom?: number) {
    this.sizedTexts.set(text, { px, y: text.y, bottom });
    if (isTouchDevice()) text.setFontSize(fontPx(px));
    text.once(Phaser.GameObjects.Events.DESTROY, () => this.sizedTexts.delete(text));
    return text;
  }

  /**
   * Texts standing in the zoomed room (names, held drinks, "Ra sân") keep the size they have elsewhere on the screen and
   * are drawn with as many pixels as they cover, up to what the graphics level allows; everywhere else they are as made.
   */
  private fitCloseTexts() {
    const { zoom } = this.cameras.main;
    const resolution = Math.min(zoom, gfx().zoomedTextResolution);
    for (const text of [this.houseExit, ...[...this.players.values()].flatMap((v) => [v.nameLabel, v.heldLabel, v.zzz])]) {
      const px = text && this.sizedTexts.get(text)?.px;
      if (!px) continue;
      const size = `${fontPx(px) / zoom}px`;
      if (text.style.fontSize !== size) text.setFontSize(size);
      if (text.style.resolution !== resolution) text.setResolution(resolution);
    }
    this.fitExitMats();
  }

  /** Phones: the canvas is shown at 0.4-0.7x and changes with the screen, so size texts and buttons for what is seen. */
  private fitToDisplay() {
    const scale = this.scale.displaySize.width / this.scale.gameSize.width;
    if (!(scale > 0.1)) return; // hidden: nothing to measure
    displayScale = scale;
    for (const [text, { px, y, bottom }] of this.sizedTexts) {
      text.setFontSize(fontPx(px));
      if (bottom !== undefined) text.setY(Math.min(y, bottom - text.height / 2));
    }
    this.fitCloseTexts();
    if (this.buildToggle) {
      this.buildToggle.setPadding(12, 8);
      const missing = atLeast(MIN_TOUCH_CSS) - this.buildToggle.height;
      if (missing > 0) this.buildToggle.setPadding(12, 8 + Math.ceil(missing / 2));
    }
    for (const def of ALL_STATIONS) this.fitStationLabel(def);
    this.touch?.setDisplayScale(scale);
  }

  /**
   * Phones: a station label gets the width up to its neighbours in the row. Crates and shelves may wrap onto two lines;
   * tea machines stay on one (the HUD chips are right above them) and fall back to a short name.
   */
  private fitStationLabel(def: StationDef) {
    const text = this.stationLabels.get(def.id);
    if (!text) return;
    const room = def.id.startsWith("r_") ? RESTAURANT : { x: 0, width: WORLD_WIDTH };
    let slot = 2 * Math.min(def.x - room.x, room.x + room.width - def.x);
    for (const other of ALL_STATIONS) {
      if (other !== def && this.stationLabels.has(other.id) && Math.abs(other.y - def.y) < 40) slot = Math.min(slot, Math.abs(other.x - def.x));
    }
    slot -= 2;
    const short = SHORT_STATION_LABELS[def.id];
    const oneLine = def.type === StationType.Machine;
    const options = [`${def.label}${isTimed(def) ? " ⏱" : ""}`, def.label, oneLine ? undefined : twoLines(def.label), short, oneLine || !short ? undefined : twoLines(short)];
    text.setFontSize(Math.max(def.type === StationType.Crate ? fontPx(10) : 19, atLeast(MIN_TEXT_CSS)));
    let best = { label: "", squeeze: 0 };
    for (const label of options) {
      if (!label) continue;
      const squeeze = Math.min(1, slot / text.setText(label).width);
      if (squeeze > best.squeeze) best = { label, squeeze };
      if (squeeze >= LABEL_MIN_SQUEEZE) break;
    }
    text.setText(best.label).setScale(best.squeeze, 1);
  }

  /** Station labels, HUD texts and the action button as drawn, in world px, plus the canvas scale they were sized for (e2e). */
  canvasUiInfo(): CanvasUiInfo | null {
    if (!this.toastText) return null; // not built yet
    const fishLabels = new Set(this.pond?.fishLabels() ?? []);
    const box = (t: Phaser.GameObjects.Text) => {
      const b = t.getBounds();
      return { text: t.text, left: b.left, right: b.right, top: b.top, bottom: b.bottom };
    };
    const sizedBox = (t: Phaser.GameObjects.Text) => ({ ...box(t), fontSize: parseFloat(String(t.style.fontSize)) });
    return {
      scale: displayScale,
      toast: { ...box(this.toastText), color: this.toastText.style.color },
      clock: box(this.shiftText),
      money: box(this.moneyText),
      status: this.statusText.visible ? box(this.statusText) : null,
      /** Signs and hints standing in the world (yard, restaurant...). */
      signs: [...this.sizedTexts.keys()]
        .filter((t) => t.visible && t.scrollFactorX === 1 && !t.parentContainer && !fishLabels.has(t))
        .map(sizedBox),
      fish: [...fishLabels].map(sizedBox),
      button: this.touch?.buttonInfo() ?? null,
      labels: [...this.stationLabels].map(([id, t]) => ({ id, ...sizedBox(t), squeeze: t.scaleX })),
    };
  }

  private createStations() {
    for (const def of ALL_STATIONS) {
      const highlight = this.add
        .rectangle(def.x, def.y, def.width + 12, def.height + 12)
        .setStrokeStyle(3, 0xffd166)
        .setVisible(false);
      const rect = this.createStationBody(def);
      const iconDef = STATION_ICONS[def.id];
      if (iconDef) {
        // Under any cup placed there (same depth, created earlier). On the new wooden counters the icon
        // moves to the plain front face, capped at 22px so it covers no equipment on top.
        const tea = teaStationTexture(def);
        const capped = tea ? Math.min(iconDef.height, 22) : iconDef.height;
        const iconY = tea ? def.y + def.height / 2 - 14 : def.y;
        if (iconDef.emoji) {
          this.add
            .text(def.x, iconY, iconDef.emoji, { fontSize: `${capped}px` })
            .setOrigin(0.5)
            .setDepth(def.y + def.height / 2);
        } else {
          const icon = this.add.image(def.x, iconY, stationIconKey(def.id));
          icon.setScale(capped / icon.height).setDepth(def.y + def.height / 2);
        }
      }
      this.addKitchenIcons(def);
      const timed = isTimed(def) ? ` ⏱${stationSeconds(def)}s` : "";
      const crate = def.type === StationType.Crate;
      // Empty counters ("Bàn") need no label: the art says it all.
      if (def.type !== StationType.Counter) {
        const labelTop = def.y - def.height / 2 - (kitchenStationTexture(def) && !crate ? KITCHEN_ART_RISE : 0);
        // Phones: fitStationLabel sizes the text, which grows upwards from just over the station.
        const touch = isTouchDevice();
        this.stationLabels.set(
          def.id,
          this.add
            .text(def.x, touch ? labelTop + 4 : labelTop - (crate ? 6 : 10), def.label + timed, {
              fontFamily: "sans-serif",
              // Crates sit in tight rows: keep them small.
              fontSize: crate ? 10 : 12,
              align: "center",
              color: "#3d2c29",
              fontStyle: "bold",
              // Machine labels sit on the skirting board: a light tag keeps them readable.
              backgroundColor: "#fdf6ecd9",
              padding: { x: 3, y: 1 },
            })
            .setOrigin(0.5, touch ? 1 : 0.5)
            .setDepth(def.y + def.height / 2 + 1),
        );
      }
      // Cups stand on the table top, not on the counter's front face.
      const slice = SLICED_STATIONS[def.type];
      const topSurfaceBottom = kitchenStationTexture(def)
        ? def.y - 6 // on the counter top / in the pan
        : slice
        ? def.y + def.height / 2 - slice.bottom * SLICE_SCALE
        : FITTED_ART[def.type]
          ? def.y - def.height / 2 + def.height * FITTED_ART[def.type]!.topCentre + 8
          : Infinity;
      // Restaurant stations: smaller items so the station itself stays visible.
      const itemHeight = kitchenStationTexture(def) || def.id.startsWith("r_counter_") ? KITCHEN_STATION_ITEM_HEIGHT : STATION_CUP_HEIGHT;
      const itemCup = new CupView(this, def.x, Math.min(def.y + itemHeight / 2, topSurfaceBottom), itemHeight);
      const inset = rect instanceof Phaser.GameObjects.Image ? BAR_INSET.image : BAR_INSET.rect;
      const visibleWidth = rect.displayWidth;
      const progressMaxWidth = visibleWidth - inset.x * 2;
      const progressBar = this.add
        .rectangle(def.x - visibleWidth / 2 + inset.x, def.y + def.height / 2 - inset.bottom, 0, 6, 0x2a9d8f)
        .setOrigin(0, 0.5);
      const readyLabel = this.add
        .text(def.x, def.y + def.height / 2 + 10, READY_TEXT, {
          fontFamily: "sans-serif",
          fontSize: fs(11),
          color: "#ffffff",
          backgroundColor: "#2a9d8f",
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0.5)
        .setVisible(false);

      for (const o of [highlight, rect, itemCup, progressBar]) o.setDepth(def.y + def.height / 2);
      this.sized(11, readyLabel);
      readyLabel.setDepth(9000); // above players standing in front of the machine
      this.stations.set(def.id, { def, rect, itemCup, progressBar, progressMaxWidth, highlight, readyLabel });
    }
  }

  /** Label text of every station currently showing one, so tests can assert counters' "Bàn" is gone. */
  stationLabelTexts(): string[] {
    return [...this.stationLabels.values()].map((label) => label.text);
  }

  /** The rod of the player `sessionId` at the pond; null while the pond view is inactive. */
  pondRodInfo(sessionId: string): { visible: boolean; lineColor: number } | null {
    return this.pond?.rodInfo(sessionId) ?? null;
  }

  /** The pond's rendered state for the player `sessionId`: the hook's drawn y (null with no hook
   *  out), every fish's drawn x and how many bite effects have fired, so tests can assert smooth
   *  motion frame by frame. */
  pondRenderInfo(sessionId: string): { hookY: number | null; fish: { id: string; x: number }[]; biteFx: number } | null {
    return this.pond?.renderInfo(sessionId) ?? null;
  }

  /**
   * The garden tool the player `sessionId` is holding right now, read from the sprite actually
   * shown: null while hidden, without a scene or for an unknown sessionId.
   */
  farmToolInfo(sessionId: string): { action: FarmToolAction; textureKey: string; displayWidth: number; displayHeight: number } | null {
    const view = this.players.get(sessionId);
    if (!view || view.farmToolAction === "" || !view.farmTool.visible) return null;
    return {
      action: view.farmToolAction,
      textureKey: view.farmTool.texture.key,
      displayWidth: view.farmTool.displayWidth,
      displayHeight: view.farmTool.displayHeight,
    };
  }

  /**
   * The umbrella of the player `sessionId` as drawn right now: `onRider` = held over the carried or cradled
   * player's head (shown on the carrier's view). null for an unknown sessionId.
   */
  umbrellaInfo(sessionId: string): { visible: boolean; onRider: boolean; textureKey: string } | null {
    const view = this.players.get(sessionId);
    if (!view) return null;
    const visible = view.umbrella.visible && view.container.visible;
    return { visible, onRider: visible && view.umbrellaMode !== "stand", textureKey: view.umbrella.texture.key };
  }

  /** Every pet as drawn right now (position, walking, facing). */
  petRenderInfo(): PetRenderInfo[] {
    return [...(this.decor?.petInfos() ?? []), ...(this.yard?.petInfos() ?? [])];
  }

  /** Ids of the pets with hearts over them right now. */
  petHearts(): string[] {
    return this.petCare?.hearted() ?? [];
  }

  /** Every lamp glow as drawn right now (alpha 0 by day). */
  lightRenderInfo(): LightRenderInfo[] {
    return this.lightView?.renderInfo() ?? [];
  }

  /** The weather overlay as drawn right now (season, phase, tint, particles). */
  weatherRenderInfo(): WeatherRenderInfo | null {
    return this.weatherView?.renderInfo() ?? null;
  }

  /** The tea-shop staff NPC as drawn right now (sprite, frame, thought bubble). */
  staffRenderInfo(): StaffRenderInfo | null {
    return this.staffView?.renderInfo() ?? null;
  }

  /** The restaurant's chef NPC as drawn right now (sprite, frame, thought bubble). */
  chefRenderInfo(): StaffRenderInfo | null {
    return this.chefView?.renderInfo() ?? null;
  }

  /** Every hired garden worker's sprite as it is drawn right now (read from the sprites, not the schema). */
  farmWorkerRenderInfo(): WorkerRenderInfo[] {
    return this.farmView?.workerRenderInfo() ?? [];
  }

  farmBirdRenderInfo(): BirdRenderInfo | null {
    return this.area === "farm" ? this.farmView?.birdRenderInfo() ?? null : null;
  }

  farmBirdsRenderInfo(): BirdTripRenderInfo[] {
    return this.area === "farm" ? this.farmView?.birdsRenderInfo() ?? [] : [];
  }

  /** How a player's sprite is drawn right now (position, frame index, walking pose); null for an unknown session. */
  playerRenderInfo(sessionId: string): PlayerRenderInfo | null {
    const view = this.players.get(sessionId);
    if (!view) return null;
    return {
      x: view.container.x,
      y: view.container.y,
      frame: Number(view.sprite.frame.name),
      moving: view.moving,
      textureKey: view.sprite.texture.key,
      cropHeight: view.cropHeight,
    };
  }

  /** Client-pixel point of a world position (test hook). */
  worldScreenPoint(x: number, y: number): { x: number; y: number } {
    return this.clientPoint(x, y);
  }

  /** Client-pixel point at the middle of a player's body (e2e: click the sprite for real); null for an unknown session. */
  playerScreenPoint(sessionId: string): { x: number; y: number } | null {
    const view = this.players.get(sessionId);
    if (!view) return null;
    return this.clientPoint(view.container.x, view.container.y + FEET_Y - CHARACTER_BODY_PX / 2);
  }

  /** World position -> client pixels, also while the page is turned with CSS (see forceLandscape.ts). */
  private clientPoint(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras.main;
    const rect = layoutRect(this.game.canvas);
    const scale = rect.width / this.scale.width;
    const at = worldToScreen(cam, x, y);
    const left = rect.left + at.x * scale;
    const top = rect.top + at.y * scale;
    return isPageRotated() ? { x: window.innerWidth - top, y: left } : { x: left, y: top };
  }

  /** Number of `update` calls so far and how many of them had a delta over 25 ms (e2e smoothness check). */
  frameStats(): FrameStats {
    return { updates: this.updateCount, slowFrames: this.slowFrameCount };
  }

  /** Furniture as drawn: Decorate pieces and the props built outdoors (test hook). */
  drawnFurniture(): DrawnPiece[] {
    return [...(this.decor?.drawnPieces() ?? []), ...(this.yard?.drawnProps() ?? [])];
  }

  /** Decor artwork loaded so far versus the whole catalog, and whether the background load is still running (test hook). */
  textureStats(): { total: number; loaded: number; pending: boolean } {
    const keys = allDecorTextureKeys();
    return { total: keys.length, loaded: keys.filter((k) => this.textures.exists(k)).length, pending: this.decorLoadPending };
  }

  /** The player's house as drawn, and the spot being picked for it (e2e). */
  houseRenderInfo(): HouseRenderInfo | null {
    return this.houseView ? { ...this.houseView.info(), placing: this.build?.housePlacing() ?? null } : null;
  }

  /** What the last frame cost and the graphics level in use (test hook). */
  graphicsStats(): GraphicsStats {
    return graphicsStats(this);
  }

  /** Current area and map-view call counts for the e2e performance sampler. */
  mapFrameStats(): MapFrameStats | null {
    if (!this.area) return null;
    return {
      area: this.area,
      pondUpdates: this.pondUpdates,
      farmRenders: this.farmRenders,
      textRedraws,
      objects: this.children.length,
    };
  }

  /**
   * Restaurant: what a crate holds (its ingredient on top) and what a shelf hands out (a few plates / bowls / glasses).
   * Drawn under any item placed there (same depth, created earlier).
   */
  private addKitchenIcons(def: StationDef) {
    const depth = def.y + def.height / 2;
    if (def.type === StationType.Crate && def.food) {
      const icon = this.add.image(def.x, def.y - 4, foodTextureKey(def.food)).setDepth(depth);
      icon.setScale(Math.min(42 / icon.width, 36 / icon.height));
    }
    if (def.type === StationType.Shelf && def.container) {
      const top = def.y - def.height / 2 - KITCHEN_ART_RISE + 18;
      const glass = def.container === "glass";
      for (let i = 0; i < 3; i++) {
        const x = glass ? def.x + (i - 1) * 20 : def.x;
        const y = glass ? top : top - i * 5;
        const view = new CupView(this, x, y, glass ? 18 : 16);
        view.setItem(def.container);
        view.setDepth(depth);
      }
    }
  }

  /** Station artwork: 9-slice counter, plain image, or a coloured rectangle as fallback. */
  private createStationBody(def: StationDef) {
    const kitchen = kitchenStationTexture(def);
    if (kitchen) {
      // Drawn at 1:1, standing on the bottom of the station box (and rising above it).
      return this.add.image(def.x, def.y + def.height / 2 + (def.type === StationType.Crate ? 2 : 0), kitchen).setOrigin(0.5, 1);
    }
    if (def.type === StationType.Trash) {
      const key = stationTextureKey("trash");
      return this.add.image(def.x, def.y, key).setScale(def.height / this.textures.getFrame(key).height);
    }
    if (FITTED_ART[def.type]) {
      const img = this.add.image(def.x, def.y, fittedArtKey(def.type));
      return img.setScale(Math.min(def.width / img.width, def.height / img.height));
    }
    const slice = SLICED_STATIONS[def.type];
    if (slice) {
      return this.add
        .nineslice(def.x, def.y, slicedTextureKey(def.type), undefined, def.width / SLICE_SCALE, def.height / SLICE_SCALE, slice.left, slice.right, slice.top, slice.bottom)
        .setScale(SLICE_SCALE);
    }
    const key = stationTextureKey(def.id);
    if (STATION_TEXTURES[def.id]) return this.add.image(def.x, def.y, key).setScale(def.height / this.textures.getFrame(key).height);
    return this.add.rectangle(def.x, def.y, def.width, def.height, def.color).setStrokeStyle(2, 0x3d2c29);
  }

  private createHud() {
    this.moneyText = this.add
      // 2px up-left of (16, 12): the outline pushes the glyphs in by half its width.
      .text(14, 10, "💰 $0", { fontFamily: "sans-serif", fontSize: "22px", color: "#3d2c29", fontStyle: "bold" })
      .setStroke(TEXT_OUTLINE, 4)
      .setDepth(10000).setScrollFactor(0);
    this.statusText = this.add
      .text(16, WORLD_HEIGHT - 52, "Đang kết nối...", {
        fontFamily: "sans-serif",
        fontSize: fs(14),
        color: "#3d2c29",
        // Light tag so the corner hints stay readable over tables/stations.
        backgroundColor: "#fdf6ecd9",
        padding: { x: 4, y: 2 },
      })
      .setDepth(10000).setScrollFactor(0);
    if (isTouchDevice()) {
      // Phones in build mode: one finger either builds or steers, so this button switches between the two.
      this.buildToggle = this.add
        .text(WORLD_WIDTH - 16, 52, "", {
          fontFamily: "sans-serif",
          fontSize: fs(17),
          fontStyle: "bold",
          color: "#ffffff",
          padding: { x: 12, y: 8 },
        })
        .setOrigin(1, 0)
        .setDepth(20000).setScrollFactor(0)
        .setData(SCREEN_UI, true)
        .setVisible(false)
        .setInteractive({ useHandCursor: true });
      this.buildToggle.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
        this.buildWalking = !this.buildWalking;
        this.applyBuildInput();
        if ("vibrate" in navigator) navigator.vibrate?.(10);
      });
    }
    if (this.buildToggle) this.sized(17, this.buildToggle);
    // Desktop: previews what Space does at the highlighted station.
    this.actionHint = this.add
      .text(WORLD_WIDTH - 16, WORLD_HEIGHT - 84, "", {
        fontFamily: "sans-serif",
        fontSize: fs(15),
        fontStyle: "bold",
        color: "#2a9d8f",
        backgroundColor: "#f6efe6dd",
        padding: { x: 6, y: 2 },
      })
      .setOrigin(1, 0)
      .setDepth(10000).setScrollFactor(0);
    this.shiftText = this.add
      // 2px outwards like the money, for the outline.
      .text(WORLD_WIDTH - 14, 10, "", { fontFamily: "sans-serif", fontSize: "22px", color: "#3d2c29", fontStyle: "bold" })
      .setStroke(TEXT_OUTLINE, 4)
      .setOrigin(1, 0)
      .setDepth(10000).setScrollFactor(0);
    this.toastText = this.add
      .text(WORLD_WIDTH / 2, 20, "", { fontFamily: "sans-serif", fontSize: fs(18), color: "#2a9d8f", fontStyle: "bold", align: "center" })
      .setOrigin(0.5, 0)
      .setDepth(10000).setScrollFactor(0)
      .setAlpha(0);
    this.sized(14, this.statusText);
    this.sized(15, this.actionHint);
    this.sized(18, this.toastText);
    // Money and clock: 22 px as designed on every device, enlarged only where that is too small to read.
    this.sized(22 / FONT_SCALE, this.moneyText);
    this.sized(22 / FONT_SCALE, this.shiftText);
  }

  private createPlayerView(state: Player, isLocal: boolean, sessionId: string): PlayerView {
    // Colored ring at the feet tells the two players apart (both may pick the same character).
    const color = PLAYER_COLORS[state.colorIndex % PLAYER_COLORS.length];
    const shadow = this.add
      .ellipse(0, FEET_Y, 44, 16, color, 0.45)
      .setStrokeStyle(isLocal ? 3 : 2, isLocal ? 0xffd166 : color, 1);
    const character = characterOf(state.character);
    const sprite = this.add
      .sprite(0, FEET_Y, characterKey(character.id), character.standColumn)
      .setOrigin(0.5, character.feetRow / character.frameHeight)
      .setScale(CHARACTER_BODY_PX / character.bodyHeight);
    const name = this.add
      .text(0, HEAD_Y - 8, "", {
        fontFamily: "sans-serif",
        fontSize: fs(12),
        fontStyle: "bold",
        color: isLocal ? "#3d2c29" : "#457b9d",
      })
      .setStroke(TEXT_OUTLINE, 3)
      .setOrigin(0.5);
    const heldCup = new CupView(this, 0, HEAD_Y - 18, HELD_CUP_HEIGHT);
    const heldLabel = this.add
      .text(0, HEAD_Y - 62, "", { fontFamily: "sans-serif", fontSize: fs(11), color: "#3d2c29", backgroundColor: "#ffffffcc" })
      .setOrigin(0.5)
      .setVisible(false);

    const zzz = this.add
      .text(0, 0, "💤", { fontFamily: "sans-serif", fontSize: fs(16) })
      .setOrigin(0.5)
      .setVisible(false);
    this.sized(12, name);
    this.sized(11, heldLabel);
    this.sized(16, zzz);
    // Garden tool overlay (own sprite: never mixed with heldItem cups or the fishing rod).
    const farmTool = this.add.image(0, 0, farmToolTextureKey("till")).setOrigin(0.5).setVisible(false);
    const umbrella = this.add
      .image(0, UMBRELLA_PLACEMENT.stand.y, UMBRELLA_TEXTURE_KEY)
      .setOrigin(0.5)
      .setVisible(false);
    umbrella.setScale(UMBRELLA_WIDTH_PX / umbrella.width);
    const container = this.add.container(state.x, state.y, [shadow, umbrella, sprite, farmTool, name, heldCup, heldLabel, zzz]);
    const view: PlayerView = {
      container,
      sprite,
      ring: shadow,
      zzz,
      bedId: "",
      seatId: "",
      seatSlot: 0,
      sitShare: SITTER_VISIBLE_SHARE,
      cropHeight: null,
      sitActive: false,
      sitClock: 0,
      sitDirection: "down",
      heldCup,
      heldLabel,
      nameLabel: name,
      samples: [{ t: performance.now(), x: state.x, y: state.y }],
      teleportSeq: state.teleportSeq,
      isLocal,
      lastX: state.x,
      lastY: state.y,
      walkPhase: 0,
      idleFor: WALK_GRACE_S,
      moving: false,
      dancing: state.dancing,
      danceActive: false,
      danceClock: 0,
      tantrum: state.tantrum,
      tantrumActive: false,
      tantrumClock: 0,
      sleeping: state.sleeping,
      sleepActive: false,
      sleepClock: 0,
      carrying: state.carrying,
      carryArms: state.carryArms,
      carriedBy: state.carriedBy,
      carryActive: false,
      carryActiveArms: false,
      carryClock: 0,
      carryWalk: 0,
      sessionId,
      hugWith: state.hugWith,
      hugActive: false,
      hugHidden: false,
      hugClock: 0,
      kissWith: state.kissWith,
      kissActive: false,
      kissHidden: false,
      kissClock: 0,
      character,
      direction: "down",
      farmTool,
      farmToolAction: "",
      farmToolUntil: 0,
      umbrella,
      umbrellaMode: "",
    };
    if (!isLocal) {
      // Clicking another player's character opens their profile (not while decorating or building:
      // those modes own the pointer). The box runs from above the head to below the feet.
      const top = HEAD_Y - PROFILE_HIT_MARGIN;
      const height = FEET_Y - HEAD_Y + PROFILE_HIT_MARGIN * 2;
      container.setSize(PROFILE_HIT_WIDTH, height);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-PROFILE_HIT_WIDTH / 2, top, PROFILE_HIT_WIDTH, height),
        Phaser.Geom.Rectangle.Contains,
      );
      if (container.input) container.input.cursor = "pointer";
      container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
        if (this.building || this.decor?.isEnabled) return;
        this.game.events.emit(PLAYER_PROFILE_EVENT, sessionId);
      });
    }
    this.applyFacing(view, state.direction);
    this.applyHeldItem(view, state.heldItem);
    this.applyName(view, state);
    this.applyBed(view, state.bedId, state.heldItem);
    this.applySeat(view, state.seatId, state.seatSlot);
    return view;
  }

  /**
   * In bed: face the viewer, show only the head and shoulders (the bed's blanket covers the rest) and float a 💤.
   * Where it's drawn is updated every frame by placeSleeper (the bed may move).
   */
  private applyBed(view: PlayerView, bedId: string, heldItem: string) {
    if (view.bedId === bedId) return;
    view.bedId = bedId;
    const { character, sprite } = view;
    const lying = !!bedId;
    view.ring.setVisible(!lying);
    this.tweens.killTweensOf(view.zzz);
    view.zzz.setVisible(lying);
    if (lying) {
      view.direction = "down";
      this.setCharacterFrame(view, character.standColumn);
      const headTop = character.feetRow - character.bodyHeight;
      sprite.setCrop(0, 0, character.frameWidth, headTop + character.bodyHeight * SLEEPER_VISIBLE_SHARE);
      // Container origin = pillow: lift the sprite (anchored at its feet) so the head centre sits there.
      sprite.y = CHARACTER_BODY_PX * (1 - SLEEPER_HEAD_CENTER_SHARE);
      view.nameLabel.setY(-CHARACTER_BODY_PX * SLEEPER_HEAD_CENTER_SHARE - 10);
      view.zzz.setPosition(24, -12).setAlpha(1);
      this.tweens.add({ targets: view.zzz, y: -26, alpha: 0.2, duration: 1400, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    } else {
      sprite.setCrop();
      view.cropHeight = null;
      sprite.y = FEET_Y;
      view.heldCup.setItem(heldItem); // (players lie down empty-handed)
      view.nameLabel.setY(HEAD_Y - 8);
    }
  }

  /** Draw a sleeper on their bed's pillow, just in front of the bed. false = the bed isn't there (draw normally). */
  private placeSleeper(view: PlayerView): boolean {
    const decorations = this.room?.state.decorations;
    const bed = decorations && findBedSpot(view.bedId, decorations, this.tiles, this.tileRotations);
    if (!bed) return false;
    const p = bedPillowPoint(this, bed);
    view.container.setPosition(p.x, p.y).setDepth(bed.depth + 1);
    return true;
  }

  /**
   * Sitting on a chair: face the viewer and show only the upper body (the seat hides the rest).
   * Where it's drawn is updated every frame by placeSitter (the chair may move).
   */
  private applySeat(view: PlayerView, seatId: string, slot: number) {
    if (view.seatId === seatId && view.seatSlot === slot) return;
    const wasSitting = !!view.seatId;
    view.seatId = seatId;
    view.seatSlot = slot;
    const { character, sprite } = view;
    const sitting = !!seatId;
    view.ring.setVisible(!sitting);
    if (sitting) {
      if (!wasSitting) {
        if (SIT_SHEETS[character.id]) {
          // The sit sheet keeps the facing from the moment of sitting (up turns to down: seats face the viewer).
          view.sitDirection = view.direction === "up" ? "down" : view.direction;
          view.sitClock = 0;
        } else {
          view.direction = "down";
        }
        this.setCharacterFrame(view, character.standColumn);
      }
      this.cropSitter(view, this.sitShareOf(seatId));
    } else {
      if (view.sitActive) this.stopSit(view);
      sprite.setCrop();
      view.cropHeight = null;
      view.sitShare = SITTER_VISIBLE_SHARE;
    }
  }

  /** Share of the sitter's body shown on this seat: the seat's own `sitVisibleShare` (bath tub) or the default. */
  private sitShareOf(seatId: string): number {
    const decorations = this.room?.state.decorations;
    const seat = decorations && findSeatSpot(seatId, decorations, this.tiles, this.tileRotations);
    return (seat && getDecorationDef(seat.kind)?.sitVisibleShare) || SITTER_VISIBLE_SHARE;
  }

  private cropSitter(view: PlayerView, share: number) {
    const { character, sprite } = view;
    const sit = view.sitActive ? SIT_SHEETS[character.id] : undefined;
    if (sit) {
      view.sitShare = share;
      if (share === SITTER_VISIBLE_SHARE) {
        // Ordinary seat: the sit sheet already draws a seated pose at screen scale, so show the whole frame.
        sprite.setCrop();
        view.cropHeight = null;
        return;
      }
      // Seat with its own sitVisibleShare (bath tub): cut the lower part of the figure (frame rows), keeping `share` of its height.
      const cropHeight = sit.feetRow + 1 - (1 - share) * sit.bodyHeight;
      sprite.setCrop(0, 0, sit.frameWidth, cropHeight);
      view.cropHeight = cropHeight;
      return;
    }
    const headTop = character.feetRow - character.bodyHeight;
    const cropHeight = headTop + character.bodyHeight * share;
    sprite.setCrop(0, 0, character.frameWidth, cropHeight);
    view.cropHeight = cropHeight;
    view.sitShare = share;
  }

  /** Draw a sitter on their seat's place, on the seat surface (lifted by seatSitLift when a sit sheet is drawn). false = the seat isn't there (draw normally). */
  private placeSitter(view: PlayerView, dt: number): boolean {
    const decorations = this.room?.state.decorations;
    const seat = decorations && findSeatSpot(view.seatId, decorations, this.tiles, this.tileRotations);
    if (!seat) {
      if (view.sitActive) this.stopSit(view);
      return false;
    }
    // The seat's artwork may arrive after the sitter (or be swapped): keep the crop in step with it.
    const share = getDecorationDef(seat.kind)?.sitVisibleShare ?? SITTER_VISIBLE_SHARE;
    if (share !== view.sitShare) this.cropSitter(view, share);
    const at = seat.slots[view.seatSlot] ?? seat.sit;
    this.syncSit(view, dt);
    // A sitter drawn with the sit sheet is lifted onto the seat surface; the server position is unchanged.
    const lift = view.sitActive ? seatSitLift(seat.kind) : 0;
    view.container.setPosition(at.x, at.y - lift).setDepth(seat.depth + 1);
    return true;
  }

  /**
   * Draw the sit sheet for a seated character that has one: the facing chosen when sitting down and the blink
   * sequence (sitColumn). Other characters keep the cropped walk sprite.
   */
  private syncSit(view: PlayerView, dt: number) {
    const sit = SIT_SHEETS[view.character.id];
    if (!sit || !view.seatId) {
      if (view.sitActive) this.stopSit(view);
      return;
    }
    if (!view.sitActive) {
      view.sitActive = true;
      view.sitClock = 0;
      view.sprite
        .setTexture(sitKey(view.character.id), 0)
        .setOrigin(0.5, sit.feetRow / sit.frameHeight)
        .setScale(1);
      view.sprite.y = FEET_Y;
      this.cropSitter(view, view.sitShare);
    } else {
      view.sitClock += dt;
    }
    const row = DIRECTION_ROW[view.sitDirection] ?? DIRECTION_ROW.down;
    view.sprite.setFrame(row * sit.columns + sitColumn(view.sitClock));
  }

  private stopSit(view: PlayerView) {
    view.sitActive = false;
    view.sitClock = 0;
    view.sprite.setCrop();
    view.cropHeight = null;
    this.restoreWalkSprite(view);
  }

  /** Username over the head; a player who lost connection is faded out until they come back. */
  private applyName(view: PlayerView, state: Player) {
    const name = state.name || (view.isLocal ? "Bạn" : "P2");
    view.nameLabel.setText(state.online ? name : `💤 ${name}`);
    view.container.setAlpha(state.online ? 1 : 0.45);
  }

  private applyFacing(view: PlayerView, dir: string) {
    view.direction = dir;
    this.setCharacterFrame(view, view.character.standColumn);
  }

  /** Show `column` of the row for the view's current direction. */
  private setCharacterFrame(view: PlayerView, column: number) {
    if (view.danceActive || view.tantrumActive || view.sleepActive || view.carryActive || view.hugActive || view.kissActive || view.sitActive) return; // those textures have their own frames (see syncDance, syncTantrum, syncSleep, syncCarry)
    const { columns } = view.character;
    view.sprite.setFrame((DIRECTION_ROW[view.direction] ?? DIRECTION_ROW.down) * columns + column);
  }

  /** Report the local position: throttled while moving, immediately once stopped so the final spot is exact. */
  private sendPosition(local: PlayerView, moving: boolean) {
    const { x, y } = local.container;
    const last = this.lastSent;
    if (x === last.x && y === last.y && this.localDirection === last.direction) return;
    const now = performance.now();
    if (moving && now - last.at < POSITION_SEND_INTERVAL_MS) return;
    this.room!.send(Messages.Position, { x, y, direction: this.localDirection, teleportSeq: local.teleportSeq });
    this.lastSent = { x, y, direction: this.localDirection, at: now };
  }

  private onPlayerChanged(view: PlayerView, player: Player) {
    view.dancing = player.dancing;
    view.tantrum = player.tantrum;
    view.sleeping = player.sleeping;
    view.carrying = player.carrying;
    view.carryArms = player.carryArms;
    view.carriedBy = player.carriedBy;
    view.hugWith = player.hugWith;
    view.kissWith = player.kissWith;
    if (!player.carriedBy) view.container.setVisible(true);
    this.applyBed(view, player.bedId, player.heldItem);
    this.applySeat(view, player.seatId, player.seatSlot);
    const teleported = player.teleportSeq !== view.teleportSeq;
    view.teleportSeq = player.teleportSeq;
    if (view.isLocal) {
      // The server only touches our position when teleporting (shift start, rejected move).
      if (teleported) view.container.setPosition(player.x, player.y);
      return;
    }
    const now = performance.now();
    if (teleported) {
      view.samples = [{ t: now, x: player.x, y: player.y }];
      view.container.setPosition(player.x, player.y);
      return;
    }
    pushSample(view.samples, now, player.x, player.y);
  }

  private interpolateRemote(view: PlayerView, renderAt: number) {
    const at = positionAt(view.samples, renderAt);
    if (at) view.container.setPosition(at.x, at.y);
  }

  private animateWalk(view: PlayerView, dt: number) {
    const { x, y } = view.container;
    const movedNow = Math.hypot(x - view.lastX, y - view.lastY) > 0.3;
    view.lastX = x;
    view.lastY = y;
    view.idleFor = movedNow ? 0 : view.idleFor + dt;
    // One frame without movement (dropped frame, empty interpolation buffer) must not flash the standing pose.
    const moving = movedNow || view.idleFor < WALK_GRACE_S;
    view.moving = moving;
    view.walkPhase = moving ? view.walkPhase + dt : 0;
    if (this.syncHug(view, dt)) return;
    if (this.syncKiss(view, dt)) return;
    if (this.syncCarry(view, dt, moving)) return;
    if (this.syncDance(view, dt, moving)) return;
    if (this.syncTantrum(view, dt, moving)) return;
    if (this.syncSleep(view, dt, moving)) return;
    if (view.character.columns > 1) {
      // Real walk cycle from the sheet.
      const column = moving ? WALK_COLUMNS[Math.floor(view.walkPhase * WALK_FPS) % WALK_COLUMNS.length] : view.character.standColumn;
      this.setCharacterFrame(view, column);
    } else {
      // One pose per direction: fake the steps with a small hop.
      view.sprite.y = FEET_Y - (moving ? Math.abs(Math.sin(view.walkPhase * 14)) * 4 : 0);
    }
  }

  /**
   * Draw the dance sheet while the player dances standing still (not moving, lying or sitting) and the walk sheet
   * otherwise. Returns true when the dance frame was drawn (the walk pose is then skipped).
   */
  private syncDance(view: PlayerView, dt: number, moving: boolean): boolean {
    const dance = DANCE_SHEETS[view.character.id];
    const want = !!dance && view.dancing && !moving && !view.bedId && !view.seatId;
    if (!want) {
      if (view.danceActive) this.stopDance(view);
      return false;
    }
    if (!view.danceActive) {
      view.danceActive = true;
      view.danceClock = 0;
      view.sprite
        .setTexture(danceKey(view.character.id), 0)
        .setOrigin(0.5, dance.feetRow / dance.frameHeight)
        .setScale(CHARACTER_BODY_PX / dance.bodyHeight);
      view.sprite.y = FEET_Y;
    } else {
      view.danceClock += dt;
    }
    view.sprite.setFrame(Math.floor(view.danceClock * DANCE_FPS) % dance.frames);
    return true;
  }

  /**
   * Draw the tantrum sheet while the player lies kicking standing still (not moving, lying or sitting). Returns true
   * when the tantrum frame was drawn (the walk pose is then skipped).
   */
  private syncTantrum(view: PlayerView, dt: number, moving: boolean): boolean {
    const tantrum = TANTRUM_SHEETS[view.character.id];
    const want = !!tantrum && view.tantrum && !moving && !view.bedId && !view.seatId;
    if (!want) {
      if (view.tantrumActive) this.stopTantrum(view);
      return false;
    }
    if (!view.tantrumActive) {
      view.tantrumActive = true;
      view.tantrumClock = 0;
      view.sprite
        .setTexture(tantrumKey(view.character.id), 0)
        .setOrigin(0.5, tantrum.feetRow / tantrum.frameHeight)
        .setScale(CHARACTER_BODY_PX / tantrum.bodyHeight);
      view.sprite.y = FEET_Y;
    } else {
      view.tantrumClock += dt;
    }
    view.sprite.setFrame(Math.floor(view.tantrumClock * TANTRUM_FPS) % tantrum.frames);
    return true;
  }

  /**
   * Draw the sleep sheet while the player sleeps standing still (not moving, lying or sitting): the intro frames once,
   * then the loop (sleepFrame). Returns true when the sleep frame was drawn (the walk pose is then skipped).
   */
  private syncSleep(view: PlayerView, dt: number, moving: boolean): boolean {
    const sleep = SLEEP_SHEETS[view.character.id];
    const want = !!sleep && view.sleeping && !moving && !view.bedId && !view.seatId;
    if (!want) {
      if (view.sleepActive) this.stopSleep(view);
      return false;
    }
    if (!view.sleepActive) {
      view.sleepActive = true;
      view.sleepClock = 0;
      view.sprite
        .setTexture(sleepKey(view.character.id), 0)
        .setOrigin(0.5, sleep.feetRow / sleep.frameHeight)
        .setScale(CHARACTER_BODY_PX / sleep.bodyHeight);
      view.sprite.y = FEET_Y;
    } else {
      view.sleepClock += dt;
    }
    view.sprite.setFrame(sleepFrame(view.sleepClock));
    return true;
  }

  /**
   * Hug (T136): the anchor of the pair (the smaller sessionId) draws the hug sheet, with both people in one sprite,
   * between the two; the other view hides its body. Nothing is drawn until both views stand close together (the
   * server pulls the other player beside the one who pressed the button). Returns true when the hug frame was drawn.
   */
  private syncHug(view: PlayerView, dt: number): boolean {
    const other = view.hugWith ? this.players.get(view.hugWith) : undefined;
    if (!other || other.hugWith !== view.sessionId || view.bedId || view.seatId || other.bedId || other.seatId) return false;
    if (view.sessionId > other.sessionId) {
      // The other half: hidden while the anchor draws both.
      const hide = other.hugActive;
      if (hide !== view.hugHidden) {
        view.hugHidden = hide;
        view.sprite.setVisible(!hide);
        view.ring.setVisible(!hide);
      }
      return false;
    }
    const close = Math.hypot(other.container.x - view.container.x, other.container.y - view.container.y) <= HUG_GAP * 2;
    if (!view.hugActive) {
      if (!close) return false;
      view.hugActive = true;
      view.hugClock = 0;
      view.sprite
        .setTexture(hugKey(), 0)
        .setOrigin(0.5, HUG_SHEET.feetRow / HUG_SHEET.frameHeight)
        .setScale(CHARACTER_BODY_PX / HUG_SHEET.bodyHeight);
      view.sprite.y = FEET_Y;
    } else {
      view.hugClock += dt;
    }
    // The sheet has potion_boy on the left: flip it when he stands on the right.
    const boy = view.character.id === "potion_boy" ? view : other;
    const girl = boy === view ? other : view;
    view.sprite.x = (other.container.x - view.container.x) / 2;
    view.sprite.setFlipX(boy.container.x > girl.container.x);
    view.sprite.setFrame(hugFrame(view.hugClock));
    return true;
  }

  /** The hug is over (or this view lost its partner): bring this view's own sprite back. */
  private stopHug(view: PlayerView) {
    const wasActive = view.hugActive;
    view.hugActive = false;
    view.hugClock = 0;
    if (view.hugHidden) {
      view.hugHidden = false;
      view.sprite.setVisible(true);
      view.ring.setVisible(!view.bedId && !view.seatId);
    }
    if (wasActive) {
      view.sprite.x = 0;
      view.sprite.setFlipX(false);
      this.restoreWalkSprite(view);
    }
  }

  /**
   * Kiss (T137): the anchor of the pair (the smaller sessionId) draws the kiss sheet, with both people in one sprite,
   * between the two; the other view hides its body. Nothing is drawn until both views stand close together (the
   * server pulls the other player beside the one who pressed the button). Returns true when the kiss frame was drawn.
   */
  private syncKiss(view: PlayerView, dt: number): boolean {
    const other = view.kissWith ? this.players.get(view.kissWith) : undefined;
    if (!other || other.kissWith !== view.sessionId || view.bedId || view.seatId || other.bedId || other.seatId) return false;
    if (view.sessionId > other.sessionId) {
      // The other half: hidden while the anchor draws both.
      const hide = other.kissActive;
      if (hide !== view.kissHidden) {
        view.kissHidden = hide;
        view.sprite.setVisible(!hide);
        view.ring.setVisible(!hide);
      }
      return false;
    }
    const close = Math.hypot(other.container.x - view.container.x, other.container.y - view.container.y) <= KISS_GAP * 2;
    if (!view.kissActive) {
      if (!close) return false;
      view.kissActive = true;
      view.kissClock = 0;
      view.sprite
        .setTexture(kissKey(), 0)
        .setOrigin(0.5, KISS_SHEET.feetRow / KISS_SHEET.frameHeight)
        .setScale(CHARACTER_BODY_PX / KISS_SHEET.bodyHeight);
      view.sprite.y = FEET_Y;
    } else {
      view.kissClock += dt;
    }
    // The sheet has potion_boy on the left: flip it when he stands on the right.
    const boy = view.character.id === "potion_boy" ? view : other;
    const girl = boy === view ? other : view;
    view.sprite.x = (other.container.x - view.container.x) / 2;
    view.sprite.setFlipX(boy.container.x > girl.container.x);
    view.sprite.setFrame(kissFrame(view.kissClock));
    return true;
  }

  /** The kiss is over (or this view lost its partner): bring this view's own sprite back. */
  private stopKiss(view: PlayerView) {
    const wasActive = view.kissActive;
    view.kissActive = false;
    view.kissClock = 0;
    if (view.kissHidden) {
      view.kissHidden = false;
      view.sprite.setVisible(true);
      view.ring.setVisible(!view.bedId && !view.seatId);
    }
    if (wasActive) {
      view.sprite.x = 0;
      view.sprite.setFlipX(false);
      this.restoreWalkSprite(view);
    }
  }

  /**
   * Draw the carry sheet (carrier and rider in one sprite) while this player carries someone, moving or not: the
   * climb-on frames once, then standing or the walk loop (carryFrame). The sheet faces left, so facing right flips it.
   * Returns true when a carry frame was drawn (the walk pose is then skipped).
   */
  private syncCarry(view: PlayerView, dt: number, moving: boolean): boolean {
    const arms = view.carryArms;
    const carry = arms ? CRADLE_SHEET : CARRY_SHEETS[view.character.id];
    const capable = arms ? view.character.id === CRADLE_CARRIER_ID : !!carry;
    const want = capable && view.carrying !== "" && !view.bedId && !view.seatId;
    if (view.carryActive && (!want || view.carryActiveArms !== arms)) this.stopCarry(view);
    if (!want) return false;
    if (!view.carryActive) {
      view.carryActive = true;
      view.carryActiveArms = arms;
      view.carryClock = 0;
      view.carryWalk = 0;
      view.sprite
        .setTexture(arms ? cradleKey() : carryKey(view.character.id), 0)
        .setOrigin(0.5, carry.feetRow / carry.frameHeight)
        .setScale(CHARACTER_BODY_PX / carry.bodyHeight);
      view.sprite.y = FEET_Y;
      view.nameLabel.setY(HEAD_Y - 8 - CARRY_NAME_LIFT);
    } else {
      view.carryClock += dt;
    }
    if (moving) view.carryWalk += dt;
    view.sprite.setFlipX(view.direction === "right");
    view.sprite.setFrame((arms ? cradleFrame : carryFrame)(view.carryClock, moving, view.carryWalk));
    return true;
  }

  private stopCarry(view: PlayerView) {
    view.carryActive = false;
    view.carryActiveArms = false;
    view.carryClock = 0;
    view.carryWalk = 0;
    view.sprite.setFlipX(false);
    view.nameLabel.setY(HEAD_Y - 8);
    this.restoreWalkSprite(view);
  }

  private stopDance(view: PlayerView) {
    view.danceActive = false;
    view.danceClock = 0;
    this.restoreWalkSprite(view);
  }

  private stopTantrum(view: PlayerView) {
    view.tantrumActive = false;
    view.tantrumClock = 0;
    this.restoreWalkSprite(view);
  }

  private stopSleep(view: PlayerView) {
    view.sleepActive = false;
    view.sleepClock = 0;
    this.restoreWalkSprite(view);
  }

  /** Back to the walk sheet: texture, origin, scale and the standing frame of the current facing. */
  private restoreWalkSprite(view: PlayerView) {
    const { character, sprite } = view;
    sprite
      .setTexture(characterKey(character.id), character.standColumn)
      .setOrigin(0.5, character.feetRow / character.frameHeight)
      .setScale(CHARACTER_BODY_PX / character.bodyHeight);
    this.setCharacterFrame(view, character.standColumn);
  }

  private applyHeldItem(view: PlayerView, item: string) {
    const has = item !== EMPTY_HAND;
    view.heldCup.setItem(item);
    view.heldLabel.setVisible(has);
    if (has) view.heldLabel.setText(describeAnyItem(item));
  }

  /** Show `action`'s tool on the player's hand; a new action swaps the tool and restarts the timer. */
  private showFarmTool(view: PlayerView, action: FarmToolAction) {
    view.farmToolAction = action;
    view.farmToolUntil = performance.now() + FARM_TOOL_SECONDS * 1000;
    // The tool's long edge is fixed (the short side follows the image's own ratio).
    view.farmTool
      .setTexture(farmToolTextureKey(action))
      .setScale(FARM_TOOL_LONG_EDGE_PX / Math.max(view.farmTool.width, view.farmTool.height));
    this.placeFarmTool(view);
    view.farmTool.setVisible(true);
  }

  /** Keep the shown tool at the hand: follow the facing (the artwork faces right, flip on left). */
  private placeFarmTool(view: PlayerView) {
    const place = FARM_TOOL_PLACEMENT[view.direction] ?? FARM_TOOL_PLACEMENT.down;
    view.farmTool.setPosition(place.x, place.y).setFlipX(place.flip);
  }

  /** Hide the tool once it expires or its player leaves the garden; otherwise follow the facing. */
  private updateFarmTool(view: PlayerView) {
    if (view.farmToolAction === "") return;
    if (performance.now() >= view.farmToolUntil || areaOf(view.container) !== "farm") {
      view.farmToolAction = "";
      view.farmTool.setVisible(false);
      return;
    }
    this.placeFarmTool(view);
  }

  /**
   * Hold the umbrella while it rains and the player is outdoors, standing or walking. A carrier (piggyback or
   * cradle) draws the pair in one sprite, so the umbrella is on the carrier's view but over the rider's head; the
   * carried player's own view is hidden and has none. Runs every frame for every view.
   */
  private syncUmbrella(view: PlayerView) {
    const raining = !!this.room && isRaining(this.room.state.weatherSlot);
    const busy =
      view.danceActive || view.tantrumActive || view.sleepActive || view.hugActive || view.hugHidden || view.kissActive ||
      view.kissHidden || view.sitActive || !!view.bedId || !!view.seatId;
    const carrying = view.carrying !== "";
    const want =
      raining && !busy && !view.carriedBy && (!carrying || view.carryActive) && areaOf(view.container) !== "shop" && areaOf(view.container) !== "restaurant" && areaOf(view.container) !== "house";
    const mode: UmbrellaMode | "" = !want ? "" : view.carryActive ? (view.carryActiveArms ? "cradle" : "carry") : "stand";
    const baseNameY = HEAD_Y - 8 - (view.carryActive ? CARRY_NAME_LIFT : 0);
    if (mode === "") {
      if (view.umbrellaMode !== "") {
        view.umbrella.setVisible(false);
        view.umbrellaMode = "";
        view.nameLabel.setY(baseNameY);
      }
      return;
    }
    const place = UMBRELLA_PLACEMENT[mode];
    // The carry and cradle sheets face left (rider on the right) and are flipped when facing right.
    const side = view.direction === "right" ? -1 : 1;
    view.umbrella.setPosition(place.dx * side, place.y).setVisible(true);
    view.umbrellaMode = mode;
    view.nameLabel.setY(baseNameY - place.nameLift);
  }

  private updateShiftText(state: BobaShopState) {
    // At the pond and in the garden their own panels own the top-right HUD; in the house there are no shifts. Hide the shift status.
    const visible = !((this.area === "pond" || this.area === "farm" || this.area === "house") && state.phase !== GamePhase.Playing);
    if (this.shiftText.visible !== visible) this.shiftText.setVisible(visible);
    let text: string;
    let color: string;
    if (state.phase === GamePhase.Playing) {
      const t = Math.ceil(state.shiftTimeLeft);
      const mmss = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
      const rate = comboBonusRate(state.combo);
      const combo = state.combo >= 2 ? `  🔥x${state.combo}${rate > 0 ? ` +${Math.round(rate * 100)}%` : ""}` : "";
      text = `⏱ ${mmss}${combo}`;
      color = t <= 30 ? "#e63946" : "#3d2c29";
    } else {
      text = state.phase === GamePhase.Ended ? "Hết ca" : "Chưa mở ca";
      color = "#6b5b57";
    }
    if (this.shiftText.text !== text) this.shiftText.setText(text);
    if (this.shiftText.style.color !== color) this.shiftText.setColor(color);
  }

  private setStationHighlight(id?: string) {
    if (id === this.highlightedStationId) return;
    if (this.highlightedStationId) this.stations.get(this.highlightedStationId)?.highlight.setVisible(false);
    if (id) this.stations.get(id)?.highlight.setVisible(true);
    this.highlightedStationId = id;
  }

  private applyStationItem(view: StationView, item: string, progress: number, overflow: number) {
    view.itemCup.setItem(item);
    const showProgress = progress > 0 && progress < 1;
    // Ready cup on a machine: the bar turns red and shrinks until the cup spills.
    const spilling = item !== EMPTY_HAND && progress >= 1 && overflow > 0;
    view.progressBar.width = showProgress
      ? view.progressMaxWidth * progress
      : spilling
        ? view.progressMaxWidth * (1 - overflow)
        : 0;
    view.progressBar.setFillStyle(spilling ? 0xe63946 : 0x2a9d8f);
    if (view.def.type === StationType.Counter) {
      // Counters: show what's on it so the teammate knows what to pick up.
      view.readyLabel.setVisible(item !== EMPTY_HAND);
      if (item !== EMPTY_HAND) view.readyLabel.setText(describeAnyItem(item)).setBackgroundColor("#6d4c41");
      return;
    }
    if (view.def.type === StationType.Cooker) {
      // Restaurant cookers: done (and burning on hot ones if left too long, see BURN_SECONDS), or burnt.
      const done = item !== EMPTY_HAND && progress >= 1;
      view.readyLabel.setVisible(done);
      if (item === BURNT_ITEM) view.readyLabel.setText("🔥 Cháy rồi! Đem bỏ đi").setBackgroundColor("#3d2c29");
      else if (overflow >= 0.5) view.readyLabel.setText("⚠ Sắp cháy! Lấy ngay").setBackgroundColor("#e63946");
      else view.readyLabel.setText(`Xong: ${describeAnyItem(item)}`).setBackgroundColor("#2a9d8f");
      return;
    }
    // Timed machines: cup finished and waiting to be picked up.
    view.readyLabel.setVisible(view.def.type === StationType.Machine && item !== EMPTY_HAND && progress >= 1);
    // It spills if left too long (see MACHINE_OVERFLOW_SECONDS).
    if (overflow >= 0.5) view.readyLabel.setText("⚠ Sắp tràn! Lấy ngay").setBackgroundColor("#e63946");
    else view.readyLabel.setText(READY_TEXT).setBackgroundColor("#2a9d8f");
  }

  /** Highlight the nearest station (or table with waiting customers) and preview what the action key/button would do there. */
  private updateStationHighlight() {
    const room = this.room;
    const local = room ? this.players.get(room.sessionId) : undefined;
    // The first state patch may not have arrived yet during the first frames.
    const state = room?.state;

    // At the pond there are no stations: the action key works the rod instead.
    if (this.area === "pond") {
      const hookState = state?.players?.get(room!.sessionId)?.hookState ?? "";
      const label =
        hookState === ""
          ? "🎣 Thả câu"
          : hookState === "drop"
            ? "↩ Thu lưỡi"
            : hookState === "rise"
              ? "↩ Đang thu"
              : "🎣 Giữ để kéo";
      this.setStationHighlight();
      this.tableHighlight.setVisible(false);
      const key = `pond|${label}`;
      if (key === this.lastActionKey) return;
      this.lastActionKey = key;
      this.touch?.setAction(label);
      this.actionHint.setText(`[Space] ${label}`).setColor("#2a9d8f").setVisible(!this.touch);
      return;
    }

    // In the garden the farm panel owns every action: no stations, no tables, no hint keys.
    if (this.area === "farm") {
      this.setStationHighlight();
      this.tableHighlight.setVisible(false);
      if (this.lastActionKey === "farm") return;
      this.lastActionKey = "farm";
      this.touch?.setAction("🥕");
      this.actionHint.setVisible(false);
      return;
    }

    const tables = state?.orders && state.decorations ? tablesWaiting(state.decorations, state.orders) : [];
    // Beds and seats go through every built cell: often enough for the outline, not on every frame.
    if (this.spotsTick.due(this.game.loop.delta / 1000, 10)) {
      this.beds = state?.decorations ? bedSpots(state.decorations, state.tiles?.entries()) : [];
      this.seats = state?.decorations ? seatSpots(state.decorations, state.tiles?.entries(), this.tileRotations) : [];
    }
    const { beds } = this;
    // Indoor seats are locked during a shift: no outline, no sit hint (isPlayerSeatEnabled). Yard prop seats stay open.
    const seats = state ? this.seats.filter((s) => isPlayerSeatEnabled(s, state.phase)) : [];
    // In bed or on a chair the action key only gets up: nothing to highlight.
    const target =
      local && !local.bedId && !local.seatId ? findInteractTarget(local.container, tables, beds, this.localDirection, seats) : undefined;
    const def = target?.type === "station" ? target.def : undefined;
    this.setStationHighlight(def?.id);
    const piece =
      target?.type === "table" ? target.table : target?.type === "bed" ? target.bed : target?.type === "seat" ? target.seat : undefined;
    const tableBox = piece && footprintBox(piece);
    this.tableHighlight.setVisible(!!tableBox);
    if (piece && tableBox) {
      // The art rises above its footprint: outline the whole piece. Beds and seats (indoor and yard
      // prop seats alike) are measured at their real art height instead of a fixed box.
      const artHeight =
        target?.type === "bed" || target?.type === "seat" ? (getDecorationDef(piece.kind)?.imageHeight ?? 52) : 52;
      const top = tableBox.bottom - Math.max(artHeight, tableBox.bottom - tableBox.top);
      this.tableHighlight
        .setPosition((tableBox.left + tableBox.right) / 2, (top + tableBox.bottom) / 2)
        .setSize(tableBox.right - tableBox.left + 12, tableBox.bottom - top + 8)
        .setDepth(tableBox.bottom);
      this.tableHighlight.updateDisplayOrigin();
    }

    let label: string | null = null;
    let reason = "";
    const player = state?.players?.get(room!.sessionId);
    const station = def && state?.stations?.get(def.id);
    if (player?.bedId) {
      label = GET_UP_LABEL;
    } else if (player?.seatId) {
      label = STAND_UP_LABEL;
    } else if (player && target?.type === "bed") {
      let occupied = false;
      state!.players.forEach((p) => (occupied ||= p.bedId === target.bed.id));
      const plan = planLieDown({ held: player.heldItem, occupied });
      if (plan.ok) label = plan.label;
      else reason = plan.reason;
    } else if (player && target?.type === "seat") {
      // Same rule as the server: full when every place (bath tub: two) has someone else on it.
      let sitters = 0;
      state!.players.forEach((p, id) => {
        if (id !== room!.sessionId && p.seatId === target.seat.id) sitters++;
      });
      const places = target.seat.slots.length;
      const plan = planSit({ held: player.heldItem, occupied: sitters >= places, soak: places >= 2 });
      if (plan.ok) label = plan.label;
      else reason = plan.reason;
    } else if (room && state?.orders && player && target?.type === "table") {
      const plan = planServeTable({ phase: state.phase, held: player.heldItem, orderedDrinkIds: pendingDrinksAt(state.orders, target.table.id) });
      if (plan.ok) label = plan.label;
      else reason = plan.reason;
    } else if (room && state?.orders && def && station && player) {
      const plan = planInteraction(def, {
        phase: state.phase,
        held: player.heldItem,
        stationItem: station.item,
        stationProgress: station.progress,
        orderedDrinkIds: pendingDrinksAt(state.orders, ""),
        seatedDrinkIds: pendingOrderDrinkIds(state.orders),
      });
      if (plan.ok) label = plan.label;
      else reason = plan.reason;
    }

    // Only touch the game objects when the preview actually changes.
    const key = `${label}|${reason}`;
    if (key === this.lastActionKey) return;
    this.lastActionKey = key;

    this.touch?.setAction(label);
    if (label) this.actionHint.setText(`[Space] ${label}`).setColor("#2a9d8f");
    else this.actionHint.setText(reason).setColor("#8a7a76");
    this.actionHint.setVisible(!this.touch && this.actionHint.text !== "");
  }

  private updateStatus() {
    if (!this.room) return;
    const count = this.players.size;
    const venue = this.room.state.venue ? getVenue(this.room.state.venue) : undefined;
    const text =
      count >= 2 ? (venue?.id === "restaurant" ? "Đủ 2 người, cùng nấu ăn nào!" : "Đủ 2 người, cùng làm trà sữa nào!") : "";
    if (text === this.statusText.text) return;
    this.statusText.setText(text);
    clearTimeout(this.statusTimer);
    this.statusTimer = text
      ? setTimeout(() => {
          this.statusTimer = undefined;
          this.showStatus();
        }, STATUS_SHOW_MS)
      : undefined;
    this.showStatus();
  }

  /** The corner message shows only while it is fresh, never as an empty tag, and not over the garden. */
  private showStatus() {
    this.statusText.setVisible(!!this.statusTimer && this.area !== "farm");
  }

  private toast(message: string, color: string, holdMs = 1200) {
    this.tweens.killTweensOf(this.toastText);
    if (COMPACT.matches) {
      // Phones: the DOM row (profile chip, weather) lies over the top of the canvas, so the toast goes under it.
      const cssPx = this.scale.gameSize.width / this.scale.displaySize.width;
      this.toastText.setY(HUD_ROW_BOTTOM_CSS * cssPx).setWordWrapWidth(WORLD_WIDTH - 60).setBackgroundColor("#fdf6ece6").setPadding(6, 2);
    } else {
      // Centred, so the wider of its two neighbours (money, clock) decides how wide it may be.
      const side = Math.max(this.moneyText.getBounds().right, WORLD_WIDTH - this.shiftText.getBounds().left);
      this.toastText.setY(20).setWordWrapWidth(WORLD_WIDTH - 2 * (side + 12)).setBackgroundColor("").setPadding(0);
    }
    this.toastText.setText(message).setColor(color).setAlpha(1);
    this.tweens.add({ targets: this.toastText, alpha: 0, delay: holdMs, duration: 400 });
  }
}
