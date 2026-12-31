import type { Room } from "@colyseus/sdk";
import { Messages, type Area, type FarmToolAction } from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import type { BirdRenderInfo, BirdTripRenderInfo } from "./scenes/FarmView";
import type { BodyInfo } from "./fashion/playerView";
import type { GuestRenderInfo } from "./scenes/CustomerController";
import type { GraphicsStats } from "./graphics";
import type { StaffRenderInfo } from "./scenes/StaffView";
import type { DrawnPiece, PetRenderInfo } from "./scenes/DecorController";
import type { LightRenderInfo } from "./scenes/LightView";
import type { PondRenderInfo, PondRodInfo } from "./scenes/PondView";
import type { WeatherRenderInfo } from "./scenes/WeatherView";
import type { StationBodyInfo } from "./scenes/stationArt";
import type { HouseRenderInfo } from "./scenes/HouseView";
import type { LivestockRenderInfo } from "./scenes/LivestockView";
import type { MiniGameRenderInfo } from "./scenes/MiniGameView";

/**
 * Per-map performance counters for the e2e sampler: `textRedraws` is the running count of Phaser Text canvas
 * redraws (each one re-renders the text canvas and re-uploads its texture), `objects` the scene's display-list size.
 */
export type MapFrameStats = {
  area: Area;
  pondUpdates: number;
  farmRenders: number;
  textRedraws: number;
  objects: number;
};

/** How a player is drawn: position, whether they walk, the figure (see BodyInfo; a carrier's or a hugging pair's `pose` is
 *  "carry_1", "hug_0"... on the one who draws both) and the y of the name from the player's position. */
export type PlayerRenderInfo = { x: number; y: number; moving: boolean; nameY: number } & BodyInfo;

/** A canvas text as drawn, in world px. */
type TextBox = { text: string; left: number; right: number; top: number; bottom: number };
/** Canvas texts and the action button as drawn, in world px (see ShopScene.canvasUiInfo). */
export type CanvasUiInfo = {
  /** CSS px per world px of the canvas. */
  scale: number;
  toast: TextBox & { color: unknown };
  clock: TextBox;
  money: TextBox;
  /** The corner message; null while hidden. */
  status: TextBox | null;
  /** Signs and hints standing in the world (yard, restaurant...). */
  signs: (TextBox & { fontSize: number })[];
  /** Name labels of the fish in the pond. */
  fish: (TextBox & { fontSize: number })[];
  /** Phones only. */
  button: { x: number; y: number; radius: number; text: string; fontSize: number; width: number; height: number } | null;
  /** Phones only: the rope button of the mini game; null while hidden. */
  extra: { x: number; y: number; radius: number; text: string; width: number } | null;
  /** Station labels; `squeeze` = horizontal scale, 1 = not condensed. */
  labels: (TextBox & { id: string; fontSize: number; squeeze: number })[];
};

/** Running count of scene `update` calls, and how many of them had a delta over 25 ms. */
export type FrameStats = { updates: number; slowFrames: number };

/** URL param that turns on the e2e test hook (`?test=1`). */
export const TEST_MODE_PARAM = "test";

/**
 * The slice of ShopScene the hook reads. Structural on purpose: testHook does not load the scene,
 * main.ts owns the Phaser game and passes in the accessor.
 */
type StationLabelScene = {
  canvasUiInfo(): CanvasUiInfo | null;
  stationLabelTexts(): string[];
  stationBodies(): StationBodyInfo[];
  /** ShopScene declares only part of what PondView returns; the hook below gives them their full types. */
  pondRodInfo(sessionId: string): Pick<PondRodInfo, "visible" | "lineColor"> | null;
  pondRenderInfo(sessionId: string): { hookY: number | null; fish: { id: string; x: number }[]; biteFx: number } | null;
  farmToolInfo(sessionId: string): { action: FarmToolAction; textureKey: string; displayWidth: number; displayHeight: number } | null;
  umbrellaInfo(sessionId: string): { visible: boolean; onRider: boolean; textureKey: string } | null;
  farmWorkerRenderInfo(): WorkerRenderSnapshot[];
  staffRenderInfo(): StaffRenderInfo | null;
  weatherRenderInfo(): WeatherRenderInfo | null;
  lightRenderInfo(): LightRenderInfo[];
  petRenderInfo(): PetRenderInfo[];
  houseRenderInfo(): HouseRenderInfo | null;
  petHearts(): string[];
  livestockRenderInfo(): LivestockRenderInfo | null;
  miniGameRenderInfo(): MiniGameRenderInfo | null;
  chefRenderInfo(): StaffRenderInfo | null;
  guestRenderInfo(): GuestRenderInfo[];
  farmBirdRenderInfo(): BirdRenderInfo | null;
  farmBirdsRenderInfo(): BirdTripRenderInfo[];
  mapFrameStats(): MapFrameStats | null;
  textureStats(): { total: number; loaded: number; pending: boolean };
  drawnFurniture(): DrawnPiece[];
  playerRenderInfo(sessionId: string): PlayerRenderInfo | null;
  playerScreenPoint(sessionId: string): { x: number; y: number } | null;
  worldScreenPoint(x: number, y: number): { x: number; y: number };
  frameStats(): FrameStats;
  graphicsStats(): GraphicsStats;
};

