import Phaser from "phaser";
import { Callbacks, type Room } from "@colyseus/sdk";
import {
  EMPTY_HAND,
  FARM,
  FARM_TOOL_ACTIONS,
  GamePhase,
  StationType,
  Messages,
  LIVESTOCK,
  MINIGAME,
  MINIGAME_ENTER_ZONE,
  POND,
  POSITION_SEND_INTERVAL_MS,
  ALL_STATIONS,
  BURNT_ITEM,
  OUTDOOR,
  PROCESSES,
  HOUSE,
  HOUSE_ZOOM,
  RESTAURANT,
  ServerEvents,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  directionFromInput,
  areaOf,
  hasMiniGames,
  houseRoomAt,
  houseList,
  housesOf,
  samePlace,
  SMALL_HOUSE_ROOM,
  type HouseRoom,
  miniGameGateViewShift,
  isRaining,
  doorAt,
  inRect,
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
  HUG_GAP,
  KISS_GAP,
  type DeliveredEvent,
  type FarmToolAction,
  type FarmToolUsedEvent,
  type MiniGameNews,
  type NoticeEvent,
  levelFromExp,
  type MachineOverflowEvent,
  type OrderExpiredEvent,
  type Area,
  type Direction,
  type Rect,
  type StationDef,
  formatMoney,
  formatMoneyFull,
  PLAYER_COLORS,
} from "@boba/shared";
import { isTestMode, type CanvasUiInfo, type FrameStats, type MapFrameStats, type PlayerRenderInfo } from "../testHook";
import { isPageRotated, layoutRect } from "../forceLandscape";
import { KeyboardState } from "../input/KeyboardState";
import { SCREEN_UI, TouchControls, isTouchDevice } from "../input/TouchControls";
import { DECOR_ROTATE, PALETTE_DRAG_START, type PaletteDragStart } from "../ui/DecorPanel";
import { BUILD_ROTATE } from "../ui/BuildPanel";
import { HOUSE_WALL_TOOL, pickHouseWallTool } from "../ui/houseWallTool";
import { MONEY_FULL_MS } from "../ui/money";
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
import { CustomerController, type GuestRenderInfo } from "./CustomerController";
import { YardView, preloadBuildTextures } from "./YardView";
import { PondView, preloadPondTextures } from "./PondView";
import { LightView, type LightRenderInfo } from "./LightView";
import { PlayerBody, type BodyAction } from "../fashion/playerView";
import { fashionComposer } from "../fashion/sceneFashion";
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
import { LivestockView, type LivestockRenderInfo } from "./LivestockView";
import { RestaurantView, addExitMat } from "./RestaurantView";
import { addSceneArt, cutSceneArt, isSceneArt, preloadSceneArt } from "./sceneArt";
import { STATION_ART_RISE, counterArt, tableArt, type StationBodyInfo } from "./stationArt";
import { BuildController } from "./BuildController";
import { HouseView, ZoomedView, houseViewBox, sameHouseRoom, worldToScreen, type HouseRenderInfo } from "./HouseView";
import { HouseWallBuilder } from "./HouseWallBuilder";
import { HouseWallView } from "./HouseWallView";
import { cullOffscreen } from "./offscreen";
import { MiniGameView, type MiniGameRenderInfo } from "./MiniGameView";
import { REMOTE_INTERP_DELAY_MS, positionAt, pushSample, type PositionSample } from "./remoteMotion";
import { NoelView } from "../noel/NoelView";
import { TetView } from "../tet/TetView";
import { GiftBoxes } from "../noel/GiftBoxes";
import { CHARACTER_BODY_PX, FEET_Y, WALK_GRACE_S } from "./characterArt";
import { BELOW, SHORT_NAME_WIDTH, arrangeNames, shortenName, type HudBox, type NameBox } from "./nameRows";

import type { BobaShopState, Player } from "@boba/shared/schema";
import { Ticker, countDrawing, countRedraws, gfx, graphicsStats, onGraphicsChange, type GraphicsStats } from "../graphics";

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
/** Money at the top left of the canvas: 2 px up-left of (16, 12), the outline pushes the glyphs in by half its width. */
const MONEY_X = 14;
const MONEY_Y = 10;
const TOAST_Y = 20;
/** The restaurant's sign board ends here (px under the top of the view). */
const RESTAURANT_SIGN_BOTTOM = 62;
/** Its left edge on the screen while the view is slid to the right wall. */
const RESTAURANT_SIGN_LEFT = 330;
/** The restaurant is wider than the view: it is shown from this far in, so that both walls lose the same. */
const RESTAURANT_VIEW_INSET = (RESTAURANT.width - WORLD_WIDTH) / 2;
/** Nearer than this to a side wall of the restaurant, the view moves along with the player. */
const RESTAURANT_WALL_NEAR = RESTAURANT_VIEW_INSET + 24;
/** `x` moved as little as needed for something `width` wide to stay inside the usual view of the restaurant. */
const insideRestaurantView = (x: number, width: number, margin: number): number =>
  Phaser.Math.Clamp(x, RESTAURANT.x + RESTAURANT_VIEW_INSET + margin + width / 2, RESTAURANT.x + RESTAURANT.width - RESTAURANT_VIEW_INSET - margin - width / 2);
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
/** game.events event from the scene: payload = true when the local player steps onto the mini game gate's doormat, false once they are away from it. */
export const MINIGAME_GATE_EVENT = "minigame-gate";
/** Shuffling about this close to the doormat (px) keeps the list of games open (the server takes invites from a little further). */
const MINIGAME_GATE_SLACK = 50;
/** game.events event from the scene's loader: payload = progress 0..1 (T146 loading overlay). */
export const LOAD_PROGRESS_EVENT = "load-progress";
/** game.events event from the scene: `create()` finished, the first frame is built (T146 hides the loading overlay). */
export const SCENE_READY_EVENT = "scene-ready";
/** game.events event from the scene: the local player clicked another player's character; payload = that player's sessionId. */
export const PLAYER_PROFILE_EVENT = "player-profile";
/** Clickable box around another player's body (T129): width and extra margin above the head / below the feet. */
const PROFILE_HIT_WIDTH = 50;
const PROFILE_HIT_MARGIN = 10;
/** Top of the clickable box: the head without a hat, from the feet. */
const PROFILE_HIT_HEIGHT = 68;
/** A name's centre over the head (or hat). */
const NAME_GAP = 8;
/** Share of the way to its row a name goes per second (see placeNames). */
const NAME_LIFT_SPEED = 14;
/** Names of people standing close keep off these. They move seldom: measured again after NAME_HUD_MS. */
const NAME_HUD = [".profile-button", ".weather-hud", ".fishing-hud", ".chat-hud-btn"];
const NAME_HUD_MS = 500;
/** The corner message ("Có 2 người...") goes away after this long: it lies over the restaurant's shelves. */
const STATUS_SHOW_MS = 4000;
/** Don't send UseDoor again while waiting for the server's teleport. */
const DOOR_RESEND_MS = 700;
/** Fade in after walking through the house's door. */
const DOOR_FADE_MS = 220;
/** Don't send LeaveBed again while waiting for the server to get us up. */
const LEAVE_BED_RESEND_MS = 500;
/** Don't send LeaveSeat again while waiting for the server to stand us up. */
const LEAVE_SEAT_RESEND_MS = 500;

export interface ShopSceneData {
  room: Room<BobaShopState>;
}

