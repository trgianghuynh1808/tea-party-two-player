import { ArraySchema, MapSchema, Schema, type } from "@colyseus/schema";

export class Player extends Schema {
  /** Username picked in the lobby (unique among connected players). */
  @type("string") name: string = "";
  /** false while the player's connection is lost (their seat is kept for a while, see RECONNECT_GRACE_SECONDS). */
  @type("boolean") online: boolean = true;
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  @type("string") direction: string = "down"; // "up" | "down" | "left" | "right"
  @type("string") heldItem: string = ""; // "" | "cup" | "cup:black_tea,milk" (see makeCup)
  @type("number") colorIndex: number = 0;
  @type("string") gender: string = "male"; // "male" | "female"
  @type("string") character: string = "young_master"; // for clients from before fashion (see LEGACY_CHARACTERS)
  /** This player's own wallet (saved per username, carried across rooms). */
  @type("number") money: number = 0;
  /** true = opened this room: the shop uses their furniture and only they can decorate. */
  @type("boolean") host: boolean = false;
  /** What this player got (or lost) from the last shift's split earnings. */
  @type("number") shiftShare: number = 0;
  /** Bed (decoration id) the player is lying in; "" = standing. */
  @type("string") bedId: string = "";
  /** Seat (decoration id) the player is sitting on; "" = standing. At most one of bedId / seatId is set. */
  @type("string") seatId: string = "";
  /** Which place of the seat (SeatSpot.slots index) the player uses; 0 for plain chairs and when standing. */
  @type("number") seatSlot: number = 0;
  /** true while the player dances in place. */
  @type("boolean") dancing: boolean = false;
  /** true while the player lies on the floor throwing a tantrum. */
  @type("boolean") tantrum: boolean = false;
  /** true while the player sleeps on the floor. */
  @type("boolean") sleeping: boolean = false;
  /** sessionId of the player this player carries on the back; "" = carrying nobody. */
  @type("string") carrying: string = "";
  /** True on the carrier while they hold the other player in the arms (cradle, T138) instead of on the back. */
  @type("boolean") carryArms: boolean = false;
  /** sessionId of the player who carries this player (they follow it and cannot walk); "" = walking by themselves. */
  @type("string") carriedBy: string = "";
  /** sessionId of the player this player hugs (set on BOTH, symmetric); "" = not hugging. */
  @type("string") hugWith: string = "";
  /** sessionId of the player this player kisses (set on BOTH, symmetric); "" = not kissing. */
  @type("string") kissWith: string = "";
  /** Bumped when the server moves the player itself (spawn, shift start, rejected move): the client must snap. */
  @type("number") teleportSeq: number = 0;

  // Fishing (see shared/src/fishing.ts): per-player rod, hook and catch counters.
  /** Rod level 1..5 (saved with the player's shop, see SharedShop). */
  @type("number") rodLevel: number = 1;
  /** Caught-species log "id:count,..." (see encodeCaught / parseCaught), mirrored from the player's shop. */
  @type("string") caughtLog: string = "";
  /** "" = no hook out, "drop" = hook sinking, "reel" = a fish is on the line. */
  @type("string") hookState: string = "";
  @type("number") hookX: number = 0;
  @type("number") hookY: number = 0;
  /** 0..1 while a fish is on the line (see REEL_START / reelRate). */
  @type("number") reelProgress: number = 0;
  /** Reel-minigame pointer 0..1: rises while holding, falls while released (see REEL_POS_RISE / REEL_POS_FALL). */
  @type("number") reelPos: number = 0.5;
  /** Centre of the moving safe zone 0..1 (see REEL_DIFFICULTY / reelDifficulty). */
  @type("number") zoneCenter: number = 0.5;
  /** Width of the safe zone (share of the reel bar, see reelDifficulty). */
  @type("number") zoneWidth: number = 1;
  /** Bumped every time the zone jerks to a new spot; the client shakes the reel bar. */
  @type("number") jerkSeq: number = 0;
  /** Fish landed during the current fishing session. */
  @type("number") fishCaught: number = 0;
  /** Money earned from fishing during the current session. */
  @type("number") fishEarned: number = 0;
  /** Species id (see FISH) of the last fish landed; bump catchSeq to announce it. */
  @type("string") lastCatch: string = "";
  @type("number") catchSeq: number = 0;
  /** Species id of the priciest fish landed this session ("" = none yet); shown in the session summary. */
  @type("string") bestCatch: string = "";
  /** Bumped every time a hooked fish escapes. */
  @type("number") escapeSeq: number = 0;
  /** True while the mermaid duet ("bắt nhịp") replaces the reel bar (see DUET_* in shared/src/fishing.ts). */
  @type("boolean") duetActive: boolean = false;
  /** Seconds until the next beat centre (negative inside the late window); 0 in the easy test mode. */
  @type("number") duetBeatIn: number = 0;
  /** Beats already judged. */
  @type("number") duetBeat: number = 0;
  /** Beats hit so far. */
  @type("number") duetHits: number = 0;
  /** Bumped every time a beat is judged. */
  @type("number") duetSeq: number = 0;
  /** Result of the last judged beat: "hit" | "miss" | "". */
  @type("string") duetLast: string = "";

