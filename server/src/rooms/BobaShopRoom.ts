import { randomUUID } from "node:crypto";
import { Room, ServerError, type Client, type Deferred } from "colyseus";
import {
  ALL_STATIONS,
  isLegacyCradlePair,
  LEGACY_CRADLE_CARRIER,
  CARRY_REACH,
  findPartner,
  HUG_GAP,
  HUG_REACH,
  KISS_GAP,
  KISS_REACH,
  STAFF_HOME,
  CHEF_HOME,
  footprintOf,
  getDecorationDef,
  BURN_SECONDS,
  BURNT_ITEM,
  EMPTY_CUP,
  EMPTY_HAND,
  encodeCaught,
  encodeLook,
  shownLook,
  FASHION,
  FASHION_RESULT,
  FAST_SERVICE_TIP,
  fishCountFor,
  FISH_SECONDS,
  FISHING_EXP,
  GamePhase,
  farmCropExp,
  getFarmCrop,
  FISH_TURN_SECONDS,
  HOOK_SPEED,
  JoinError,
  MAX_PLAYERS,
  SMALL_ROOM_PLAYERS,
  MINIGAME_PROTOCOL,
  CustomerKind,
  GROUP_EXTRA_TIME_PER_DRINK,
  MACHINE_OVERFLOW_SECONDS,
  MISSED_ORDER_PENALTY,
  PICKY_FAST_BONUS,
  POND_ENTRY_SPAWN,
  REEL_DECAY,
  REEL_POS_FALL,
  REEL_POS_RISE,
  REEL_START,
  REEL_TIMEOUT,
  VIP_DURATION_SECONDS,
  VIP_PRICE_MULTIPLIER,
  WATER,
  biteChance,
  sweepTouch,
  comboBonusRate,
  getCustomer,
  getFish,
  VIP_FISH,
  getMenuItem,
  getRod,
  getVenue,
  isVenue,
  isDrinkServed,
  orderDrinkIds,
  pendingDrinkIds,
  pendingDrinksAt,
  pendingOrderDrinkIds,
  parseFarmAction,
  pickCustomerKind,
  pickFishSpecies,
  reelDifficulty,
  DUET_BEATS,
  DUET_BEAT_GAP,
  DUET_FIRST_BEAT,
  DUET_HITS_NEEDED,
  DUET_MAX_MISSES,
  DUET_WINDOW,
  MERMAID_APPEAR_MAX,
  MERMAID_APPEAR_MIN,
  MERMAID_STAY,
  seatTableMap,
  tablesWaiting,
  SEAT_COOLDOWN_SECONDS,
  SEAT_RETRY_SECONDS,
  SHIFT_EXP,
  TAKEAWAY_CHANCE,
  LEGACY_CUSTOMER_IDS,
  JOIN_REQUEST_EXPIRES_MS,
  RECONNECT_GRACE_SECONDS,
  REPLACED_CLOSE_CODE,
  PROCESSES,
  RESTAURANT_SPAWN_POINTS,
  ARRIVAL_SPAWN_POINTS,
  Messages,
  ServerEvents,
  StationType,
  type LegacyCharacter,
  getLegacyCharacter,
  isFarmToolAction,
  normalizeRoomTitle,
  normalizeUsername,
  usernameKey,
  findInteractTarget,
  planInteraction,
  planLieDown,
  planSit,
  planServeTable,
  bedSpots,
  bedExitPoint,
  findBedSpot,
  seatSpots,
  seatExitPoint,
  findSeatSpot,
  isPlayerSeatEnabled,
  areaOf,
  doorAt,
  doorsWith,
  houseDoor,
  housePaid,
  houseRoom,
  houseSlotAt,
  canStayInRoom,
  houseWayOut,
  HOUSE_WALLS_OFF,
  type BuildHouseWallsMessage,
  samePlace,
  fromSmallRoom,
  toSmallRoom,
  normalizeRotation,
  snapToGrid,
  canPlaceDecoration,
  SMALL_HOUSE_ROOM,
  MAX_HOUSES,
  parseHouseAction,
  isProcess,
  makeFood,
  venueMenu,
  venueOrderDuration,
  venueFor,
  venueSpawnInterval,
  type BedSpot,
  type SeatSpot,
  type DebugReelModeMessage,
  type DebugSpawnMermaidMessage,
  type DebugOrderMessage,
  type DebugWeatherMessage,
  WEATHER_SLOT_SECONDS,
  type DebugWarpMessage,
  type FarmSave,
  type FishDef,
  type ProgressSave,
  PLAYER_SPEED,
  resolveCollisions,
  cupContents,
  makeCup,
  PLAYER_RADIUS,
  cellRect,
  foodKey,
  inRect,
  isInYard,
  type BuildTilesMessage,
  type DeliveredEvent,
  type InvitePlayerMessage,
  type InvitePayload,
  type InviteResultEvent,
  type JoinRequestEvent,
  type JoinRequestGoneEvent,
  type JoinRequestResultEvent,
  type MenuItem,
  type MoveTileMessage,
  type ReelMessage,
  type RespondJoinMessage,
  type SellTileMessage,
  type StartShiftMessage,
  type Venue,
  type HouseResultEvent,
  type DoorDef,
  type HousesLike,
  type PlacedHouse,
  type MachineOverflowEvent,
  type OrderExpiredEvent,
  type JoinOptions,
  type PositionMessage,
  type RoomMetadata,
  EVENT_GIFT,
  EVENT_GIFT_SEEN,
  EVENT_IDS,
  hasMoneyGift,
  type EventGiftEvent,
  type EventGiftSeenMessage,
  PET_PAT_SERVER_MS,
  getBuildTile,
  parsePetTileId,
  tileKey,
  type PatPetMessage,
  type PetPattedEvent,
  NOEL_ALL_PARTS,
  NOEL_REFRESH_SECONDS,
  type DebugNoelMessage,
  TET_ALL_PARTS,
  TET_SPECIAL_MENU,
  type DebugTetMessage,
  type DebugGiftBoxMessage,
  DEBUG_GIFT_BOX,
  GIFT_BOX_DAILY_LIMIT,
  GIFT_BOX_TAKEN,
  LIVESTOCK_ACTION,
  LIVESTOCK_RESULT,
  LIVESTOCK_SCENE,
  LIVESTOCK_WORK,
  LIVESTOCK_YARD_SPAWN,
  livestockRequestId,
  parseLivestockAction,
  type LivestockResultEvent,
  type LivestockSceneEvent,
  formatMoneyFull,
  mapWorldOf,
  landingNear,
  planTravel,
  travelBlockedReason,
  type MapTravelMessage,
  type MapTravelResultEvent,
  type MapWorld,
} from "@boba/shared";
import { MiniGames } from "../minigame/MiniGames.js";
import { RateLimit } from "../minigame/RateLimit.js";
import { LivestockLimits } from "../livestock/limits.js";
import { mirrorLivestock, syncCounts } from "../livestock/mirror.js";
import { handleFashionMessage } from "../fashion/actions.js";
import { legacyCharacterFor } from "../fashion/players.js";
import { noelParts, tetParts } from "../noelExtras/eventState.js";
import { GiftBoxField } from "../noelExtras/giftBoxes.js";
import { eventSaleClosed } from "../noelExtras/furnitureSale.js";
import { StaffBot } from "../shop/StaffBot.js";
import { ChefBot } from "../shop/ChefBot.js";
import { BobaShopState, Decoration, FarmBird, FarmPlot, FarmWorker, Fish, GiftBox, HouseState, Order, Player, Station } from "@boba/shared/schema";
import { eventConfig, isEventRunning } from "../events/EventStore.js";
import { openShop, shopOf, type Piece, type SharedShop, type ShopEvent } from "../shop/SharedShop.js";
import { loadUser } from "../persistence/ShopStore.js";
import { registerJoinRequestHandler, registerSeatLookup, sendInvite, sendToPlayer } from "./PresenceRoom.js";
import { onSessionsEnd, requirePlayer, stillAllowed } from "./playerAccess.js";

const FIRST_ORDER_DELAY_SECONDS = 2;
/** Override shift length for quick testing, e.g. SHIFT_SECONDS=20 npm run dev. */
const shiftDuration = (venue: string) => Number(process.env.SHIFT_SECONDS) || getVenue(venue).shiftSeconds;
/** Override fishing session length for tests, e.g. FISH_SECONDS=20 (see FISH_SECONDS in @boba/shared). */
const fishDuration = () => Number(process.env.FISH_SECONDS) || FISH_SECONDS;
/**
 * Test mode for fishing (FISH_TEST=1): every fish spawns as a Cá rô that always bites, so e2e runs
 * don't depend on luck. Progression is unchanged, just deterministic.
 */
const FISH_TEST = process.env.FISH_TEST === "1";
/** Fish positions go to the schema at most this often (the sim runs at 60 Hz; patches cost bandwidth). */
const FISH_SYNC_SECONDS = 0.1;
const DELIVERY_CLEAR_SECONDS = 0.8;
/** One-time invite tokens expire after this long (see handleInvitePlayer). */
const INVITE_EXPIRES_MS = 2 * 60 * 1000;
/**
 * The garden ticks this often (sparse on purpose, not 60/s): its deadlines are absolute unix ms, so
 * one tick per second is plenty to keep phases, workers and the bird moving (see tickFarm).
 */
const FARM_TICK_SECONDS = 1;
/** The hired workers' sowing and harvests are reported together, at most once every this many seconds. */
const FARM_WORK_NOTICE_SECONDS = 5;

/** A closing room waits at most this long for its shops to reach storage; later retries run in the background. */
const DISPOSE_FLUSH_MS = 5000;
/** Connections a room accepts on top of its players (see BobaShopRoom.maxClients). */
const SPARE_CONNECTIONS = 6;
/** Where players stand when a tea shop shift starts (below the counters), one per Player.colorIndex. */
const SPAWN_POINTS = [
  { x: 300, y: 400 },
  { x: 500, y: 400 },
  { x: 400, y: 470 },
  { x: 200, y: 470 },
  { x: 600, y: 470 },
];
const spawnPoints = (venue: string) => (venue === "restaurant" ? RESTAURANT_SPAWN_POINTS : SPAWN_POINTS);

/**
 * Movement anti-teleport: each player earns travel budget at PLAYER_SPEED * MOVE_BUDGET_SLACK per second,
 * capped so that bursts of delayed packets still pass but warping across the shop does not.
 */
const MOVE_BUDGET_SLACK = 1.3;
const MOVE_BUDGET_CAP = PLAYER_SPEED * 1.5;
/** Collision corrections smaller than this are accepted silently (float noise between client and server). */
const COLLISION_TOLERANCE = 2;
const DIRECTIONS = new Set<string>(["up", "down", "left", "right"]);

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface MoveBudget {
  budget: number;
  lastAt: number;
}

/** A fish as simulated (its synced body lives in the schema; this is the authoritative position). */
/** How often each player is checked for an event gift to receive (or a gift card to be shown again). */
const GIFT_CHECK_SECONDS = 3;

/** One mermaid duet in progress (room-internal; the synced bits are Player.duet*). */
interface DuetSim {
  /** Seconds since the bite. */
  clock: number;
  /** Beats judged so far (hits + misses). */
  judged: number;
  hits: number;
  misses: number;
  /** Press edges received since the last tick (so a quick press-release inside one tick is kept). */
  taps: number;
}

interface FishSim {
  x: number;
  y: number;
  /** x one tick earlier (hook sweeps are relative to the fish). */
  prevX: number;
  dir: 1 | -1;
  species: string;
}

/** Validated join request (returned by onAuth, available as client.auth in onJoin). */
interface JoinAuth {
  character: LegacyCharacter;
  name: string;
  key: string;
  deviceId: string;
  /** The client can show event gifts (JoinOptions.eventGifts). */
  eventGifts: boolean;
  /** The client knows the livestock farm (JoinOptions.livestock). */
  livestock: boolean;
  /** The client knows several houses (JoinOptions.houses). */
  houses: boolean;
  /** The client knows partition walls in them (JoinOptions.houseWalls). */
  houseWalls: boolean;
  /** The client knows the mini games (MINIGAME_PROTOCOL in JoinOptions.minigame). */
  minigame: boolean;
  /** The client knows the Tet menu (JoinOptions.tet). */
  tet: boolean;
  /** The client knows rooms of MAX_PLAYERS (JoinOptions.bigRoom). */
  bigRoom: boolean;
  /** See stillAllowed. */
  pass: number;
  /** The invite spent to get here: handed back if the last seat goes to someone else before onJoin. */
  invite?: Invite;
}

/** A one-time invite token (see handleInvitePlayer). */
interface Invite {
  token: string;
  expires: number;
}

/** A lobby player waiting for the host's answer (see handleJoinRequest). */
interface PendingJoinRequest {
  name: string;
  expires: number;
  timer: ReturnType<typeof setTimeout>;
}

/** Where each username currently plays, across all rooms (one seat per name). */
interface Seat {
  room: BobaShopRoom;
  sessionId: string;
  deviceId: string;
  online: boolean;
}
const seats = new Map<string, Seat>();
// The presence room reports which game room each online player is in: it asks the seats map owned
// here through this callback (so PresenceRoom doesn't have to import this module back).
registerSeatLookup((key) => seats.get(key)?.room.roomId);
// Their player goes, like when the name joins another room; the room itself and every shop stay as they are.
onSessionsEnd((key) => {
  seats.get(key)?.room.releaseName(key);
  seats.delete(key);
});
/** Live game rooms by room id: the presence room routes lobby join requests to the right one. */
const rooms = new Map<string, BobaShopRoom>();
// Lobby join requests (Messages.RequestJoin) arrive through the presence room: it looks the room up
// in `rooms` above and calls back into it (again, no import cycle the other way).
registerJoinRequestHandler((roomId, fromName, fromKey) => {
  const room = rooms.get(roomId);
  return room ? room.handleJoinRequest(fromName, fromKey) : "Không tìm thấy phòng";
});

export class BobaShopRoom extends Room<{ state: BobaShopState; metadata: RoomMetadata }> {
  /**
   * Connections, not players: a player coming back (same name) joins as a new client while their old,
   * dropped connection still holds its seat, and other guests may be knocking at the same moment. Those
   * must reach onAuth to be told the room is full (Colyseus itself refuses with an English message).
   * The real limit (roomLimit players) is checked by noSeatFor in onAuth and again in onJoin.
   */
  maxClients = MAX_PLAYERS + SPARE_CONNECTIONS;
  state = new BobaShopState();

  /**
   * Real (fractional) seconds left in the shift / fishing session. The schema only mirrors them
   * rounded up to whole seconds, so the clock does not produce a state patch on every tick.
   */
  private shiftClock = 0;
  private fishClock = 0;
  /** Test-only shift of the weather slot (debug_weather); 0 in normal runs. */
  private weatherSlotOffset = 0;
  /** sessionId -> username key of the player on that session. */
  private sessionNames = new Map<string, string>();
  /** Dropped sessions waiting to reconnect (rejecting one ends its wait). */
  private reconnections = new Map<string, Deferred<Client>>();
  /** Sessions whose player was handed over to a newer session (or moved to another room): leaving must not remove it. */
  private replaced = new Set<string>();
  /** Username key of whoever opened the room, and their shop (the furniture shown here). */
  private hostKey = "";
  private hostShop?: SharedShop;
  private unsubscribeShop?: () => void;
  /** One-time invite tokens by target username key (see handleInvitePlayer / onAuth). */
  private invites = new Map<string, Invite>();
  /** Lobby players waiting for the host to let them in, by username key. */
  private joinRequests = new Map<string, PendingJoinRequest>();
  /** Username key -> stop mirroring that player's wallet into their Player.money. */
  private walletSubs = new Map<string, () => void>();
  /** Every shop this room changed (flushed when the room closes). */
  private touchedShops = new Set<SharedShop>();
  /** Seconds until the next sparse garden tick (see update / tickFarm). */
  private farmTickLeft = FARM_TICK_SECONDS;
  /** Seconds until the Noel and Tet event states are read again. */
  private noelRefreshLeft = 0;
  /** Test-only (debug_noel, DEBUG_WARP=1): forced Noel bits; null = follow the event. */
  private noelOverride: number | null = null;
  /** Test-only (debug_tet, DEBUG_WARP=1): the same for Tet. */
  private tetOverride: number | null = null;
  /** The Noel gift boxes and Tet envelopes in the yard (synced as state.giftBoxes). Whoever takes one is paid into their own wallet. */
  private giftBoxes?: GiftBoxField;
  /** Seconds left before the workers' work waiting in the host's shop (SharedShop.farmWork) is reported. */
  private farmWorkDueIn = FARM_WORK_NOTICE_SECONDS;
  /** The same for the livestock workers (SharedShop.livestockWork). */
  private livestockWorkDueIn = FARM_WORK_NOTICE_SECONDS;
  /** Sessions whose client knows the livestock farm: only they see its gate, go in and get its messages. */
  private livestockSessions = new Set<string>();
  private livestockLimits = new LivestockLimits();
  /** Each trip over the map checks where one can walk: a few ms. */
  private travelLimit = new RateLimit(5, 2);
  /** Sessions whose client knows several houses and their full-size rooms (see updateHouseRooms). */
  private houseSessions = new Set<string>();
  /** Sessions whose client knows partition walls in the houses (see syncHouseWalls). */
  private wallSessions = new Set<string>();
  /** Sessions whose client knows the Tet menu. */
  private tetSessions = new Set<string>();
  /** Sessions whose client knows rooms of MAX_PLAYERS (see roomLimit). */
  private bigRoomSessions = new Set<string>();
  /** The mini game: its invite and the running game. */
  private miniGames = new MiniGames({
    state: this.state,
    tell: (sessionId, news) => this.clients.getById(sessionId)?.send(ServerEvents.MiniGameNews, news),
    forward: (sessionId, report) => this.clients.getById(sessionId)?.send(ServerEvents.MiniGameFriend, report),
    place: (sessionId, player, at) => this.placeForMiniGame(sessionId, player, at),
    record: (level, ms) => this.hostShop?.recordClimb(level, ms) ?? false,
  });
  /** The tea shop's staff NPC (mirrored into state.staff by syncStaff). */
  private staff = new StaffBot();
  /** The restaurant's chef NPC (mirrored into state.chef by syncChef). */
  private chef = new ChefBot();

  /** Sessions whose client can show event gifts -> seconds until they are next checked for one (see giveEventGifts). */
  private giftDueIn = new Map<string, number>();
  private moveBudgets = new Map<string, MoveBudget>();
  private deliveryTimers = new Map<string, number>();
  private orderSeq = 0;
  private orderSpawnTimer = FIRST_ORDER_DELAY_SECONDS;
  /** Seat id -> seconds left before a new customer may sit there (the previous one is walking out). */
  private seatCooldowns = new Map<string, number>();
  /** When each session last patted a pet (ms). */
  private lastPats = new Map<string, number>();

