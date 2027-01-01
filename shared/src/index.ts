// Shared constants between server and client.

export const ROOM_NAME = "boba_shop";
/**
 * Lightweight room every named client joins (lobby or in-game) so the server knows who is online
 * and can push invites to the right player (see ServerEvents.Online / ServerEvents.Invite).
 */
export const PRESENCE_ROOM_NAME = "presence";
export const SERVER_PORT = 2567;


/** Usernames, room list and join rules. */
export * from "./lobby";
/** Player PINs: HTTP contract, error codes. */
export * from "./pin";

export const WORLD_WIDTH = 960;
export const WORLD_HEIGHT = 600;
export const PLAYER_RADIUS = 18;
export const PLAYER_SPEED = 200; // pixels per second
export const INTERACT_RANGE = 70; // max distance from player center to station edge
/** Stations the player is facing count as this much closer when picking which station to interact with. */
export const FACING_BIAS = 30;

export type Direction = "up" | "down" | "left" | "right";

/** Characters from before the wardrobe: ids still found in saves. */
export * from "./characters";
/** Dance, tantrum, carry, hug, kiss: speeds and distances. */
export * from "./actions";
/** Price scale for purchases (T1). */
export * from "./pricing";
/** How amounts of money are written. */
export * from "./money";
/** Global weather clock: seasons, day/night, looks (T139). */
export * from "./weather";

export * from "./menu";
/** The tea shop's staff NPC: rules for where it stands and how fast it walks (T117, T123). */
export * from "./staff";
/** The restaurant's chef NPC: which dishes it makes and where it stands (T118). */
export * from "./chef";
import { STATIONS, WALL_BOTTOM, GamePhase, type StationDef } from "./menu";
/** The restaurant's kitchen, menu and dining room; venue rules (tea shop / restaurant). */
export * from "./restaurant";
export * from "./venues";
/** The fishing pond: species, rods, reel maths. */
export * from "./fishing";
/** The vegetable garden: crops, pests, workers and birds. */
export * from "./farm";
/** The livestock farm: animals, feed mill, workers and their simulation. */
export * from "./livestock";
export * from "./livestockNet";
/** The mini game gate: list of games, rules and course of the rope climb. */
export * from "./minigame";
/** Player progression: EXP, level and lifetime stats (T81). */
export * from "./progression";
/** Clothes, hair and character creation: rules, catalog, messages. */
export * from "./fashion";
export * from "./fashionNet";
/** Leaderboard, player list and friends. */
export * from "./social";
/** Chat: the general channel and private messages between friends. */
export * from "./chat";
import { RESTAURANT_STATIONS } from "./restaurant";
import type { Venue } from "./venues";
import type { MiniGameId } from "./minigame";
import type { ClimbLevelId } from "./minigameLevels";

// Message payloads (client -> server)
/**
 * Client-authoritative movement: each client simulates its own player and reports its position.
 * The server validates it (speed budget + collisions) and relays it to the other player.
 */
export interface PositionMessage {
  x: number;
  y: number;
  direction: Direction;
  /** Player.teleportSeq the client had applied; stale reports from before a server teleport are dropped. */
  teleportSeq: number;
}

/** How often a moving client reports its position. */
export const POSITION_SEND_INTERVAL_MS = 50;