interface PlayerView {
  container: Phaser.GameObjects.Container;
  /** The figure itself: clothes, poses, and the partner too while carrying, cradling, hugging or kissing. */
  body: PlayerBody;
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
  /** Facing while seated, fixed when the player sat down ("up" turns to "down": seats face the viewer). */
  sitDirection: string;
  heldCup: CupView;
  heldLabel: Phaser.GameObjects.Text;
  nameLabel: Phaser.GameObjects.Text;
  /** The name as it reads with enough room, and with "…" where people stand close; measured for `nameFont`. */
  fullName: string;
  shortName: string;
  nameFont: string;
  nameBox: NameBox;
  /** How far the name is moved up right now (px, < 0: down), on its way to `nameBox.row`. */
  nameLift: number;
  // Remote players: timestamped server positions for buffered interpolation.
  samples: PositionSample[];
  // Last Player.teleportSeq applied to this view (a change means "snap, don't interpolate").
  teleportSeq: number;
  isLocal: boolean;
  direction: string;
  // Walk animation.
  lastX: number;
  lastY: number;
  walkPhase: number;
  /** Seconds since the drawn position last moved (> 0.3 px); the walk pose holds until WALK_GRACE_S. */
  idleFor: number;
  /** Player.hookState as last synced ("" = no hook in the water). */
  hookState: string;
  /** Whether animateWalk drew the walking pose this frame (after the grace period). */
  moving: boolean;
  /** Player.dancing as last synced from the server. */
  dancing: boolean;
  /** Player.tantrum as last synced from the server. */
  tantrum: boolean;
  /** Player.sleeping as last synced from the server. */
  sleeping: boolean;
  /** Player.carrying as last synced: sessionId of the player on this player's back ("" = none). */
  carrying: string;
  /** Player.carryArms as last synced: this player holds the other one in the arms (cradle) instead of on the back. */
  carryArms: boolean;
  /** Player.carriedBy as last synced: sessionId of the carrier ("" = walking). While set, this view is hidden and follows the carrier. */
  carriedBy: string;
  /** Whether the body shows this player with the carried one on the back or in the arms. */
  carryActive: boolean;
  /** This view's own sessionId (the hug anchor is the smaller sessionId of the pair). */
  sessionId: string;
  /** Player.hugWith as last synced: sessionId of the player hugged ("" = not hugging). */
  hugWith: string;
  /** Player.kissWith as last synced: sessionId of the player kissed ("" = not kissing). */
  kissWith: string;
  /** This player is drawn by the partner's body (carried, or the other half of a hug or kiss). */
  drawnByOther: boolean;
  /** In a mini game: moved and posed by MiniGameView. */
  inMiniGame: boolean;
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
 * The held tool's centre from the hands, per facing. The artwork faces right, so looking left flips it; from behind it
 * is lifted to show over the shoulder.
 */
const FARM_TOOL_PLACEMENT: Record<string, { x: number; y: number; flip: boolean }> = {
  down: { x: 12, y: -4, flip: false },
  up: { x: 14, y: -14, flip: false },
  left: { x: -6, y: -6, flip: true },
  right: { x: 6, y: -6, flip: false },
};


/** Picture of an ingredient for the staff thought bubble (the one on its machine), as high as it is shown there. */
const BUBBLE_ICON_PX = 36;
const staffBubbleIcon = (id: string): StaffBubbleIcon | undefined => {
  const art = id === "green_tea" ? "ingredient-black_tea" : `ingredient-${id}`; // both teas show the same leaves
  return isSceneArt(art) ? { art, height: BUBBLE_ICON_PX } : undefined;
};

/** On-screen cup heights: sitting on a station / carried in the hands. */
const STATION_CUP_HEIGHT = 32;
const HELD_CUP_HEIGHT = 20;
/** The held item stands this far below the hands' centre. */
const CUP_BELOW_HANDS = 12;
/** Restaurant stations: smaller items so the station art stays visible around them. */
const KITCHEN_STATION_ITEM_HEIGHT = 22;
/** Progress bar inset from the station's visible edges (images have a thicker dark border). */
const BAR_INSET = { x: 9, bottom: 11 };

interface StationView {
  def: StationDef;
  body: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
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
  /** Used again in every frame by placeNames. */
  private readonly nameBoxes: NameBox[] = [];
  private readonly viewBounds = new Phaser.Geom.Rectangle();
  /** The HUD over the canvas where names may go, in canvas px and (every frame) in world px. */
  private nameHud: { at: number; canvas: HudBox[]; world: HudBox[] } = { at: -Infinity, canvas: [], world: [] };
  private readonly nameView = { top: 0, hud: this.nameHud.world };
  private namePen?: CanvasRenderingContext2D;
  private stations = new Map<string, StationView>();
  /** Station label texts by id; counters have no label, so they never get an entry. */
  private readonly stationLabels = new Map<string, Phaser.GameObjects.Text>();
  /** Doormats at the bottom edge of the shop and the restaurant, grown to hold their label (see fitExitMats). */
  private exitMats: { mat: Phaser.GameObjects.Image; width: number; label: Phaser.GameObjects.Text; bottom: number }[] = [];
  /** "Ra sân" in the house. */
  private houseExit?: Phaser.GameObjects.Text;
  /** The house's room we are in, or were in last: its "Ra sân" lies there. */
  private houseRoom = SMALL_HOUSE_ROOM;
  /** The house's room is seen closer than the other places. */
  private zoomed?: ZoomedView;
  /** Texts sized with `fs` (design size in `px`), resized with the canvas; `bottom` = lowest world y they may reach. */
  private readonly sizedTexts = new Map<Phaser.GameObjects.Text, { px: number; y: number; bottom?: number }>();
  private decor?: DecorController;
  private customers?: CustomerController;
  private yard?: YardView;
  private houseView?: HouseView;
  /** Partition walls in the house we are in, and drawing them. */
  private houseWalls?: HouseWallView;
  private wallBuilder?: HouseWallBuilder;
  private petCare?: PetCare;
  /** True from create() until the background load of the rest of the decor catalog has finished (T146). */
  private decorLoadPending = false;
  private pond?: PondView;
  private farmView?: FarmView;
  private livestockView?: LivestockView;
  private staffView?: StaffView;
  private weatherView?: WeatherView;
  private lightView?: LightView;
  private chefView?: StaffView;
  private build?: BuildController;
  /** Area the camera currently shows (undefined until the local player exists). */
  private area?: Area;
  /** At the mini game gate since stepping onto its doormat (MINIGAME_GATE_EVENT). */
  private atMiniGameGate = false;
  /** Made when the first game starts. */
  private miniGame?: MiniGameView;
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
  /** Decorate mode on: the same button, in a house's large room. */
  private decorating = false;
  private buildToggle?: Phaser.GameObjects.Text;

  private keys!: KeyboardState;
  private touch?: TouchControls;
  private actionHint!: Phaser.GameObjects.Text;
  private lastActionKey = "";
  /** Takes the hint away in a mini game, where it covers part of the course. */
  private hintFade?: Phaser.Tweens.Tween;
  private readonly spotsTick = new Ticker();
  private beds: ReturnType<typeof bedSpots> = [];
  private seats: ReturnType<typeof seatSpots> = [];
  private highlightedStationId?: string;
  /** Last Reel { holding } we sent (the pond sends it only when the hold changes). */
  private lastReelHeld = false;
  private lastSent = { x: NaN, y: NaN, direction: "", at: 0 };
  private localDirection: Direction = "down";

  private moneyText!: Phaser.GameObjects.Text;
  private money = 0;
  /** The mouse is on the money / it was just tapped: every digit is shown. */
  private moneyHover = false;
  private moneyTap?: Phaser.Time.TimerEvent;
  /** Where the shortened money lies: written in full it may move, and the mouse must not lose it by that. */
  private readonly moneyZone = new Phaser.Geom.Rectangle();
  /** Left edge of the restaurant's view (see updateRestaurantView). */
  private restaurantViewX = Number.NaN;
  private shiftText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  /** Real time, not the scene's clock: that one runs slow while a phone drops frames. */
  private statusTimer?: ReturnType<typeof setTimeout>;
  private toastText!: Phaser.GameObjects.Text;

  constructor() {
    super("ShopScene");
  }