  // Progression (see shared/src/progression.ts): mirrored from the player's saved progress;
  // level and the xp bar are derived client-side with levelFromExp.
  @type("number") xp: number = 0;
  @type("number") shopShifts: number = 0;
  @type("number") restaurantShifts: number = 0;
  @type("number") fishingSessions: number = 0;
  @type("number") harvests: number = 0;
  @type("number") earnedMoney: number = 0;

  /**
   * How the player looks (see encodeLook / decodeLook), mirrored from their own wardrobe. Never empty on a server that
   * knows fashion. `gender` / `character` above stay for older clients. Keep new fields last.
   */
  @type("string") look: string = "";
}

export class Station extends Schema {
  @type("string") id: string = "";
  @type("string") type: string = ""; // see StationType enum in @boba/shared
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  @type("string") item: string = ""; // item currently placed on this station (see makeCup)
  @type("number") progress: number = 0; // 0..1 while a machine processes; 1 = ready to pick up
  /** Timed machines: 0..1 once the cup is ready; the cup spills when it reaches 1 (see MACHINE_OVERFLOW_SECONDS). */
  @type("number") overflow: number = 0;
}

export class Decoration extends Schema {
  @type("string") id: string = "";
  @type("string") kind: string = "";
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  /** 0..3, meaning depends on the catalog item's rotation mode (see DecorationRotation). */
  @type("number") rotation: number = 0;
}

export class Order extends Schema {
  @type("string") id: string = "";
  @type("string") kind: string = "normal"; // see CustomerKind in @boba/shared
  @type("string") drinks: string = ""; // comma-separated menu ids: drinks or dishes (see getMenuItem / orderDrinkIds)
  @type("number") servedMask: number = 0; // bit i set = drink i already delivered
  @type("number") staffMask: number = 0; // bit i set = drink i is being made by an NPC (tea shop staff / chef) right now
  @type("number") timeLeft: number = 0; // seconds
  @type("number") duration: number = 0; // seconds
  /** Table (decoration id) the customers sit at; "" = take-away, served at the delivery counter. */
  @type("string") tableId: string = "";
  /** Comma-separated seat (decoration) ids: customer i sits on seat i and ordered drink i. */
  @type("string") seats: string = "";
  /** Comma-separated character ids: how each customer looks (picked by the server so everyone sees the same). */
  @type("string") looks: string = "";
}

/** A fish swimming in the pond, synced to every client (see FISH in @boba/shared). */
export class Fish extends Schema {
  @type("string") id: string = "";
  /** Species id (see FISH). */
  @type("string") species: string = "";
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  /** 1 = swimming right, -1 = left. */
  @type("number") dir: number = 1;
  /** A player's hook is in this fish (it stays at the hook). */
  @type("boolean") hooked: boolean = false;
  /** Bumped every time a hook touches this fish without catching it; the client shows the fish dodging. */
  @type("number") missSeq: number = 0;
  /** sessionId of the player whose hook it dodged last. */
  @type("string") missBy: string = "";
}

// ---------------------------------------------------------------- Garden (see FARM_CROPS / FarmSave in @boba/shared)

/** One garden plot, synced to every client (mirrors FarmPlotSave in @boba/shared). */
export class FarmPlot extends Schema {
  /** Plot (cell) index 0..FARM_PLOT_COUNT-1; land = floor(id / 6). */
  @type("number") id: number = 0;
  /** false until the host buys the plot at the farm shop. */
  @type("boolean") owned: boolean = false;
  /** Set by tilling, cleared by harvesting . */
  @type("boolean") tilled: boolean = false;
  /** Crop id growing on the plot ("" = none). */
  @type("string") cropSpecies: string = "";
  /** FarmCropPhase of the growing crop ("" = none). */
  @type("string") cropPhase: string = "";
  /** When the current phase ends (unix ms; 0 while waiting for water). */
  @type("number") phaseEndsAt: number = 0;
  /** true while a pest sits on the crop (only during the "mature" phase). */
  @type("boolean") pest: boolean = false;
  /** unix ms before which no new pest may appear (cooldown after a catch). */
  @type("number") pestCooldownUntil: number = 0;
}