export const Messages = {
  Position: "position",
  Interact: "interact",
  BuyDecoration: "buy_decoration",
  MoveDecoration: "move_decoration",
  SellDecoration: "sell_decoration",
  /** Open a shift: StartShiftMessage (which venue). */
  StartShift: "start_shift",
  /** Go through the shop's door (inside <-> yard). The player must stand in the door zone. */
  UseDoor: "use_door",
  /** Build (or erase) yard tiles over a dragged rectangle of cells: BuildTilesMessage. */
  BuildTiles: "build_tiles",
  /** Move (and/or turn) a placed prop: MoveTileMessage. Host only. */
  MoveTile: "move_tile",
  /** Sell a placed prop (partial refund): SellTileMessage. Host only. */
  SellTile: "sell_tile",
  /** Toggle the sender's dance (T130). */
  Dance: "dance",
  /** Toggle the sender's tantrum (T131). */
  Tantrum: "tantrum",
  /** Toggle the sender's sleep (T132). */
  Sleep: "sleep",
  /** Toggle the sender carrying the other player on the back, or put them down (T135). */
  Carry: "carry",
  /** Toggle the sender holding the other player in the arms, or put them down (T138). */
  Cradle: "cradle",
  /** Toggle hugging the other player, or let go (any move of either lets go; T136). */
  Hug: "hug",
  /** Toggle kissing the other player, or stop (any move of either stops it; T137). */
  Kiss: "kiss",
  /** Pat a pet: PatPetMessage. Hearts only, nothing is earned or saved. */
  PatPet: "pat_pet",
  /** Get out of bed (sent when a player lying down tries to walk). */
  LeaveBed: "leave_bed",
  /** Stand up from a chair (sent when a player sitting down tries to walk). */
  LeaveSeat: "leave_seat",
  /** Start a fishing session at the pond (refused during a shift). */
  StartFishing: "start_fishing",
  /** Drop the hook straight down from the player's position. */
  Cast: "cast",
  /** Hold / release the reel while a fish is on the line: ReelMessage. */
  Reel: "reel",
  /** Pull the hook back up before any fish took it. */
  Retract: "retract",
  /** Buy the next rod level with the sender's own wallet. */
  UpgradeRod: "upgrade_rod",
  /** A garden action (till / sow / water / harvest / catch_pest, or host-only buying, hiring, selling): payload narrowed by `parseFarmAction` to the FarmAction union (distinguished by `action`). */
  FarmAction: "farm_action",
  /** Buy, move, swap or sell a house (host only): HouseAction, always answered with ServerEvents.HouseResult. */
  HouseAction: "house_action",
  /** Build or erase partition walls in a house: BuildHouseWallsMessage. Only while `state.houses.wallsOn`. */
  BuildHouseWalls: "build_house_walls",
  /** Go to a place picked on the map: MapTravelMessage, always answered with ServerEvents.MapTravelResult. Only while `state.mapTravel`. */
  MapTravel: "map_travel",
  /** Invite to, answer, leave or restart a mini game, or tie the rope: MiniGameMessage. Only when `hasMiniGames(state.minigame)`. */
  MiniGame: "minigame",
  /** Where the sender's own player is in a mini game and what they do, some 30 times a second: ClimbReport. */
  MiniGameReport: "minigame_report",
  /** Invite an online player into this room (host only): { target } = invitee's name. */
  InvitePlayer: "invite_player",
  /** Presence room: a lobby player asks the host of that room to let them in: RequestJoinMessage. */
  RequestJoin: "request_join",
  /** Game room (host only): answer a join request pushed as ServerEvents.JoinRequest: RespondJoinMessage. */
  RespondJoin: "respond_join",
  /** Presence room: ask for the current online list (replied with ServerEvents.Online). */
  ListOnline: "list_online",
  /** Test-only teleport (registered just when the server env DEBUG_WARP=1): DebugWarpMessage. */
  DebugWarp: "debug_warp",
  /** Test-only (DEBUG_WARP=1): switch the sender's reel to the real moving safe zone: DebugReelModeMessage. */
  DebugReelMode: "debug_reel_mode",
  /** Test-only (DEBUG_WARP=1): spawn a VIP fish above the sender: optional DebugSpawnMermaidMessage (default nang_tien_ca). */
  DebugSpawnMermaid: "debug_spawn_mermaid",
  /** Test-only (DEBUG_WARP=1): add a take-away order for the given dishes during a shift: DebugOrderMessage. */
  DebugOrder: "debug_order",
  /** Test-only (DEBUG_WARP=1): jump the weather clock to this slot: DebugWeatherMessage. */
  DebugWeather: "debug_weather",
  /** Test-only (DEBUG_WARP=1): force this room's Noel event bits: DebugNoelMessage. */
  DebugNoel: "debug_noel",
  /** Test-only (DEBUG_WARP=1): force this room's Tet event bits: DebugTetMessage. */
  DebugTet: "debug_tet",
} as const;

export interface PatPetMessage {
  /** Decoration id, or petTileId of the cell the pet belongs to. */
  id: string;
}

export interface StartShiftMessage {
  venue: Venue;
}

export interface BuildTilesMessage {
  /** Tile kind (see BUILD_TILES) or ERASE_TOOL. */
  tool: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Props: which way the new object faces (see buildRotationCount); other shapes can't turn. */
  rotation?: number;
}

export interface MoveTileMessage {
  /** Cell the prop stands on. */
  cx: number;
  cy: number;
  /** Cell it moves to (same cell = turn in place). */
  toCx: number;
  toCy: number;
  /** Which way the prop faces after the move (omitted = keep the current facing). */
  rotation?: number;
}

export interface SellTileMessage {
  cx: number;
  cy: number;
}

/** Reel: hold (true) or release (false) while a fish is on the line. */
export interface ReelMessage {
  holding: boolean;
}

/** Test-only teleport: put the player at (x, y) (see Messages.DebugWarp). */
export interface DebugWarpMessage {
  x: number;
  y: number;
}

/** Test-only order: a take-away order for these menu item ids (see Messages.DebugOrder). */
export interface DebugOrderMessage {
  drinks: string[];
}

/** Test-only weather: make the weather clock show this slot (see Messages.DebugWeather). */
export interface DebugWeatherMessage {
  slot: number;
}

/** Test-only reel mode: true = the real moving safe zone, false = the FISH_TEST easy bar (see Messages.DebugReelMode). */
export interface DebugReelModeMessage {
  real: boolean;
}

/** Test-only VIP spawn (see Messages.DebugSpawnMermaid). */
export interface DebugSpawnMermaidMessage {
  /** A species with `vip: true`; defaults to `nang_tien_ca`. */
  species?: string;
}

/** Invite a player into the sender's room (host only, see Messages.InvitePlayer). */
export interface InvitePlayerMessage {
  /** Name of the player to invite. */
  target: string;
}

/** Lobby: ask the host of that room to let me in (see Messages.RequestJoin). */
export interface RequestJoinMessage {
  /** Room the asker wants to join. */
  roomId: string;
}