/** One hired worker's sprite as it is actually drawn (see FarmView.workerRenderInfo). */
export type WorkerRenderSnapshot = {
  task: string;
  x: number;
  y: number;
  textureKey: string;
  frame: number;
  tool: string | null;
};

/**
 * Minimal hook for e2e tests, exposed as `window.__GAME__` when `?test=1` is set.
 * Future test tasks only add fields/methods to this same object.
 */
export type GameTestHook = {
  /** The joined room. */
  room: Room<BobaShopState>;
  /** Send a client -> server message: the type is a `Messages.*` value from @boba/shared. */
  send(type: (typeof Messages)[keyof typeof Messages], payload?: unknown): void;
  /** Live room state (the same object as `room.state`). */
  state: BobaShopState;
  /** The yard's buildings as a plain object: tileKey(cx, cy) -> tile kind. */
  tiles(): Record<string, string>;
  /** Facings of the yard's props as a plain object: structure tileKey -> rotation index. */
  tileRotations(): Record<string, number>;
  /** Label text of every station currently showing one; [] until the scene has booted. */
  stationLabels(): string[];
  /** Every station as drawn: its picture (undefined = a plain box) and size. */
  stationBodies(): StationBodyInfo[];
  /** A player's rod as drawn here at the pond (default: the local player's): whether it is held out, its line
   *  colour and its picture; null off-pond. */
  pondRod(sessionId?: string): PondRodInfo | null;
  /** The pond's rendered state for the local player: the hook's drawn y (null with no hook out),
   *  every fish's drawn place and swim frame and how many bite and miss effects have fired, so tests can assert smooth motion
   *  frame by frame. */
  pondRender(): PondRenderInfo | null;
  /** The garden tool a player (any session) is holding right now, from the sprite actually shown;
   *  null while hidden, without a scene or for an unknown sessionId. */
  farmTool(sessionId: string): { action: FarmToolAction; textureKey: string; displayWidth: number; displayHeight: number } | null;
  /** The umbrella held by a player (any session) from the sprite actually shown: `visible`, `onRider` (drawn over the
   *  carried or cradled player's head, read on the carrier's view) and its texture key; null for an unknown sessionId. */
  umbrella(sessionId: string): { visible: boolean; onRider: boolean; textureKey: string } | null;
  /** Every hired garden worker's sprite as it is drawn right now: task, feet x/y, texture key,
   *  frame index and the task tool's texture key (null while no tool is shown). [] without a scene. */
  farmWorkers(): WorkerRenderSnapshot[];
  /** The weather overlay as drawn (season, phase, tint alpha, particle kind and count), or null before the scene exists. */
  weatherRender(): WeatherRenderInfo | null;
  /** Every lamp glow as drawn (kind, head x/y, alpha, radius, colour), alpha 0 by day; [] without a scene. */
  lights(): LightRenderInfo[];
  /** Every pet as drawn (id, kind, home and current x/y, t = clock used, moving, facing, mode = roam/go_sleep/sleep/wake or walk/stand/sit/sleep for atlas pets (with `frame`, `drawn`, `home` = its empty home is drawn), source = "tile" for yard Build pieces or "decor"); [] without a scene. */
  pets(): PetRenderInfo[];
  /** The player's house as drawn (picture box, opacity, look of the room) and the spot being picked for it; null without a scene. */
  house(): HouseRenderInfo | null;
  /** Ids of the pets with hearts over them right now (patted by either player). */
  petHearts(): string[];
  /** The livestock farm as drawn: animals, workers with their tools, the truck, pens, mill, hearts; null without a scene. */
  livestock(): LivestockRenderInfo | null;
  /** The mini game as drawn: rope, checkpoint, finish, both players; null until the first game of this page. */
  minigame(): MiniGameRenderInfo | null;
  /** The tea-shop staff NPC as drawn (sprite position/frame and thought bubble), or null before the scene exists. */
  staffRender(): StaffRenderInfo | null;
  /** The restaurant chef NPC as drawn (sprite position/frame and thought bubble), or null before the scene exists. */
  chefRender(): StaffRenderInfo | null;
  /** Every customer sitting or walking in, as drawn: order, look, pose, feet x/y, `ready` = dressed; [] without a scene. */
  guests(): GuestRenderInfo[];
  /** The primary bird's live sprite, or null when it is not visible in the garden. */
  farmBird(): BirdRenderInfo | null;
  /** Visible bird sprites and their targets, primary first. Empty outside the garden or between trips. */
  farmBirds(): BirdTripRenderInfo[];
  /** Active map and cumulative pond/garden view calls; null until the scene knows the local area. */
  mapFrameStats(): MapFrameStats | null;
  /** Decor textures: `total` = every key of DECORATION_CATALOG (views included), `loaded` = keys already in the
   *  texture manager, `pending` = the background load after create() is still running; null without a scene. */
  textureStats(): { total: number; loaded: number; pending: boolean } | null;
  /** Placed furniture as drawn (Decorate pieces, `decor_<kind>` and other props built outdoors): kind, place, texture key
   *  (undefined = placeholder, its artwork is not there) and whether it is shown; [] without a scene. */
  furniture(): DrawnPiece[];
  /** A player's sprite as drawn (any session): feet x/y, frame index and the walking-pose flag
   *  (after the WALK_GRACE_S grace period); null for an unknown sessionId or without a scene. */
  playerRender(sessionId: string): PlayerRenderInfo | null;
  /** Client-pixel point at the middle of a player's body (click it to open their profile); null for an unknown sessionId. */
  playerScreenPoint(sessionId: string): { x: number; y: number } | null;
  /** Client-pixel point of a world position (e2e drags onto a yard cell); null without a scene. */
  worldToScreen(x: number, y: number): { x: number; y: number } | null;
  /** Canvas texts and the action button as drawn; null until the scene is built. */
  canvasUi(): CanvasUiInfo | null;
  /** Count of scene `update` calls and of slow ones (delta > 25 ms); null without a scene. */
  frameStats(): FrameStats | null;
  /** Graphics level in use and what the last frame cost (draw calls, vertices, objects, texture memory); null without a scene. */
  graphics(): GraphicsStats | null;
  /** Show the "Máy hơi chậm?" line: in test mode the frame rate never brings it up by itself (busy machines). */
  slowHint(): void;
};