/** One hired garden worker, synced to every client (mirrors FarmWorkerSave in @boba/shared). */
export class FarmWorker extends Schema {
  /** FarmWorkerTask ("till" | "sow" | "water" | "harvest") of the trip in progress; "" while the worker is free at home. */
  @type("string") task: string = "";
  /** Next event deadline (absolute unix ms): a free worker's next check, or the trip's next milestone. */
  @type("number") nextActAt: number = 0;
  /** FarmWorkerAppearance ("sunflower" | "mushroom"). */
  @type("string") appearance: string = "";
  /** Plot the current trip is headed to / working on; -1 = free (at home). */
  @type("number") plotId: number = -1;
  /** Trip milestones (unix ms); all 0 while free. */
  @type("number") departAt: number = 0;
  @type("number") workAt: number = 0;
  @type("number") returnAt: number = 0;
}

/** One bought bird (mirrors FarmBirdSave): look, next deadline and the trip in progress. */
export class FarmBird extends Schema {
  /** Look 1 = fire, 2 = ice (see FARM_BIRDS). */
  @type("number") level: number = 0;
  /** Next event deadline (absolute unix ms): an idle check or the trip's next milestone. */
  @type("number") nextActAt: number = 0;
  /** Plot the current trip is headed to / working on; -1 = idle at the nest. */
  @type("number") plotId: number = -1;
  /** Trip milestones (unix ms); all 0 while idle. */
  @type("number") departAt: number = 0;
  @type("number") workAt: number = 0;
  @type("number") returnAt: number = 0;
}

/** The host's garden, synced to everyone in the room (mirrors FarmSave in @boba/shared). */
export class FarmState extends Schema {
  @type([FarmPlot]) plots = new ArraySchema<FarmPlot>();
  /** Crop id -> harvested vegetables waiting to be sold. */
  @type({ map: "number" }) vegetables = new MapSchema<number>();
  /** Crop id -> seeds ready to sow. */
  @type({ map: "number" }) seeds = new MapSchema<number>();
  /** Crop id -> caught pests (sold from the warehouse). */
  @type({ map: "number" }) pests = new MapSchema<number>();
  @type([FarmWorker]) workers = new ArraySchema<FarmWorker>();
  @type([FarmBird]) birds = new ArraySchema<FarmBird>();
  /** The garden's simulated time is processed up to here (unix ms). */
  @type("number") processedAt: number = 0;
}

/**
 * A staff NPC simulated by the server: the tea shop's (state.staff, see StaffBot / shared/src/staff.ts) and the
 * restaurant's chef (state.chef, see ChefBot / shared/src/chef.ts).
 */
export class Staff extends Schema {
  @type("number") x: number = 0;
  @type("number") y: number = 0;
  @type("string") direction: string = "down"; // "up" | "down" | "left" | "right"
  /** Item in hand ("" | tea shop "cup" / "cup:black_tea,milk" (see makeCup) | chef "glass" / "glass:coffee.brew+milk"). */
  @type("string") held: string = "";
  /**
   * What the staff member is about to fetch or do. Tea shop: "cup", an IngredientId, "counter" (carrying a cup out)
   * or "". Chef: "glass", "food:<id>", "process:<proc>", "serve" (carrying the drink out) or "".
   */
  @type("string") want: string = "";
}

/** The host's house in the yard (mirrors PlacedHouse in @boba/shared). */
export class HouseState extends Schema {
  /** HouseDef id, or "" = no house. */
  @type("string") kind: string = "";
  /** Top-left yard cell of its footprint. */
  @type("number") cx: number = 0;
  @type("number") cy: number = 0;
  /** True on servers that know houses: clients hide the house shop until they see it. */
  @type("boolean") enabled: boolean = false;
  /** What it was bought for: refunds and swaps go by this, not by the catalog price (0 = no house). */
  @type("number") paid: number = 0;
}

/** Every house of the host (a HouseSet, see housesOf). */
export class HousesState extends Schema {
  /** True on servers that know several houses: `slot` in a HouseAction counts. Else only state.house is there. */
  @type("boolean") enabled: boolean = false;
  /** Everybody in the room knows the full-size rooms, so they are in use; else see JoinOptions.houses. */
  @type("boolean") rooms: boolean = false;
  /** MAX_HOUSES rows, index = slot, kind "" = none; the first one is the same as state.house. */
  @type([HouseState]) list = new ArraySchema<HouseState>();
  /** Everybody in the room knows partition walls: they are in `walls` and can be built. False on older servers. */
  @type("boolean") wallsOn: boolean = false;
  /** Partition walls and doors in the full-size rooms: houseWallKey -> kind (see houseWalls.ts). New fields go below. */
  @type({ map: "string" }) walls = new MapSchema<string>();
}