/** The host's answer to a join request (see Messages.RespondJoin). */
export interface RespondJoinMessage {
  /** Name of the player who asked to join. */
  target: string;
  /** true = let them in (pushes an auto-accepted invite), false = refuse. */
  accept: boolean;
}

// Server -> client events
export const ServerEvents = {
  Delivered: "delivered",
  InteractFailed: "interact_failed",
  /** Good news about the receiver's own action (a harvest, a sale), payload NoticeEvent: never shown as an error. */
  Notice: "notice",
  /** Something about a mini game to tell the receiver, payload MiniGameNews. */
  MiniGameNews: "minigame_news",
  /** In a mini game: the other player's ClimbReport, passed on at once. */
  MiniGameFriend: "minigame_friend",
  OrderExpired: "order_expired",
  MachineOverflow: "machine_overflow",
  /** Presence room: the online list changed (or was requested), payload OnlinePlayer[]. */
  Online: "online",
  /** Presence room: an invite pushed to the target player, payload InvitePayload. */
  Invite: "invite",
  /** Result of Messages.InvitePlayer, sent to the inviting host: InviteResultEvent. */
  InviteResult: "invite_result",
  /** Game room -> host: a lobby player asked to join, payload JoinRequestEvent. */
  JoinRequest: "join_request",
  /** Game room -> host: that player got in another way, their request needs no answer: JoinRequestGoneEvent. */
  JoinRequestGone: "join_request_gone",
  /** Presence room -> the asker: outcome of their join request, payload JoinRequestResultEvent. */
  JoinRequestResult: "join_request_result",
  /** Game room: a garden tending action succeeded, payload FarmToolUsedEvent. */
  FarmToolUsed: "farm_tool_used",
  /** Game room: another player patted a pet (not sent back to them), payload PetPattedEvent. */
  PetPatted: "pet_patted",
  /** Game room: what the hired garden workers sowed and harvested since the last one, payload FarmStaffWorkEvent. */
  FarmStaffWork: "farm_staff_work",
  /** Game room -> whoever sent a HouseAction: done, or why not. Payload HouseResultEvent. */
  HouseResult: "house_result",
  /** Game room -> whoever sent a MapTravelMessage: done, or why not. Payload MapTravelResultEvent. */
  MapTravelResult: "map_travel_result",
} as const;

export interface PetPattedEvent {
  /** Same id as in PatPetMessage. */
  id: string;
}

export interface NoticeEvent {
  text: string;
}

/** Messages.MiniGame (client -> server). What comes of it shows in `state.minigame`; ServerEvents.MiniGameNews tells the rest. */
export type MiniGameMessage =
  /** Ask the other player; only in front of the gate. Inviting back to the same game and level accepts. No level = the first. */
  | { action: "invite"; game: MiniGameId; level?: ClimbLevelId }
  /** The inviter takes it back. */
  | { action: "cancel" }
  | { action: "accept" }
  | { action: "decline" }
  /** Ends the game for both. */
  | { action: "leave" }
  /** From the start again, once finished. */
  | { action: "restart" }
  /** Another level (the next one, or any), once finished. */
  | { action: "play"; level: ClimbLevelId }
  /** Both back to the checkpoint. */
  | { action: "checkpoint" }
  /** Tie or untie. */
  | { action: "rope" };

export interface MiniGameNews {
  /** "refused": the receiver's own message did nothing. The others: the invite or the game is over. */
  type: "refused" | "declined" | "cancelled" | "ended";
  text: string;
}

export interface DeliveredEvent {
  by: string;
  orderId: string;
  drinkName: string;
  /** Drinks delivered / total for this order (group orders have more than one). */
  served: number;
  total: number;
  /** Money earned: 0 until the whole order is delivered. */
  amount: number;
  /** Short explanations of bonuses / cuts, e.g. "tip nhanh +$5", "combo x3 +$7". */
  notes: string[];
}

export interface OrderExpiredEvent {
  label: string;
  penalty: number;
}

export interface MachineOverflowEvent {
  machine: string;
  /** Restaurant: the food burnt (it stays on the cooker as burnt food) instead of a cup spilling. */
  burnt?: boolean;
}

/** ServerEvents.InviteResult: whether the invite reached the target player (sent to the host). */
export interface InviteResultEvent {
  /** Name of the invited player. */
  target: string;
  ok: boolean;
  /** Why it failed, e.g. "không online", "phòng đã đầy". */
  reason?: string;
}

/** How long the host has to answer a lobby join request; then the asker is told nobody answered. */
export const JOIN_REQUEST_EXPIRES_MS = 60 * 1000;

/** ServerEvents.JoinRequest: pushed to the host when a lobby player asks to join their room. */
export interface JoinRequestEvent {
  /** Name of the player asking to join. */
  from: string;
  /** Milliseconds left to answer. */
  expiresIn: number;
}

/** ServerEvents.JoinRequestGone: a request pushed before needs no answer anymore. */
export interface JoinRequestGoneEvent {
  /** Same name as in its JoinRequestEvent. */
  from: string;
}