  // Fishing (room-internal sim state; the synced bits live in the schema, see Fish / Player fields)
  /** sessionId -> fish swimming positions (authoritative; synced to state.fish every FISH_SYNC_SECONDS). */
  private fishSim = new Map<string, FishSim>();
  private fishSyncTimer = 0;
  private fishSeq = 0;
  /** sessionId -> id of the fish on that player's hook. */
  private hookedFish = new Map<string, string>();
  /** sessionId -> reel held (true) or released; only matters while a fish is on the hook. */
  private reelHolding = new Map<string, boolean>();
  /** sessionId -> seconds since the fish took the hook (it escapes after REEL_TIMEOUT). */
  private hookTimer = new Map<string, number>();
  /** sessionId -> fish that already rolled on this player's current drop (one roll per drop each). */
  private biteRolled = new Map<string, Map<string, boolean>>();
  /** Test-only (debug_reel_mode `{ miss: true }`): sessions whose hook every ordinary fish dodges. */
  private biteNever = new Set<string>();
  /** sessionId -> safe-zone drift direction and seconds since the last jerk (see updateHookReel). */
  private reelZone = new Map<string, { dir: 1 | -1; jerkTimer: number }>();
  /** Test-only (debug_reel_mode, DEBUG_WARP=1): sessions whose reel uses the real safe zone. */
  private reelReal = new Set<string>();
  /** sessionId -> the mermaid duet on that player's hook. */
  private duets = new Map<string, DuetSim>();
  /** Seconds until the mermaid next appears (counts down while she is not in the pond). */
  private mermaidTimer = 0;
  /** Seconds the mermaid still stays in the pond (paused while she is on a hook). */
  private mermaidLeft = 0;
  /** Usernames that took part in the current fishing session (started it or cast a valid line). */
  private fishingParticipants = new Set<string>();
  /**
   * What each username landed in the current (or last) session. An entry means the session's EXP was given, so it is
   * never given twice; a player who left and came back gets their catch back from it.
   */
  private fishingTally = new Map<string, Pick<Player, "fishCaught" | "fishEarned" | "bestCatch">>();