  preload() {
    fashionComposer(); // starts loading the default clothes, so people are dressed right away
    this.load.on(Phaser.Loader.Events.PROGRESS, (p: number) => this.game.events.emit(LOAD_PROGRESS_EVENT, p));
    // Custom furniture art is served by the game server, possibly another origin in dev: allow CORS loads.
    if (DECORATION_CATALOG.some((d) => d.image && new URL(d.image, location.href).origin !== location.origin)) {
      this.load.crossOrigin = "anonymous";
    }
    preloadSceneArt(this);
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
    for (const action of FARM_TOOL_ACTIONS) this.textures.get(farmToolTextureKey(action)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.textures.get(UMBRELLA_TEXTURE_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);

    cutSceneArt(this);
    this.drawRoom();
    this.exitMats = [];
    this.drawExit(SHOP_EXIT_ZONE);
    this.houseRoom = SMALL_HOUSE_ROOM;
    this.houseExit = this.drawExit(this.houseRoom.exit);
    // It creates its texts through this callback, in order: pair them up so they follow the canvas size too.
    const restaurantPx: number[] = [];
    const drawnBefore = this.children.length;
    const restaurant = new RestaurantView(this, (px) => (restaurantPx.push(px), fs(px)));
    const restaurantBottom = RESTAURANT.y + RESTAURANT.height;
    this.children.list
      .slice(drawnBefore)
      .filter((o): o is Phaser.GameObjects.Text => o instanceof Phaser.GameObjects.Text)
      .forEach((text, i) => this.sized(restaurantPx[i], text, restaurantBottom));
    this.exitMats.push({ ...restaurant.exitMat, width: restaurant.exitMat.mat.displayWidth, bottom: restaurantBottom });
    this.createStations();
    this.createHud();
    this.zoomed = new ZoomedView(this);
    const offGraphics = onGraphicsChange(() => this.fitCloseTexts());
    // Leaving a room destroys the game: a stopped scene tells SHUTDOWN, one still loading only DESTROY.
    const { SHUTDOWN, DESTROY } = Phaser.Scenes.Events;
    for (const event of [SHUTDOWN, DESTROY]) this.events.once(event, offGraphics);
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
    // `areaChanged`: the button stays on and only the panel changes (into a house, out to the yard): whoever walked goes on.
    const onDecorateMode = (enabled: boolean, areaChanged = false) => {
      this.decorating = enabled;
      if (!areaChanged) this.buildWalking = false;
      if (!enabled && this.wallBuilder?.picked) pickHouseWallTool(""); // nothing is picked the next time
      this.applyBuildInput();
    };
    const onPaletteDrag = (e: PaletteDragStart) => {
      this.buildNow();
      if (this.wallBuilder?.picked) pickHouseWallTool(""); // the piece takes over
      this.decor?.startPaletteDrag(e);
    };
    /** A wall, the door or the eraser was picked (or dropped) for the inside of the house. */
    const onHouseWallTool = (e: Event) => {
      this.wallBuilder?.setTool((e as CustomEvent<string>).detail);
      if (this.wallBuilder?.picked) this.buildWalking = false; // on a phone it means "build now"
      this.applyBuildInput();
    };
    const onRotate = () => this.decor?.rotate();
    const onBuildRotate = () => this.build?.rotate();
    const onBuildMode = (enabled: boolean, areaChanged = false) => {
      this.building = enabled;
      this.yard?.setBuilding(enabled);
      if (!areaChanged) this.buildWalking = false;
      this.applyBuildInput();
    };
    const onBuildTool = (tool: string) => {
      this.build?.setTool(tool);
      // A prop made from catalog furniture may still be loading in the background: fetch it, the ghost shows on the next move.
      const decorKind = getBuildTile(tool)?.decor;
      if (decorKind) ensureDecorTextures(this, decorKind, () => this.yard?.refreshProps());
      // Picking a material on a phone means "build now".
      if (this.building) this.buildNow();
    };
    this.game.events.on(DECORATE_MODE_EVENT, onDecorateMode);
    this.game.events.on(PALETTE_DRAG_START, onPaletteDrag);
    this.game.events.on(DECOR_ROTATE, onRotate);
    this.game.events.on(BUILD_ROTATE, onBuildRotate);
    this.game.events.on(BUILD_MODE_EVENT, onBuildMode);
    this.game.events.on(BUILD_TOOL_EVENT, onBuildTool);
    window.addEventListener(HOUSE_WALL_TOOL, onHouseWallTool);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off(DECORATE_MODE_EVENT, onDecorateMode);
      this.game.events.off(PALETTE_DRAG_START, onPaletteDrag);
      this.game.events.off(DECOR_ROTATE, onRotate);
      this.game.events.off(BUILD_ROTATE, onBuildRotate);
      this.game.events.off(BUILD_MODE_EVENT, onBuildMode);
      this.game.events.off(BUILD_TOOL_EVENT, onBuildTool);
      window.removeEventListener(HOUSE_WALL_TOOL, onHouseWallTool);
      this.wallBuilder?.destroy();
      this.houseWalls?.destroy();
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
    // The room outlives the scene: it goes on sending until the server has closed it, and drawing on destroyed texts
    // throws. Everything listened to here is let go with the scene; by what it belongs to, dropped when that goes.
    const listening = new Map<string, (() => void)[]>();
    const keep = (of: string, ...offs: (() => void)[]) => void listening.set(of, [...(listening.get(of) ?? []), ...offs]);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const offs of listening.values()) for (const off of offs) off();
      listening.clear();
    });

    // The yard outside the shop and building on it.
    this.yard = new YardView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.houseView = new HouseView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.houseWalls = new HouseWallView(this, room);
    this.wallBuilder = new HouseWallBuilder(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    this.build = new BuildController(this, room);
    // Noel gift boxes and Tet envelopes in the yard (self-contained, see client/src/noel/GiftBoxes.ts).
    new GiftBoxes(this, room, (text, color) => this.toast(text, color, 2500));
    // The fishing pond's interior (fish + hook lines), drawn from the synced state; the rod and
    // line follow each player's rendered position so they don't lag a patch behind the walking angler.
    this.pond = new PondView(
      this,
      room,
      (id) => {
        const view = this.players.get(id);
        return view ? { x: view.container.x, y: view.container.y, hand: view.body.hand } : undefined;
      },
      (px, text) => this.sized(px / FONT_SCALE, text),
    );
    // The garden's interior (plots, pots, crops, pests, automation), redrawn from state.farm.
    this.farmView = new FarmView(this, room, (px, text) => this.sized(px / FONT_SCALE, text));
    // The livestock farm: herd, workers and truck, redrawn from state.livestock (see LivestockView).
    this.livestockView = new LivestockView(
      this,
      room,
      (px, text) => this.sized(px / FONT_SCALE, text),
      () => this.players.get(room.sessionId)?.container,
      (reason) => this.toast(reason, "#e63946"),
    );
    this.staffView = new StaffView(this, room, "tea", staffBubbleIcon);
    this.chefView = new StaffView(this, room, "chef", staffBubbleIcon);
    // Global weather overlay (T139): colour tint and particles, driven by state.weatherSlot.
    this.weatherView = new WeatherView(this);
    // Night glow of lamps (visual only): Decorate pieces (DecorController) plus Build lamp props (YardView).
    // Only the lamps of the area on screen: the others are hidden with their furniture.
    this.lightView = new LightView(this, () =>
      [...(this.decor?.lightSources() ?? []), ...(this.yard?.lightSources() ?? []), ...(this.livestockView?.lightSources() ?? [])].filter((l) => this.isHere(l)),
    );

    // Noel decorations over every area while the event is on (self-contained, see client/src/noel).
    new NoelView(this, room);
    // The same for Tet (client/src/tet).
    new TetView(this, room);

    keep("room", $.onAdd("players", (player, sessionId) => {
      const view = this.createPlayerView(player, sessionId === room.sessionId, sessionId);
      this.players.set(sessionId, view);
      this.fitCloseTexts();
      // The camera follows us around the yard (inside the shop it can't scroll: the bounds equal the view).
      if (view.isLocal) this.cameras.main.startFollow(view.container, true);
      this.updateStatus();

      keep(
        sessionId,
        $.onChange(player, () => this.onPlayerChanged(view, player)),
        $.listen(player, "direction", (dir) => {
          if (!view.isLocal) view.direction = dir;
        }),
        $.listen(player, "heldItem", (item) => this.applyHeldItem(view, item)),
        $.listen(player, "name", () => this.applyName(view, player)),
        $.listen(player, "online", () => this.applyName(view, player)),
      );
      if (view.isLocal) {
        // The first call only tells what we came with.
        keep(sessionId, $.listen(player, "xp", (xp, before) => {
          const { level } = levelFromExp(xp);
          if (before !== undefined && level > levelFromExp(before).level) this.toast(`🎉 Lên cấp ${level}!`, "#2a9d8f", 3000);
        }));
      }
      // HUD: my own wallet (shift earnings are split between players when the shift ends).
      if (view.isLocal) keep(sessionId, $.listen(player, "money", (money) => {
        this.money = money;
        this.showMoney();
      }));
    }));

    keep("room", $.onRemove("players", (_player, sessionId) => {
      listening.delete(sessionId);
      this.players.get(sessionId)?.container.destroy(); // the body goes with its sprite
      this.players.delete(sessionId);
      this.updateStatus();
    }));

    keep("room", $.onAdd("stations", (station, id) => {
      const view = this.stations.get(id);
      if (!view) return;
      const apply = () => this.applyStationItem(view, station.item, station.progress, station.overflow);
      keep(id, $.listen(station, "item", apply), $.listen(station, "progress", apply), $.listen(station, "overflow", apply));
    }));

    const showShift = () => this.updateShiftText(room.state);
    keep("room", $.listen("phase", showShift), $.listen("shiftTimeLeft", showShift), $.listen("combo", showShift));

    const decor = new DecorController(this, room, fs);
    this.decor = decor;
    this.petCare = new PetCare(
      this,
      room,
      () => [...(this.yard?.petSpots() ?? []), ...decor.petSpots()],
      () => !this.building && !this.decorating,
    );
    keep("room", $.onAdd("decorations", (deco) => {
      decor.add(deco);
      keep(
        deco.id,
        $.listen(deco, "x", () => decor.syncPosition(deco.id)),
        $.listen(deco, "y", () => decor.syncPosition(deco.id)),
        $.listen(deco, "rotation", () => decor.syncRotation(deco.id)),
      );
    }));
    keep("room", $.onRemove("decorations", (deco) => {
      listening.delete(deco.id);
      decor.remove(deco.id);
    }));

    // Customers sitting at the tables (take-away orders are only shown in the orders panel).
    const customers = new CustomerController(this, room);
    this.customers = customers;
    keep("room", $.onAdd("orders", (order) => {
      customers.addOrder(order);
      keep(order.id, $.listen(order, "servedMask", () => customers.syncServed(order.id)));
    }));
    keep("room", $.onRemove("orders", (order) => {
      listening.delete(order.id);
      customers.removeOrder(order.id);
    }));

    keep("room", room.onMessage(ServerEvents.Delivered, (msg: DeliveredEvent) => {
      // Arrives before the order's removal: the last servedMask change of a removed order isn't synced.
      if (msg.served >= msg.total) this.customers?.markServed(msg.orderId);
      const who =
        msg.by === room.sessionId ? "Bạn" : msg.by === "staff" ? "Nhân viên" : room.state.players.get(msg.by)?.name || "Đồng đội";
      if (msg.served < msg.total) {
        this.toast(`${who} giao ${msg.drinkName} (${msg.served}/${msg.total}) · nhóm khách chờ đủ món`, "#2a9d8f");
        return;
      }
      const notes = msg.notes.length ? ` (${msg.notes.join(", ")})` : "";
      this.toast(`${who} giao ${msg.drinkName}! +${formatMoneyFull(msg.amount)}${notes}`, "#2a9d8f");
    }));
    keep("room", room.onMessage(ServerEvents.OrderExpired, (msg: OrderExpiredEvent) => {
      this.toast(`Khách bỏ về (${msg.label}) −${formatMoney(msg.penalty)} · mất combo`, "#e76f51");
    }));
    keep("room", room.onMessage(ServerEvents.MachineOverflow, (msg: MachineOverflowEvent) => {
      this.toast(msg.burnt ? `${msg.machine}: đồ ăn bị cháy! Bỏ vào thùng rác` : `Máy ${msg.machine} bị tràn, mất ly!`, "#e63946");
    }));
    keep("room", room.onMessage(ServerEvents.InteractFailed, (msg: { reason: string }) => {
      this.toast(msg.reason, "#e63946");
    }));
    keep("room", room.onMessage(ServerEvents.MiniGameNews, (msg: MiniGameNews) => this.toast(msg.text, msg.type === "refused" ? "#e63946" : "#457b9d", 2500)));
    keep("room", room.onMessage(ServerEvents.Notice, (msg: NoticeEvent) => this.toast(msg.text, "#2a9d8f")));
    // A successful tending action briefly shows the matching tool on the doer's hand, for
    // everyone in the room (the server broadcasts it, sender included). Refused actions,
    // panel transactions and automated work never send this event.
    keep("room", room.onMessage(ServerEvents.FarmToolUsed, (msg: FarmToolUsedEvent) => {
      const view = this.players.get(msg.sessionId);
      if (view) this.showFarmTool(view, msg.action);
    }));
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
    // Decorating needs no walking in rooms that fit the screen.
    const canWalk = this.building || (this.decorating && this.area === "house" && this.houseRoom.width > HOUSE.width);
    const walking = canWalk && !!this.touch && this.buildWalking;
    this.build?.setEnabled(this.building && !walking, this.building);
    const walls = this.decorating && this.area === "house" && !!this.wallBuilder?.picked;
    this.decor?.setEnabled(this.decorating && !walking && !walls, this.decorating, this.decorating && !walls);
    this.wallBuilder?.setEnabled(walls && !walking, walls);
    this.touch?.setEnabled((!this.building && !this.decorating) || walking);
    if (this.buildToggle) {
      this.buildToggle
        .setVisible(canWalk)
        .setText(!walking ? "🚶 Đi lại" : this.building ? "🔨 Xây tiếp" : "🪑 Xếp đồ tiếp")
        .setBackgroundColor(walking ? "#e76f51" : "#457b9d");
    }
  }