/** ServerEvents.JoinRequestResult: outcome of Messages.RequestJoin, sent to the asker in the lobby. */
export interface JoinRequestResultEvent {
  /** Room it was about: the asker may be waiting for another one by now. */
  roomId: string;
  /** Title of the room it was about, when the server knows it. */
  roomName?: string;
  ok: boolean;
  /** Why it didn't work, e.g. "Phòng đã đủ người", "Chủ phòng đã từ chối lời xin vào phòng". */
  reason?: string;
}

/** The four garden tending actions that briefly show a tool in the doer's hand. */
export type FarmToolAction = "till" | "sow" | "water" | "harvest";

/** Those four actions as a list: hoe (till), shovel (sow), watering can (water), scythe (harvest). */
export const FARM_TOOL_ACTIONS: readonly FarmToolAction[] = ["till", "sow", "water", "harvest"];

/** True when a farm action's tag is one of the four tending moves that show a tool. */
export function isFarmToolAction(action: string): action is FarmToolAction {
  return FARM_TOOL_ACTIONS.includes(action as FarmToolAction);
}

/** ServerEvents.FarmToolUsed: a tending action (and only that) succeeded in the garden. */
export interface FarmToolUsedEvent {
  /** sessionId of the player who did the action (from the server's client, never the message). */
  sessionId: string;
  /** Which tool to show: hoe (till), shovel (sow), watering can (water), scythe (harvest). */
  action: FarmToolAction;
}

/** ServerEvents.FarmStaffWork: a batch of the hired workers' work (crop id -> count), never one message per plant. */
export interface FarmStaffWorkEvent {
  sown: Record<string, number>;
  harvested: Record<string, number>;
  /** EXP these harvests gave the garden's host. */
  exp: number;
  /** Some of it was done while the host was away (room closed or host disconnected). */
  away: boolean;
}

export * from "./decor";
/** Pet roaming rules (T1). */
export * from "./pets";
/** Night glow of lamp decorations. */
export * from "./lights";
/** Where furniture can go (tea shop / restaurant / house). */
export * from "./placement";
export * from "./world";
/** The player's houses: catalog, rooms, placement and trading rules. */
export * from "./houses";
/** Partition walls and doors inside the houses. */
export * from "./houseWalls";
import { SMALL_HOUSE_ROOM, houseRects, houseRoomAt, type HousesLike, houseWallsOf } from "./houses";
import { houseCellAt, houseWallRects } from "./houseWalls";
import {
  BUILD_TILE,
  DOCK,
  FARM,
  FARM_GATE,
  LIVESTOCK,
  LIVESTOCK_BLOCKS,
  LIVESTOCK_GATE,
  LIVESTOCK_WALK,
  MINIGAME_GATE,
  HOUSE_WALL_BOTTOM,
  OUTDOOR,
  PROP_ART_DROP,
  POND_BUILDING,
  RESTAURANT,
  RESTAURANT_BUILDING,
  SHOP_BUILDING,
  YARD,
  areaOf,
  blockingRects,
  getBuildTile,
  parseTileKey,
  propAnchor,
  tileKey,
  type TileGetter,
} from "./world";
/** Custom furniture added through the admin portal. */
export * from "./customDecor";
export * from "./seating";
import { distanceToBox, footprintBox } from "./seating";
import { footprintOf, getDecorationDef, type PlacedDecoration } from "./decor";

// ---- Shared movement (used by server simulation and client prediction) ----

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Advance a position by input direction over dt seconds, resolving collisions with stations / walls and world bounds.
 * `tiles` = the yard's synced tiles (walls and fences block), `house` = housesOf(state) (footprints block, rooms end at their walls),
 * `livestock`, `minigame` = see resolveCollisions.
 */
export function stepMovement(pos: Vec2, dx: number, dy: number, dtSeconds: number, tiles?: TileGetter, house?: HousesLike, livestock = false, minigame = true): Vec2 {
  let nx = dx;
  let ny = dy;
  const len = Math.hypot(nx, ny);
  if (len > 0) {
    nx /= len;
    ny /= len;
  }
  return resolveCollisions({ x: pos.x + nx * PLAYER_SPEED * dtSeconds, y: pos.y + ny * PLAYER_SPEED * dtSeconds }, tiles, house, livestock, minigame);
}

/** Push a player circle at (x, y) out of a rectangle. */
function pushOutOfRect(x: number, y: number, rLeft: number, rTop: number, rRight: number, rBottom: number): Vec2 {
  const cx = Math.max(rLeft, Math.min(x, rRight));
  const cy = Math.max(rTop, Math.min(y, rBottom));
  const ox = x - cx;
  const oy = y - cy;
  const dist = Math.hypot(ox, oy);
  if (dist >= PLAYER_RADIUS) return { x, y };
  if (dist === 0) {
    // Center inside the rect: push out along the shortest axis.
    const left = x - rLeft;
    const right = rRight - x;
    const top = y - rTop;
    const bottom = rBottom - y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) return { x: rLeft - PLAYER_RADIUS, y };
    if (m === right) return { x: rRight + PLAYER_RADIUS, y };
    if (m === top) return { x, y: rTop - PLAYER_RADIUS };
    return { x, y: rBottom + PLAYER_RADIUS };
  }
  const push = PLAYER_RADIUS - dist;
  return { x: x + (ox / dist) * push, y: y + (oy / dist) * push };
}