  messages = {
    position: (client: Client, payload: PositionMessage) => {
      this.handlePosition(client, payload);
    },
    [FASHION]: (client: Client, payload: unknown) => {
      const key = this.sessionNames.get(client.sessionId);
      if (key) client.send(FASHION_RESULT, handleFashionMessage(shopOf(key), payload));
    },
    interact: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleInteract(client);
    },
    buy_decoration: (client: Client, payload: { kind: string; x: number; y: number; rotation?: number }) => {
      if (this.isInMiniGame(client)) return;
      this.handleBuyDecoration(client, payload);
    },
    move_decoration: (client: Client, payload: { id: string; x: number; y: number; rotation?: number }) => {
      if (this.isInMiniGame(client)) return;
      this.handleMoveDecoration(client, payload);
    },
    sell_decoration: (client: Client, payload: { id: string }) => {
      if (this.isInMiniGame(client)) return;
      this.handleSellDecoration(client, payload);
    },
    use_door: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleUseDoor(client);
    },
    [Messages.MapTravel]: (client: Client, payload?: Partial<MapTravelMessage>) => {
      this.handleMapTravel(client, payload);
    },
    dance: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleDance(client);
    },
    tantrum: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleTantrum(client);
    },
    sleep: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleSleep(client);
    },
    carry: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleCarry(client);
    },
    cradle: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleCradle(client);
    },
    hug: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleHug(client);
    },
    kiss: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleKiss(client);
    },
    pat_pet: (client: Client, payload: PatPetMessage) => {
      if (this.isInMiniGame(client)) return;
      this.handlePatPet(client, payload);
    },
    build_tiles: (client: Client, payload: BuildTilesMessage) => {
      if (this.isInMiniGame(client)) return;
      this.handleBuildTiles(client, payload);
    },
    move_tile: (client: Client, payload: MoveTileMessage) => {
      if (this.isInMiniGame(client)) return;
      this.handleMoveTile(client, payload);
    },
    sell_tile: (client: Client, payload: SellTileMessage) => {
      if (this.isInMiniGame(client)) return;
      this.handleSellTile(client, payload);
    },
    [EVENT_GIFT_SEEN]: (client: Client, payload?: Partial<EventGiftSeenMessage>) => {
      const key = this.sessionNames.get(client.sessionId);
      const id = EVENT_IDS.find((event) => event === payload?.event);
      if (key && id) shopOf(key).markEventGiftSeen(id, payload?.round);
    },
    leave_bed: (client: Client) => {
      const player = this.state.players.get(client.sessionId);
      if (player?.bedId) this.getUp(client.sessionId, player);
    },
    leave_seat: (client: Client) => {
      const player = this.state.players.get(client.sessionId);
      if (player?.seatId) this.standUp(client.sessionId, player);
    },
    start_shift: (client: Client, payload?: StartShiftMessage) => {
      // A shift can't run during a fishing session (the reverse guard is in handleStartFishing).
      if (this.state.fishPhase === "fishing") {
        return client.send(ServerEvents.InteractFailed, { reason: "Đang câu cá, chờ hết phiên câu nhé" });
      }
      if (this.state.phase !== GamePhase.Playing) this.startShift(isVenue(payload?.venue) ? payload.venue : "shop");
    },
    start_fishing: (client: Client) => {
      if (this.isInMiniGame(client)) return;
      this.handleStartFishing(client);
    },
    cast: (client: Client) => {
      this.handleCast(client);
    },
    reel: (client: Client, payload: ReelMessage) => {
      this.handleReel(client, payload);
    },
    retract: (client: Client) => {
      this.handleRetract(client);
    },
    upgrade_rod: (client: Client) => {
      this.handleUpgradeRod(client);
    },
    house_action: (client: Client, payload: unknown) => {
      if (this.isInMiniGame(client)) return;
      this.handleHouseAction(client, payload);
    },
    build_house_walls: (client: Client, payload: BuildHouseWallsMessage) => {
      if (this.isInMiniGame(client)) return;
      this.handleBuildHouseWalls(client, payload);
    },
    farm_action: (client: Client, payload: unknown) => {
      this.handleFarmAction(client, payload);
    },
    [LIVESTOCK_ACTION]: (client: Client, payload: unknown) => {
      this.handleLivestock(client, payload);
    },
    [Messages.MiniGame]: (client: Client, payload: unknown) => {
      this.miniGames.handle(client.sessionId, payload);
    },
    [Messages.MiniGameReport]: (client: Client, payload: unknown) => {
      this.miniGames.report(client.sessionId, payload);
    },
    invite_player: (client: Client, payload: InvitePlayerMessage) => {
      this.handleInvitePlayer(client, payload);
    },
    respond_join: (client: Client, payload: RespondJoinMessage) => {
      this.handleRespondJoin(client, payload);
    },
    // Registered only for e2e runs (server env DEBUG_WARP=1): teleports the player anywhere.
    ...(process.env.DEBUG_WARP === "1"
      ? {
          debug_warp: (client: Client, payload: DebugWarpMessage) => {
            this.handleDebugWarp(client, payload);
          },
          debug_reel_mode: (client: Client, payload: DebugReelModeMessage) => {
            this.handleDebugReelMode(client, payload);
          },
          debug_spawn_mermaid: (client: Client, payload?: DebugSpawnMermaidMessage) => {
            this.handleDebugSpawnMermaid(client, payload);
          },
          debug_order: (_client: Client, payload: DebugOrderMessage) => {
            this.handleDebugOrder(payload);
          },
          debug_weather: (_client: Client, payload: DebugWeatherMessage) => {
            this.handleDebugWeather(payload);
          },
          debug_noel: (_client: Client, payload: DebugNoelMessage) => {
            this.noelOverride = typeof payload?.parts === "number" ? payload.parts & NOEL_ALL_PARTS : null;
            this.updateNoel(NOEL_REFRESH_SECONDS);
          },
          debug_tet: (_client: Client, payload: DebugTetMessage) => {
            this.tetOverride = typeof payload?.parts === "number" ? payload.parts & TET_ALL_PARTS : null;
            this.updateNoel(NOEL_REFRESH_SECONDS);
          },
          [DEBUG_GIFT_BOX]: (_client: Client, payload?: DebugGiftBoxMessage) => {
            const { x, y } = payload ?? {};
            this.giftBoxes?.drop(typeof x === "number" && typeof y === "number" ? { x, y } : undefined);
          },
        }
      : {}),
  };

  async onCreate(options: Partial<JoinOptions> = {}) {
    // The room shows the furniture of whoever opens it: load their shop before anyone joins.
    const host = normalizeUsername(options.username);
    if (!host) throw new ServerError(JoinError.BAD_NAME, "Tên không hợp lệ");
    this.hostKey = usernameKey(host);
    await requirePlayer(host, this.hostKey, options.pinToken);
    await this.requireCharacter(this.hostKey);
    const hostShop = await this.openShop(host, this.hostKey);
    rooms.set(this.roomId, this); // so the presence room can route lobby join requests here
    this.hostShop = hostShop;
    this.touchedShops.add(hostShop);
    this.mirrorShop();
    // The garden kept growing since the last room: catch it up, then mirror it ("farm" events keep it live).
    hostShop.tickFarm();
    this.mirrorFarm(hostShop.farm);
    mirrorLivestock(this.state.livestock, hostShop.livestock);
    this.miniGames.showBest(hostShop.climbBest);
    // All done before this room.
    if (hostShop.farmWork) hostShop.farmWork.away = true;
    if (hostShop.livestockWork) hostShop.livestockWork.away = true;
    this.unsubscribeShop = hostShop.subscribe((event) => this.onShopEvent(event));

    this.state.mapTravel = true;
    this.updateWeather();
    this.updateNoel(NOEL_REFRESH_SECONDS);
    this.giftBoxes = new GiftBoxField(this.state, {
      makeBox: ({ x, y }) => Object.assign(new GiftBox(), { x, y }),
      pay: (sessionId, amount) => {
        const key = this.sessionNames.get(sessionId);
        return key ? shopOf(key).openGiftBox(amount) : undefined;
      },
      taken: (event) => this.broadcast(GIFT_BOX_TAKEN, event),
      refused: (sessionId, event) =>
        this.clients.getById(sessionId)?.send(ServerEvents.Notice, {
          text: `Bạn đã mở đủ ${GIFT_BOX_DAILY_LIMIT} ${event === "tet" ? "bao lì xì" : "hộp quà"} hôm nay, mai quay lại nhé!`,
        }),
    });
    this.state.hostName = host;
    this.state.roomName = normalizeRoomTitle(options.roomName, `Phòng của ${host}`);
    this.updateListing();

    for (const def of ALL_STATIONS) {
      const station = new Station();
      station.id = def.id;
      station.type = def.type;
      station.x = def.x;
      station.y = def.y;
      this.state.stations.set(def.id, station);
    }

    this.state.staff.x = STAFF_HOME.x;
    this.state.staff.y = STAFF_HOME.y;
    this.state.chef.x = CHEF_HOME.x;
    this.state.chef.y = CHEF_HOME.y;

    // Server-authoritative simulation at 60Hz; patches go out at ~30Hz (smoother fish/hook for clients).
    this.setSimulationInterval((deltaTime) => this.update(deltaTime / 1000), 1000 / 60);
    this.patchRate = 1000 / 30;
  }

  // ---------------------------------------------------------------- Players: join / drop / come back / leave

  /** Check the username, its PIN token and that there's a seat (a returning player reuses their own). */
  async onAuth(_client: Client, options: Partial<JoinOptions> = {}): Promise<JoinAuth> {
    const name = normalizeUsername(options.username);
    if (!name) throw new ServerError(JoinError.BAD_NAME, "Tên không hợp lệ");
    const key = usernameKey(name);
    const deviceId = typeof options.deviceId === "string" ? options.deviceId.slice(0, 64) : "";
    const pass = await requirePlayer(name, key, options.pinToken);

    const seat = seats.get(key);
    // Same name still connected from another browser: someone else is using it. From the same browser
    // it's our own stale tab (closed but not noticed yet, or still open): the new tab takes over.
    if (seat?.online && seat.deviceId !== deviceId) {
      throw new ServerError(JoinError.NAME_TAKEN, `Tên “${name}” đang có người dùng, chọn tên khác nhé`);
    }
    const noSeat = this.noSeatFor(key, options.bigRoom === true);
    if (noSeat) throw new ServerError(JoinError.ROOM_FULL, noSeat);
    // Private room: joining needs a one-time invite token — unless the joiner is the host or is coming
    // back to their own seat, or the e2e server (DEBUG_WARP=1) lets old specs join by room id.
    let invite: Invite | undefined;
    if (key !== this.hostKey && seat?.room !== this && process.env.DEBUG_WARP !== "1") {
      invite = this.consumeInviteToken(key, options.inviteToken);
      if (!invite) throw new ServerError(JoinError.NOT_INVITED, "Phòng riêng tư, cần được mời");
    }
    try {
      // The player's own wallet: their share of each shift goes there.
      const character = await this.requireCharacter(key);
      await this.openShop(name, key);
      return { name, key, deviceId, character, pass, invite, eventGifts: options.eventGifts === true, livestock: options.livestock === true, houses: options.houses === true, houseWalls: options.houses === true && options.houseWalls === true, minigame: options.minigame === MINIGAME_PROTOCOL, tet: options.tet === true, bigRoom: options.bigRoom === true };
    } catch (err) {
      this.returnInvite(key, invite);
      throw err;
    }
  }

  /** How many players the room takes: SMALL_ROOM_PLAYERS while one of them (`but` this name) has a client that knows no bigger room. */
  private roomLimit(but = ""): number {
    const everyoneKnows = [...this.state.players.keys()].every((id) => this.sessionNames.get(id) === but || this.bigRoomSessions.has(id));
    return everyoneKnows ? MAX_PLAYERS : SMALL_ROOM_PLAYERS;
  }

  private isFull(): boolean {
    return this.state.players.size >= this.roomLimit();
  }

  /**
   * Why there is no seat for this name, if so. Their own seat, kept while they are away, stays theirs, unless they come
   * back with a client that doesn't know rooms this big.
   */
  private noSeatFor(key: string, bigRoom: boolean): string | undefined {
    const others = this.state.players.size - (seats.get(key)?.room === this ? 1 : 0);
    const limit = this.roomLimit(key);
    if (others >= limit) return "Phòng đã đủ người";
    if (!bigRoom && others >= SMALL_ROOM_PLAYERS) return "Phòng đang có hơn 2 người, bạn tải lại trang để cập nhật game rồi vào nhé";
    return undefined;
  }

  onJoin(client: Client) {
    const { name, key, deviceId, character, pass, invite, eventGifts, livestock, houses, houseWalls, minigame, tet, bigRoom } = client.auth as JoinAuth;
    try {
      stillAllowed(name, key, pass);
    } catch (err) {
      this.returnInvite(key, invite);
      throw err;
    }
    // onAuth awaited storage since its check: another guest may have taken the last seat meanwhile. Nothing
    // below awaits, so this check and taking the seat can't be interleaved with another join.
    const noSeat = this.noSeatFor(key, bigRoom);
    if (noSeat) {
      this.returnInvite(key, invite);
      throw new ServerError(JoinError.ROOM_FULL, noSeat);
    }
    const seat = seats.get(key);
    let player: Player;
    let arriving = false;
    if (seat?.room === this) {
      // Coming back under the same name: keep the same character, position and held cup.
      this.miniGames.rejoin(seat.sessionId, client.sessionId, minigame);
      player = this.takeOver(seat.sessionId, client.sessionId);
    } else {
      // A name can only sit in one room: leaving the old one (if any) for this one.
      seat?.room.releaseName(key);
      player = this.createPlayer();
      arriving = true;
    }
    if (minigame) this.miniGames.add(client.sessionId);
    if (houses) this.houseSessions.add(client.sessionId);
    if (houseWalls) this.wallSessions.add(client.sessionId);
    if (tet) this.tetSessions.add(client.sessionId);
    if (bigRoom) this.bigRoomSessions.add(client.sessionId);
    if (livestock) this.livestockSessions.add(client.sessionId);
    else if (areaOf(player) === "livestock") {
      // Came back with a client that can't show the farm they were in: wait in front of its gate.
      player.x = LIVESTOCK_YARD_SPAWN.x;
      player.y = LIVESTOCK_YARD_SPAWN.y;
      player.direction = "down";
      arriving = true;
    }
    if (arriving) Object.assign(player, this.freeSpot(client.sessionId, player));
    player.name = name;
    player.character = character.id;
    player.gender = character.gender;
    player.online = true;
    player.host = key === this.hostKey;
    const shop = shopOf(key);
    player.money = shop.money;
    player.rodLevel = shop.rodLevel;
    player.look = encodeLook(shownLook(shop.wardrobe, player.gender));
    player.caughtLog = encodeCaught(shop.caught);
    // Progression mirrors per player too (kept correct after reconnects and room changes).
    this.mirrorProgress(player, shop.progress);
    Object.assign(player, this.fishingTally.get(key));
    this.state.players.set(client.sessionId, player);
    this.sessionNames.set(client.sessionId, key);
    this.watchWallet(key);
    seats.set(key, { room: this, sessionId: client.sessionId, deviceId, online: true });
    if (eventGifts) this.giftDueIn.set(client.sessionId, 0);
    this.resetMoveBudget(client.sessionId);
    this.updateHouseRooms();
    if (this.state.fishPhase === "fishing") this.stockPond();
    this.closeJoinRequest(key); // in already, nothing left to ask
    // A host coming back (page refreshed) lost the popups: show the requests still waiting again.
    if (player.host) for (const request of this.joinRequests.values()) this.showJoinRequest(client, request);
    if (player.host) this.farmWorkDueIn = this.livestockWorkDueIn = FARM_WORK_NOTICE_SECONDS; // let their game load before the news
    this.updateListing();
    console.log(`[BobaShopRoom] ${name} joined ${this.roomId} (${this.state.players.size}/${this.state.maxPlayers})`);
  }

  /** Lost connection without leaving (tab closed, network): keep the seat for a while. */
  onDrop(client: Client) {
    if (this.replaced.has(client.sessionId)) return; // handed over already: onLeave cleans up
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    player.online = false;
    this.miniGames.drop(client.sessionId);
    this.setSeatOnline(client.sessionId, false);
    this.reconnections.set(client.sessionId, this.allowReconnection(client, RECONNECT_GRACE_SECONDS));
    this.updateListing();
    console.log(`[BobaShopRoom] ${player.name} dropped from ${this.roomId}, seat kept ${RECONNECT_GRACE_SECONDS}s`);
  }

  /** Same connection came back (the SDK reconnects by itself after short network drops). */
  onReconnect(client: Client) {
    this.reconnections.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (player) player.online = true;
    this.setSeatOnline(client.sessionId, true);
    this.updateListing();
  }

  /** Left for good: clicked "Rời", or didn't come back in time. */
  onLeave(client: Client) {
    const sessionId = client.sessionId;
    this.reconnections.delete(sessionId);
    this.giftDueIn.delete(sessionId);
    this.lastPats.delete(sessionId);
    this.livestockSessions.delete(sessionId);
    this.houseSessions.delete(sessionId);
    this.wallSessions.delete(sessionId);
    this.tetSessions.delete(sessionId);
    this.bigRoomSessions.delete(sessionId);
    this.livestockLimits.forget(sessionId);
    this.travelLimit.forget(sessionId);
    this.miniGames.leave(sessionId);
    if (this.replaced.delete(sessionId)) return; // the player lives on under another session (or room)

    const key = this.sessionNames.get(sessionId);
    this.sessionNames.delete(sessionId);
    if (key && seats.get(key)?.sessionId === sessionId) seats.delete(key);
    const player = this.state.players.get(sessionId);
    // Their hook comes in and any fish on it goes free.
    if (player) this.clearHook(sessionId, player);
    this.releaseCarry(sessionId);
    this.releaseEmbrace(sessionId);
    const name = player?.name;
    this.state.players.delete(sessionId);
    this.moveBudgets.delete(sessionId);
    // The debug reel flag outlives clearHook (it must survive hook resets between casts); drop it here.
    this.reelReal.delete(sessionId);
    this.biteNever.delete(sessionId);
    this.updateHouseRooms();
    if (key) this.unwatchWallet(key);
    if (key === this.hostKey) this.refuseAllJoinRequests("Chủ phòng đã rời phòng");
    this.updateListing();
    console.log(`[BobaShopRoom] ${name ?? sessionId} left ${this.roomId}`);
  }

  async onDispose() {
    rooms.delete(this.roomId);
    this.refuseAllJoinRequests("Phòng đã đóng");
    this.unsubscribeShop?.();
    for (const off of this.walletSubs.values()) off();
    this.walletSubs.clear();
    for (const [key, seat] of seats) if (seat.room === this) seats.delete(key);
    await Promise.all([...this.touchedShops].map((shop) => shop.flushWithin(DISPOSE_FLUSH_MS)));
  }

  /** The name joined another room: drop its player here without waiting for a reconnection. */
  releaseName(key: string) {
    for (const [sessionId, k] of this.sessionNames) {
      if (k !== key) continue;
      this.miniGames.leave(sessionId);
      const player = this.state.players.get(sessionId);
      if (player) this.clearHook(sessionId, player);
      this.releaseCarry(sessionId);
      this.releaseEmbrace(sessionId);
      this.state.players.delete(sessionId);
      this.moveBudgets.delete(sessionId);
      this.sessionNames.delete(sessionId);
      this.disconnectSession(sessionId);
    }
    this.updateHouseRooms();
    this.unwatchWallet(key);
    if (key === this.hostKey) this.refuseAllJoinRequests("Chủ phòng đã rời phòng");
    this.updateListing();
  }

  // ---------------------------------------------------------------- Invites (private rooms)

  /** The host invites an online player: a one-time token is pushed to them through the presence room. */
  private handleInvitePlayer(client: Client, payload: InvitePlayerMessage) {
    const rawName = typeof payload?.target === "string" ? payload.target : "";
    const name = normalizeUsername(rawName);
    const fail = (reason: string) => {
      const result: InviteResultEvent = { target: name ?? rawName, ok: false, reason };
      client.send(ServerEvents.InviteResult, result);
    };
    if (this.sessionNames.get(client.sessionId) !== this.hostKey) {
      return fail(`Chỉ chủ phòng (${this.state.hostName}) mới mời được`);
    }
    if (!name) return fail("Tên không hợp lệ");
    const key = usernameKey(name);
    if (key === this.hostKey) return fail("Không thể mời chính mình");
    if (seats.get(key)?.room === this) return fail(`${name} đã ở trong phòng`);
    if (this.isFull()) return fail("Phòng đã đủ người");
    if (!this.pushInvite(key, false)) return fail(`${name} không online`);
    const result: InviteResultEvent = { target: name, ok: true };
    client.send(ServerEvents.InviteResult, result);
  }

  /**
   * Mint a one-time invite token for `key` and push the invite to them through the presence room.
   * Returns false when they aren't online (the token isn't left waiting for them). `auto` = they
   * asked to join themselves (the host accepted their request), so their client joins straight
   * away while it still waits in the lobby, and shows the invite popup otherwise.
   */
  private pushInvite(key: string, auto: boolean): boolean {
    const token = randomUUID();
    this.invites.set(key, { token, expires: Date.now() + INVITE_EXPIRES_MS });
    const invite: InvitePayload = {
      from: this.state.hostName,
      roomId: this.roomId,
      roomName: this.state.roomName,
      token,
    };
    if (auto) invite.auto = true;
    if (!sendInvite(key, invite)) {
      this.invites.delete(key);
      return false;
    }
    return true;
  }

  /**
   * A lobby player asked to join this room (the presence room routed it here). Returns the refusal
   * reason, or undefined once the request is remembered and pushed to the host (JoinRequestEvent).
   * Public only so the module-level router registered below this class can call it.
   */
  handleJoinRequest(fromName: string, fromKey: string): string | undefined {
    if (seats.get(fromKey)?.room === this) return "Bạn đã ở trong phòng này rồi";
    if (fromKey === this.hostKey) return "Đây là phòng của bạn";
    if (this.isFull()) return "Phòng đã đủ người";
    if (this.joinRequests.has(fromKey)) return "Đang chờ chủ phòng duyệt, thử lại sau nhé";
    // The host has to be around to answer; otherwise the asker would just wait for nothing.
    const hostSessionId = [...this.sessionNames.entries()].find(([, key]) => key === this.hostKey)?.[0];
    if (!hostSessionId || this.state.players.get(hostSessionId)?.online !== true) {
      return "Chủ phòng đang không online";
    }
    const request: PendingJoinRequest = {
      name: fromName,
      expires: Date.now() + JOIN_REQUEST_EXPIRES_MS,
      timer: setTimeout(() => this.refuseJoinRequest(fromKey, "Chủ phòng chưa trả lời, xin lại sau nhé"), JOIN_REQUEST_EXPIRES_MS),
    };
    this.joinRequests.set(fromKey, request);
    const host = this.clients.getById(hostSessionId);
    if (host) this.showJoinRequest(host, request);
    return undefined;
  }

  private showJoinRequest(host: Client, request: PendingJoinRequest) {
    const event: JoinRequestEvent = { from: request.name, expiresIn: Math.max(0, request.expires - Date.now()) };
    host.send(ServerEvents.JoinRequest, event);
  }

  /** Take a request off the waiting list (its expiry is cancelled). Returns whether there was one. */
  private takeJoinRequest(key: string): boolean {
    clearTimeout(this.joinRequests.get(key)?.timer);
    return this.joinRequests.delete(key);
  }

  /** The asker got in another way (an invite, their own seat): the host's popup has nothing left to answer. */
  private closeJoinRequest(key: string) {
    const request = this.joinRequests.get(key);
    if (!request) return;
    this.takeJoinRequest(key);
    const event: JoinRequestGoneEvent = { from: request.name };
    const host = seats.get(this.hostKey);
    if (host?.room === this) this.clients.getById(host.sessionId)?.send(ServerEvents.JoinRequestGone, event);
  }

  /** End a waiting request with a reason the asker reads in the lobby. */
  private refuseJoinRequest(key: string, reason: string) {
    if (this.takeJoinRequest(key)) this.sendJoinRefusal(key, reason);
  }

  private refuseAllJoinRequests(reason: string) {
    for (const key of [...this.joinRequests.keys()]) this.refuseJoinRequest(key, reason);
  }

  private sendJoinRefusal(key: string, reason: string) {
    const event: JoinRequestResultEvent = { roomId: this.roomId, roomName: this.state.roomName, ok: false, reason };
    sendToPlayer(key, ServerEvents.JoinRequestResult, event);
  }

  /** The host answered a join request pushed via ServerEvents.JoinRequest (only the host may answer). */
  private handleRespondJoin(client: Client, payload: RespondJoinMessage) {
    if (this.sessionNames.get(client.sessionId) !== this.hostKey) return;
    const name = normalizeUsername(typeof payload?.target === "string" ? payload.target : "");
    if (!name) return;
    const key = usernameKey(name);
    if (!this.takeJoinRequest(key)) return; // answered either way: the request is spent
    if (payload?.accept !== true) return this.sendJoinRefusal(key, "Chủ phòng đã từ chối lời xin vào phòng");
    if (seats.get(key)?.room === this) return; // they are already in
    if (this.isFull()) return this.sendJoinRefusal(key, "Phòng đã đủ người");
    // Same one-time token as an invite; their client joins straight away if it still waits for this room.
    this.pushInvite(key, true);
  }

  /** One-time invite token for this player: consumed (deleted) and returned when it matches and hasn't expired. */
  private consumeInviteToken(key: string, raw: unknown): Invite | undefined {
    const invite = this.invites.get(key);
    const token = typeof raw === "string" ? raw : "";
    if (!invite || !token || invite.token !== token || invite.expires < Date.now()) return undefined;
    this.invites.delete(key);
    return invite;
  }

  /** The join it was spent on didn't happen: the token works again until it expires (unless a newer one was sent). */
  private returnInvite(key: string, invite: Invite | undefined) {
    if (!invite || this.invites.has(key)) return;
    this.invites.set(key, invite);
    console.log(`[BobaShopRoom] invite of ${key} to ${this.roomId} handed back`);
  }

  private createPlayer(): Player {
    // The lowest free number: their color and their places to appear. noSeatFor keeps it below MAX_PLAYERS.
    const usedColors = new Set([...this.state.players.values()].map((p) => p.colorIndex));
    let colorIndex = 0;
    while (usedColors.has(colorIndex)) colorIndex++;
    // New players start outdoors, between the two places they can open.
    const spawn = ARRIVAL_SPAWN_POINTS[colorIndex];
    const player = new Player();
    player.x = spawn.x;
    player.y = spawn.y;
    player.colorIndex = colorIndex;
    return player;
  }

  /** Move the player of an old session to a new one, and disconnect the old session. */
  private takeOver(oldSessionId: string, newSessionId: string): Player {
    const old = this.state.players.get(oldSessionId);
    // The old connection's hook comes in (its fish goes free); the clone starts hookless.
    if (old) this.clearHook(oldSessionId, old);
    this.releaseCarry(oldSessionId); // carry links hold session ids, which change here
    this.releaseEmbrace(oldSessionId); // so do hug and kiss links
    const player = old ? old.clone() : this.createPlayer();
    player.teleportSeq++; // the new client starts exactly where the player was
    this.state.players.delete(oldSessionId);
    this.moveBudgets.delete(oldSessionId);
    this.sessionNames.delete(oldSessionId);
    this.disconnectSession(oldSessionId);
    console.log(`[BobaShopRoom] ${player.name} came back to ${this.roomId} (${oldSessionId} -> ${newSessionId})`);
    return player;
  }

  /** End an old session whose player was handed over: stop waiting for it, or close its tab. */
  private disconnectSession(sessionId: string) {
    this.replaced.add(sessionId);
    const pending = this.reconnections.get(sessionId);
    if (pending) {
      this.reconnections.delete(sessionId);
      pending.reject(new Error("replaced"));
    } else {
      this.clients.getById(sessionId)?.leave(REPLACED_CLOSE_CODE);
    }
  }

  private setSeatOnline(sessionId: string, online: boolean) {
    const key = this.sessionNames.get(sessionId);
    const seat = key ? seats.get(key) : undefined;
    if (seat?.sessionId === sessionId) seat.online = online;
  }

  /** Lobby listing: room title, who's inside and how many fit. Call when players change. */
  private updateListing() {
    this.state.maxPlayers = this.roomLimit();
    void this.setMetadata({
      name: this.state.roomName,
      hostName: this.state.hostName,
      players: [...this.state.players.values()].map((p) => ({ name: p.name, online: p.online })),
      maxPlayers: this.state.maxPlayers,
    });
  }

  // ---------------------------------------------------------------- Shops: host's furniture, players' wallets

  private async requireCharacter(key: string): Promise<LegacyCharacter> {
    const user = await loadUser(key).catch(() => {
      throw new ServerError(JoinError.SHOP_UNAVAILABLE, "Không tải được hồ sơ, thử lại sau nhé");
    });
    const character =
      getLegacyCharacter(user?.characterId) ??
      (await legacyCharacterFor(user).catch(() => {
        throw new ServerError(JoinError.SHOP_UNAVAILABLE, "Không tải được hồ sơ, thử lại sau nhé");
      }));
    if (!character) throw new ServerError(JoinError.CHARACTER_REQUIRED, "Hãy xác nhận nhân vật trước khi vào phòng");
    return character;
  }

  /** Open a player's user record + shop; a storage outage refuses the join instead of starting empty. */
  private async openShop(name: string, key: string): Promise<SharedShop> {
    try {
      return await openShop(name, key);
    } catch (err) {
      console.error("[BobaShopRoom] can't load a shop", err);
      throw new ServerError(JoinError.SHOP_UNAVAILABLE, "Không tải được quán, thử lại sau nhé");
    }
  }

  /**
   * Keep Player.money / Player.rodLevel / Player.caughtLog / progression in sync with the player's
   * shop (all may also change from another room: shifts pay into the wallet, fishing rod upgrades
   * change the saved rod, landed fish grow the saved caught-species log, finished activities grow
   * the saved progression).
   */
  private watchWallet(key: string) {
    if (this.walletSubs.has(key)) return;
    const shop = shopOf(key);
    this.touchedShops.add(shop);
    const off = shop.subscribe((event) => {
      for (const [sessionId, k] of this.sessionNames) {
        if (k !== key) continue;
        const player = this.state.players.get(sessionId);
        if (!player) continue;
        if (event.type === "money") player.money = event.money;
        else if (event.type === "rodLevel") player.rodLevel = event.level;
        else if (event.type === "wardrobe") player.look = encodeLook(shownLook(event.wardrobe, player.gender));
        else if (event.type === "caught") player.caughtLog = event.log;
        else if (event.type === "progress") this.mirrorProgress(player, event.progress);
      }
    });
    this.walletSubs.set(key, off);
  }

  /**
   * Running events that have a money gift (`hasMoneyGift`) hand it to everyone in the room, also when the admin switches it on or sends it again
   * mid-game. The shop pays once per round; the card is sent again until the player closed it (EVENT_GIFT_SEEN),
   * so one lost on the way or to a page reload still shows up.
   */
  private giveEventGifts(dt: number) {
    for (const client of this.clients) {
      const dueIn = this.giftDueIn.get(client.sessionId);
      if (dueIn === undefined) continue;
      if (dueIn > 0) {
        this.giftDueIn.set(client.sessionId, dueIn - dt);
        continue;
      }
      this.giftDueIn.set(client.sessionId, GIFT_CHECK_SECONDS);
      const key = this.sessionNames.get(client.sessionId);
      if (!key || !this.state.players.get(client.sessionId)?.online) continue;
      for (const id of EVENT_IDS) {
        const { gift } = eventConfig(id);
        if (!hasMoneyGift(id) || !gift.enabled || !isEventRunning(id)) continue;
        const claim = shopOf(key).claimEventGift(id, gift);
        if (!claim) continue;
        const event: EventGiftEvent = { event: id, round: claim.round, amount: claim.amount, message: gift.message };
        client.send(EVENT_GIFT, event);
      }
    }
  }

  /** Copy a player's saved progression into their synced Player (level is derived client-side). */
  private mirrorProgress(player: Player, progress: ProgressSave) {
    player.xp = progress.xp;
    player.shopShifts = progress.shopShifts;
    player.restaurantShifts = progress.restaurantShifts;
    player.fishingSessions = progress.fishingSessions;
    player.harvests = progress.harvests;
    player.earnedMoney = progress.earnedMoney;
  }

  /** Stop watching a wallet once no session of that name is left in the room. */
  private unwatchWallet(key: string) {
    if ([...this.sessionNames.values()].includes(key)) return;
    this.walletSubs.get(key)?.();
    this.walletSubs.delete(key);
  }

  /** Copy the host's furniture into this room's synced state. */
  private mirrorShop() {
    this.updateHouseRooms();
    this.state.decorations.clear();
    for (const piece of this.hostShop?.pieces ?? []) this.showPiece(piece, -1);
    this.state.tiles.clear();
    for (const [key, kind] of this.hostShop?.tiles ?? []) this.state.tiles.set(key, kind);
    this.state.tileRotations.clear();
    for (const [key, rot] of this.hostShop?.tileRotations ?? []) this.state.tileRotations.set(key, rot);
    this.mirrorHouses(this.hostShop?.houses ?? []);
    this.syncHouseWalls();
  }

  /** Copy the host's garden into this room's synced state (FarmState mirrors FarmSave). */
  private mirrorFarm(farm: FarmSave) {
    const mirror = this.state.farm;
    // Plots never appear or disappear: create the rows once, then copy fields (small schema diffs).
    while (mirror.plots.length < farm.plots.length) mirror.plots.push(new FarmPlot());
    farm.plots.forEach((plot, i) => {
      const row = mirror.plots[i];
      row.id = plot.id;
      row.owned = plot.owned;
      row.tilled = plot.tilled;
      row.cropSpecies = plot.crop?.species ?? "";
      row.cropPhase = plot.crop?.phase ?? "";
      row.phaseEndsAt = plot.crop?.phaseEndsAt ?? 0;
      row.pest = plot.pest;
      row.pestCooldownUntil = plot.pestCooldownUntil;
    });
    syncCounts(mirror.vegetables, farm.storage.vegetables);
    syncCounts(mirror.seeds, farm.storage.seeds);
    syncCounts(mirror.pests, farm.storage.pests);
    // Workers are rare to change: rebuilt wholesale (a tiny list).
    mirror.workers.clear();
    for (const worker of farm.workers) {
      const row = new FarmWorker();
      row.task = worker.task ?? "";
      row.nextActAt = worker.nextActAt;
      row.appearance = worker.appearance;
      // The trip is flattened: -1 / 0 while the worker is free at home.
      row.plotId = worker.trip?.plotId ?? -1;
      row.departAt = worker.trip?.departAt ?? 0;
      row.workAt = worker.trip?.workAt ?? 0;
      row.returnAt = worker.trip?.returnAt ?? 0;
      mirror.workers.push(row);
    }
    // Birds are rebuilt the same way (at most FARM_BIRD_MAX rows).
    mirror.birds.clear();
    for (const bird of farm.birds) {
      const row = new FarmBird();
      row.level = bird.level;
      row.nextActAt = bird.nextActAt;
      // -1 / 0 while the bird is idle at the nest.
      row.plotId = bird.trip?.plotId ?? -1;
      row.departAt = bird.trip?.departAt ?? 0;
      row.workAt = bird.trip?.workAt ?? 0;
      row.returnAt = bird.trip?.returnAt ?? 0;
      mirror.birds.push(row);
    }
    mirror.processedAt = farm.processedAt;
  }

  /** Report the workers' work once it is due; while the host is not in a room with this garden it keeps adding up in their shop. */
  private sendFarmWork(dt: number) {
    const work = this.hostShop?.farmWork;
    if (!work) {
      this.farmWorkDueIn = FARM_WORK_NOTICE_SECONDS;
      return;
    }
    this.farmWorkDueIn -= dt;
    if (this.farmWorkDueIn > 0) return;
    const seat = seats.get(this.hostKey);
    if (!seat?.online || seat.room.hostKey !== this.hostKey) {
      work.away = true;
      return;
    }
    if (seat.room !== this) return; // the host is in another room with the same garden: that one tells them
    this.broadcast(ServerEvents.FarmStaffWork, work);
    this.hostShop!.farmWork = undefined;
  }

  /** The same for the livestock workers. A host whose client can't show it hears about it once they have a newer one. */
  private sendLivestockWork(dt: number) {
    const work = this.hostShop?.livestockWork;
    if (!work) {
      this.livestockWorkDueIn = FARM_WORK_NOTICE_SECONDS;
      return;
    }
    this.livestockWorkDueIn -= dt;
    if (this.livestockWorkDueIn > 0) return;
    const seat = seats.get(this.hostKey);
    if (!seat?.online || seat.room.hostKey !== this.hostKey || !seat.room.livestockSessions.has(seat.sessionId)) {
      work.away = true;
      return;
    }
    if (seat.room !== this) return;
    this.tellLivestockClients(LIVESTOCK_WORK, work);
    this.hostShop!.livestockWork = undefined;
  }

  /** Broadcast to the clients that know the livestock farm. */
  private tellLivestockClients(type: string, event: unknown) {
    for (const client of this.clients) if (this.livestockSessions.has(client.sessionId)) client.send(type, event);
  }

  private onShopEvent(event: ShopEvent) {
    const list = this.state.decorations;
    switch (event.type) {
      case "money":
        return; // wallets are mirrored per player (watchWallet)
      case "progress":
        return; // progression is mirrored per player (watchWallet)
      case "added":
      case "moved":
        this.showPiece(event.piece);
        return;
      case "removed": {
        const index = list.findIndex((d) => d.id === event.id);
        if (index >= 0) list.splice(index, 1);
        return;
      }
      case "tiles":
        for (const [key, kind] of event.changes) {
          if (kind) this.state.tiles.set(key, kind);
          else this.state.tiles.delete(key);
        }
        return;
      case "tileRotations":
        for (const [key, rot] of event.changes) {
          if (rot === null) this.state.tileRotations.delete(key);
          else this.state.tileRotations.set(key, rot);
        }
        return;
      case "houses":
        this.mirrorHouses(event.houses);
        this.freeShutIn(); // another house in the slot has its way out somewhere else
        return;
      case "houseWalls":
        this.syncHouseWalls();
        return;
      case "farm":
        this.mirrorFarm(event.farm);
        return;
      case "livestock":
        mirrorLivestock(this.state.livestock, event.livestock);
        return;
      case "climbBest":
        this.miniGames.showBest(event.best);
        return;
    }
  }

  /** Show the shop's houses. When one is gone, whoever was inside comes out where its door was. */
  private mirrorHouses(houses: readonly (PlacedHouse | undefined)[]) {
    const { list } = this.state.houses;
    this.state.house.enabled = this.state.houses.enabled = true;
    while (list.length < MAX_HOUSES) list.push(new HouseState());
    const before = [...list].map((row) => ({ kind: row.kind, door: houseDoor(row) }));
    [this.state.house, ...list].forEach((row, i) => {
      const house = houses[Math.max(0, i - 1)]; // state.house and the first row are both the first house
      row.kind = house?.kind ?? "";
      row.cx = house?.cx ?? 0;
      row.cy = house?.cy ?? 0;
      row.paid = housePaid(house);
    });
    this.state.players.forEach((player, sessionId) => {
      const slot = houseSlotAt(player);
      if (slot === undefined || player.carriedBy) return; // a carried player comes along with their carrier
      const { kind, door } = before[slot];
      const house = houses[slot];
      if (!house) {
        if (door) this.putPlayer(sessionId, player, this.inFrontOf(door));
        return;
      }
      if (house.kind === kind || !this.state.houses.rooms) return;
      const room = houseRoom(slot, house.kind);
      if (!canStayInRoom(player, room)) this.putPlayer(sessionId, player, room.entry);
    });
  }

  private inFrontOf(door: DoorDef) {
    return resolveCollisions(door.outsideSpawn, this.state.tiles, this.state.houses);
  }

  /** Everybody but this player and whoever they carry: who can be in their way when they arrive somewhere. */
  private othersThan(sessionId: string): { x: number; y: number }[] {
    const carried = this.state.players.get(sessionId)?.carrying;
    return [...this.state.players.entries()].filter(([id]) => id !== sessionId && id !== carried).map(([, { x, y }]) => ({ x, y }));
  }

  /** Where this player lands when they are sent to `spot`: there, or beside whoever already stands there. */
  private freeSpot(sessionId: string, spot: { x: number; y: number }): { x: number; y: number } {
    return landingNear(spot, this.othersThan(sessionId), this.mapWorldFor(sessionId));
  }

  /** Take a player (and whoever they carry) somewhere else, on their feet: to `spot`, or beside whoever stands there. */
  private putPlayer(sessionId: string, player: Player, spot: { x: number; y: number; direction?: string }) {
    this.stopEmotes(player);
    this.releaseEmbrace(sessionId);
    player.bedId = "";
    player.seatId = "";
    player.seatSlot = 0;
    const { x, y } = this.freeSpot(sessionId, spot);
    player.x = x;
    player.y = y;
    player.direction = spot.direction ?? "down";
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
    this.syncCarried(player, true);
  }

  /** The houses as this player's client knows them: all, or only the first. */
  private housesFor(sessionId: string): HousesLike {
    return this.houseSessions.has(sessionId) ? this.state.houses : this.state.house;
  }

  /**
   * The full-size rooms are in use while every player's client knows them. With an older one around, the first house is
   * shown in the small room (furniture beyond it is hidden, not lost) and the others stay shut. Call when players change.
   */
  private updateHouseRooms() {
    const rooms = [...this.state.players.keys()].every((id) => this.houseSessions.has(id));
    if (rooms === this.state.houses.rooms) return this.syncHouseWalls();
    this.state.houses.rooms = rooms;
    // The walls first: people are moved around the ones that stand now.
    this.showHouseWalls();
    for (const piece of this.hostShop?.pieces ?? []) this.showPiece(piece);
    this.state.players.forEach((player, sessionId) => {
      const slot = houseSlotAt(player);
      if (slot === undefined || player.carriedBy) return;
      const door = houseDoor(this.state.houses.list[slot]);
      if (slot > 0 && !rooms) {
        if (door) this.putPlayer(sessionId, player, this.inFrontOf(door));
        return;
      }
      const at = { x: player.x, y: player.y };
      const moved = rooms ? fromSmallRoom(at) : toSmallRoom(at);
      // Deeper in the big room than the small one reaches: that spot belongs to another area (livestock farm, mini games, yard).
      if (!rooms && !canStayInRoom(moved, SMALL_HOUSE_ROOM)) return this.putPlayer(sessionId, player, SMALL_HOUSE_ROOM.entry);
      const spot = resolveCollisions(moved, this.state.tiles, this.state.houses);
      // Still in their bed or on their seat: updateSleepers / updateSitters put them exactly there.
      player.x = spot.x;
      player.y = spot.y;
      player.teleportSeq++;
      this.resetMoveBudget(sessionId);
      this.syncCarried(player, true);
    });
    this.freeShutIn();
  }

  /**
   * Bring the synced partition walls up to date: the host's, or none (hidden, not lost) while somebody's client doesn't know
   * them and would walk through.
   */
  private syncHouseWalls() {
    this.showHouseWalls();
    this.freeShutIn();
  }

  private showHouseWalls() {
    const { houses } = this.state;
    houses.wallsOn = houses.rooms && [...this.state.players.keys()].every((id) => this.wallSessions.has(id));
    const shown = houses.wallsOn ? this.hostShop?.houseWalls : undefined;
    for (const key of [...houses.walls.keys()]) if (!shown?.has(key)) houses.walls.delete(key);
    for (const [key, kind] of shown ?? []) if (houses.walls.get(key) !== kind) houses.walls.set(key, kind);
  }

  /** Nobody stays inside a wall or shut in by walls (after they came back, a restored save, another house in the slot). */
  private freeShutIn() {
    if (!this.state.houses.walls.size) return;
    this.state.players.forEach((player, sessionId) => {
      // Whoever lies or sits is let out when they get up.
      if (houseSlotAt(player) === undefined || player.carriedBy || player.bedId || player.seatId) return;
      const spot = this.wayOutFrom(this.resolveFor(sessionId, player));
      if (Math.hypot(spot.x - player.x, spot.y - player.y) > 0.5) this.putPlayer(sessionId, player, spot);
    });
  }

  /** `at`, or the nearest spot with a way out when walls shut it in (getting up from a bed behind them, being put down). */
  private wayOutFrom(at: { x: number; y: number }): { x: number; y: number } {
    return houseWayOut(at, this.state.houses, PLAYER_RADIUS) ?? at;
  }

  /** Where a piece is shown: in houses it depends on the rooms in use. undefined = hidden. */
  private shownSpot(piece: Piece): { x: number; y: number } | undefined {
    const slot = houseSlotAt(piece);
    const at = { x: piece.x, y: piece.y };
    if (slot === undefined || this.state.houses.rooms) return at;
    if (slot > 0) return undefined;
    const small = toSmallRoom(at);
    return canPlaceDecoration(piece.kind, small.x, small.y, [], undefined, piece.rotation, true) ? small : undefined;
  }

  /** Bring a piece's synced decoration up to date: added, moved, or taken out while it is hidden. */
  private showPiece(piece: Piece, index = this.state.decorations.findIndex((d) => d.id === piece.id)) {
    const list = this.state.decorations;
    const spot = this.shownSpot(piece);
    if (!spot) {
      if (index >= 0) list.splice(index, 1);
      return;
    }
    const deco = index >= 0 ? list[index] : new Decoration();
    deco.id = piece.id;
    deco.kind = piece.kind;
    deco.x = spot.x;
    deco.y = spot.y;
    deco.rotation = piece.rotation;
    if (index < 0) list.push(deco);
  }

  /** Can a piece be put there with the rooms in use? The shop itself only knows the full-size ones. */
  private isInShownRoom(kind: unknown, x: unknown, y: unknown, rotation: unknown): boolean {
    const spot = { x: snapToGrid(Number(x)), y: snapToGrid(Number(y)) };
    if (this.state.houses.rooms || houseSlotAt(spot) === undefined) return true;
    if (spot.x > SMALL_HOUSE_ROOM.x + SMALL_HOUSE_ROOM.width) return false;
    const def = getDecorationDef(String(kind));
    return !def || canPlaceDecoration(def.kind, spot.x, spot.y, [], undefined, normalizeRotation(def, rotation));
  }

  private update(dt: number) {
    this.updateMachines(dt);
    this.updateSleepers();
    this.updateSitters();

    if (this.state.phase === GamePhase.Playing) {
      this.updateOrders(dt);
      this.shiftClock = Math.max(0, this.shiftClock - dt);
      this.state.shiftTimeLeft = Math.ceil(this.shiftClock);
      if (this.shiftClock <= 0) this.endShift();
    }

    this.updateStaff(dt);
    this.updateChef(dt);
    this.syncStaffMask();
    this.updateFishing(dt);
    this.miniGames.update(dt);
    this.updateWeather();
    this.updateNoel(dt);
    this.giftBoxes?.tick(dt);

    // The garden runs on absolute deadlines: one sparse tick per second keeps it (and catch-up) moving.
    this.farmTickLeft -= dt;
    if (this.farmTickLeft <= 0) {
      this.farmTickLeft = FARM_TICK_SECONDS;
      this.hostShop?.tickFarm();
    }
    this.sendFarmWork(dt);
    this.sendLivestockWork(dt);
    this.giveEventGifts(dt);

    // Delivered drinks disappear from the counter after a short delay.
    for (const [stationId, remaining] of this.deliveryTimers) {
      const left = remaining - dt;
      if (left > 0) {
        this.deliveryTimers.set(stationId, left);
        continue;
      }
      const station = this.state.stations.get(stationId);
      if (station) this.clearStation(station);
      this.deliveryTimers.delete(stationId);
    }
  }

  /** Orders and tables the NPCs look at: the tables of the open orders that stand in `venue`'s area. */
  private npcWorld(venue: Venue): { orders: { id: string; tableId: string; timeLeft: number; pending: string[] }[]; tables: Map<string, { x: number; y: number; height: number }> } {
    const orders = this.state.orders.map((o) => ({
      id: o.id,
      tableId: o.tableId,
      timeLeft: o.timeLeft,
      pending: pendingDrinkIds(o.drinks, o.servedMask),
    }));
    const tables = new Map<string, { x: number; y: number; height: number }>();
    const wanted = new Set(orders.map((o) => o.tableId).filter((id) => id !== ""));
    for (const d of this.state.decorations) {
      if (!wanted.has(d.id) || areaOf(d) !== venue) continue;
      const def = getDecorationDef(d.kind);
      if (def) tables.set(d.id, { x: d.x, y: d.y, height: footprintOf(def, d.rotation).height });
    }
    return { orders, tables };
  }

  /** The staff NPC works only during a tea shop shift; anywhere else it waits at home with empty hands. */
  private updateStaff(dt: number) {
    const working = this.state.phase === GamePhase.Playing && this.state.venue === "shop";
    const { orders, tables } = working ? this.npcWorld("shop") : { orders: [], tables: new Map() };
    const action = this.staff.tick(dt, { working, orders, tables });
    if (action) {
      const drink = getMenuItem(action.drinkId);
      if (drink) this.serveOrder("staff", drink, action.tableId);
    }
    this.syncStaff();
  }

  /** Mirror the bot into the synced schema. */
  private syncStaff() {
    const state = this.state.staff;
    state.x = this.staff.x;
    state.y = this.staff.y;
    state.direction = this.staff.direction;
    state.held = this.staff.held;
    state.want = this.staff.want;
  }

  /** The chef NPC works only during a restaurant shift; anywhere else it waits at home with empty hands. */
  private updateChef(dt: number) {
    const working = this.state.phase === GamePhase.Playing && this.state.venue === "restaurant";
    const { orders, tables } = working ? this.npcWorld("restaurant") : { orders: [], tables: new Map() };
    const action = this.chef.tick(dt, { working, orders, tables });
    if (action) {
      const dish = getMenuItem(action.dishId);
      if (dish) this.serveOrder("staff", dish, action.tableId);
    }
    this.syncChef();
  }

  /**
   * Mark on every order which drink an NPC is making right now (Order.staffMask, bit i = drink i): the first
   * undelivered drink with the claimed id. Cleared for every other order, so a delivered or abandoned drink loses it.
   */
  private syncStaffMask() {
    const claims = [this.staff.claim && { orderId: this.staff.claim.orderId, drinkId: this.staff.claim.drinkId }, this.chef.claim && { orderId: this.chef.claim.orderId, drinkId: this.chef.claim.dishId }];
    this.state.orders.forEach((order) => {
      let mask = 0;
      const ids = orderDrinkIds(order.drinks);
      for (const claim of claims) {
        if (!claim || claim.orderId !== order.id) continue;
        const slot = ids.findIndex((id, i) => id === claim.drinkId && !isDrinkServed(order.servedMask, i) && !(mask & (1 << i)));
        if (slot >= 0) mask |= 1 << slot;
      }
      if (order.staffMask !== mask) order.staffMask = mask;
    });
  }

  /** Mirror the chef bot into the synced schema. */
  private syncChef() {
    const state = this.state.chef;
    state.x = this.chef.x;
    state.y = this.chef.y;
    state.direction = this.chef.direction;
    state.held = this.chef.held;
    state.want = this.chef.want;
  }

  /** Reset the kitchen and start a new timed shift. Players' wallets are kept. */
  private startShift(venue: Venue) {
    this.miniGames.stop("Ca bán hàng bắt đầu, trò chơi kết thúc");
    this.state.venue = venue;
    this.state.orders.clear();
    this.seatCooldowns.clear();
    this.state.stations.forEach((station) => this.clearStation(station));
    this.deliveryTimers.clear();
    this.staff.reset();
    this.syncStaff();
    this.chef.reset();
    this.syncChef();

    for (const sessionId of [...this.state.players.keys()]) {
      this.releaseCarry(sessionId);
      this.releaseEmbrace(sessionId);
    }
    this.state.players.forEach((player, sessionId) => {
      const spawns = spawnPoints(venue);
      const spawn = spawns[player.colorIndex] ?? spawns[0];
      player.x = spawn.x;
      player.y = spawn.y;
      player.teleportSeq++;
      player.bedId = "";
      player.seatId = "";
      player.seatSlot = 0;
      player.heldItem = EMPTY_HAND;
      this.stopEmotes(player);
      player.shiftShare = 0;
      this.resetMoveBudget(sessionId);
    });

    this.state.shiftEarnings = 0;
    this.state.servedCount = 0;
    this.state.missedCount = 0;
    this.state.combo = 0;
    this.state.bestCombo = 0;
    this.shiftClock = shiftDuration(venue);
    this.state.shiftTimeLeft = Math.ceil(this.shiftClock);
    this.orderSpawnTimer = FIRST_ORDER_DELAY_SECONDS;
    this.state.phase = GamePhase.Playing;
  }

  private endShift() {
    this.state.phase = GamePhase.Ended;
    this.shiftClock = 0;
    this.state.shiftTimeLeft = 0;
    // Customers still waiting at closing time are not counted as missed.
    this.state.orders.clear();
    this.staff.reset();
    this.syncStaff();
    this.chef.reset();
    this.syncChef();
    // Closing time clears whatever each player is holding; placed items stay where they are.
    this.state.players.forEach((player) => {
      player.heldItem = EMPTY_HAND;
    });
    this.splitEarnings();
  }

  /**
   * Split the shift's earnings equally between the players still in the room (a dropped player whose seat
   * is kept counts too). Leftover dollars go one each to the first players. A negative result (more
   * penalties than sales) is split the same way, and no wallet goes below zero.
   */
  private splitEarnings() {
    const team = [...this.state.players.entries()];
    if (team.length === 0) return;
    const total = this.state.shiftEarnings;
    const base = Math.trunc(total / team.length);
    const leftover = total - base * team.length;
    team.forEach(([sessionId, player], i) => {
      const share = base + (i < Math.abs(leftover) ? Math.sign(leftover) : 0);
      const key = this.sessionNames.get(sessionId);
      player.shiftShare = key ? shopOf(key).earn(share) : 0;
      if (key) {
        shopOf(key).recordProgress({
          xp: SHIFT_EXP,
          [this.state.venue === "restaurant" ? "restaurantShifts" : "shopShifts"]: 1,
          earnedMoney: Math.max(0, player.shiftShare),
        });
      }
    });
    console.log(`[BobaShopRoom] ${this.roomId} shift ended: $${total} split between ${team.length} player(s)`);
  }

  /**
   * Timed machines: advance progress; when done, the ingredient is added to the placed cup.
   * During a shift, a finished cup left on the machine spills after MACHINE_OVERFLOW_SECONDS.
   */
  private updateMachines(dt: number) {
    this.updateCookers(dt);
    for (const def of ALL_STATIONS) {
      if (def.type !== StationType.Machine || !def.ingredient || !def.processSeconds) continue;
      const station = this.state.stations.get(def.id);
      if (!station || station.item === EMPTY_HAND) continue;

      if (station.progress < 1) {
        station.progress = Math.min(1, station.progress + dt / def.processSeconds);
        if (station.progress >= 1) station.item = makeCup([...cupContents(station.item), def.ingredient]);
        continue;
      }

      if (this.state.phase !== GamePhase.Playing) continue;
      station.overflow = Math.min(1, station.overflow + dt / MACHINE_OVERFLOW_SECONDS);
      if (station.overflow >= 1) {
        this.clearStation(station);
        const event: MachineOverflowEvent = { machine: def.label };
        this.broadcast(ServerEvents.MachineOverflow, event);
      }
    }
  }

  /**
   * Restaurant cookers: the placed ingredient gets the cooker's method when progress reaches 1. Hot cookers
   * then burn it if nobody takes it within BURN_SECONDS during a shift (it stays there as burnt food).
   */
  private updateCookers(dt: number) {
    for (const def of ALL_STATIONS) {
      if (def.type !== StationType.Cooker || !def.process || !isProcess(def.process)) continue;
      const station = this.state.stations.get(def.id);
      const key = station && foodKey(station.item);
      if (!station || key === undefined || station.item === BURNT_ITEM) continue;
      const process = PROCESSES[def.process];

      if (station.progress < 1) {
        station.progress = Math.min(1, station.progress + dt / process.seconds);
        if (station.progress >= 1) station.item = makeFood(`${key}.${def.process}`);
        continue;
      }

      if (!process.burns || this.state.phase !== GamePhase.Playing) continue;
      station.overflow = Math.min(1, station.overflow + dt / BURN_SECONDS);
      if (station.overflow >= 1) {
        station.item = BURNT_ITEM;
        station.overflow = 0;
        const event: MachineOverflowEvent = { machine: def.label, burnt: true };
        this.broadcast(ServerEvents.MachineOverflow, event);
      }
    }
  }

  private clearStation(station: Station) {
    station.item = EMPTY_HAND;
    station.progress = 0;
    station.overflow = 0;
  }

  /** Fraction of the current shift already played (0..1). */
  private shiftProgress() {
    return 1 - this.shiftClock / shiftDuration(this.state.venue);
  }

  private updateOrders(dt: number) {
    // Customers walk out when their order times out.
    for (let i = this.state.orders.length - 1; i >= 0; i--) {
      const order = this.state.orders[i];
      order.timeLeft = Math.max(0, order.timeLeft - dt);
      if (order.timeLeft <= 0) {
        this.removeOrder(i);
        this.missOrder(order);
      }
    }

    for (const [seatId, left] of this.seatCooldowns) {
      if (left - dt > 0) this.seatCooldowns.set(seatId, left - dt);
      else this.seatCooldowns.delete(seatId);
    }

    if (this.state.players.size === 0) return;
    this.orderSpawnTimer -= dt;
    if (this.orderSpawnTimer <= 0) {
      const progress = this.shiftProgress();
      // Somebody who lost connection serves nobody: the pace is for those who are here.
      const team = [...this.state.players.values()].filter((p) => p.online).length;
      this.orderSpawnTimer = venueSpawnInterval(this.state.venue, progress, team);
      if (this.state.orders.length < venueFor(this.state.venue, team).maxOrders) {
        const order = this.createOrder(progress);
        if (order) this.state.orders.push(order);
        // Every seat is taken: the next customer comes as soon as one frees up.
        else this.orderSpawnTimer = SEAT_RETRY_SECONDS;
      }
    }
  }

  /** The customers leave (served or walked out): their seats are free again after a short while. */
  private removeOrder(index: number) {
    const [order] = this.state.orders.splice(index, 1);
    for (const seatId of order?.seats ? order.seats.split(",") : []) this.seatCooldowns.set(seatId, SEAT_COOLDOWN_SECONDS);
  }

  /**
   * Free seats per table (seats next to a table, not taken by a customer, one just leaving, or a player
   * sitting on it). `hasSeating` = false when the shop has no seat next to a table at all: customers then
   * order take-away at the counter.
   */
  private freeSeating(): { hasSeating: boolean; free: Map<string, string[]> } {
    // The host's furniture in the venue of the shift (tea shop or restaurant).
    const venue = this.state.venue === "restaurant" ? "restaurant" : "shop";
    const seatTable = seatTableMap([...this.state.decorations].filter((d) => areaOf(d) === venue));
    const taken = new Set(this.seatCooldowns.keys());
    // A seat a player is sitting on isn't free either.
    for (const p of this.state.players.values()) if (p.seatId) taken.add(p.seatId);
    for (const o of this.state.orders) for (const id of o.seats ? o.seats.split(",") : []) taken.add(id);
    const free = new Map<string, string[]>();
    for (const [seatId, tableId] of seatTable) {
      if (taken.has(seatId)) continue;
      free.set(tableId, [...(free.get(tableId) ?? []), seatId]);
    }
    return { hasSeating: seatTable.size > 0, free };
  }

  /** A new customer (or group) walks in; undefined when there is no free seat for them. */
  private createOrder(progress: number): Order | undefined {
    let kind = pickCustomerKind(progress);
    const menu = venueMenu(this.state.venue, progress, this.state.noelParts, this.state.tetParts);
    const randomDrink = () => menu[Math.floor(Math.random() * menu.length)].id;
    let count = kind === CustomerKind.Group ? (progress >= 0.6 && Math.random() < 0.5 ? 3 : 2) : 1;

    // A group sits together at one table: fewer friends come if no table has room for all of them.
    // Some customers order take-away at the counter even when there are seats.
    let tableId = "";
    let seats: string[] = [];
    const seating = this.freeSeating();
    if (seating.hasSeating && Math.random() >= TAKEAWAY_CHANCE) {
      const pick = (n: number) => {
        const options = [...seating.free].filter(([, free]) => free.length >= n);
        if (!options.length) return undefined;
        const [table, free] = options[Math.floor(Math.random() * options.length)];
        return { table, seats: shuffle(free).slice(0, n) };
      };
      let spot = pick(count);
      while (!spot && count > 1) spot = pick(--count);
      if (!spot) return undefined;
      if (count === 1 && kind === CustomerKind.Group) kind = CustomerKind.Normal;
      tableId = spot.table;
      seats = spot.seats;
    }

    const base = venueOrderDuration(this.state.venue, progress);
    const duration =
      kind === CustomerKind.Vip ? VIP_DURATION_SECONDS : Math.round(base * (1 + GROUP_EXTRA_TIME_PER_DRINK * (count - 1)));

    const order = new Order();
    order.id = "order_" + ++this.orderSeq;
    order.kind = kind;
    order.drinks = Array.from({ length: count }, randomDrink).join(",");
    order.duration = duration;
    order.timeLeft = duration;
    order.tableId = tableId;
    order.seats = seats.join(",");
    order.looks = Array.from({ length: count }, () =>
      LEGACY_CUSTOMER_IDS[Math.floor(Math.random() * LEGACY_CUSTOMER_IDS.length)]).join(",");
    return order;
  }

  /** A customer walked out: penalty, and the combo is lost. */
  private missOrder(order: Order) {
    this.state.missedCount++;
    this.state.combo = 0;
    // Settled when the shift ends (see splitEarnings).
    this.state.shiftEarnings -= MISSED_ORDER_PENALTY;

    const drinks = orderDrinkIds(order.drinks);
    const customer = getCustomer(order.kind);
    const drinkLabel = drinks.length === 1 ? (getMenuItem(drinks[0])?.name ?? drinks[0]) : `${drinks.length} món`;
    const event: OrderExpiredEvent = {
      label: order.kind === CustomerKind.Normal ? drinkLabel : `${customer.label}: ${drinkLabel}`,
      penalty: MISSED_ORDER_PENALTY,
    };
    this.broadcast(ServerEvents.OrderExpired, event);
  }

  // ---------------------------------------------------------------- Fishing (a timed co-op session at the pond)
  //
  // Fully server-side: fish swim in the sim map (synced to state.fish every FISH_SYNC_SECONDS), hooks
  // sink and reels are pulled here. Clients only send cast / reel / retract intents. Fish sell straight
  // into the catcher's own wallet (no split), and rod upgrades are saved with the player's shop.

  /**
   * Run the fishing session while fishPhase === "fishing": the clock, the fish and every player's
   * hook / reel. Stops (and shows the summary) once fishClock hits zero.
   */
  private updateFishing(dt: number) {
    if (this.state.fishPhase !== "fishing") return;

    this.fishClock = Math.max(0, this.fishClock - dt);
    this.state.fishTimeLeft = Math.ceil(this.fishClock);
    if (this.fishClock <= 0) return this.endFishing();

    // Fish swim back and forth in their lanes; hooked ones wait at the hook.
    this.fishSyncTimer += dt;
    const sync = this.fishSyncTimer >= FISH_SYNC_SECONDS;
    if (sync) this.fishSyncTimer = 0;
    for (const [id, sim] of this.fishSim) {
      const fish = this.state.fish.get(id);
      if (!fish || fish.hooked) continue;
      const def = getFish(sim.species);
      if (!def) continue;
      sim.prevX = sim.x;
      // In FISH_TEST the mermaid holds still so tests can hit her with a fixed cast.
      sim.x += sim.dir * (FISH_TEST && def.vip ? 0 : def.speed) * dt;
      if (sim.x <= WATER.left) {
        sim.x = WATER.left;
        sim.dir = 1;
      } else if (sim.x >= WATER.right) {
        sim.x = WATER.right;
        sim.dir = -1;
      }
      if (sync) {
        fish.x = sim.x;
        fish.dir = sim.dir;
      }
    }

    this.updateMermaid(dt);

    this.state.players.forEach((player, sessionId) => {
      if (player.hookState === "drop") this.updateHookDrop(sessionId, player, dt);
      else if (player.hookState === "rise") this.updateHookRise(sessionId, player, dt);
      else if (player.hookState === "reel") this.updateHookReel(sessionId, player, dt);
    });
  }

  /** Session over: summary on screen (fishPhase "ended"), everyone's hook in, pond emptied. */
  private endFishing() {
    this.state.fishPhase = "ended";
    this.fishClock = 0;
    this.state.fishTimeLeft = 0;
    // Credit each participant who is still in the room with one session turn (the EXP came with their
    // first fish, see landFish). Watchers and players who left mid-session are not counted.
    this.state.players.forEach((_player, sessionId) => {
      const key = this.sessionNames.get(sessionId);
      if (key && this.fishingParticipants.has(key)) {
        shopOf(key).recordProgress({ fishingSessions: 1 });
      }
    });
    this.fishingParticipants.clear();
    this.state.players.forEach((player, sessionId) => this.clearHook(sessionId, player));
    this.state.fish.clear();
    this.fishSim.clear();
    this.fishSyncTimer = 0;
    this.mermaidLeft = 0;
    this.scheduleMermaid();
    console.log(`[BobaShopRoom] ${this.roomId} fishing session ended`);
  }

  /** Put a new fish in the pond: random species (weighted, unless given), lane and direction. */
  /** Fill the pond up for the players in the room. Nobody's fish are taken out when players leave. */
  private stockPond() {
    const wanted = fishCountFor(this.state.players.size);
    let swimming = 0;
    for (const sim of this.fishSim.values()) if (!getFish(sim.species)?.vip) swimming++;
    for (; swimming < wanted; swimming++) this.spawnFish();
  }

  private spawnFish(species?: string) {
    const def = (species && getFish(species)) || (FISH_TEST ? getFish("ca_ro")! : pickFishSpecies());
    const id = `fish_${++this.fishSeq}`;
    const y = WATER.top + 40 + Math.random() * (WATER.bottom - WATER.top - 80);
    const x = WATER.left + Math.random() * (WATER.right - WATER.left);
    const dir: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    this.fishSim.set(id, { x, y, prevX: x, dir, species: def.id });

    const fish = new Fish();
    fish.id = id;
    fish.species = def.id;
    fish.x = x;
    fish.y = y;
    fish.dir = dir;
    this.state.fish.set(id, fish);
  }

  private removeFish(id: string) {
    const species = this.fishSim.get(id)?.species;
    this.fishSim.delete(id);
    this.state.fish.delete(id);
    // The mermaid dived away (caught, escaped or timed out): book her next appearance.
    if (species && getFish(species)?.vip) {
      this.mermaidLeft = 0;
      this.scheduleMermaid();
    }
  }

  /** Id of the mermaid swimming in the pond, if she is there. */
  private mermaidId(): string | undefined {
    for (const [id, sim] of this.fishSim) if (getFish(sim.species)?.vip) return id;
    return undefined;
  }

  /** Book the mermaid's next appearance (MERMAID_APPEAR_MIN..MAX s); FISH_TEST never schedules her. */
  private scheduleMermaid() {
    this.mermaidTimer = FISH_TEST
      ? 0
      : MERMAID_APPEAR_MIN + Math.random() * (MERMAID_APPEAR_MAX - MERMAID_APPEAR_MIN);
  }

  /**
   * Put a VIP in the pond at (x, y) (random spot when omitted). The species is random among
   * VIP_FISH unless given; skipped when a VIP is already in the pond.
   */
  private spawnMermaid(x?: number, y?: number, species?: string) {
    const def = species ? getFish(species) : VIP_FISH[Math.floor(Math.random() * VIP_FISH.length)];
    if (!def?.vip || this.mermaidId()) return;
    const id = `fish_${++this.fishSeq}`;
    const fx = x ?? WATER.left + Math.random() * (WATER.right - WATER.left);
    const fy = y ?? WATER.top + 40 + Math.random() * (WATER.bottom - WATER.top - 80);
    const dir: 1 | -1 = Math.random() < 0.5 ? -1 : 1;
    this.fishSim.set(id, { x: fx, y: fy, prevX: fx, dir, species: def.id });
    const fish = new Fish();
    fish.id = id;
    fish.species = def.id;
    fish.x = fx;
    fish.y = fy;
    fish.dir = dir;
    this.state.fish.set(id, fish);
    this.mermaidLeft = MERMAID_STAY;
    this.mermaidTimer = 0;
  }

  /** Appearance timer while she is away, stay timer while she is here (paused on a hook). */
  private updateMermaid(dt: number) {
    const id = this.mermaidId();
    if (!id) {
      if (this.mermaidTimer <= 0) return; // not scheduled (FISH_TEST)
      this.mermaidTimer -= dt;
      if (this.mermaidTimer <= 0) this.spawnMermaid();
      return;
    }
    if (this.state.fish.get(id)?.hooked) return;
    this.mermaidLeft -= dt;
    if (this.mermaidLeft <= 0) this.removeFish(id);
  }

  /** A dropped hook sinks; the first fish it touches may take it (one roll per drop each), the floor sends it back up. */
  private updateHookDrop(sessionId: string, player: Player, dt: number) {
    const fromY = player.hookY;
    player.hookY += HOOK_SPEED * dt;
    if (this.tryHookFish(sessionId, player, fromY)) return;
    if (player.hookY >= WATER.bottom) player.hookState = "rise";
  }

  /**
   * A pulled-back (or floor-bounced) hook rises; fish on the way up can still take it. Once it
   * reaches the surface the line is cleared.
   */
  private updateHookRise(sessionId: string, player: Player, dt: number) {
    const fromY = player.hookY;
    player.hookY -= HOOK_SPEED * dt;
    if (this.tryHookFish(sessionId, player, fromY)) return;
    if (player.hookY <= WATER.top) this.clearHook(sessionId, player);
  }

  /**
   * Roll the hook against every fish it touched on its way from `fromY` this tick, nearest first (one roll per
   * fish per cast). Returns true when a fish took the hook (the player switches to "reel"). A fish that is touched
   * but not caught dodges (Fish.missSeq), again without a new roll when the hook leaves it and comes back.
   */
  private tryHookFish(sessionId: string, player: Player, fromY: number): boolean {
    // Fish id -> whether the hook was still in it last tick.
    const rolled = this.biteRolled.get(sessionId) ?? new Map<string, boolean>();
    this.biteRolled.set(sessionId, rolled);
    const touched: { id: string; sim: FishSim; fish: Fish; def: FishDef; distance: number }[] = [];
    for (const [id, sim] of this.fishSim) {
      const fish = this.state.fish.get(id);
      const def = getFish(sim.species);
      if (!fish || !def || fish.hooked) continue;
      const from = { x: player.hookX - sim.prevX, y: fromY - sim.y };
      const to = { x: player.hookX - sim.x, y: player.hookY - sim.y };
      // Just turned at a bank: it is still drawn partly facing the other way.
      const turning = (sim.dir > 0 ? sim.x - WATER.left : WATER.right - sim.x) < def.speed * FISH_TURN_SECONDS;
      const at = sweepTouch(sim.species, sim.dir, from, to) ?? (turning ? sweepTouch(sim.species, -sim.dir, from, to) : undefined);
      if (at) touched.push({ id, sim, fish, def, distance: Math.hypot(at.x, at.y) });
      else if (rolled.has(id)) rolled.set(id, false);
    }
    touched.sort((a, b) => a.distance - b.distance);
    for (const { id, sim, fish, def } of touched) {
      const inside = rolled.get(id);
      rolled.set(id, true);
      if (inside) continue;
      // Rare fish shake hooks off: the rod's bite table decides (tests force the result). The mermaid
      // always bites; the rod only matters for the ordinary fish.
      const bites =
        inside === undefined &&
        (def.vip || (!this.biteNever.has(sessionId) && (FISH_TEST || Math.random() < biteChance(player.rodLevel, def.tier))));
      if (!bites) {
        fish.missBy = sessionId;
        fish.missSeq++;
        continue;
      }
      // On the line: the fish freezes at the hook and reeling starts part-way through.
      sim.x = player.hookX;
      sim.y = player.hookY;
      sim.prevX = sim.x;
      fish.x = sim.x;
      fish.y = sim.y;
      fish.dir = sim.dir;
      fish.hooked = true;
      this.hookedFish.set(sessionId, id);
      this.hookTimer.set(sessionId, 0);
      player.hookState = "reel";
      player.reelProgress = REEL_START;
      if (def.vip) this.startDuet(sessionId, player);
      else this.startReelZone(sessionId, player, def);
      return true;
    }
    return false;
  }

  /**
   * A fish took the hook: reset the reel pointer to the middle and place the safe zone for this
   * fight. Real minigame: difficulty-sized zone in the middle; FISH_TEST without debug_reel_mode
   * keeps the easy full-bar zone so legacy hold-to-catch tests still pass; debug_reel_mode forces
   * a deterministic fixed zone (the bottom 0..0.3 of the bar, no drift, no jerks).
   */
  private startReelZone(sessionId: string, player: Player, def: FishDef) {
    player.reelPos = 0.5;
    player.jerkSeq = 0;
    if (this.reelReal.has(sessionId)) {
      player.zoneWidth = 0.3;
      player.zoneCenter = 0.15;
    } else if (FISH_TEST) {
      player.zoneWidth = 1;
      player.zoneCenter = 0.5;
    } else {
      player.zoneWidth = reelDifficulty(def.tier, player.rodLevel).zoneWidth;
      player.zoneCenter = 0.5;
    }
    this.reelZone.set(sessionId, { dir: Math.random() < 0.5 ? -1 : 1, jerkTimer: 0 });
  }

  /** A fish on the line: progress grows only while the pointer sits inside the moving safe zone. */
  private updateHookReel(sessionId: string, player: Player, dt: number) {
    const timer = (this.hookTimer.get(sessionId) ?? 0) + dt;
    this.hookTimer.set(sessionId, timer);
    const fishId = this.hookedFish.get(sessionId);
    const fish = fishId ? this.state.fish.get(fishId) : undefined;
    const def = fish ? getFish(fish.species) : undefined;
    if (!fish || !def) return this.loseHook(sessionId, player);
    if (def.vip) return this.updateHookDuet(sessionId, player, fish, def, timer, dt);

    const rod = getRod(player.rodLevel);
    const holding = this.reelHolding.get(sessionId) === true;
    // The pointer rises while holding and sinks back while released, clamped to the bar.
    player.reelPos = Math.min(1, Math.max(0, player.reelPos + (holding ? REEL_POS_RISE : -REEL_POS_FALL) * dt));
    this.updateReelZone(sessionId, player, def, dt);
    const inZone = Math.abs(player.reelPos - player.zoneCenter) <= player.zoneWidth / 2;
    player.reelProgress += inZone ? dt * ((rod?.reel ?? 1) / def.hold) : -dt * REEL_DECAY;
    if (player.reelProgress >= 1) return this.landFish(sessionId, player, fish, def);
    if (player.reelProgress <= 0 || timer >= REEL_TIMEOUT) return this.loseHook(sessionId, player);
  }

  /**
   * Move the safe zone: it drifts back and forth and every jerkEvery seconds jerks to a random
   * new spot (jerkSeq++ tells clients to shake the bar). Fixed zones (the FISH_TEST easy bar and
   * the debug_reel_mode zone) neither drift nor jerk.
   */
  private updateReelZone(sessionId: string, player: Player, def: FishDef, dt: number) {
    if (this.reelReal.has(sessionId) || FISH_TEST) return;
    const zone = this.reelZone.get(sessionId);
    if (!zone) return;
    const diff = reelDifficulty(def.tier, player.rodLevel);
    const half = player.zoneWidth / 2;
    player.zoneCenter += zone.dir * diff.zoneSpeed * dt;
    if (player.zoneCenter <= half) {
      player.zoneCenter = half;
      zone.dir = 1;
    } else if (player.zoneCenter >= 1 - half) {
      player.zoneCenter = 1 - half;
      zone.dir = -1;
    }
    zone.jerkTimer += dt;
    if (zone.jerkTimer >= diff.jerkEvery) {
      zone.jerkTimer = 0;
      zone.dir = Math.random() < 0.5 ? -1 : 1;
      player.zoneCenter = half + Math.random() * (1 - player.zoneWidth);
      player.jerkSeq++;
    }
  }

  /** The mermaid took the hook: the reel bar is replaced by the beat-matching duet. */
  private startDuet(sessionId: string, player: Player) {
    this.duets.set(sessionId, { clock: 0, judged: 0, hits: 0, misses: 0, taps: 0 });
    player.duetActive = true;
    player.duetBeat = 0;
    player.duetHits = 0;
    player.duetLast = "";
    player.duetBeatIn = this.reelReal.has(sessionId) || !FISH_TEST ? DUET_FIRST_BEAT : 0;
  }

  /**
   * Judge the duet. Real mode (not FISH_TEST, or debug_reel_mode): a press within ±DUET_WINDOW of
   * the next beat centre is a hit, earlier presses are ignored, a beat nobody pressed in time is a
   * miss. Easy mode (FISH_TEST): every press is a hit, nothing misses, only REEL_TIMEOUT ends it.
   */
  private updateHookDuet(sessionId: string, player: Player, fish: Fish, def: FishDef, timer: number, dt: number) {
    const duet = this.duets.get(sessionId);
    if (!duet) return this.loseHook(sessionId, player);
    const easy = FISH_TEST && !this.reelReal.has(sessionId);
    duet.clock += dt;

    const judge = (result: "hit" | "miss") => {
      duet.judged++;
      if (result === "hit") duet.hits++;
      else duet.misses++;
      player.duetBeat = duet.judged;
      player.duetHits = duet.hits;
      player.duetLast = result;
      player.duetSeq++;
    };
    const centre = (i: number) => DUET_FIRST_BEAT + i * DUET_BEAT_GAP;

    // Presses first (they happened before this tick's end), then beats whose window ran out.
    for (; duet.taps > 0; duet.taps--) {
      if (duet.judged >= DUET_BEATS) break;
      if (easy) judge("hit");
      else if (Math.abs(duet.clock - centre(duet.judged)) <= DUET_WINDOW) judge("hit");
      if (duet.hits >= DUET_HITS_NEEDED) break;
    }
    duet.taps = 0;
    if (!easy) {
      while (duet.judged < DUET_BEATS && duet.hits < DUET_HITS_NEEDED && duet.clock > centre(duet.judged) + DUET_WINDOW) {
        judge("miss");
        if (duet.misses >= DUET_MAX_MISSES) break;
      }
    }

    if (duet.hits >= DUET_HITS_NEEDED) return this.landFish(sessionId, player, fish, def);
    if (duet.misses >= DUET_MAX_MISSES || timer >= REEL_TIMEOUT) return this.loseHook(sessionId, player);
    player.duetBeatIn = easy || duet.judged >= DUET_BEATS ? 0 : centre(duet.judged) - duet.clock;
  }

  /** Landed: the fish sells straight into the catcher's own wallet (never split), and a new one spawns. */
  private landFish(sessionId: string, player: Player, fish: Fish, def: FishDef) {
    const key = this.sessionNames.get(sessionId);
    const shop = key ? shopOf(key) : undefined;
    const earned = shop?.earn(def.price) ?? 0;
    // The first fish of the session brings its EXP right away, once per username.
    const first = !!key && !this.fishingTally.has(key);
    shop?.recordProgress({ earnedMoney: earned, xp: first ? FISHING_EXP : 0 });
    // The species goes into the player's saved caught log ("sổ cá"), mirrored to clients via "caught".
    shop?.recordCatch(def.id);
    player.fishCaught++;
    player.fishEarned += earned;
    player.lastCatch = def.id;
    player.catchSeq++;
    // Track the priciest species of the session for the end-of-session summary.
    if (!player.bestCatch || def.price > (getFish(player.bestCatch)?.price ?? 0)) player.bestCatch = def.id;
    if (key) this.fishingTally.set(key, { fishCaught: player.fishCaught, fishEarned: player.fishEarned, bestCatch: player.bestCatch });
    // Clear the hook first (it unhooks the fish), then replace the fish; the mermaid just dives away.
    this.clearHook(sessionId, player);
    this.removeFish(fish.id);
    if (!def.vip) this.spawnFish();
  }

  /** The fish got away (progress hit zero, or nobody landed it within REEL_TIMEOUT). */
  private loseHook(sessionId: string, player: Player) {
    player.escapeSeq++;
    const fishId = this.hookedFish.get(sessionId);
    const vip = fishId ? this.fishSim.get(fishId)?.species : undefined;
    this.clearHook(sessionId, player);
    // A mermaid who got away does not stay to be hooked again: she dives and reappears later.
    if (fishId && vip && getFish(vip)?.vip) this.removeFish(fishId);
  }

  /** Take the hook back: releases any fish on it and clears the player's fishing bookkeeping. */
  private clearHook(sessionId: string, player?: Player) {
    const fishId = this.hookedFish.get(sessionId);
    if (fishId) {
      const fish = this.state.fish.get(fishId);
      if (fish) fish.hooked = false;
    }
    this.hookedFish.delete(sessionId);
    this.hookTimer.delete(sessionId);
    this.reelHolding.delete(sessionId);
    this.biteRolled.delete(sessionId);
    this.reelZone.delete(sessionId);
    this.duets.delete(sessionId);
    if (player) {
      player.hookState = "";
      // The score fields stay for the toast/tests until the next duet; only the mode flag drops.
      player.duetActive = false;
      player.duetBeatIn = 0;
    }
  }

  /** Start a fishing session: warps the sender to the pond, never during a shift, never twice in a row. */
  private handleStartFishing(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (this.state.phase === GamePhase.Playing) return fail("Đang trong ca làm, câu cá sau khi hết ca nhé");
    this.releaseCarry(client.sessionId);
    this.releaseEmbrace(client.sessionId);
    this.stopEmotes(player);
    // Not at the pond yet: step them in (same as going through the gate) instead of refusing.
    if (areaOf(player) !== "pond") {
      player.bedId = "";
      player.seatId = "";
      player.seatSlot = 0;
      const spot = this.freeSpot(client.sessionId, POND_ENTRY_SPAWN); // one can fish from anywhere on the dock
      player.x = spot.x;
      player.y = spot.y;
      player.direction = "up";
      player.teleportSeq++;
      this.resetMoveBudget(client.sessionId);
    }
    // A session is already running: being at the pond is all there is to do.
    if (this.state.fishPhase === "fishing") return;

    // A fresh session resets who counts as a participant; the starter is always one.
    this.fishingParticipants.clear();
    const key = this.sessionNames.get(client.sessionId);
    if (key) this.fishingParticipants.add(key);

    // A fresh session zeroes everyone's catch counters, then fills the pond.
    this.fishingTally.clear();
    this.state.players.forEach((p) => {
      p.fishCaught = 0;
      p.fishEarned = 0;
      p.bestCatch = "";
    });
    this.state.fish.clear();
    this.fishSim.clear();
    const seconds = fishDuration();
    this.fishClock = seconds;
    this.state.fishTimeLeft = Math.ceil(this.fishClock);
    this.stockPond();
    this.mermaidLeft = 0;
    this.scheduleMermaid();
    this.state.fishPhase = "fishing";
    console.log(`[BobaShopRoom] ${this.roomId} fishing session started (${seconds}s)`);
  }

  /** Drop the hook at the player's position; it sinks until a fish takes it (or the floor reels it in). */
  private handleCast(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player || player.hookState !== "" || this.state.fishPhase !== "fishing" || areaOf(player) !== "pond") return;
    const busy = player.carrying
      ? "Đang cõng hoặc bế, thả xuống rồi mới câu được"
      : player.carriedBy
        ? "Đang được cõng hoặc bế, xuống rồi mới câu được"
        : player.sleeping
          ? "Đang ngủ, thức dậy rồi mới câu được"
          : "";
    if (busy) return client.send(ServerEvents.InteractFailed, { reason: busy });
    // A dance or tantrum from before the session: with the hook out its toggle is refused, so it could not be stopped.
    this.stopEmotes(player);
    player.hookX = player.x;
    player.hookY = WATER.top;
    player.hookState = "drop";
    this.biteRolled.set(client.sessionId, new Map());
    const key = this.sessionNames.get(client.sessionId);
    if (key) this.fishingParticipants.add(key);
  }

  /** Hold / release the reel (only matters while a fish is on the line). */
  private handleReel(client: Client, payload: ReelMessage) {
    if (!this.state.players.has(client.sessionId)) return;
    const holding = payload?.holding === true;
    // A press edge during a mermaid duet is a beat press; count it so a press and release inside
    // one tick are not lost.
    const duet = this.duets.get(client.sessionId);
    if (duet && holding && this.reelHolding.get(client.sessionId) !== true) duet.taps++;
    this.reelHolding.set(client.sessionId, holding);
  }

  /** Pull the hook back up: it rises instead of vanishing, so fish may still take it on the way. */
  private handleRetract(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player || player.hookState !== "drop") return;
    player.hookState = "rise";
  }

  /** Buy the next rod level with the sender's own wallet (saved with their shop, mirrors to Player). */
  private handleUpgradeRod(client: Client) {
    const key = this.sessionNames.get(client.sessionId);
    if (!key) return;
    const error = shopOf(key).upgradeRod();
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /**
   * One garden action (Messages.FarmAction): only a player standing in the garden may act. The
   * payload is narrowed against the catalog (parseFarmAction: plot / crop / task / count), and the
   * host rights come from the session table, never from the message. Tending is open to everyone;
   * transactions (buying, hiring, selling) are refused for guests by runFarmAction,
   * which changes the host's wallet and garden together and mirrors both through shop events.
   */
  private handleFarmAction(client: Client, payload: unknown) {
    const player = this.state.players.get(client.sessionId);
    if (!player || areaOf(player) !== "farm") return;
    const action = parseFarmAction(payload);
    if (!action) return client.send(ServerEvents.InteractFailed, { reason: "Không rõ thao tác vườn" });
    const isHost = this.sessionNames.get(client.sessionId) === this.hostKey;
    const result = this.hostShop!.runFarmAction(action, isHost);
    // Outcome lines (sale totals, harvest EXP) are notices, refusals are failures.
    if (result.ok) {
      if (result.message) client.send(ServerEvents.Notice, { text: result.message });
      // A successful tending move briefly shows the matching tool on the doer for the whole room.
      // sessionId comes from the server's client, never from the message payload.
      if (isFarmToolAction(action.action)) {
        this.broadcast(ServerEvents.FarmToolUsed, { sessionId: client.sessionId, action: action.action });
      }
      // A hand harvest credits the doer's own progression (guest included); workers never do.
      if (action.action === "harvest") {
        const key = this.sessionNames.get(client.sessionId);
        if (key) {
          const exp = farmCropExp(result.harvested);
          shopOf(key).recordProgress({ harvests: 1, xp: exp });
          const name = getFarmCrop(result.harvested)?.name ?? "cây";
          client.send(ServerEvents.Notice, { text: `Thu hoạch ${name}: +${exp} EXP` });
        }
      }
    } else {
      client.send(ServerEvents.InteractFailed, { reason: result.reason });
    }
  }

  /**
   * One livestock action (LIVESTOCK_ACTION), always answered with LIVESTOCK_RESULT: only a player standing in the farm may act,
   * and only the host may trade there (host rights come from the session table; money and farm change together in
   * runLivestockAction). There is no action to feed or collect: the workers do that. Animals walk about on each client by
   * themselves, so how close somebody is to the one they pet can't be checked here.
   */
  private handleLivestock(client: Client, payload: unknown) {
    const { sessionId } = client;
    const player = this.state.players.get(sessionId);
    if (!player || !this.livestockSessions.has(sessionId)) return;
    const requestId = livestockRequestId(payload);
    const action = parseLivestockAction(payload);
    const answer = (result: Pick<LivestockResultEvent, "ok" | "reason" | "message" | "exp">) => {
      const event: LivestockResultEvent = { ...(requestId === undefined ? {} : { requestId }), ...(action ? { action: action.action } : {}), ...result };
      client.send(LIVESTOCK_RESULT, event);
    };
    const now = Date.now();
    if (!this.livestockLimits.take(sessionId, now)) return answer({ ok: false, reason: "Thao tác nhanh quá, chờ một chút nhé" });
    if (!action) return answer({ ok: false, reason: "Không rõ thao tác trại" });
    if (areaOf(player) !== "livestock") return answer({ ok: false, reason: "Hãy vào trại chăn nuôi trước" });
    if (this.livestockLimits.isDoubleClick(sessionId, action, now)) return answer({ ok: false, reason: "Vừa mua xong, bấm lại nếu muốn mua thêm" });
    const result = this.hostShop!.runLivestockAction(action, this.sessionNames.get(sessionId) === this.hostKey);
    if (!result.ok) return answer({ ok: false, reason: result.reason });
    this.livestockLimits.done(sessionId, action, now);
    answer({ ok: true, ...(result.message ? { message: result.message } : {}), ...(result.exp ? { exp: result.exp } : {}) });
    const scene: LivestockSceneEvent | undefined =
      action.action === "pet" ? { type: "petted", by: sessionId, id: action.id }
      : result.sold ? { type: "sold", by: sessionId, ...result.sold }
      : undefined;
    if (scene) this.tellLivestockClients(LIVESTOCK_SCENE, scene);
  }

  /** Test-only (server env DEBUG_WARP=1): put the player anywhere, e.g. onto the pond's doormat. */
  private handleDebugWarp(client: Client, payload: DebugWarpMessage) {
    const player = this.state.players.get(client.sessionId);
    let x = Number(payload?.x);
    let y = Number(payload?.y);
    if (!player || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (this.state.houses.rooms) ({ x, y } = fromSmallRoom({ x, y })); // nobody can be in the small room now
    if (this.miniGames.warp(client.sessionId, x, y)) return;
    this.releaseEmbrace(client.sessionId);
    player.x = x;
    player.y = y;
    player.teleportSeq++;
    this.resetMoveBudget(client.sessionId);
    this.syncCarried(player, true);
  }

  /**
   * Test-only (DEBUG_WARP=1): real=true switches the sender's next bite to the real safe-zone
   * minigame (a fixed 0..0.3 zone); real=false returns to the FISH_TEST easy bar. The flag lives
   * until they leave, so it survives the hook resets between casts.
   */
  private handleDebugReelMode(client: Client, payload: DebugReelModeMessage & { miss?: boolean }) {
    if (!this.state.players.has(client.sessionId)) return;
    if (payload?.real === true) this.reelReal.add(client.sessionId);
    else this.reelReal.delete(client.sessionId);
    if (payload?.miss === true) this.biteNever.add(client.sessionId);
    else this.biteNever.delete(client.sessionId);
  }

  /**
   * Test-only (DEBUG_WARP=1): put the mermaid right under the sender's hook line (x = player.x,
   * just below the surface) so an immediate cast touches her. Payload `{ species }` picks the VIP
   * (default `nang_tien_ca`; ignored when a VIP is already there). An ordinary species id adds one
   * more fish of that species at a random spot.
   */
  private handleDebugSpawnMermaid(client: Client, payload?: DebugSpawnMermaidMessage) {
    const player = this.state.players.get(client.sessionId);
    if (!player || this.state.fishPhase !== "fishing") return;
    const species = typeof payload?.species === "string" ? payload.species : "nang_tien_ca";
    const def = getFish(species);
    if (!def) return;
    if (!def.vip) return this.spawnFish(species);
    this.spawnMermaid(player.x, WATER.top + 10, species);
  }

  /** Slot length in ms: WEATHER_SLOT_SECONDS, or the WEATHER_SLOT_SECONDS env override (dev/tests). */
  private weatherSlotMs() {
    const seconds = Number(process.env.WEATHER_SLOT_SECONDS);
    return (Number.isFinite(seconds) && seconds > 0 ? seconds : WEATHER_SLOT_SECONDS) * 1000;
  }

  /** Mirror the global weather clock (wall time, so every room agrees) into the schema; assigns only on change. */
  private updateWeather() {
    const slotMs = this.weatherSlotMs();
    const now = Date.now();
    const slot = Math.floor(now / slotMs) + this.weatherSlotOffset;
    const secondsLeft = Math.ceil((slotMs - (now % slotMs)) / 1000);
    if (this.state.weatherSlot !== slot) this.state.weatherSlot = slot;
    if (this.state.weatherSecondsLeft !== secondsLeft) this.state.weatherSecondsLeft = secondsLeft;
  }

  /** Mirror the running parts of the Noel and Tet events into the schema, re-read every NOEL_REFRESH_SECONDS. */
  private updateNoel(dt: number) {
    this.noelRefreshLeft -= dt;
    if (dt < NOEL_REFRESH_SECONDS && this.noelRefreshLeft > 0) return;
    this.noelRefreshLeft = NOEL_REFRESH_SECONDS;
    const parts = this.noelOverride ?? noelParts(Date.now());
    if (this.state.noelParts !== parts) this.state.noelParts = parts;
    const tet = this.tetOverride ?? this.liveTetParts();
    if (this.state.tetParts !== tet) this.state.tetParts = tet;
  }

  /** Without the menu while somebody here has a client that would not show its orders. */
  private liveTetParts(): number {
    const everyoneKnowsMenu = [...this.state.players.keys()].every((id) => this.tetSessions.has(id));
    return tetParts(Date.now()) & (everyoneKnowsMenu ? TET_ALL_PARTS : ~TET_SPECIAL_MENU);
  }

  /** Test-only: make the weather clock show the given slot. */
  private handleDebugWeather(payload: DebugWeatherMessage) {
    const slot = Number(payload?.slot);
    if (!Number.isFinite(slot)) return;
    this.weatherSlotOffset = Math.floor(slot) - Math.floor(Date.now() / this.weatherSlotMs());
    this.updateWeather();
  }

  /** Test-only: add a take-away order for the given menu ids while a shift is running. */
  private handleDebugOrder(payload: DebugOrderMessage) {
    if (this.state.phase !== GamePhase.Playing) return;
    const ids = Array.isArray(payload?.drinks) ? payload.drinks.filter((id) => typeof id === "string" && getMenuItem(id)) : [];
    if (ids.length === 0 || ids.length > 4) return;
    const order = new Order();
    order.id = "order_" + ++this.orderSeq;
    order.kind = CustomerKind.Normal;
    order.drinks = ids.join(",");
    order.duration = 120;
    order.timeLeft = 120;
    order.tableId = "";
    order.seats = "";
    order.looks = ids.map(() => LEGACY_CUSTOMER_IDS[0]).join(",");
    this.state.orders.push(order);
  }

  // ---------------------------------------------------------------- Movement

  /** resolveCollisions for this player: the livestock and mini game gates only stand in the way of clients that show them. */
  private resolveFor(sessionId: string, pos: { x: number; y: number }): { x: number; y: number } {
    return resolveCollisions(pos, this.state.tiles, this.housesFor(sessionId), this.livestockSessions.has(sessionId), this.miniGames.knows(sessionId));
  }

  /** Nothing but the game itself can be done there. */
  private isInMiniGame(client: Client): boolean {
    const player = this.state.players.get(client.sessionId);
    return !!player && areaOf(player) === "minigame";
  }

  /** Into, within or out of a mini game: lets go of everything and everyone first. */
  private placeForMiniGame(sessionId: string, player: Player, at: { x: number; y: number; direction: string }) {
    this.releaseCarry(sessionId);
    this.releaseEmbrace(sessionId);
    this.stopEmotes(player);
    this.clearHook(sessionId, player);
    player.bedId = "";
    player.seatId = "";
    player.seatSlot = 0;
    // In the course the game alone says where they are; back at the gate somebody may be standing there.
    const { x, y } = areaOf(at) === "minigame" ? at : this.freeSpot(sessionId, at);
    player.x = x;
    player.y = y;
    player.direction = at.direction;
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
  }

  private resetMoveBudget(sessionId: string) {
    this.moveBudgets.set(sessionId, { budget: MOVE_BUDGET_CAP, lastAt: Date.now() });
  }

  /** Accept a client-reported position if it is reachable and not inside a station; otherwise snap the client back. */
  private handlePosition(client: Client, payload: PositionMessage) {
    const player = this.state.players.get(client.sessionId);
    const move = this.moveBudgets.get(client.sessionId);
    if (!player || !move) return;
    // In a mini game they report in their own way (MiniGames.report).
    if (this.isInMiniGame(client)) return;
    // Sent before the client saw our last teleport: ignore instead of undoing the teleport.
    if (Number(payload?.teleportSeq) !== player.teleportSeq) return;
    const x = Number(payload?.x);
    const y = Number(payload?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // Lying in bed or sitting on a chair: the player doesn't move until they get up (LeaveBed / LeaveSeat / Interact).
    if (player.bedId || player.seatId) return;
    // Being carried: the carrier's position is the only one that counts.
    if (player.carriedBy) return;

    const now = Date.now();
    move.budget = Math.min(MOVE_BUDGET_CAP, move.budget + ((now - move.lastAt) / 1000) * PLAYER_SPEED * MOVE_BUDGET_SLACK);
    move.lastAt = now;

    const dist = Math.hypot(x - player.x, y - player.y);
    if (dist > move.budget) {
      // Too fast (or a huge lag spike): keep the server position and make the client snap to it.
      player.teleportSeq++;
      return;
    }
    move.budget -= dist;

    // Positions only change area through a door (server teleport), never by walking.
    if (!samePlace({ x, y }, player)) {
      player.teleportSeq++;
      return;
    }
    // Walls in the yard come from the synced tiles (the same data the clients use to predict movement).
    const resolved = this.resolveFor(client.sessionId, { x, y });
    // Walking stops the dance and the tantrum (and lets go of a hug); only turning on the spot does not.
    if (Math.hypot(resolved.x - player.x, resolved.y - player.y) > 0.5) {
      this.stopEmotes(player);
      this.releaseEmbrace(client.sessionId);
    }
    player.x = resolved.x;
    player.y = resolved.y;
    if (DIRECTIONS.has(payload.direction)) player.direction = payload.direction;
    if (Math.hypot(resolved.x - x, resolved.y - y) > COLLISION_TOLERANCE) player.teleportSeq++;
    this.syncCarried(player);
  }

  // ---------------------------------------------------------------- Beds

  /** Lie down in `bed`: the player stays at its rest point until they get up (clients draw them on the pillow). */
  private lieDown(sessionId: string, player: Player, bed: BedSpot) {
    this.stopEmotes(player);
    this.releaseEmbrace(sessionId);
    player.bedId = bed.id;
    player.x = bed.rest.x;
    player.y = bed.rest.y;
    player.direction = "down";
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
  }

  /** Step out in front of the bed (or stay put if the bed is gone). */
  private getUp(sessionId: string, player: Player) {
    const bed = this.findBed(player.bedId);
    player.bedId = "";
    if (bed) {
      const p = this.wayOutFrom(bedExitPoint(bed, this.state.tiles, this.housesFor(sessionId)));
      player.x = p.x;
      player.y = p.y;
    }
    player.direction = "down";
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
  }

  private findBed(id: string) {
    return findBedSpot(id, this.state.decorations, this.state.tiles);
  }

  /** Bed sold / erased: its sleeper gets up. Bed moved: its sleeper moves with it. */
  private updateSleepers() {
    this.state.players.forEach((player, sessionId) => {
      if (!player.bedId) return;
      const bed = this.findBed(player.bedId);
      if (!bed) return this.getUp(sessionId, player);
      if (bed.rest.x !== player.x || bed.rest.y !== player.y) this.lieDown(sessionId, player, bed);
    });
  }

  // ---------------------------------------------------------------- Seats (chairs)

  /**
   * Sit down on place `slot` of `seat`: the player stays at that point until they stand up (clients draw
   * them on the seat). A plain chair has one place (slot 0), a bath tub two.
   */
  private sitDown(sessionId: string, player: Player, seat: SeatSpot, slot = 0) {
    const at = seat.slots[slot] ?? seat.sit;
    this.stopEmotes(player);
    this.releaseEmbrace(sessionId);
    player.seatId = seat.id;
    player.seatSlot = slot;
    player.x = at.x;
    player.y = at.y;
    player.direction = "down";
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
  }

  /** Step off in front of the seat (or stay put if the seat is gone). */
  private standUp(sessionId: string, player: Player) {
    const seat = this.findSeat(player.seatId);
    player.seatId = "";
    player.seatSlot = 0;
    if (seat) {
      const p = this.wayOutFrom(seatExitPoint(seat, this.state.tiles, this.housesFor(sessionId)));
      player.x = p.x;
      player.y = p.y;
    }
    player.direction = "down";
    player.teleportSeq++;
    this.resetMoveBudget(sessionId);
  }

  private findSeat(id: string) {
    return findSeatSpot(id, this.state.decorations, this.state.tiles, this.state.tileRotations);
  }

  /**
   * Seat sold, erased or replaced by a non-seat (a yard prop seat moved to another cell counts too,
   * its per-cell id no longer resolves): its sitter stands up. A moved shop seat carries its sitter.
   */
  private updateSitters() {
    this.state.players.forEach((player, sessionId) => {
      if (!player.seatId) return;
      const seat = this.findSeat(player.seatId);
      if (!seat) return this.standUp(sessionId, player);
      const at = seat.slots[player.seatSlot] ?? seat.sit;
      if (at.x !== player.x || at.y !== player.y) this.sitDown(sessionId, player, seat, player.seatSlot);
    });
  }

  /** At the pond while a session runs: nothing new starts there, but what already runs can still be stopped. */
  private fishingAtPond(player: Player): boolean {
    return this.state.fishPhase === "fishing" && areaOf(player) === "pond";
  }

  /** Toggle dancing. Every character can. Refused while lying, sitting or fishing. */
  private handleDance(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.carrying || player.carriedBy || player.hugWith || player.kissWith) return;
    if (player.bedId || player.seatId || player.hookState) return;
    if (!player.dancing && this.fishingAtPond(player)) return;
    player.dancing = !player.dancing;
    if (player.dancing) {
      player.tantrum = false;
      player.sleeping = false;
    }
  }

  /** Toggle the tantrum. Same refusals as handleDance. */
  private handleTantrum(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.carrying || player.carriedBy || player.hugWith || player.kissWith) return;
    if (player.bedId || player.seatId || player.hookState) return;
    if (!player.tantrum && this.fishingAtPond(player)) return;
    player.tantrum = !player.tantrum;
    if (player.tantrum) {
      player.dancing = false;
      player.sleeping = false;
    }
  }

  /** Toggle sleeping. Same refusals as handleDance. */
  private handleSleep(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.carrying || player.carriedBy || player.hugWith || player.kissWith) return;
    if (player.bedId || player.seatId || player.hookState) return;
    if (!player.sleeping && this.fishingAtPond(player)) return;
    player.sleeping = !player.sleeping;
    if (player.sleeping) {
      player.dancing = false;
      player.tantrum = false;
    }
  }

  /** Whom a pair action of this client is for: the nearest free player within reach. Nobody: they read why. */
  private partnerFor(client: Client, reach: number, verb: string): { id: string; other: Player } | undefined {
    const found = findPartner(this.state.players, client.sessionId, reach, this.state.fishPhase === "fishing");
    if (typeof found !== "string") return found;
    const reason = {
      none: `Không có ai để ${verb}`,
      offline: "Người kia đang offline",
      far: `Người kia ở xa quá, lại gần rồi ${verb} nhé`,
      busy: "Người kia đang bận",
    }[found];
    client.send(ServerEvents.InteractFailed, { reason });
    return undefined;
  }

  /** Toggle carrying. The carrier presses it to pick the nearest free player up (or put them down), the carried one to get down. */
  private handleCarry(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.carrying || player.carriedBy) return this.releaseCarry(client.sessionId);
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (player.hugWith) return fail("Đang ôm nhau, hãy buông ra trước");
    if (player.kissWith) return fail("Đang hôn nhau, hãy dừng trước");
    if (player.bedId || player.seatId || player.hookState) return fail("Không cõng được lúc này");
    if (this.state.fishPhase === "fishing" && areaOf(player) === "pond") return fail("Không cõng được lúc này");
    const target = this.partnerFor(client, CARRY_REACH, "cõng");
    if (!target) return;
    const other = target.other;
    this.stopEmotes(player);
    this.stopEmotes(other);
    player.carrying = target.id;
    other.carriedBy = client.sessionId;
    this.syncCarried(player, true);
  }

  /**
   * Toggle holding in the arms (T138): the one who presses it holds the nearest free player (see oldPair for the exception). A press while carrying or carried (any kind) puts the other player down.
   */
  private handleCradle(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.carrying || player.carriedBy) return this.releaseCarry(client.sessionId);
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (player.hugWith) return fail("Đang ôm nhau, hãy buông ra trước");
    if (player.kissWith) return fail("Đang hôn nhau, hãy dừng trước");
    if (player.bedId || player.seatId || player.hookState) return fail("Không bế được lúc này");
    if (this.state.fishPhase === "fishing" && areaOf(player) === "pond") return fail("Không bế được lúc này");
    const target = this.partnerFor(client, CARRY_REACH, "bế");
    if (!target) return;
    const other = target.other;
    // Whoever presses it holds. Clients from before fashion can only draw potion_boy holding bat_girl.
    const created = [client.sessionId, target.id].every((id) => shopOf(this.sessionNames.get(id)!).wardrobe.created);
    const oldPair = !created && isLegacyCradlePair(player.character, other.character);
    const carrierIsSender = !oldPair || player.character === LEGACY_CRADLE_CARRIER;
    const carrierId = carrierIsSender ? client.sessionId : target.id;
    const riderId = carrierIsSender ? target.id : client.sessionId;
    const carrier = carrierIsSender ? player : other;
    const rider = carrierIsSender ? other : player;
    this.stopEmotes(carrier);
    this.stopEmotes(rider);
    carrier.carrying = riderId;
    rider.carriedBy = carrierId;
    carrier.carryArms = true;
    this.syncCarried(carrier, true);
  }

  /** Put the carried player down next to their carrier. `sessionId` is either of the two (or a stray link: cleared). */
  private releaseCarry(sessionId: string) {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    const carrierId = player.carrying ? sessionId : player.carriedBy;
    const carrier = this.state.players.get(carrierId);
    const riderId = carrier?.carrying ?? (player.carriedBy ? sessionId : "");
    const rider = this.state.players.get(riderId);
    if (carrier) carrier.carrying = "";
    if (rider) rider.carriedBy = "";
    player.carrying = "";
    player.carriedBy = "";
    player.carryArms = false;
    if (carrier) carrier.carryArms = false;
    if (!carrier || !rider) return;
    let at = this.resolveFor(riderId, { x: carrier.x + 28, y: carrier.y });
    if (!samePlace(at, carrier)) at = { x: carrier.x, y: carrier.y };
    at = this.wayOutFrom(at);
    rider.x = at.x;
    rider.y = at.y;
    rider.direction = carrier.direction;
    rider.teleportSeq++;
    this.resetMoveBudget(riderId);
  }

  /** The carried player is wherever their carrier is. `snap` also makes the rider's client jump there. */
  private syncCarried(carrier: Player, snap = false) {
    if (!carrier.carrying) return;
    const rider = this.state.players.get(carrier.carrying);
    if (!rider) {
      carrier.carrying = "";
      carrier.carryArms = false;
      return;
    }
    rider.x = carrier.x;
    rider.y = carrier.y;
    rider.direction = carrier.direction;
    if (snap) rider.teleportSeq++;
  }

  /**
   * Toggle hugging (T136). Either of the two presses it: the first press hugs the nearest free player
   * within reach (they are pulled to HUG_GAP beside the sender), a press while hugging lets go. Moving lets go too.
   */
  private handleHug(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.hugWith) return this.releaseHug(client.sessionId);
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (player.carrying || player.carriedBy) return fail("Đang cõng nhau, hãy thả xuống trước");
    if (player.kissWith) return fail("Đang hôn nhau, hãy dừng trước");
    if (player.bedId || player.seatId || player.hookState) return fail("Không ôm được lúc này");
    if (this.state.fishPhase === "fishing" && areaOf(player) === "pond") return fail("Không ôm được lúc này");
    const target = this.partnerFor(client, HUG_REACH, "ôm");
    if (!target) return;
    const other = target.other;
    // Pull the other player beside the sender (on the side they already stand), else try the other side.
    const side = other.x >= player.x ? 1 : -1;
    let at: { x: number; y: number } | undefined;
    for (const s of [side, -side]) {
      const spot = this.resolveFor(target.id, { x: player.x + s * HUG_GAP, y: player.y });
      if (areaOf(spot) === areaOf(player) && Math.hypot(spot.x - (player.x + s * HUG_GAP), spot.y - player.y) <= COLLISION_TOLERANCE) {
        at = spot;
        break;
      }
    }
    if (!at) return fail("Không có chỗ để ôm");
    this.stopEmotes(player);
    this.stopEmotes(other);
    other.x = at.x;
    other.y = at.y;
    player.direction = at.x >= player.x ? "right" : "left";
    other.direction = at.x >= player.x ? "left" : "right";
    other.teleportSeq++;
    this.resetMoveBudget(target.id);
    player.hugWith = target.id;
    other.hugWith = client.sessionId;
  }

  /**
   * Toggle kissing (T137). Either of the two presses it: the first press kisses the nearest free player
   * within reach (they are pulled to KISS_GAP beside the sender), a press while kissing stops it. Moving stops it too.
   */
  private handleKiss(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (player.kissWith) return this.releaseKiss(client.sessionId);
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (player.carrying || player.carriedBy) return fail("Đang cõng nhau, hãy thả xuống trước");
    if (player.hugWith) return fail("Đang ôm nhau, hãy buông ra trước");
    if (player.bedId || player.seatId || player.hookState) return fail("Không hôn được lúc này");
    if (this.state.fishPhase === "fishing" && areaOf(player) === "pond") return fail("Không hôn được lúc này");
    const target = this.partnerFor(client, KISS_REACH, "hôn");
    if (!target) return;
    const other = target.other;
    // Pull the other player beside the sender (on the side they already stand), else try the other side.
    const side = other.x >= player.x ? 1 : -1;
    let at: { x: number; y: number } | undefined;
    for (const s of [side, -side]) {
      const spot = this.resolveFor(target.id, { x: player.x + s * KISS_GAP, y: player.y });
      if (areaOf(spot) === areaOf(player) && Math.hypot(spot.x - (player.x + s * KISS_GAP), spot.y - player.y) <= COLLISION_TOLERANCE) {
        at = spot;
        break;
      }
    }
    if (!at) return fail("Không có chỗ để hôn");
    this.stopEmotes(player);
    this.stopEmotes(other);
    other.x = at.x;
    other.y = at.y;
    player.direction = at.x >= player.x ? "right" : "left";
    other.direction = at.x >= player.x ? "left" : "right";
    other.teleportSeq++;
    this.resetMoveBudget(target.id);
    player.kissWith = target.id;
    other.kissWith = client.sessionId;
  }

  /** Stop a kiss. `sessionId` is either of the two (or a stray link: cleared). Nobody is moved. */
  private releaseKiss(sessionId: string) {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    const other = this.state.players.get(player.kissWith);
    if (other && other.kissWith === sessionId) other.kissWith = "";
    player.kissWith = "";
  }

  /** Let go of a hug or a kiss (whichever the player is in). */
  private releaseEmbrace(sessionId: string) {
    this.releaseHug(sessionId);
    this.releaseKiss(sessionId);
  }

  /** Let go of a hug. `sessionId` is either of the two (or a stray link: cleared). Nobody is moved. */
  private releaseHug(sessionId: string) {
    const player = this.state.players.get(sessionId);
    if (!player) return;
    const other = this.state.players.get(player.hugWith);
    if (other && other.hugWith === sessionId) other.hugWith = "";
    player.hugWith = "";
  }

  /** Stop the dance, the tantrum and the sleep (walking, lying, sitting, doors, interacting, fishing). */
  private stopEmotes(player: Player) {
    player.dancing = false;
    player.tantrum = false;
    player.sleeping = false;
  }

  /** Through a door (tea shop, restaurant, pond, garden, house, livestock farm): from the doormat outside to inside, or from the exit inside to the yard. */
  private handleUseDoor(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    // A little slack: the client reports positions every 50 ms.
    const at = doorAt(player, 24, doorsWith(this.housesFor(client.sessionId), this.livestockSessions.has(client.sessionId)));
    if (!at) return;
    if (player.carriedBy) return; // the carrier decides where they go
    // Whoever they carry stays outside when that player's client can't show the livestock farm.
    if (at.outside && at.door.inside === "livestock" && player.carrying && !this.livestockSessions.has(player.carrying)) {
      this.releaseCarry(client.sessionId);
      client.send(ServerEvents.Notice, { text: "Bạn của bạn cần tải lại trang mới vào trại được" });
    }
    this.stopEmotes(player);
    this.releaseEmbrace(client.sessionId);
    // Leaving the pond takes the hook in; any fish on it goes free (no escape counted).
    if (areaOf(player) === "pond") this.clearHook(client.sessionId, player);
    const outside = at.outside;
    const spawn = this.freeSpot(client.sessionId, outside ? at.door.insideSpawn : at.door.outsideSpawn);
    player.bedId = "";
    player.seatId = "";
    player.seatSlot = 0;
    player.x = spawn.x;
    player.y = spawn.y;
    player.direction = outside ? "up" : "down";
    player.teleportSeq++;
    this.resetMoveBudget(client.sessionId);
    this.syncCarried(player, true);
  }

  /** The map's places for this player: what their client can't show is not there. */
  private mapWorldFor(sessionId: string): MapWorld {
    const world = mapWorldOf(this.state);
    return {
      ...world,
      houses: this.housesFor(sessionId),
      livestock: this.livestockSessions.has(sessionId) ? world.livestock : undefined,
      minigame: this.miniGames.knows(sessionId),
    };
  }

  /**
   * To a place picked on the map. What happens on the way is what a door does (handleUseDoor): held items stay in hand,
   * whoever is carried comes along, hugs and emotes end, and people get up from beds and seats. Unlike doors it is shut
   * during shifts and with the hook out (travelBlockedReason).
   */
  private handleMapTravel(client: Client, payload?: Partial<MapTravelMessage>) {
    const { sessionId } = client;
    const player = this.state.players.get(sessionId);
    if (!player) return;
    const id = typeof payload?.id === "string" ? payload.id.slice(0, 64) : "";
    const answer = (reason?: string) => {
      const event: MapTravelResultEvent = reason === undefined ? { id, ok: true } : { id, ok: false, reason };
      client.send(ServerEvents.MapTravelResult, event);
    };
    const blocked = travelBlockedReason(this.state.phase, player);
    if (blocked) return answer(blocked);
    if (!this.travelLimit.take(sessionId, Date.now())) return answer("Thao tác nhanh quá, chờ một chút nhé");
    const plan = planTravel(id, this.mapWorldFor(sessionId), this.othersThan(sessionId));
    if (!plan.ok) return answer(plan.reason);
    if (plan.place.area === "livestock" && player.carrying && !this.livestockSessions.has(player.carrying)) {
      this.releaseCarry(sessionId);
      client.send(ServerEvents.Notice, { text: "Bạn của bạn cần tải lại trang mới vào trại được" });
    }
    this.putPlayer(sessionId, player, plan.landing);
    answer();
  }

  /** No solid tile on top of someone standing in the yard or garden (shared by build and move_tile). */
  private blockedCell() {
    return (cx: number, cy: number) => {
      const r = cellRect(cx, cy);
      for (const p of this.state.players.values()) {
        if ((isInYard(p) || areaOf(p) === "farm") && inRect(p, r, PLAYER_RADIUS)) return true;
      }
      return false;
    };
  }

  /**
   * Building in the yard: the host's land, paid from the builder's own wallet. Guests may only build on empty
   * cells (no replacing, no eraser). Allowed during shifts too.
   */
  private handleBuildTiles(client: Client, payload: BuildTilesMessage) {
    const key = this.sessionNames.get(client.sessionId);
    if (!this.hostShop || !key) return;
    const closed = eventSaleClosed(payload?.tool, this.state.noelParts, this.state.tetParts);
    if (closed) return client.send(ServerEvents.InteractFailed, { reason: closed });
    const payer = shopOf(key);
    const error = this.hostShop.build(
      payload?.tool,
      payload?.x0,
      payload?.y0,
      payload?.x1,
      payload?.y1,
      payload?.rotation,
      this.blockedCell(),
      payer,
    );
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /**
   * Moving / turning a placed prop: open to everyone in the room (guests may only build on empty cells).
   * The move is refused when someone stands on the target cell. Allowed during shifts too, like building.
   */
  private handleMoveTile(client: Client, payload: MoveTileMessage) {
    if (!this.hostShop) return;
    const error = this.hostShop.moveTile(payload?.cx, payload?.cy, payload?.toCx, payload?.toCy, payload?.rotation, this.blockedCell());
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /** Selling a placed prop: open to everyone in the room (the refund goes to the host's wallet). */
  private handleSellTile(client: Client, payload: SellTileMessage) {
    if (!this.hostShop) return;
    const error = this.hostShop.sellTile(payload?.cx, payload?.cy);
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /** Where everybody in the room stands; lying or sitting, what matters is the spot where they will get up. */
  private standingSpots(): { x: number; y: number }[] {
    const people: { x: number; y: number }[] = [];
    this.state.players.forEach((player) => {
      const bed = player.bedId ? this.findBed(player.bedId) : undefined;
      const seat = player.seatId ? this.findSeat(player.seatId) : undefined;
      if (bed) people.push(bedExitPoint(bed, this.state.tiles, this.state.houses));
      else if (seat) people.push(seatExitPoint(seat, this.state.tiles, this.state.houses));
      else people.push({ x: player.x, y: player.y });
    });
    return people;
  }

  /** Partition walls in the house the sender stands in: like decorating (between shifts), with the yard's rules for guests. */
  private handleBuildHouseWalls(client: Client, payload: BuildHouseWallsMessage) {
    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    const blocked = this.decorateBlockedReason(client);
    if (blocked) return fail(blocked);
    const key = this.sessionNames.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!key || !player) return;
    if (!this.state.houses.wallsOn) return fail(HOUSE_WALLS_OFF);
    const slot = houseSlotAt(player);
    if (slot === undefined || slot !== payload?.slot) return fail("Hãy vào nhà trước khi xây tường");
    const error = this.hostShop!.buildHouseWalls(slot, payload.tool, payload.x0, payload.y0, payload.x1, payload.y1, this.standingSpots(), shopOf(key));
    if (error) fail(error);
  }

  /** The host buys, moves, swaps or sells a house; the sender always gets a HouseResult. Allowed during shifts, like building. */
  private handleHouseAction(client: Client, payload: unknown) {
    const action = parseHouseAction(payload);
    const key = this.sessionNames.get(client.sessionId);
    if (!action || !key || !this.hostShop) return;
    const plan = this.hostShop.runHouseAction(action, key === this.hostKey, this.standingSpots());
    const at = action.slot === undefined ? {} : { slot: action.slot };
    const result: HouseResultEvent = plan.ok
      ? { action: action.action, ok: true, amount: plan.amount, ...at }
      : { action: action.action, ok: false, reason: plan.reason, amount: 0, ...at };
    if (plan.ok && plan.walls.keys.length) result.walls = { count: plan.walls.keys.length, refund: plan.walls.refund };
    if (plan.ok && plan.furniture.ids.length) result.furniture = { count: plan.furniture.ids.length, refund: plan.furniture.refund };
    client.send(ServerEvents.HouseResult, result);
  }

  private handleInteract(client: Client) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;

    const fail = (reason: string) => client.send(ServerEvents.InteractFailed, { reason });
    if (player.carrying || player.carriedBy) return fail("Đang cõng nhau, hãy thả xuống trước");
    if (player.hugWith) return fail("Đang ôm nhau, hãy buông ra trước");
    if (player.kissWith) return fail("Đang hôn nhau, hãy dừng trước");
    this.stopEmotes(player);
    // In bed: the action key gets up.
    if (player.bedId) return this.getUp(client.sessionId, player);
    // Sitting on a chair: the action key stands up.
    if (player.seatId) return this.standUp(client.sessionId, player);
    const orders = this.state.orders;
    const target = findInteractTarget(
      player,
      tablesWaiting(this.state.decorations, orders),
      bedSpots(this.state.decorations, this.state.tiles.entries()),
      player.direction,
      // Seats are filtered by shift phase before picking a target: indoor seats are locked while a
      // shift runs (isPlayerSeatEnabled) while yard prop seats stay open; customer chairs are separate.
      seatSpots(this.state.decorations, this.state.tiles.entries(), this.state.tileRotations).filter(
        (seat) => isPlayerSeatEnabled(seat, this.state.phase),
      ),
    );
    if (!target) return fail("Không có quầy nào gần đây");

    if (target.type === "bed") {
      const bedId = target.bed.id;
      let occupied = false;
      this.state.players.forEach((p) => (occupied ||= p.bedId === bedId));
      const plan = planLieDown({ held: player.heldItem, occupied });
      if (!plan.ok) return fail(plan.reason);
      this.lieDown(client.sessionId, player, target.bed);
      return;
    }

    if (target.type === "seat") {
      const seatId = target.seat.id;
      // An NPC customer is using the chair: seated there now, or just walking out of it.
      const customerSeated =
        this.seatCooldowns.has(seatId) || this.state.orders.some((o) => !!o.seats && o.seats.split(",").includes(seatId));
      if (customerSeated) return fail("Ghế đang có khách");
      // First free place: the lowest slot nobody else uses (a bath tub has two, a chair one).
      const places = target.seat.slots.length;
      const used = new Set<number>();
      this.state.players.forEach((p, id) => {
        if (id !== client.sessionId && p.seatId === seatId) used.add(p.seatSlot);
      });
      let slot = 0;
      while (slot < places && used.has(slot)) slot++;
      const plan = planSit({ held: player.heldItem, occupied: slot >= places, soak: places >= 2 });
      if (!plan.ok) return fail(plan.reason);
      this.sitDown(client.sessionId, player, target.seat, slot);
      return;
    }

    // Serving customers seated at a table.
    if (target.type === "table") {
      const tableId = target.table.id;
      const plan = planServeTable({ phase: this.state.phase, held: player.heldItem, orderedDrinkIds: pendingDrinksAt(orders, tableId) });
      if (!plan.ok) return fail(plan.reason);
      if (plan.kind === "deliver") this.deliver(client, player, plan.item, tableId);
      return;
    }

    const def = target.def;
    const station = this.state.stations.get(def.id);
    if (!station) return fail("Không có quầy nào gần đây");

    // Same rules the client uses to preview the action (see shared/src/interaction.ts).
    const plan = planInteraction(def, {
      phase: this.state.phase,
      held: player.heldItem,
      stationItem: station.item,
      stationProgress: station.progress,
      // The delivery counter only serves take-away orders; seated customers are served at their table.
      orderedDrinkIds: pendingDrinksAt(orders, ""),
      seatedDrinkIds: pendingOrderDrinkIds(orders),
    });
    if (!plan.ok) return fail(plan.reason);

    switch (plan.kind) {
      case "take_cup":
        player.heldItem = EMPTY_CUP;
        return;
      case "add_ingredient":
        player.heldItem = plan.nextItem;
        return;
      case "start_machine":
      case "put_down":
        // Timed machines: updateMachines() adds the ingredient when progress reaches 1.
        station.item = player.heldItem;
        station.progress = 0;
        station.overflow = 0;
        player.heldItem = EMPTY_HAND;
        return;
      case "pick_up":
        player.heldItem = station.item;
        this.clearStation(station);
        return;
      case "trash":
        player.heldItem = EMPTY_HAND;
        return;
      case "set":
        // Restaurant kitchen: the plan says what ends up in hand and on the station.
        player.heldItem = plan.held;
        if (plan.station !== station.item || plan.start) {
          station.item = plan.station;
          station.progress = 0;
          station.overflow = 0;
        }
        return;
      case "deliver":
        // The cup stays on the counter for a moment (take-away).
        station.item = player.heldItem;
        this.deliveryTimers.set(station.id, DELIVERY_CLEAR_SECONDS);
        return this.deliver(client, player, plan.item, "");
    }
  }

  /** Serve a drink to an order at `tableId` ("" = take-away at the counter). */
  private deliver(client: Client, player: Player, drink: MenuItem, tableId: string) {
    if (this.serveOrder(client.sessionId, drink, tableId)) player.heldItem = EMPTY_HAND;
  }

  /**
   * Serve a drink to an order at `tableId` ("" = take-away) on behalf of `by` (a player's session id, or "staff"
   * for the restaurant's chef): marks the slot, pays a finished order. false when no order awaits the drink.
   */
  private serveOrder(by: string, drink: MenuItem, tableId: string): boolean {
    // Serve the most urgent order there still waiting for this drink (the plan already checked one exists).
    let index = -1;
    this.state.orders.forEach((o, i) => {
      if (o.tableId !== tableId || !pendingDrinkIds(o.drinks, o.servedMask).includes(drink.id)) return;
      if (index < 0 || o.timeLeft < this.state.orders[index].timeLeft) index = i;
    });
    if (index < 0) return false;
    const order = this.state.orders[index];

    // Mark the first matching undelivered slot of the order.
    const drinks = orderDrinkIds(order.drinks);
    const slot = drinks.findIndex((id, i) => id === drink.id && !(order.servedMask & (1 << i)));
    order.servedMask |= 1 << slot;

    this.state.servedCount++;

    const served = drinks.filter((_, i) => order.servedMask & (1 << i)).length;
    const event: DeliveredEvent = { by, orderId: order.id, drinkName: drink.name, served, total: drinks.length, amount: 0, notes: [] };
    if (served === drinks.length) {
      this.removeOrder(index);
      Object.assign(event, this.payOrder(order, drinks));
    }
    this.broadcast(ServerEvents.Delivered, event);
    return true;
  }

  /** Whole order delivered: compute the pay (customer rules + fast tip + combo) and add it. */
  private payOrder(order: Order, drinks: string[]): { amount: number; notes: string[] } {
    const notes: string[] = [];
    const base = drinks.reduce((sum, id) => sum + (getMenuItem(id)?.price ?? 0), 0);
    const fast = order.timeLeft > order.duration / 2;
    let amount = base;

    switch (order.kind as CustomerKind) {
      case CustomerKind.Vip:
        amount = base * VIP_PRICE_MULTIPLIER;
        notes.push(`VIP x${VIP_PRICE_MULTIPLIER}`);
        break;
      case CustomerKind.Picky:
        if (fast) {
          amount += PICKY_FAST_BONUS;
          notes.push(`khách khó tính hài lòng +${formatMoneyFull(PICKY_FAST_BONUS)}`);
        } else {
          amount = Math.ceil(base / 2);
          notes.push("giao chậm, khách khó tính trả nửa giá");
        }
        break;
    }
    if (fast && order.kind !== CustomerKind.Picky) {
      const tip = FAST_SERVICE_TIP * drinks.length;
      amount += tip;
      notes.push(`tip nhanh +${formatMoneyFull(tip)}`);
    }

    this.state.combo++;
    this.state.bestCombo = Math.max(this.state.bestCombo, this.state.combo);
    const comboBonus = Math.round(amount * comboBonusRate(this.state.combo));
    if (comboBonus > 0) {
      amount += comboBonus;
      notes.push(`combo x${this.state.combo} +${formatMoneyFull(comboBonus)}`);
    }

    // Paid out to the players when the shift ends (see splitEarnings).
    this.state.shiftEarnings += amount;
    return { amount, notes };
  }

  // ---------------------------------------------------------------- Decorations (the host's furniture, paid from the acting player's wallet)

  /**
   * Decorating only happens between shifts. Buying new pieces and moving/selling placed ones are open to
   * everyone in the room (each pays from their own wallet; sell refunds go to the host). Returns an error
   * message, or undefined if allowed.
   */
  private decorateBlockedReason(client: Client): string | undefined {
    if (!this.hostShop) return `Chỉ chủ phòng (${this.state.hostName}) mới trang trí được`;
    return this.state.phase === GamePhase.Playing ? "Đang trong ca, trang trí sau khi hết ca nhé" : undefined;
  }

  private handleBuyDecoration(client: Client, payload: { kind: string; x: number; y: number; rotation?: number }) {
    const blocked = this.decorateBlockedReason(client);
    if (blocked) return client.send(ServerEvents.InteractFailed, { reason: blocked });
    const key = this.sessionNames.get(client.sessionId);
    if (!key) return;
    const closed = eventSaleClosed(payload?.kind, this.state.noelParts, this.state.tetParts);
    if (closed) return client.send(ServerEvents.InteractFailed, { reason: closed });
    if (!this.isInShownRoom(payload?.kind, payload?.x, payload?.y, payload?.rotation)) return client.send(ServerEvents.InteractFailed, { reason: "Không đặt được ở đây" });
    const error = this.hostShop!.buy(payload?.kind, payload?.x, payload?.y, payload?.rotation, shopOf(key));
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /** Move and/or turn a placed piece (rotation omitted = keep the current one). Open to everyone in the room. */
  private handleMoveDecoration(client: Client, payload: { id: string; x: number; y: number; rotation?: number }) {
    const blocked = this.decorateBlockedReason(client);
    if (blocked) return client.send(ServerEvents.InteractFailed, { reason: blocked });
    const piece = this.hostShop!.pieces.find((p) => p.id === payload?.id);
    if (piece && !this.isInShownRoom(piece.kind, payload?.x, payload?.y, payload?.rotation ?? piece.rotation)) {
      return client.send(ServerEvents.InteractFailed, { reason: "Không đặt được ở đây" });
    }
    const error = this.hostShop!.move(payload?.id, payload?.x, payload?.y, payload?.rotation);
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }

  /**
   * Someone patted a pet: the others see the hearts too (the sender already shows them). Nothing is stored or earned,
   * so a pat that doesn't fit (too fast, no such pet, another place) is dropped without a word.
   */
  private handlePatPet(client: Client, payload: PatPetMessage) {
    const id = payload?.id;
    const player = this.state.players.get(client.sessionId);
    if (!player || typeof id !== "string") return;
    const now = Date.now();
    if (now - (this.lastPats.get(client.sessionId) ?? 0) < PET_PAT_SERVER_MS) return;
    this.lastPats.set(client.sessionId, now);
    const cell = parsePetTileId(id);
    const piece = cell ? undefined : this.state.decorations.find((d) => d.id === id);
    const kind = cell ? getBuildTile(this.state.tiles.get(tileKey(cell.cx, cell.cy, "structure")))?.decor : piece?.kind;
    if (!kind || !getDecorationDef(kind)?.pet) return;
    const r = cell && cellRect(cell.cx, cell.cy);
    if (!samePlace(player, r ? { x: r.left, y: r.top } : piece!)) return;
    this.broadcast(ServerEvents.PetPatted, { id } satisfies PetPattedEvent, { except: client });
  }

  private handleSellDecoration(client: Client, payload: { id: string }) {
    const blocked = this.decorateBlockedReason(client);
    if (blocked) return client.send(ServerEvents.InteractFailed, { reason: blocked });
    const error = this.hostShop!.sell(payload?.id);
    if (error) client.send(ServerEvents.InteractFailed, { reason: error });
  }
}