// ---------------------------------------------------------------- Livestock farm (see shared/src/livestock.ts)

/** One animal (mirrors LivestockAnimal). Hidden counters (progress, unweighed) are not synced. */
export class LivestockAnimalState extends Schema {
  @type("number") id: number = 0;
  @type("string") species: string = "";
  @type("uint8") level: number = 1;
  @type("uint8") meals: number = 0;
  @type("uint8") kg: number = 0;
  /** End of the meal being eaten (unix ms); 0 = hungry. */
  @type("number") eatUntil: number = 0;
  @type("uint8") trough: number = 0;
  @type("number") ready: number = 0;
  @type("number") readyValue: number = 0;
  @type("number") petUntil: number = 0;
  @type("number") paid: number = 0;
}

/** One worker and the last trip. Its other milestones follow from `departAt` and `tool` (makeLivestockTrip). */
export class LivestockWorkerState extends Schema {
  @type("string") look: string = "";
  /** LivestockTask and LivestockTool; "" = no trip yet. */
  @type("string") task: string = "";
  @type("string") tool: string = "";
  /** Animal id, 0 = none. */
  @type("number") animal: number = 0;
  @type("string") barn: string = "";
  @type("string") crop: string = "";
  @type("number") departAt: number = 0;
  @type("boolean") done: boolean = false;
}

/** The host's livestock farm. Read it with livestockFromState (shared/src/livestockNet.ts). */
export class LivestockState extends Schema {
  /** True on servers that know the farm: clients show no gate and send no LIVESTOCK_ACTION until they see it. */
  @type("boolean") enabled: boolean = false;
  /** Comma-separated barn ids, in buying order. */
  @type("string") barns: string = "";
  /** By animal id. */
  @type({ map: LivestockAnimalState }) animals = new MapSchema<LivestockAnimalState>();
  @type([LivestockWorkerState]) workers = new ArraySchema<LivestockWorkerState>();
  @type("boolean") hasMill: boolean = false;
  /** What the mill is grinding; "" / 0 / 0 while idle. */
  @type("string") millCrop: string = "";
  @type("number") millCount: number = 0;
  @type("number") millEndsAt: number = 0;
  /** Crop id -> portions of feed, and crops the mill must leave in the warehouse. */
  @type({ map: "number" }) feed = new MapSchema<number>();
  @type({ map: "number" }) keep = new MapSchema<number>();
  /** Product id -> how many wait to be sold, and their total price. */
  @type({ map: "number" }) productCounts = new MapSchema<number>();
  @type({ map: "number" }) productValues = new MapSchema<number>();
}

/** The mini game: the invite, then the running game. Player.x / y is where each player last said they are. */
export class MiniGameState extends Schema {
  /** Not used any more, always false: clients of the first version go by it and must not see the gate (see `protocol`). */
  @type("boolean") enabled: boolean = false;
  /** An invite waiting for the other player's answer: the game (MiniGameId) and the inviter's session id; "" = none. */
  @type("string") inviteGame: string = "";
  @type("string") inviter: string = "";
  /** The game being played (MiniGameId); "" = none. */
  @type("string") game: string = "";
  /** Session ids of player 1 and 2. */
  @type("string") first: string = "";
  @type("string") second: string = "";
  /** Tied together. */
  @type("boolean") rope: boolean = false;
  /** Bit 1 / 2 = player 1 / 2 is off the ground. */
  @type("uint8") airborne: number = 0;
  /** 0 = the start, n = the nth checkpoint. */
  @type("uint8") checkpoint: number = 0;
  /** Times both went back to the checkpoint in this run (teleportSeq of both goes up as well, also on a restart). */
  @type("number") respawns: number = 0;
  @type("boolean") finished: boolean = false;
  /** Time played: whole seconds while playing, exact once finished. */
  @type("number") timeMs: number = 0;
  /** Stands still until a player who lost their connection is back. */
  @type("boolean") paused: boolean = false;
  /** MINIGAME_PROTOCOL of the server: clients show no gate and send no messages about mini games unless it is theirs (`hasMiniGames`). */
  @type("uint8") protocol: number = 0;
  /** ClimbLevelId of the invite and of the running game; "" = none. */
  @type("string") inviteLevel: string = "";
  @type("string") level: string = "";
  /** The run's clock (ms), which platforms and saws go by: told now and then, clients run their own in between (ClimbSim). Stands still while paused. */
  @type("number") clock: number = 0;
  /** Bit i = gate i of the level is open. */
  @type("uint16") gates: number = 0;
  /** The host's best times by ClimbLevelId, in ms; not in there = never finished. */
  @type({ map: "number" }) best = new MapSchema<number>();
  /** Finished faster than ever before (also the first time). */
  @type("boolean") newBest: boolean = false;
  /** Session id of the player the invite is for; "" = none. New fields go after this one. */
  @type("string") invitee: string = "";
}