/** Stations of the room a position is in (none outdoors). */
export function stationsAt(p: Vec2): StationDef[] {
  const area = areaOf(p);
  return area === "shop" ? STATIONS : area === "restaurant" ? RESTAURANT_STATIONS : [];
}

/** Every station of both venues (the server keeps one synced Station per entry). */
export const ALL_STATIONS: StationDef[] = [...STATIONS, ...RESTAURANT_STATIONS];

/**
 * Push a player circle out of stations (inside) or the buildings and built walls (outdoors), and clamp it inside its area.
 * `livestock` = this player's client and the server both know the livestock farm, so its gate stands in the street.
 * `minigame` = the same for the mini game gate; pass false only when one of them does not know it.
 */
export function resolveCollisions(pos: Vec2, tiles?: TileGetter, house?: HousesLike, livestock = false, minigame = true): Vec2 {
  const area = areaOf(pos);
  if (area === "yard") return resolveYardCollisions(pos, tiles, house, livestock, minigame);
  // The game's own physics decide there (stepClimber).
  if (area === "minigame") return { x: pos.x, y: pos.y };
  if (area === "livestock") return resolveLivestockCollisions(pos);
  // At the pond, players stay on the wooden dock (no stations, no back wall).
  if (area === "pond") return resolveDockCollisions(pos);
  // In the garden, players walk anywhere inside the fence.
  if (area === "farm") return resolveFarmCollisions(pos, tiles);
  let { x, y } = pos;

  for (const s of stationsAt(pos)) {
    ({ x, y } = pushOutOfRect(x, y, s.x - s.width / 2, s.y - s.height / 2, s.x + s.width / 2, s.y + s.height / 2));
  }

  const own = area === "house" ? houseRoomAt(pos, house) ?? SMALL_HOUSE_ROOM : undefined;
  const walls = own && houseWallsOf(house);
  if (own && walls) {
    // Only the cells the player circle can touch.
    const from = houseCellAt(own, x - PLAYER_RADIUS, y - PLAYER_RADIUS);
    const to = houseCellAt(own, x + PLAYER_RADIUS, y + PLAYER_RADIUS);
    for (let cy = from.cy; cy <= to.cy; cy++) {
      for (let cx = from.cx; cx <= to.cx; cx++) {
        for (const r of houseWallRects(walls, own, cx, cy)) ({ x, y } = pushOutOfRect(x, y, r.left, r.top, r.right, r.bottom));
      }
    }
  }

  // Players can't walk up the back wall (their feet stay on the floor).
  const box = area === "shop" ? { x: 0, y: 0, width: WORLD_WIDTH, height: WORLD_HEIGHT } : own ?? RESTAURANT;
  x = Math.max(box.x + PLAYER_RADIUS, Math.min(box.x + box.width - PLAYER_RADIUS, x));
  y = Math.max(box.y + (area === "house" ? HOUSE_WALL_BOTTOM : WALL_BOTTOM), Math.min(box.y + box.height - PLAYER_RADIUS, y));
  return { x, y };
}

/** In the livestock farm: around the fences and buildings, inside the outer fence. */
function resolveLivestockCollisions(pos: Vec2): Vec2 {
  let x = pos.x - LIVESTOCK.x;
  let y = pos.y - LIVESTOCK.y;
  for (const b of LIVESTOCK_BLOCKS) ({ x, y } = pushOutOfRect(x, y, b.left, b.top, b.right, b.bottom));
  x = Math.max(LIVESTOCK_WALK.left, Math.min(LIVESTOCK_WALK.right, x));
  y = Math.max(LIVESTOCK_WALK.top, Math.min(LIVESTOCK_WALK.bottom, y));
  return { x: LIVESTOCK.x + x, y: LIVESTOCK.y + y };
}

function resolveYardCollisions(pos: Vec2, tiles?: TileGetter, house?: HousesLike, livestock = false, minigame = true): Vec2 {
  let { x, y } = pos;
  for (const b of [SHOP_BUILDING, RESTAURANT_BUILDING, POND_BUILDING, FARM_GATE, ...(livestock ? [LIVESTOCK_GATE] : []), ...(minigame ? [MINIGAME_GATE] : []), ...houseRects(house)]) ({ x, y } = pushOutOfRect(x, y, b.left, b.top, b.right, b.bottom));
  if (tiles) {
    // Only the cells the player circle can touch.
    const c0 = Math.floor((x - PLAYER_RADIUS - YARD.x) / BUILD_TILE);
    const c1 = Math.floor((x + PLAYER_RADIUS - YARD.x) / BUILD_TILE);
    const r0 = Math.floor((y - PLAYER_RADIUS - YARD.y) / BUILD_TILE);
    const r1 = Math.floor((y + PLAYER_RADIUS - YARD.y) / BUILD_TILE);
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (const r of blockingRects(tiles, cx, cy)) ({ x, y } = pushOutOfRect(x, y, r.left, r.top, r.right, r.bottom));
      }
    }
  }
  x = Math.max(OUTDOOR.x + PLAYER_RADIUS, Math.min(OUTDOOR.x + OUTDOOR.width - PLAYER_RADIUS, x));
  y = Math.max(OUTDOOR.y + PLAYER_RADIUS, Math.min(OUTDOOR.y + OUTDOOR.height - PLAYER_RADIUS, y));
  return { x, y };
}

