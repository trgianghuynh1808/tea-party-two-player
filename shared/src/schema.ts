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
  @type("string") gender: string = "male"; // "male" | "female" (see Gender in @boba/shared)
  @type("string") character: string = "young_master"; // CharacterDef.id (see CHARACTERS in @boba/shared)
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
  /** Fish swimming in the pond while fishPhase === "fishing". */
  @type({ map: Fish }) fish = new MapSchema<Fish>();
}