  /** Phones: something was picked in the panel, which means "build now". */
  private buildNow() {
    if (!this.buildWalking) return;
    this.buildWalking = false;
    this.applyBuildInput();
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
      if (this.playMiniGame(view, dt)) continue;
      if (view.carriedBy) continue; // hidden, follows its carrier below
      if (view.bedId && this.placeSleeper(view, dt)) continue;
      if (view.seatId && this.placeSitter(view, dt)) continue;
      // Local player is moved directly in handleInput(); remote players follow the snapshot buffer.
      if (!view.isLocal) this.interpolateRemote(view, renderAt);
      if (c.depth !== c.y) c.setDepth(c.y); // setting it sorts the whole scene again
      this.animateWalk(view, dt);
      this.updateFarmTool(view);
    }
    // Carried players are wherever their carrier is, whose body draws both.
    for (const view of this.players.values()) {
      const carrier = view.carriedBy ? this.players.get(view.carriedBy) : undefined;
      const other = carrier ?? this.players.get(view.hugWith || view.kissWith);
      const hidden = !!other?.body.pairShown && (carrier ? other.carrying : other.hugWith || other.kissWith) === view.sessionId;
      view.drawnByOther = hidden;
      view.body.setDrawnByOther(hidden);
      view.ring.setVisible(!hidden && !view.bedId && !view.seatId && !view.inMiniGame);
      view.container.setVisible(!(hidden && carrier));
      if (!carrier) continue;
      // While the picture of the two is being made, the carried one stands behind.
      if (!hidden) view.body.show({ do: "walk", direction: view.direction, phase: 0, holding: false }, dt);
      view.container.setPosition(carrier.container.x, carrier.container.y).setDepth(carrier.container.y - 0.01);
      view.lastX = carrier.container.x;
      view.lastY = carrier.container.y;
    }
    for (const view of this.players.values()) {
      this.syncUmbrella(view);
      if (!view.inMiniGame) this.placeOverhead(view);
    }
    this.placeNames(dt);
    {
      const people: { x: number; y: number }[] = [];
      // Empty until the first patch arrives: on a slow connection the scene is up before it.
      this.room?.state.players?.forEach((p) => {
        if (p.online) people.push({ x: p.x, y: p.y });
      });
      this.decor?.update(Date.now(), people);
      this.yard?.update(Date.now(), people);
      this.petCare?.update();
    }
    const people = [...this.players.values()].map((v) => v.container);
    this.houseView?.update(dt, people, this.room && this.players.get(this.room.sessionId)?.container);
    const lying = [...this.players.values()].filter((v) => (v.sleeping || v.tantrum) && !v.moving).map((v) => v.container);
    this.houseWalls?.update(dt, people, lying);
    this.customers?.update(dt);
    this.staffView?.update(dt);
    this.chefView?.update(dt);
    const areaChanged = this.updateArea();
    if (this.area === "restaurant") this.updateRestaurantView();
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