/** A present lying in the yard (world position of its foot); its id tells the event, see giftBoxEvent. */
export class GiftBox extends Schema {
  @type("number") x: number = 0;
  @type("number") y: number = 0;
}

export class BobaShopState extends Schema {
  /** Room title shown in the lobby and the side panel. */
  @type("string") roomName: string = "";
  @type({ map: Player }) players = new MapSchema<Player>();
  @type({ map: Station }) stations = new MapSchema<Station>();
  /** Username of whoever opened the room: the furniture shown is theirs. */
  @type("string") hostName: string = "";
  @type([Decoration]) decorations = new ArraySchema<Decoration>();
  @type([Order]) orders = new ArraySchema<Order>();
  /** The host's buildings in the yard: tileKey(cx, cy) -> tile kind (see BUILD_TILES). */
  @type({ map: "string" }) tiles = new MapSchema<string>();
  /** Facings of the host's props: structure tileKey(cx, cy) -> rotation index (see buildRotationCount). */
  @type({ map: "number" }) tileRotations = new MapSchema<number>();

  // Shift (round) state
  @type("string") phase: string = "waiting"; // see GamePhase in @boba/shared
  /** Where the current / last shift is played: "shop" (tea shop) or "restaurant" (see Venue in @boba/shared). */
  @type("string") venue: string = "shop";
  @type("number") shiftTimeLeft: number = 0; // seconds
  @type("number") shiftEarnings: number = 0;
  @type("number") servedCount: number = 0;
  @type("number") missedCount: number = 0;
  /** Orders completed in a row without a customer walking out. */
  @type("number") combo: number = 0;
  @type("number") bestCombo: number = 0;

  // Fishing session state (independent of shifts, see fishPhase rules in the task file)
  /** "idle" (never started / over) | "fishing" | "ended" (summary shown until someone starts again). */
  @type("string") fishPhase: string = "idle";
  @type("number") fishTimeLeft: number = 0;

  // Global weather clock (T139): slot = floor(wall time / slot length), see weatherOfSlot in @boba/shared
  @type("number") weatherSlot: number = 0;
  /** Whole seconds until the next weather change. */
  @type("number") weatherSecondsLeft: number = 0;
  /** Fish swimming in the pond while fishPhase === "fishing". */
  @type({ map: Fish }) fish = new MapSchema<Fish>();

  // The host's garden (mirrored from their shop's farm, see FarmState)
  @type(FarmState) farm = new FarmState();

  /** The tea shop's staff NPC (works only during a tea shop shift). */
  @type(Staff) staff = new Staff();
  /** The restaurant's chef NPC (works only during a restaurant shift). */
  @type(Staff) chef = new Staff();

  /** Running parts of the Noel event (NOEL_* bits in shared/src/noelExtras.ts); 0 = off. */
  @type("uint8") noelParts: number = 0;
  /** Noel gift boxes and Tet envelopes in the yard, by id (giftBoxEvent). */
  @type({ map: GiftBox }) giftBoxes = new MapSchema<GiftBox>();

  /** This server takes `pat_pet`. Missing on older ones, which disconnect whoever sends a message they don't know. */
  @type("boolean") petPats: boolean = true;

  /** The host's first house, for clients that know only one. */
  @type(HouseState) house = new HouseState();

  /** The host's livestock farm. */
  @type(LivestockState) livestock = new LivestockState();

  /** The mini game. */
  @type(MiniGameState) minigame = new MiniGameState();

  /** All the host's houses. */
  @type(HousesState) houses = new HousesState();

  /** Running parts of the Tet event (TET_* bits in shared/src/tetExtras.ts); 0 = off. */
  @type("uint8") tetParts: number = 0;

  /**
   * This server takes `map_travel`. False or missing on older ones, which disconnect whoever sends a message they don't
   * know.
   */
  @type("boolean") mapTravel: boolean = false;

  /**
   * As many players as the room takes now (see JoinOptions.bigRoom). Missing on older servers: SMALL_ROOM_PLAYERS.
   * Keep last: clients and servers of different versions match fields by position.
   */
  @type("uint8") maxPlayers: number = 0;
}