/** At the pond, players walk on the wooden dock only (clamped inside it). */
function resolveDockCollisions(pos: Vec2): Vec2 {
  const x = Math.max(DOCK.left + PLAYER_RADIUS, Math.min(DOCK.right - PLAYER_RADIUS, pos.x));
  const y = Math.max(DOCK.top + PLAYER_RADIUS, Math.min(DOCK.bottom - PLAYER_RADIUS, pos.y));
  return { x, y };
}

/** In the garden, players walk on the fenced ground only (clamped inside it). */
function resolveFarmCollisions(pos: Vec2, tiles?: TileGetter): Vec2 {
  let { x, y } = pos;
  if (tiles) {
    // Built walls, fences and props block here as in the yard (same grid, negative rows).
    const c0 = Math.floor((x - PLAYER_RADIUS - YARD.x) / BUILD_TILE);
    const c1 = Math.floor((x + PLAYER_RADIUS - YARD.x) / BUILD_TILE);
    const r0 = Math.floor((y - PLAYER_RADIUS - YARD.y) / BUILD_TILE);
    const r1 = Math.floor((y + PLAYER_RADIUS - YARD.y) / BUILD_TILE);
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (const r of blockingRects(tiles, cx, cy)) ({ x, y } = pushOutOfRect(x, y, r.left, r.top, r.right, r.bottom));
      }
    }
  }
  x = Math.max(FARM.x + PLAYER_RADIUS, Math.min(FARM.x + FARM.width - PLAYER_RADIUS, x));
  y = Math.max(FARM.y + PLAYER_RADIUS, Math.min(FARM.y + FARM.height - PLAYER_RADIUS, y));
  return { x, y };
}