declare global {
  interface Window {
    __GAME__?: GameTestHook;
  }
}

// Evaluated once at page load: the URL is rewritten later (?room=...), so it must not be re-read.
export const isTestMode = new URLSearchParams(location.search).get(TEST_MODE_PARAM) === "1";

/** Assign `window.__GAME__` so e2e tests can drive the game; a no-op outside test mode. */
export function installTestHook(room: Room<BobaShopState>, getShopScene: () => StationLabelScene | undefined, slowHint: () => void): void {
  if (!isTestMode) return;
  window.__GAME__ = {
    room,
    send: (type, payload) => room.send(type, payload),
    state: room.state,
    tiles: () => Object.fromEntries(room.state.tiles ?? []),
    tileRotations: () => Object.fromEntries(room.state.tileRotations ?? []),
    stationLabels: () => getShopScene()?.stationLabelTexts() ?? [],
    stationBodies: () => getShopScene()?.stationBodies() ?? [],
    pondRod: (sessionId = room.sessionId) => (getShopScene()?.pondRodInfo(sessionId) ?? null) as PondRodInfo | null,
    pondRender: () => (getShopScene()?.pondRenderInfo(room.sessionId) ?? null) as PondRenderInfo | null,
    farmTool: (sessionId) => getShopScene()?.farmToolInfo(sessionId) ?? null,
    umbrella: (sessionId) => getShopScene()?.umbrellaInfo(sessionId) ?? null,
    farmWorkers: () => getShopScene()?.farmWorkerRenderInfo() ?? [],
    weatherRender: () => getShopScene()?.weatherRenderInfo() ?? null,
    lights: () => getShopScene()?.lightRenderInfo() ?? [],
    pets: () => getShopScene()?.petRenderInfo() ?? [],
    house: () => getShopScene()?.houseRenderInfo() ?? null,
    petHearts: () => getShopScene()?.petHearts() ?? [],
    livestock: () => getShopScene()?.livestockRenderInfo() ?? null,
    minigame: () => getShopScene()?.miniGameRenderInfo() ?? null,
    staffRender: () => getShopScene()?.staffRenderInfo() ?? null,
    chefRender: () => getShopScene()?.chefRenderInfo() ?? null,
    guests: () => getShopScene()?.guestRenderInfo() ?? [],
    farmBird: () => getShopScene()?.farmBirdRenderInfo() ?? null,
    farmBirds: () => getShopScene()?.farmBirdsRenderInfo() ?? [],
    mapFrameStats: () => getShopScene()?.mapFrameStats() ?? null,
    textureStats: () => getShopScene()?.textureStats() ?? null,
    furniture: () => getShopScene()?.drawnFurniture() ?? [],
    playerRender: (sessionId) => getShopScene()?.playerRenderInfo(sessionId) ?? null,
    playerScreenPoint: (sessionId) => getShopScene()?.playerScreenPoint(sessionId) ?? null,
    worldToScreen: (x, y) => getShopScene()?.worldScreenPoint(x, y) ?? null,
    canvasUi: () => getShopScene()?.canvasUiInfo() ?? null,
    frameStats: () => getShopScene()?.frameStats() ?? null,
    graphics: () => getShopScene()?.graphicsStats() ?? null,
    slowHint,
  };
}