    this.livestockView?.update(dt, this.area === "livestock");
    this.miniGame?.update(dt);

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
    } else if (local && this.area === "minigame") {
      // MiniGameView moves us; it gets the keys below.
    } else if (local) {
      const moving = dx !== 0 || dy !== 0;
      if (moving) {
        const next = stepMovement(local.container, dx, dy, dt, this.tiles, housesOf(this.room.state), this.livestockView?.enabled, hasMiniGames(this.room.state.minigame));
        local.container.setPosition(next.x, next.y);
        this.localDirection = directionFromInput(dx, dy, this.localDirection);
        local.direction = this.localDirection;
      }
      this.sendPosition(local, moving);
      this.checkDoor(local);
    }
    this.checkMiniGameGate(local);
    // While a spot for a house is being picked, HousePlacer decides where the camera looks.
    if (local && this.area === "yard" && !this.build?.housePlacing()) {
      this.cameras.main.setFollowOffset(0, hasMiniGames(this.room.state.minigame) ? miniGameGateViewShift(local.container, WORLD_HEIGHT) : 0);
    }

    // Always consume both so a stale tap doesn't fire later.
    const pressedSpace = k.justPressed("Space");
    const tappedAction = this.touch?.consumeAction() ?? false;
    const pressedRope = k.justPressed("KeyE");
    const tappedRope = this.touch?.consumeExtra() ?? false;
    if (this.area === "pond") {
      // At the pond the action key works the rod (touch reels with the fishing panel's hold button).
      this.handlePondAction(k.isDown("Space"), pressedSpace || tappedAction);
    } else if (this.area === "farm") {
      // In the garden every action lives in the farm panel: the action key does nothing here.
    } else if (this.area === "livestock") {
      // Workers do the farm's work; the action key pets the nearest animal.
      const id = pressedSpace || tappedAction ? this.livestockView?.petTarget() : undefined;
      if (id !== undefined) this.livestockView!.pet(id);
    } else if (this.area === "minigame") {
      const jump = k.isDown("Space", "KeyW", "ArrowUp") || pressedSpace || tappedAction || !!this.touch?.held;
      this.miniGame?.control({ left: dx < 0, right: dx > 0, jump }, pressedRope || tappedRope);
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
    if (!doorAt(local.container, 0, doorsWith(housesOf(this.room!.state), this.livestockView?.enabled)) || now - this.lastDoorAt < DOOR_RESEND_MS) return;
    this.lastDoorAt = now;
    this.room!.send(Messages.UseDoor);
  }

  /** In a mini game: draw this player there (true). Out of it again, they look as before. */
  private playMiniGame(view: PlayerView, dt: number): boolean {
    const player = this.room?.state.players.get(view.sessionId);
    const playing = !!player && areaOf(player) === "minigame";
    if (playing && !this.miniGame) {
      this.miniGame = new MiniGameView(
        this,
        this.room!,
        (px, text) => this.sized(px / FONT_SCALE, text),
        (text, color) => this.toast(text, color, 2000),
      );
      this.miniGame.setShown(this.area === "minigame"); // else updateArea does it
    }
    if (playing !== view.inMiniGame) {
      view.inMiniGame = playing;
      if (player) this.applyName(view, player);
      if (!playing) {
        view.body.sprite.setScale(1);
        view.nameLabel.setX(0);
        if (player) this.applyHeldItem(view, player.heldItem);
      }
    }
    if (playing) this.miniGame!.movePerson(view, player, dt);
    return playing;
  }

  /** The mini game gate is no door: its doormat opens the list of games (MiniGamePanel). */
  private checkMiniGameGate(local?: PlayerView) {
    const at =
      !!local && hasMiniGames(this.room?.state.minigame) && inRect(local.container, MINIGAME_ENTER_ZONE, this.atMiniGameGate ? MINIGAME_GATE_SLACK : 0);
    if (at === this.atMiniGameGate) return;
    this.atMiniGameGate = at;
    this.game.events.emit(MINIGAME_GATE_EVENT, at);
  }

  /** Point the camera at the area the local player is in (shop and pond: fixed view; restaurant and yard: scroll with the player). */
  private updateArea(): boolean {
    const local = this.room ? this.players.get(this.room.sessionId) : undefined;
    if (!local) return false;
    const area = areaOf(local.container);
    const houses = housesOf(this.room!.state);
    let inside = area === "house" ? houseRoomAt(local.container, houses) : undefined;
    // Sold: the room stays as it was for the moment until the server puts us in the yard.
    if (inside?.slot === this.houseRoom.slot && !houseList(houses)[inside.slot] && this.area === "house") inside = this.houseRoom;
    // Another house's room counts as another place: so does the same one when a swap or somebody's older game changes its size.
    if (area === this.area && (!inside || sameHouseRoom(inside, this.houseRoom))) return false;
    if (inside) this.moveHouseExit(inside);
    const throughHouseDoor = !!this.area && (area === "house" || this.area === "house");
    this.area = area;
    this.decor?.setArea(area, inside);
    this.yard?.setArea(area);
    this.houseView?.setArea(area, inside);
    this.houseWalls?.setRoom(inside);
    this.wallBuilder?.setRoom(inside);
    this.weatherView?.setOutdoor(area !== "shop" && area !== "restaurant" && area !== "house" && area !== "minigame", area !== "minigame");
    if (area !== "farm") this.farmView?.hideBird();
    this.miniGame?.setShown(area === "minigame");
    if (area !== "minigame") {
      this.touch?.setExtra(null);
      this.touch?.setPictures(null);
    }
    this.moneyText.setVisible(area !== "minigame"); // nothing to earn or spend there
    this.showStatus();
    const cam = this.cameras.main;
    this.restaurantViewX = Number.NaN;
    const box =
      area === "yard"
        ? OUTDOOR
        : area === "restaurant"
          ? RESTAURANT
          : area === "pond"
            ? POND
            : area === "farm"
              ? FARM
              : inside
                ? houseViewBox(inside)
                : area === "livestock"
                ? LIVESTOCK
                : area === "minigame"
                ? MINIGAME
                : { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT };
    this.zoomed?.setZoom(area === "house" ? HOUSE_ZOOM : 1);
    this.fitCloseTexts();
    if (throughHouseDoor) cam.fadeIn(DOOR_FADE_MS, 61, 44, 41); // hides the jump to another zoom
    cam.setBounds(box.x, box.y, box.width, box.height);
    cam.centerOn(local.container.x, local.container.y);
    // In a mini game MiniGameView moves the camera, by less than a pixel at a time.
    if (area === "minigame") cam.stopFollow().setRoundPixels(false);
    else cam.startFollow(local.container, true);
    this.lastActionKey = ""; // refresh the action hint
    this.hintFade?.remove();
    this.actionHint?.setAlpha(1); // not there yet on the first call
    if (this.shiftText && this.room) this.updateShiftText(this.room.state);
    if (this.building || this.decorating) this.applyBuildInput(); // a large room has "Đi lại" on phones
    this.game.events.emit(AREA_EVENT, area);
    this.placeMoney(); // the profile chip has another place at the pond
    return true;
  }

  /** The restaurant is a little wider than the view: show its middle, and the strip along a wall only to a player standing there. */
  private updateRestaurantView() {
    const local = this.room && this.players.get(this.room.sessionId);
    if (!local) return;
    const x = local.container.x - RESTAURANT.x;
    const past = x - Phaser.Math.Clamp(x, RESTAURANT_WALL_NEAR, RESTAURANT.width - RESTAURANT_WALL_NEAR);
    const left = RESTAURANT.x + Phaser.Math.Clamp(RESTAURANT_VIEW_INSET + past, 0, 2 * RESTAURANT_VIEW_INSET);
    if (left === this.restaurantViewX) return;
    this.restaurantViewX = left;
    this.cameras.main.setBounds(left, RESTAURANT.y, WORLD_WIDTH, RESTAURANT.height);
  }


  // ---------------------------------------------------------------- Views

  /** The shop's floor and back wall in one picture; paintings hang on the wall, machines stand against it. */
  private drawRoom() {
    addSceneArt(this, 0, 0, "room-shop", 0xe8cda6).setOrigin(0).setDepth(-1000);
  }

  /** Doormat out to the yard at the bottom of the shop, or of the house's room. */
  private drawExit(z: Rect): Phaser.GameObjects.Text {
    const { mat, label } = addExitMat(this, (z.left + z.right) / 2, z.bottom, fs(11));
    this.sized(11, label, z.bottom);
    this.exitMats.push({ mat, width: mat.displayWidth, label, bottom: z.bottom });
    return label;
  }

  /** Lay the house's "Ra sân" at the door of `room`. */
  private moveHouseExit(room: HouseRoom) {
    const label = this.houseExit;
    const exit = this.exitMats.find((e) => e.label === label);
    const text = label && this.sizedTexts.get(label);
    const dx = room.entry.x - this.houseRoom.entry.x;
    const dy = room.exit.bottom - this.houseRoom.exit.bottom;
    this.houseRoom = room;
    if (!label || !exit || !text) return;
    exit.mat.setPosition(exit.mat.x + dx, exit.mat.y + dy);
    label.setPosition(label.x + dx, label.y + dy);
    exit.bottom += dy;
    text.y += dy;
    if (text.bottom !== undefined) text.bottom += dy;
  }

  /** In the place we are in now (for houses: the same house). */
  private isHere(p: { x: number; y: number }) {
    if (!this.area) return true;
    return areaOf(p) === this.area && (this.area !== "house" || samePlace(p, this.houseRoom.entry));
  }

  /** Phones: the enlarged "Ra sân" is bigger than the doormat, so the mat grows around it. */
  private fitExitMats() {
    if (!COMPACT.matches || !isTouchDevice()) return;
    for (const { mat, width, label, bottom } of this.exitMats) {
      const height = Math.max(20, label.height + 8);
      mat.setDisplaySize(Math.max(width, label.width + 14), height).setY(bottom - height / 2);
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
    this.placeMoney();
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
    this.keepLabelInView(def, text);
  }

  /** Labels wider than a station at the restaurant's side walls move inwards. */
  private keepLabelInView(def: StationDef, text: Phaser.GameObjects.Text) {
    if (def.id.startsWith("r_")) text.setX(insideRestaurantView(def.x, text.displayWidth, 2));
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
      extra: this.touch?.extraInfo() ?? null,
      labels: [...this.stationLabels].map(([id, t]) => ({ id, ...sizedBox(t), squeeze: t.scaleX })),
    };
  }

  private createStations() {
    for (const def of ALL_STATIONS) {
      const highlight = this.add
        .rectangle(def.x, def.y, def.width + 12, def.height + 12)
        .setStrokeStyle(3, 0xffd166)
        .setVisible(false);
      const body = this.createStationBody(def);
      const counter = counterArt(def);
      this.addKitchenIcons(def);
      const timed = isTimed(def) ? ` ⏱${stationSeconds(def)}s` : "";
      const crate = def.type === StationType.Crate;
      // Empty counters ("Bàn") need no label: the art says it all.
      if (def.type !== StationType.Counter) {
        const labelTop = def.y - def.height / 2 - (counter && !crate ? STATION_ART_RISE : 0);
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
        this.keepLabelInView(def, this.stationLabels.get(def.id)!);
      }
      // Cups stand on the table top, not on the counter's front face.
      const table = tableArt(def);
      const topSurfaceBottom = counter
        ? def.y - 6 // on the counter top / in the pan
        : table
          ? def.y - def.height / 2 + def.height * table.topCentre + 8
          : Infinity;
      // Restaurant stations: smaller items so the station itself stays visible.
      const itemHeight = counter || def.id.startsWith("r_counter_") ? KITCHEN_STATION_ITEM_HEIGHT : STATION_CUP_HEIGHT;
      const itemCup = new CupView(this, body.x, Math.min(def.y + itemHeight / 2, topSurfaceBottom), itemHeight);
      const inset = BAR_INSET;
      const visibleWidth = body.displayWidth;
      const progressMaxWidth = visibleWidth - inset.x * 2;
      const progressBar = this.add
        .rectangle(body.x - visibleWidth / 2 + inset.x, def.y + def.height / 2 - inset.bottom, 0, 6, 0x2a9d8f)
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

      for (const o of [highlight, body, itemCup, progressBar]) o.setDepth(def.y + def.height / 2);
      this.sized(11, readyLabel);
      readyLabel.setDepth(9000); // above players standing in front of the machine
      this.stations.set(def.id, { def, body, itemCup, progressBar, progressMaxWidth, highlight, readyLabel });
    }
  }

  /** Every station's body as drawn: `art` is undefined while it is a plain box (test hook). */
  stationBodies(): StationBodyInfo[] {
    return [...this.stations.values()].map(({ def, body }) => ({
      id: def.id,
      art: body instanceof Phaser.GameObjects.Image && body.texture.key !== "__WHITE" ? body.frame.name : undefined,
      visible: body.visible && body.alpha === 1,
      left: body.getBounds().left,
      width: body.displayWidth,
      height: body.displayHeight,
    }));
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

  /** Every customer in the room as drawn right now (clothes, pose, place). */
  guestRenderInfo(): GuestRenderInfo[] {
    return this.customers?.renderInfo() ?? [];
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
      moving: view.moving,
      ...view.body.info(),
      nameY: view.nameLabel.y,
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

  /** Middle of the top of what stands over a player's head (name, held drink), in layout px (see layoutRect); null = not here. */
  headPoint(sessionId: string): { x: number; y: number } | null {
    const own = this.players.get(sessionId);
    // Carried: the carrier's picture shows both, and has the names.
    const view = own && !own.container.visible ? this.players.get(own.carriedBy) : own;
    if (!view) return null;
    const label = view.heldLabel.visible ? view.heldLabel : view.nameLabel;
    const { x, y } = view.container;
    const at = worldToScreen(this.cameras.main, x, y + Math.min(label.y - label.displayHeight / 2, view.body.top)); // a name can be under the feet
    const rect = layoutRect(this.game.canvas);
    const scale = rect.width / this.scale.width;
    return { x: rect.left + at.x * scale, y: rect.top + at.y * scale };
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

  /** The livestock farm as drawn (test hook). */
  livestockRenderInfo(): LivestockRenderInfo | null {
    return this.livestockView?.renderInfo() ?? null;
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
    return this.houseView ? { ...this.houseView.info(), placing: this.build?.housePlacing() ?? null, walls: this.houseWalls?.drawn() ?? [], wallTool: this.wallBuilder?.picked ?? "", wallPreview: this.wallBuilder?.previewText ?? "" } : null;
  }

  /** What the last frame cost and the graphics level in use (test hook). */
  graphicsStats(): GraphicsStats {
    return graphicsStats(this);
  }

  /** The mini game as drawn (test hook). */
  miniGameRenderInfo(): MiniGameRenderInfo | null {
    return this.miniGame?.renderInfo(this.players.values()) ?? null;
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
      const top = def.y - def.height / 2 - STATION_ART_RISE + 18;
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

  /** Station artwork at its own size (a coloured box while that is missing). */
  private createStationBody(def: StationDef) {
    const counter = counterArt(def);
    if (counter) {
      // Standing on the bottom of the station box, rising above it.
      const art = addSceneArt(this, def.x, def.y + def.height / 2 + (def.type === StationType.Crate ? 2 : 0), counter, def.color).setOrigin(0.5, 1);
      return def.id.startsWith("r_") ? art.setX(insideRestaurantView(def.x, art.displayWidth, 1)) : art;
    }
    const table = def.type === StationType.Trash ? "trash" : tableArt(def)?.art;
    if (table) return addSceneArt(this, def.x, def.y, table, def.color);
    return this.add.rectangle(def.x, def.y, def.width, def.height, def.color).setStrokeStyle(2, 0x3d2c29);
  }

  private createHud() {
    this.moneyText = this.add
      .text(MONEY_X, MONEY_Y, "💰 $0", { fontFamily: "sans-serif", fontSize: "22px", color: "#3d2c29", fontStyle: "bold" })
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
      .text(WORLD_WIDTH / 2, TOAST_Y, "", { fontFamily: "sans-serif", fontSize: fs(18), color: "#2a9d8f", fontStyle: "bold", align: "center" })
      .setOrigin(0.5, 0)
      .setDepth(10000).setScrollFactor(0)
      .setAlpha(0);
    this.sized(14, this.statusText);
    this.sized(15, this.actionHint);
    this.sized(18, this.toastText);
    // Money and clock: 22 px as designed on every device, enlarged only where that is too small to read.
    this.sized(22 / FONT_SCALE, this.moneyText);
    this.sized(22 / FONT_SCALE, this.shiftText);

    this.watchMoneyPointer();

    // The profile chip lies over the canvas' corner on some screens, and changes width with the name and level.
    const chips = new ResizeObserver(() => this.placeMoney());
    for (const el of document.querySelectorAll("#game-wrap, .profile-button, .weather-hud")) chips.observe(el);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => chips.disconnect());
  }

  /** Box of a DOM element over the canvas, in canvas px; undefined while it is not shown. */
  private domBox(selector: string): { left: number; right: number; top: number; bottom: number } | undefined {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el?.offsetParent) return undefined;
    const canvas = layoutRect(this.game.canvas);
    const box = layoutRect(el);
    const px = this.scale.gameSize.width / canvas.width;
    return { left: (box.left - canvas.left) * px, right: (box.right - canvas.left) * px, top: (box.top - canvas.top) * px, bottom: (box.bottom - canvas.top) * px };
  }

  /**
   * The money sits in the corner, right of the profile chip where that would cover it, or under the chip when a long
   * amount would reach the weather (or the restaurant's sign) from there. (Phones leave room for a short one in the HUD row; one written out in full goes under the chip.)
   */
  private placeMoney() {
    this.layMoney();
    if (!this.moneyHover && !this.moneyTap) this.moneyText.getBounds(this.moneyZone);
  }

  /** The wallet, shortened when long; in full while the mouse is on it and for a moment after a tap. */
  private showMoney() {
    this.moneyText.setText(`💰 ${(this.moneyHover || this.moneyTap ? formatMoneyFull : formatMoney)(this.money)}`);
    this.placeMoney();
  }

  /** Only listens to where the pointer is: an interactive text would keep presses from what lies under it. */
  private watchMoneyPointer() {
    const { Events } = Phaser.Input;
    const onMoney = ({ x, y }: Phaser.Input.Pointer) =>
      this.moneyText.visible && (this.moneyZone.contains(x, y) || this.moneyText.getBounds().contains(x, y));
    const hover = (on: boolean) => {
      if (on === this.moneyHover) return;
      this.moneyHover = on;
      this.showMoney();
    };
    const move = (pointer: Phaser.Input.Pointer) => hover(!pointer.wasTouch && !pointer.isDown && onMoney(pointer));
    const out = () => hover(false);
    const down = (pointer: Phaser.Input.Pointer) => {
      if (!onMoney(pointer)) return;
      this.moneyTap?.remove();
      this.moneyTap = this.time.delayedCall(MONEY_FULL_MS, () => {
        this.moneyTap = undefined;
        this.showMoney();
      });
      this.showMoney();
    };
    this.input.on(Events.POINTER_MOVE, move).on(Events.POINTER_DOWN, down).on(Events.GAME_OUT, out);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off(Events.POINTER_MOVE, move).off(Events.POINTER_DOWN, down).off(Events.GAME_OUT, out);
    });
  }

  private layMoney() {
    const { width, height } = this.moneyText;
    const inRow = (box: { top: number; bottom: number }) => box.bottom > MONEY_Y && box.top < MONEY_Y + height;
    const chip = this.domBox(".profile-button");
    // Phones: the chip stands right of the money, so only an amount too long for the gap has to give way.
    if (!chip || !inRow(chip) || chip.right <= MONEY_X || (COMPACT.matches && MONEY_X + width <= chip.left)) return void this.moneyText.setPosition(MONEY_X, MONEY_Y);
    if (COMPACT.matches) return void this.moneyText.setPosition(MONEY_X, Math.ceil(chip.bottom) + 4);
    const x = Math.ceil(chip.right) + 8;
    const weather = this.domBox(".weather-hud");
    const end = Math.min(weather && inRow(weather) ? weather.left : WORLD_WIDTH, this.area === "restaurant" ? RESTAURANT_SIGN_LEFT : WORLD_WIDTH);
    if (x + width > end - 6) this.moneyText.setPosition(MONEY_X, Math.ceil(chip.bottom) + 4);
    else this.moneyText.setPosition(x, MONEY_Y);
  }

  private createPlayerView(state: Player, isLocal: boolean, sessionId: string): PlayerView {
    // Colored ring at the feet tells the players apart (several may pick the same character).
    const color = PLAYER_COLORS[state.colorIndex % PLAYER_COLORS.length];
    const shadow = this.add
      .ellipse(0, FEET_Y, 44, 16, color, 0.45)
      .setStrokeStyle(isLocal ? 3 : 2, isLocal ? 0xffd166 : color, 1);
    const body = new PlayerBody(this, state);
    const name = this.add
      .text(0, 0, "", {
        fontFamily: "sans-serif",
        fontSize: fs(12),
        fontStyle: "bold",
        color: isLocal ? "#3d2c29" : "#457b9d",
      })
      .setStroke(TEXT_OUTLINE, 3)
      .setOrigin(0.5);
    const heldCup = new CupView(this, 0, 0, HELD_CUP_HEIGHT);
    const heldLabel = this.add
      .text(0, 0, "", { fontFamily: "sans-serif", fontSize: fs(11), color: "#3d2c29", backgroundColor: "#ffffffcc" })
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
      .image(0, 0, UMBRELLA_TEXTURE_KEY)
      .setOrigin(0.5)
      .setVisible(false);
    umbrella.setScale(UMBRELLA_WIDTH_PX / umbrella.width);
    const container = this.add.container(state.x, state.y, [shadow, umbrella, body.sprite, farmTool, name, heldCup, heldLabel, zzz]);
    const view: PlayerView = {
      container,
      body,
      ring: shadow,
      zzz,
      bedId: "",
      seatId: "",
      seatSlot: 0,
      sitDirection: "down",
      heldCup,
      heldLabel,
      nameLabel: name,
      fullName: "",
      shortName: "",
      nameFont: "",
      nameBox: { x: 0, y: 0, belowY: 0, height: 0, fullWidth: 0, shortWidth: 0, aboveWidth: 0, aboveHeight: 0, row: 0, short: false },
      nameLift: 0,
      samples: [{ t: performance.now(), x: state.x, y: state.y }],
      teleportSeq: state.teleportSeq,
      isLocal,
      lastX: state.x,
      lastY: state.y,
      walkPhase: 0,
      idleFor: WALK_GRACE_S,
      hookState: state.hookState,
      moving: false,
      dancing: state.dancing,
      tantrum: state.tantrum,
      sleeping: state.sleeping,
      carrying: state.carrying,
      carryArms: state.carryArms,
      carriedBy: state.carriedBy,
      carryActive: false,
      sessionId,
      hugWith: state.hugWith,
      kissWith: state.kissWith,
      drawnByOther: false,
      inMiniGame: false,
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
      const top = FEET_Y - PROFILE_HIT_HEIGHT - PROFILE_HIT_MARGIN;
      const height = PROFILE_HIT_HEIGHT + PROFILE_HIT_MARGIN * 2;
      container.setSize(PROFILE_HIT_WIDTH, height);
      container.setInteractive(
        // Phaser measures the hit area of a container from the top left of its size, not from its own point.
        new Phaser.Geom.Rectangle(0, top + height / 2, PROFILE_HIT_WIDTH, height),
        Phaser.Geom.Rectangle.Contains,
      );
      if (container.input) container.input.cursor = "pointer";
      container.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => {
        if (this.building || this.decorating || this.area === "minigame") return;
        this.game.events.emit(PLAYER_PROFILE_EVENT, sessionId);
      });
    }
    view.direction = state.direction;
    this.applyHeldItem(view, state.heldItem);
    this.applyName(view, state);
    this.applyBed(view, state.bedId);
    this.applySeat(view, state.seatId, state.seatSlot);
    return view;
  }

  /** In bed: head and shoulders on the pillow with a 💤. placeSleeper moves it every frame (the bed may move). */
  private applyBed(view: PlayerView, bedId: string) {
    if (view.bedId === bedId) return;
    view.bedId = bedId;
    if (bedId) view.direction = "down";
  }

  /** Draw a sleeper on their bed's pillow, just in front of the bed. false = the bed isn't there (draw normally). */
  private placeSleeper(view: PlayerView, dt: number): boolean {
    const decorations = this.room?.state.decorations;
    const bed = decorations && findBedSpot(view.bedId, decorations, this.tiles, this.tileRotations);
    if (!bed) return false;
    const p = bedPillowPoint(this, bed);
    view.container.setPosition(p.x, p.y).setDepth(bed.depth + 1);
    view.body.show({ do: "bed" }, dt);
    return true;
  }

  /** On a chair: keep the facing from the moment of sitting down. placeSitter moves it every frame (the chair may move). */
  private applySeat(view: PlayerView, seatId: string, slot: number) {
    if (seatId && !view.seatId) view.sitDirection = view.direction === "up" ? "down" : view.direction;
    view.seatId = seatId;
    view.seatSlot = slot;
  }

  /** Draw a sitter on their seat's place, lifted by seatSitLift. false = the seat isn't there (draw normally). */
  private placeSitter(view: PlayerView, dt: number): boolean {
    const decorations = this.room?.state.decorations;
    const seat = decorations && findSeatSpot(view.seatId, decorations, this.tiles, this.tileRotations);
    if (!seat) return false;
    const at = seat.slots[view.seatSlot] ?? seat.sit;
    const lift = seatSitLift(seat.kind);
    view.container.setPosition(at.x, at.y - lift).setDepth(seat.depth + 1);
    // The bath tub hides the legs; on other seats they hang down, so the feet stay where a customer's are.
    const share = getDecorationDef(seat.kind)?.sitVisibleShare ?? 1;
    view.body.show({ do: "sit", direction: view.sitDirection, drop: share < 1 ? 0 : lift, share }, dt);
    return true;
  }

  /** Username over the head; a player who lost connection is faded out until they come back. */
  private applyName(view: PlayerView, state: Player) {
    const name = state.name || (view.isLocal ? "Bạn" : `P${state.colorIndex + 1}`);
    // Climbers stand on each other: only their number, the side panel tells who is who.
    const label = (view.inMiniGame && this.miniGame?.numberOf(view.sessionId)) || name;
    view.fullName = state.online ? `${label}` : `💤 ${label}`;
    view.nameFont = ""; // measure it again
    if (view.inMiniGame) view.nameBox.row = view.nameLift = 0;
    if (!view.nameBox.short || view.inMiniGame) view.nameLabel.setText(view.fullName); // else placeNames does it
    view.container.setAlpha(state.online ? 1 : 0.45);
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
    view.body.sync(player);
    view.hookState = player.hookState;
    view.dancing = player.dancing;
    view.tantrum = player.tantrum;
    view.sleeping = player.sleeping;
    view.carrying = player.carrying;
    view.carryArms = player.carryArms;
    view.carriedBy = player.carriedBy;
    view.hugWith = player.hugWith;
    view.kissWith = player.kissWith;
    this.applyBed(view, player.bedId);
    this.applySeat(view, player.seatId, player.seatSlot);
    const teleported = player.teleportSeq !== view.teleportSeq;
    view.teleportSeq = player.teleportSeq;
    if (areaOf(player) === "minigame") return; // MiniGameView has everybody there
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
    const pair = this.pairOf(view, moving);
    const shown = !!pair && view.body.showPair(...pair);
    view.carryActive = shown && view.carrying !== "";
    if (!shown) view.body.show(this.actionOf(view, moving), dt, !!pair);
  }

  /** What a player who is alone, up and about does right now. */
  private actionOf(view: PlayerView, moving: boolean): BodyAction {
    const { direction } = view;
    if (view.hookState) return { do: "fish", direction, pulling: view.hookState === "reel" };
    if (!moving) {
      if (view.dancing) return { do: "dance" };
      if (view.tantrum) return { do: "tantrum" };
      if (view.sleeping) return { do: "sleep" };
    }
    return { do: "walk", direction, phase: view.walkPhase, holding: view.heldCup.visible || view.farmToolAction !== "" };
  }

  /**
   * Two people in one picture. Carry and cradle: drawn by the carrier. Hug and kiss: by the smaller sessionId, between
   * the two, once both stand close together (the server pulls the other one over). undefined = this player is alone, or
   * the partner's body draws both.
   */
  private pairOf(view: PlayerView, moving: boolean): Parameters<PlayerBody["showPair"]> | undefined {
    if (view.carrying) {
      const rider = this.players.get(view.carrying);
      // The art faces left.
      const opts = { x: 0, phase: moving ? view.walkPhase : 0, flip: view.direction === "right" };
      return rider && [view.carryArms ? "cradle" : "carry", view.body, rider.body, opts];
    }
    const other = this.players.get(view.hugWith || view.kissWith);
    if (!other || other.bedId || other.seatId || view.sessionId > other.sessionId) return undefined;
    if ((view.hugWith ? other.hugWith : other.kissWith) !== view.sessionId) return undefined;
    const dx = other.container.x - view.container.x;
    if (Math.hypot(dx, other.container.y - view.container.y) > (view.hugWith ? HUG_GAP : KISS_GAP) * 2) return undefined;
    const [right, left] = dx > 0 ? [other, view] : [view, other];
    return [view.hugWith ? "hug" : "kiss", right.body, left.body, { x: dx / 2, phase: 0, flip: false }];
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
    const hand = view.body.hand ?? { x: 0, y: FEET_Y - 21 };
    view.farmTool.setPosition(hand.x + place.x, hand.y + place.y).setFlipX(place.flip);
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
      ((view.dancing || view.tantrum || view.sleeping) && !view.moving) || view.drawnByOther || !!view.bedId || !!view.seatId ||
      (view.body.pairShown && !view.carryActive);
    const carrying = view.carrying !== "";
    const want =
      raining && !busy && !view.carriedBy && (!carrying || view.carryActive) && areaOf(view.container) !== "shop" && areaOf(view.container) !== "restaurant" && areaOf(view.container) !== "house" && areaOf(view.container) !== "minigame";
    const mode: UmbrellaMode | "" = !want ? "" : view.carryActive ? (view.carryArms ? "cradle" : "carry") : "stand";
    if (mode !== view.umbrellaMode) view.umbrella.setVisible(mode !== "");
    view.umbrellaMode = mode;
    if (mode === "") return;
    const place = UMBRELLA_PLACEMENT[mode];
    // The carry and cradle pictures face left (rider on the right) and are mirrored when facing right.
    const side = view.direction === "right" ? -1 : 1;
    view.umbrella.setPosition(place.dx * side, view.body.top + place.dy);
  }

  /** People standing close: names go up a row or are shortened so that all can be read (rules: nameRows.ts). Runs every frame. */
  private placeNames(dt: number) {
    const boxes = this.nameBoxes;
    let count = 0;
    for (const view of this.players.values()) {
      if (view.inMiniGame || !view.container.visible) continue;
      this.measureName(view);
      const { nameBox, nameLabel, heldLabel, container } = view;
      nameBox.x = container.x;
      nameBox.y = container.y + nameLabel.y;
      nameBox.height = nameLabel.height;
      nameBox.belowY = container.y + FEET_Y + view.ring.height / 2 + nameLabel.height / 2;
      nameBox.aboveWidth = heldLabel.visible ? heldLabel.width : 0;
      nameBox.aboveHeight = heldLabel.visible ? heldLabel.height : 0;
      boxes[count++] = nameBox;
    }
    boxes.length = count;
    if (count > 1) this.updateNameHud();
    this.nameView.top = this.cameras.main.getBounds(this.viewBounds).top;
    arrangeNames(boxes, this.nameView);
    let pitch = 0;
    for (const { height } of boxes) pitch = Math.max(pitch, height);
    for (const view of this.players.values()) {
      if (view.inMiniGame || !view.container.visible) continue;
      const { nameBox, nameLabel, heldLabel } = view;
      const text = nameBox.short ? view.shortName : view.fullName;
      if (nameLabel.text !== text) nameLabel.setText(text);
      const baseY = nameLabel.y;
      const left = (nameBox.row === BELOW ? nameBox.y - nameBox.belowY : nameBox.row * pitch) - view.nameLift;
      view.nameLift += Math.abs(left) < 0.5 ? left : left * Math.min(1, dt * NAME_LIFT_SPEED);
      nameLabel.y -= view.nameLift;
      if (heldLabel.visible) heldLabel.y = (nameBox.row === BELOW ? baseY : nameLabel.y) - (nameLabel.height + heldLabel.height) / 2;
    }
  }

  /** Where the HUD lies over the world now. */
  private updateNameHud() {
    const { canvas, world } = this.nameHud;
    const now = performance.now();
    if (now - this.nameHud.at > NAME_HUD_MS) {
      this.nameHud.at = now;
      canvas.length = world.length = 0;
      for (const selector of NAME_HUD) {
        const box = this.domBox(selector);
        if (!box) continue;
        canvas.push(box);
        world.push({ ...box });
      }
    }
    const { x, y, width } = this.cameras.main.worldView;
    const scale = width / this.scale.gameSize.width;
    for (let i = 0; i < canvas.length; i++) {
      world[i].left = x + canvas[i].left * scale;
      world[i].right = x + canvas[i].right * scale;
      world[i].top = y + canvas[i].top * scale;
      world[i].bottom = y + canvas[i].bottom * scale;
    }
  }

  /** The widths of a name, whole and shortened: only after it or its size changed. */
  private measureName(view: PlayerView) {
    const size = String(view.nameLabel.style.fontSize);
    if (view.nameFont === size) return;
    view.nameFont = size;
    const pen = (this.namePen ??= document.createElement("canvas").getContext("2d")!);
    pen.font = `bold ${size} sans-serif`;
    const measure = (text: string) => pen.measureText(text).width + 3; // its outline
    view.shortName = shortenName(view.fullName, SHORT_NAME_WIDTH, measure);
    view.nameBox.fullWidth = measure(view.fullName);
    view.nameBox.shortWidth = measure(view.shortName);
  }

  /** The name, the cup in hand and the 💤, placed around the figure as it is drawn now. Runs every frame for every view. */
  private placeOverhead(view: PlayerView) {
    const { body, nameLabel, heldCup, zzz } = view;
    // The other half of a hug or kiss: both names go above the picture of the two (its hats, and the hearts).
    const drawnBy = view.drawnByOther ? this.players.get(view.hugWith || view.kissWith) : undefined;
    const top = drawnBy ? drawnBy.body.top + drawnBy.container.y - view.container.y : body.top;
    let y = top - NAME_GAP;
    if (view.umbrellaMode !== "") y -= UMBRELLA_PLACEMENT[view.umbrellaMode].nameLift;
    nameLabel.y = y; // placeNames moves it up where names would cover each other
    if (heldCup.visible) {
      const hand = body.hand;
      heldCup.setPosition(hand?.x ?? 0, hand ? hand.y + CUP_BELOW_HANDS : body.top + 6);
      // Seen from behind, the body hides the lower part of it.
      const { container } = view;
      const behind = !!hand && view.direction === "up";
      if (behind !== container.getIndex(heldCup) < container.getIndex(body.sprite)) {
        if (behind) container.moveBelow<Phaser.GameObjects.GameObject>(heldCup, body.sprite);
        else container.moveAbove<Phaser.GameObjects.GameObject>(heldCup, body.sprite);
      }
    }
    const asleep = !!view.bedId || (view.sleeping && !view.moving);
    if (asleep !== zzz.visible) zzz.setVisible(asleep);
    if (asleep) {
      const t = (this.time.now % 2800) / 2800;
      const up = Math.sin(t * Math.PI);
      zzz.setPosition(view.bedId ? 24 : 34, body.top + 8 - 14 * up).setAlpha(1 - 0.7 * up);
    }
  }

  private updateShiftText(state: BobaShopState) {
    // At the pond and in the garden their own panels own the top-right HUD; in the house there are no shifts. Hide the shift status.
    const visible = !((this.area === "pond" || this.area === "farm" || this.area === "house" || this.area === "livestock" || this.area === "minigame") && state.phase !== GamePhase.Playing);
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

    if (this.area === "minigame") {
      this.setStationHighlight();
      this.tableHighlight.setVisible(false);
      if (!state?.minigame?.game || !this.miniGame) return;
      const { label, near } = this.miniGame.ropeAction;
      this.touch?.setExtra(label, near);
      this.touch?.setPictures(this.miniGame.touchPictures);
      const key = `minigame|${label}|${near}`;
      if (key === this.lastActionKey) return;
      this.lastActionKey = key;
      this.touch?.setAction("⤴ Nhảy");
      this.actionHint.setText(`[Space] Nhảy · [E] ${label}${near ? "" : " (lại gần nhau)"}`).setColor("#2a9d8f").setAlpha(1).setVisible(!this.touch);
      this.hintFade?.remove();
      this.hintFade = this.tweens.add({ targets: this.actionHint, alpha: 0, delay: 4000, duration: 600 });
      return;
    }

    // The livestock farm: nothing to pick up, animals to pet.
    if (this.area === "livestock") {
      this.setStationHighlight();
      this.tableHighlight.setVisible(false);
      const label = this.livestockView?.petTarget() === undefined ? "" : "❤ Vuốt ve";
      const key = `livestock|${label}`;
      if (key === this.lastActionKey) return;
      this.lastActionKey = key;
      this.touch?.setAction(label || "🐄");
      this.actionHint.setText(`[Space] ${label}`).setColor("#2a9d8f").setVisible(!this.touch && !!label);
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
      count >= 2 ? `Có ${count} người, cùng ${venue?.id === "restaurant" ? "nấu ăn" : "làm trà sữa"} nào!` : "";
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
    this.statusText.setVisible(!!this.statusTimer && this.area !== "farm" && this.area !== "minigame");
  }

  private toast(message: string, color: string, holdMs = 1200) {
    this.tweens.killTweensOf(this.toastText);
    if (COMPACT.matches) {
      // Phones: the DOM row (profile chip, weather) lies over the top of the canvas, so the toast goes under it.
      const cssPx = this.scale.gameSize.width / this.scale.displaySize.width;
      this.toastText.setY(HUD_ROW_BOTTOM_CSS * cssPx).setWordWrapWidth(WORLD_WIDTH - 60).setBackgroundColor("#fdf6ece6").setPadding(6, 2);
    } else {
      // Under the weather chip, and in the restaurant under its sign.
      const y = Math.max(TOAST_Y, (this.domBox(".weather-hud")?.bottom ?? 0) + 6, this.area === "restaurant" ? RESTAURANT_SIGN_BOTTOM : 0);
      this.toastText.setY(y).setWordWrapWidth(WORLD_WIDTH - 60).setBackgroundColor("#fdf6ece6").setPadding(6, 2);
    }
    this.toastText.setText(message).setColor(color).setAlpha(1);
    this.tweens.add({ targets: this.toastText, alpha: 0, delay: holdMs, duration: 400 });
  }
}