export function directionFromInput(dx: number, dy: number, fallback: Direction): Direction {
  if (dx === 0 && dy === 0) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

/** The point of a station rectangle closest to p (p itself if inside). */
function closestPointOnStation(p: Vec2, s: StationDef): Vec2 {
  return {
    x: Math.max(s.x - s.width / 2, Math.min(p.x, s.x + s.width / 2)),
    y: Math.max(s.y - s.height / 2, Math.min(p.y, s.y + s.height / 2)),
  };
}

/** Facing direction as a unit vector (undefined for anything that is not a valid Direction). */
function facingVector(facing: string | undefined): Vec2 | undefined {
  switch (facing) {
    case "up":
      return { x: 0, y: -1 };
    case "down":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
    default:
      return undefined;
  }
}

/** Distance from a point to the edge of a station rectangle (0 if inside). */
export function distanceToStation(p: Vec2, s: StationDef): number {
  const c = closestPointOnStation(p, s);
  return Math.hypot(p.x - c.x, p.y - c.y);
}

/**
 * Effective distance used to pick which station the action key acts on: stations whose closest point lies in front of
 * `facing` get FACING_BIAS off. An invalid or missing facing means no bias (plain distance).
 */
export function stationScore(p: Vec2, def: StationDef, facing?: string): number {
  const d = distanceToStation(p, def);
  const v = facingVector(facing);
  if (!v) return d;
  const c = closestPointOnStation(p, def);
  const inFront = (c.x - p.x) * v.x + (c.y - p.y) * v.y > 0;
  return inFront ? d - FACING_BIAS : d;
}

/** Nearest station within INTERACT_RANGE of a position (same rule on server and client). */
export function findNearestStationDef(p: Vec2, facing?: string): StationDef | undefined {
  let best: StationDef | undefined;
  let bestDist = INTERACT_RANGE;
  for (const def of stationsAt(p)) {
    const d = distanceToStation(p, def);
    if (d > INTERACT_RANGE) continue;
    const score = stationScore(p, def, facing);
    if (score <= bestDist) {
      bestDist = score;
      best = def;
    }
  }
  return best;
}

/** What the action key would act on: a station, a table where seated customers wait for drinks, a bed, or a seat. */
export type InteractTarget =
  | { type: "station"; def: StationDef }
  | { type: "table"; table: PlacedDecoration }
  | { type: "bed"; bed: BedSpot }
  | { type: "seat"; seat: SeatSpot };

// ---------------------------------------------------------------- Beds

/**
 * A bed a player can lie in: furniture in the shop (id = decoration id) or a furniture prop built in the yard
 * (id = YARD_BED_PREFIX + its cell). Shaped like a placed decoration (kind = catalog kind, footprint centred on x, y,
 * artwork standing on the footprint's bottom edge) so footprintBox and the pillow maths work for both.
 */
export interface BedSpot extends PlacedDecoration {
  /** Where the sleeper's position is kept while lying (inside the bed's area: shop floor or the yard cell). */
  rest: Vec2;
  /** Drawing depth of the bed's artwork (the sleeper is drawn just above it). */
  depth: number;
  /**
   * Which way the artwork faces, for the pillow. Same as `rotation` for shop beds; a yard prop turns only its picture
   * (`rotation` stays 0: its one-cell footprint doesn't swap sides).
   */
  facing: number;
}

export const YARD_BED_PREFIX = "yard:";

const isBed = (kind: string) => getDecorationDef(kind)?.role === "bed";

function shopBedSpot(d: PlacedDecoration): BedSpot {
  return { id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation, rest: { x: d.x, y: d.y }, depth: d.y, facing: d.rotation ?? 0 };
}

/** The yard prop on structure tile `key`, if it's a bed. */
function yardBedSpot(key: string, buildKind: string | undefined, facing = 0): BedSpot | undefined {
  const decorKind = getBuildTile(buildKind)?.decor;
  const cell = parseTileKey(key);
  const def = decorKind ? getDecorationDef(decorKind) : undefined;
  if (!def || def.role !== "bed" || !cell || cell.layer !== "structure") return undefined;
  // Same place YardView draws the prop: bottom-centred on its anchor.
  const at = propAnchor(cell.cx, cell.cy);
  const bottom = at.y + PROP_ART_DROP;
  return {
    id: `${YARD_BED_PREFIX}${cell.cx},${cell.cy}`,
    kind: def.kind,
    x: at.x,
    y: bottom - def.height / 2,
    rotation: 0,
    rest: { x: at.x, y: at.y - 8 },
    depth: at.y,
    facing,
  };
}

/** Every bed: shop furniture plus yard props. `tiles` = the yard's synced tiles (key -> kind). */
export function bedSpots(decorations: Iterable<PlacedDecoration>, tiles?: Iterable<[string, string]>): BedSpot[] {
  const beds: BedSpot[] = [];
  for (const d of decorations) if (isBed(d.kind)) beds.push(shopBedSpot(d));
  for (const [key, kind] of tiles ?? []) {
    if (!kind.startsWith("decor_")) continue;
    const bed = yardBedSpot(key, kind);
    if (bed) beds.push(bed);
  }
  return beds;
}

/** The bed with this id, or undefined if it's gone (sold, erased, replaced). `rotations` = facings of yard props (drawing only). */
export function findBedSpot(
  id: string,
  decorations: Iterable<PlacedDecoration>,
  tiles: TileGetter,
  rotations?: RotationGetter,
): BedSpot | undefined {
  if (id.startsWith(YARD_BED_PREFIX)) {
    const [cx, cy] = id.slice(YARD_BED_PREFIX.length).split(",").map(Number);
    const key = tileKey(cx, cy, "structure");
    return yardBedSpot(key, tiles.get(key), rotations?.get(key));
  }
  for (const d of decorations) if (d.id === id && isBed(d.kind)) return shopBedSpot(d);
  return undefined;
}

/** Where a player getting out of `bed` stands: just in front of it (then pushed out of stations / walls). */
export function bedExitPoint(bed: BedSpot, tiles?: TileGetter, house?: HousesLike): Vec2 {
  const box = footprintBox(bed);
  return resolveCollisions({ x: bed.x, y: (box?.bottom ?? bed.y) + PLAYER_RADIUS + 4 }, tiles, house);
}

// ---------------------------------------------------------------- Seats (chairs)

/**
 * A chair a player can sit on: furniture in the shop / restaurant (id = decoration id), or a furniture
 * prop built in the yard (id = YARD_SEAT_PREFIX + its cell). Shaped like a placed decoration
 * (see BedSpot) so footprintBox and the exit maths work the same way.
 */
export interface SeatSpot extends PlacedDecoration {
  /** Where the sitter's position is kept while sitting: the seat surface, near the footprint's bottom. */
  sit: Vec2;
  /** One sitting point per person (slot 0 = `sit`); a plain chair has one, a bath tub two. */
  slots: Vec2[];
  /** Drawing depth of the seat's artwork (the sitter is drawn just above it). */
  depth: number;
}

/** Per-cell id of a yard prop seat, same shape as yard beds (see YARD_BED_PREFIX). */
export const YARD_SEAT_PREFIX = "yard:";

/** Read access to the synced prop-facings map (tileRotations, see buildRotationCount). */
export interface RotationGetter {
  get(key: string): number | undefined;
}

const isSeat = (kind: string) => getDecorationDef(kind)?.role === "seat";

/** Sitting points of a seat: `sit` plus its `seatSlots` offsets (just `sit` when it has none). */
function seatSlotPoints(kind: string, sit: Vec2): Vec2[] {
  const offsets = getDecorationDef(kind)?.seatSlots;
  if (!offsets || offsets.length === 0) return [sit];
  return offsets.map((o) => ({ x: sit.x + o.dx, y: sit.y + o.dy }));
}

function shopSeatSpot(d: PlacedDecoration): SeatSpot {
  // The artwork stands on the unturned depth whichever way the piece faces (buildDecorVisual), so the sitter does too:
  // the bottom of a sofa's turned footprint is bare floor in front of the picture.
  const bottom = d.y + (getDecorationDef(d.kind)?.height ?? 0) / 2;
  const sit = { x: d.x, y: bottom - 10 };
  return { id: d.id, kind: d.kind, x: d.x, y: d.y, rotation: d.rotation, sit, slots: seatSlotPoints(d.kind, sit), depth: d.y };
}

/** The yard prop on structure tile `key`, if it's a seat. */
function yardSeatSpot(key: string, buildKind: string | undefined, rotation?: number): SeatSpot | undefined {
  const decorKind = getBuildTile(buildKind)?.decor;
  const cell = parseTileKey(key);
  const def = decorKind ? getDecorationDef(decorKind) : undefined;
  if (!def || def.role !== "seat" || !cell || cell.layer !== "structure") return undefined;
  // Same place YardView draws the prop: bottom-centred on its anchor, facing its synced facing.
  const at = propAnchor(cell.cx, cell.cy);
  const bottom = at.y + PROP_ART_DROP;
  const { height } = footprintOf(def, rotation ?? 0);
  const sit = { x: at.x, y: bottom - 10 };
  return {
    id: `${YARD_SEAT_PREFIX}${cell.cx},${cell.cy}`,
    kind: def.kind,
    x: at.x,
    y: bottom - height / 2,
    rotation: rotation ?? 0,
    sit,
    slots: seatSlotPoints(def.kind, sit),
    depth: at.y,
  };
}

/** Every seat players can sit on: shop / restaurant furniture plus yard prop seats (never NPC spots). */
export function seatSpots(
  decorations: Iterable<PlacedDecoration>,
  tiles?: Iterable<[string, string]>,
  rotations?: RotationGetter,
): SeatSpot[] {
  const seats: SeatSpot[] = [];
  for (const d of decorations) if (isSeat(d.kind)) seats.push(shopSeatSpot(d));
  for (const [key, kind] of tiles ?? []) {
    if (!kind.startsWith("decor_")) continue;
    const seat = yardSeatSpot(key, kind, rotations?.get(key));
    if (seat) seats.push(seat);
  }
  return seats;
}

/**
 * Whether players may sit on `seat` right now: indoor seats (shop / restaurant) are locked while a
 * shift is running, even when that shift plays at the other venue. Yard and house seats are unaffected.
 */
export function isPlayerSeatEnabled(seat: SeatSpot, phase: string): boolean {
  if (phase === GamePhase.Playing) {
    const area = areaOf(seat);
    if (area === "shop" || area === "restaurant") return false;
  }
  return true;
}

/** The seat with this id, or undefined if it's gone (sold, erased, replaced). */
export function findSeatSpot(
  id: string,
  decorations: Iterable<PlacedDecoration>,
  tiles?: TileGetter,
  rotations?: RotationGetter,
): SeatSpot | undefined {
  if (id.startsWith(YARD_SEAT_PREFIX)) {
    const [cx, cy] = id.slice(YARD_SEAT_PREFIX.length).split(",").map(Number);
    const key = tileKey(cx, cy, "structure");
    return yardSeatSpot(key, tiles?.get(key), rotations?.get(key));
  }
  for (const d of decorations) if (d.id === id && isSeat(d.kind)) return shopSeatSpot(d);
  return undefined;
}

/** Where a player getting off `seat` stands: just in front of it (then pushed out of stations / walls). */
export function seatExitPoint(seat: SeatSpot, tiles?: TileGetter, house?: HousesLike): Vec2 {
  const box = footprintBox(seat);
  return resolveCollisions({ x: seat.x, y: (box?.bottom ?? seat.y) + PLAYER_RADIUS + 4 }, tiles, house);
}

/**
 * Nearest station, table, bed or seat within INTERACT_RANGE (same rule on server and client).
 * `tables` = only the tables that can be served right now (see tablesWaiting); `beds` = the shop's beds;
 * `seats` = the chairs players can sit on (a trailing optional arg so callers adopt it one by one).
 * `facing` biases the station pick (see stationScore); tables, beds and seats keep plain distances.
 */
export function findInteractTarget(
  p: Vec2,
  tables: Iterable<PlacedDecoration>,
  beds: Iterable<BedSpot> = [],
  facing?: string,
  seats: Iterable<SeatSpot> = [],
): InteractTarget | undefined {
  let best: InteractTarget | undefined;
  let bestDist = INTERACT_RANGE;
  for (const def of stationsAt(p)) {
    const d = distanceToStation(p, def);
    if (d > INTERACT_RANGE) continue;
    const score = stationScore(p, def, facing);
    if (score <= bestDist) {
      bestDist = score;
      best = { type: "station", def };
    }
  }
  for (const table of tables) {
    const box = footprintBox(table);
    const d = box ? distanceToBox(p, box) : Infinity;
    if (d <= bestDist) {
      bestDist = d;
      best = { type: "table", table };
    }
  }
  for (const bed of beds) {
    const box = footprintBox(bed);
    const d = box ? distanceToBox(p, box) : Infinity;
    if (d <= bestDist) {
      bestDist = d;
      best = { type: "bed", bed };
    }
  }
  for (const seat of seats) {
    const box = footprintBox(seat);
    const d = box ? distanceToBox(p, box) : Infinity;
    if (d <= bestDist) {
      bestDist = d;
      best = { type: "seat", seat };
    }
  }
  return best;
}

export * from "./interaction";
/** The map: its places and going there. */
export * from "./mapPlaces";
/** Seasonal events (Noel, Tet) switched from the admin portal. */
export * from "./events";
/** Noel menu, furniture and gift boxes: the synced event bits. */
export * from "./noelExtras";
/** The same for Tet. */
export * from "./tetExtras";
