// The courses of "Leo núi buộc dây" and what stands in them. Pure data and the few questions about it that depend on
// the time or on open gates; the rules are in minigame.ts, which also re-exports all of this.
//
// Coordinates are local to the mini game area: x from its left edge, y down.
//
// Measures to build with: a jump is 90 high and some 150 wide, 134 high from the friend's head; a spring throws 176
// high, with the friend on the head that makes 220 and a jump on top. So a cliff of 120 needs both players, one of 220
// needs both and a spring. Whoever hangs on the rope reaches 160 down.

/** Widest course; each level has its own width up to this. The area in the world is this big. */
export const CLIMB_WIDTH = 4000;
export const CLIMB_HEIGHT = 600;

export interface ClimbRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClimbPoint {
  x: number;
  y: number;
}

/** Goes back and forth by the run's clock: waits, travels to the other end, waits, travels back. */
export interface ClimbMover {
  from: ClimbPoint;
  to: ClimbPoint;
  /** Milliseconds for one way, and at each end. */
  travel: number;
  wait: number;
  /** Milliseconds it is ahead of the clock. */
  phase?: number;
}

/** A moving platform; `from` and `to` are its top-left corner. Holds from above only, so it can never squeeze anybody. */
export interface ClimbPlatform extends ClimbMover {
  width: number;
  /** Only looks. */
  height: number;
}

/** A saw: touching it is like touching spikes. `from` and `to` are its centre (the same = it stays there). */
export interface ClimbSaw extends ClimbMover {
  radius: number;
}

/** Lies on the ground (surface `y`); whoever comes onto it with their feet is thrown `power` high. */
export interface ClimbSpring {
  x: number;
  y: number;
  width: number;
  power: number;
}

/** Open while somebody stands on one of its buttons. "door": solid while closed. "bridge": there, and solid, while open. */
export interface ClimbGate extends ClimbRect {
  kind: "door" | "bridge";
}

/** Middle of a button on the ground, CLIMB_BUTTON_WIDTH wide. */
export interface ClimbButton extends ClimbPoint {
  /** Index in `gates`. */
  gate: number;
}

/** A hint: middle, and between which x of our own player it shows. */
export interface ClimbSign extends ClimbPoint {
  from: number;
  to: number;
  text: string;
}

/** What a level looks like. */
export type ClimbTheme = "meadow" | "blossom" | "autumn" | "beach" | "canyon" | "snow";

/** Saved with the host's best times: never rename or remove one. */
export type ClimbLevelId = "meadow" | "springs" | "gates" | "rafts" | "saws" | "summit";

export interface ClimbLevel {
  id: ClimbLevelId;
  name: string;
  /** What is new in it, in a few words. */
  idea: string;
  theme: ClimbTheme;
  width: number;
  solids: readonly ClimbRect[];
  spikes: readonly ClimbRect[];
  springs: readonly ClimbSpring[];
  platforms: readonly ClimbPlatform[];
  saws: readonly ClimbSaw[];
  gates: readonly ClimbGate[];
  buttons: readonly ClimbButton[];
  /** Where both start; the player at index 0 a little left of it, the other a little right. */
  spawn: ClimbPoint;
  /** Left to right. One counts once both players have touched it (not necessarily together). */
  checkpoints: readonly ClimbPoint[];
  /** Foot of the finish flag; both must be there at the same time. */
  flag: ClimbPoint;
  signs: readonly ClimbSign[];
}

export const CLIMB_BUTTON_WIDTH = 40;
export const CLIMB_SPRING_POWER = 176;
/** Higher than anybody gets from a friend's head. */
const DOOR_HEIGHT = 176;
const PIT_FLOOR = 592;

const box = (x: number, y: number, width: number, height: number): ClimbRect => ({ x, y, width, height });
/** Ground from `left` to `right` with its surface at `top`, down to the bottom of the area. */
const ground = (left: number, right: number, top: number) => box(left, top, right - left, CLIMB_HEIGHT - top);
const pitFloor = (left: number, right: number) => ground(left, right, PIT_FLOOR);
const pitSpikes = (left: number, right: number) => box(left, PIT_FLOOR - 16, right - left, 16);
/** At the foot of the cliff at `wall`: pressing towards the wall goes on bouncing. */
const spring = (wall: number, y: number): ClimbSpring => ({ x: wall - 44, y, width: 40, power: CLIMB_SPRING_POWER });
const door = (x: number, floor: number): ClimbGate => ({ kind: "door", ...box(x, floor - DOOR_HEIGHT, 32, DOOR_HEIGHT) });
const bridge = (left: number, right: number, y: number): ClimbGate => ({ kind: "bridge", ...box(left, y, right - left, 16) });
const button = (gate: number, x: number, y: number): ClimbButton => ({ gate, x, y });
/** Platform `width` wide from (x, y) to (toX, toY). */
const raft = (x: number, y: number, toX: number, toY: number, width: number, travel: number, wait: number): ClimbPlatform => ({
  from: { x, y }, to: { x: toX, y: toY }, width, height: 16, travel, wait,
});
/** Half sunk into the floor between two places. */
const floorSaw = (left: number, right: number, floor: number, travel: number): ClimbSaw => ({
  from: { x: left, y: floor - 6 }, to: { x: right, y: floor - 6 }, radius: 18, travel, wait: 150,
});

type Course = Pick<ClimbLevel, "id" | "name" | "idea" | "theme" | "width" | "solids" | "spikes" | "spawn" | "checkpoints" | "flag" | "signs"> & Partial<ClimbLevel>;
const level = (course: Course): ClimbLevel => ({ springs: [], platforms: [], saws: [], gates: [], buttons: [], ...course });

/** Both cliffs (x 560 and 1900) are 120 high: over one jump (90, or 114 with a ledge grab), under a jump from a head (134). */
const MEADOW = level({
  id: "meadow",
  name: "Đồi cỏ khởi hành",
  idea: "Đứng lên đầu bạn, buộc dây kéo nhau",
  theme: "meadow",
  width: 2400,
  solids: [
    ground(0, 560, 520),
    box(280, 480, 80, 40),
    // First cliff.
    ground(560, 1000, 400),
    ground(1000, 1100, 580),
    ground(1100, 1340, 400),
    // Two hops over spikes, with a pillar in between.
    ground(1340, 1430, 580),
    ground(1430, 1510, 440),
    ground(1510, 1600, 580),
    ground(1600, 1900, 480),
    // Second cliff.
    ground(1900, 2140, 360),
    ground(2140, 2400, 400),
  ],
  spikes: [box(1000, 560, 100, 20), box(1340, 560, 90, 20), box(1510, 560, 90, 20), box(1700, 464, 40, 16)],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 1200, y: 400 }],
  flag: { x: 2320, y: 400 },
  signs: [
    { x: 190, y: 400, from: 0, to: 210, text: "Cùng nhau đi tới chiếc cúp bên phải ➜" },
    { x: 400, y: 330, from: 210, to: 620, text: "Vách cao quá! Đứng lên đầu bạn để lên trước,\nrồi buộc dây và đi xa mép để kéo bạn lên" },
    { x: 880, y: 232, from: 620, to: 1100, text: "Đang buộc dây: lại sát nhau cho dây chùng rồi mới nhảy,\nhoặc tháo dây trước khi nhảy" },
    { x: 850, y: 298, from: 620, to: 1100, text: "Coi chừng gai!\nChạm vào là cả hai về điểm lưu" },
    { x: 1225, y: 280, from: 1100, to: 1430, text: "Điểm lưu: cả hai cùng chạm cờ" },
    { x: 2280, y: 250, from: 1900, to: Infinity, text: "Đích: cả hai cùng đứng đây" },
  ],
});

/** New: springs. Two towers of 220: bounce with the friend on the head, who jumps off at the top. */
const SPRINGS = level({
  id: "springs",
  name: "Đồi hoa lò xo",
  idea: "Lò xo bật cao, cõng bạn bật lên vách",
  theme: "blossom",
  width: 3300,
  solids: [
    ground(0, 460, 520),
    ground(460, 900, 380),
    // First tower.
    ground(900, 1300, 520),
    ground(1300, 1660, 300),
    // Hops over spikes, then a cliff for two.
    ground(1660, 1800, 460),
    pitFloor(1800, 1890),
    ground(1890, 1970, 430),
    pitFloor(1970, 2060),
    ground(2060, 2300, 480),
    ground(2300, 2500, 360),
    // Second tower, with spikes on the way to the spring.
    ground(2500, 2800, 460),
    ground(2800, 3060, 240),
    ground(3060, 3300, 300),
  ],
  spikes: [pitSpikes(1800, 1890), pitSpikes(1970, 2060), box(2600, 444, 40, 16)],
  springs: [spring(460, 520), spring(1300, 520), spring(2800, 460)],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 640, y: 380 }, { x: 1460, y: 300 }, { x: 2400, y: 360 }],
  flag: { x: 3200, y: 300 },
  signs: [
    { x: 300, y: 330, from: 0, to: 460, text: "Giẫm lên lò xo để bật cao,\ngiữ hướng về phía vách" },
    { x: 1080, y: 270, from: 800, to: 1310, text: "Vách cao gấp đôi! Đứng lên đầu bạn, cùng bật lò xo,\nlên gần đỉnh thì nhảy tiếp. Buộc dây trước để kéo bạn lên" },
    { x: 2640, y: 270, from: 2500, to: 2810, text: "Qua gai trước, rồi lại cõng nhau bật lên" },
  ],
});

/** New: buttons, doors and bridges. Somebody holds the button for the other, who finds the next one behind. */
const GATES = level({
  id: "gates",
  name: "Cổng đá rừng thu",
  idea: "Giữ nút mở cửa và cầu cho bạn qua",
  theme: "autumn",
  width: 3640,
  solids: [
    ground(0, 1320, 520),
    pitFloor(1320, 1560),
    ground(1560, 2720, 520),
    // The ledge with the button: only from a friend's head, the way goes on below it.
    box(1960, 400, 120, 24),
    ground(2720, 3040, 400),
    pitFloor(3040, 3280),
    ground(3280, 3640, 400),
  ],
  spikes: [pitSpikes(1320, 1560), pitSpikes(3040, 3280)],
  gates: [door(600, 520), bridge(1320, 1560, 520), door(2400, 520), bridge(3040, 3280, 400)],
  buttons: [
    button(0, 270, 520), button(0, 760, 520),
    button(1, 1040, 520), button(1, 1640, 520),
    button(2, 2020, 400), button(2, 2540, 520),
    button(3, 2780, 400), button(3, 3350, 400),
  ],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 900, y: 520 }, { x: 1760, y: 520 }, { x: 2630, y: 520 }, { x: 2900, y: 400 }],
  flag: { x: 3520, y: 400 },
  signs: [
    { x: 300, y: 380, from: 0, to: 600, text: "Một người đứng giữ nút thì cửa mới mở.\nAi qua trước nhớ giữ nút bên kia cho bạn" },
    { x: 1160, y: 380, from: 960, to: 1330, text: "Nút này bắc cầu. Giữ nút tới khi bạn qua hẳn" },
    { x: 2000, y: 290, from: 1820, to: 2200, text: "Nút ở trên cao: đứng lên đầu bạn để lên" },
  ],
});

/** New: moving platforms. From the second one the bank is a cliff: one climbs from the other's head on the raft. */
const RAFTS = level({
  id: "rafts",
  name: "Bến bè biển hè",
  idea: "Bè trôi qua lại, canh bè rồi lên bờ",
  theme: "beach",
  width: 3900,
  solids: [
    ground(0, 560, 520),
    pitFloor(560, 960),
    ground(960, 1240, 520),
    pitFloor(1240, 1660),
    ground(1660, 2060, 400),
    // One holds the door behind the water open for the other.
    pitFloor(2060, 2460),
    ground(2460, 2960, 400),
    // To the island with the spring.
    pitFloor(2960, 3280),
    ground(3280, 3440, 460),
    ground(3440, 3900, 240),
  ],
  spikes: [pitSpikes(560, 960), pitSpikes(1240, 1660), pitSpikes(2060, 2460), pitSpikes(2960, 3280)],
  platforms: [
    raft(570, 520, 840, 520, 110, 3400, 1200),
    raft(1250, 520, 1540, 520, 110, 3400, 2400),
    raft(2070, 400, 2340, 400, 110, 3200, 1200),
    raft(2970, 400, 3160, 460, 110, 2800, 1400),
  ],
  gates: [door(2600, 400)],
  buttons: [button(0, 1900, 400), button(0, 2740, 400)],
  springs: [spring(3440, 460)],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 1080, y: 520 }, { x: 1780, y: 400 }, { x: 2860, y: 400 }],
  flag: { x: 3780, y: 240 },
  signs: [
    { x: 420, y: 390, from: 0, to: 620, text: "Bè trôi qua lại. Chờ bè cập bờ rồi bước lên" },
    { x: 1260, y: 300, from: 980, to: 1660, text: "Bờ bên kia cao: cùng lên bè, buộc dây trước,\nbè cập vách thì đứng lên đầu bạn để lên" },
    { x: 1900, y: 270, from: 1680, to: 2110, text: "Một người giữ nút, một người đi bè qua cửa" },
  ],
});

/** New: saws going back and forth. Whoever holds a button has to jump over one: a gate stays open for a moment. */
const SAWS = level({
  id: "saws",
  name: "Xưởng cưa hẻm đỏ",
  idea: "Nhảy qua lưỡi cưa đang chạy",
  theme: "canyon",
  width: 4000,
  solids: [
    ground(0, 1900, 520),
    ground(1900, 2440, 400),
    pitFloor(2440, 2840),
    ground(2840, 3240, 400),
    pitFloor(3240, 3480),
    ground(3480, 3700, 400),
    ground(3700, 4000, 280),
  ],
  spikes: [pitSpikes(2440, 2840), pitSpikes(3240, 3480)],
  saws: [
    floorSaw(420, 640, 520, 2600),
    floorSaw(880, 1050, 520, 2200),
    floorSaw(1690, 1800, 520, 1700),
    floorSaw(2120, 2250, 400, 1900),
    // Stays where it is: the raft carries everybody towards it.
    { from: { x: 2640, y: 396 }, to: { x: 2640, y: 396 }, radius: 18, travel: 0, wait: 0 },
    floorSaw(3290, 3430, 400, 2000),
  ],
  platforms: [raft(2450, 400, 2690, 400, 140, 4000, 1400)],
  gates: [door(1290, 520), bridge(3240, 3480, 400)],
  buttons: [button(0, 960, 520), button(0, 1440, 520), button(1, 2970, 400), button(1, 3550, 400)],
  spawn: { x: 100, y: 520 },
  checkpoints: [{ x: 770, y: 520 }, { x: 1560, y: 520 }, { x: 2350, y: 400 }, { x: 2890, y: 400 }],
  flag: { x: 3880, y: 280 },
  signs: [
    { x: 400, y: 390, from: 0, to: 680, text: "Lưỡi cưa chạy qua lại: chờ nó tới gần rồi nhảy qua" },
    { x: 1000, y: 390, from: 820, to: 1290, text: "Giữ nút mà vẫn phải nhảy tránh cưa.\nĐừng lo, cửa đóng chậm một chút" },
    { x: 2560, y: 270, from: 2400, to: 2840, text: "Bè đưa thẳng tới lưỡi cưa:\nđứng phía sau bè, tới nơi thì chạy và nhảy qua" },
  ],
});

/** New: lifts. Then everything once more, up to the top. */
const SUMMIT = level({
  id: "summit",
  name: "Đỉnh núi tuyết",
  idea: "Thang nâng lên đỉnh, gom đủ mọi thử thách",
  theme: "snow",
  width: 4000,
  solids: [
    ground(0, 480, 540),
    ground(480, 620, 548),
    ground(620, 1000, 360),
    // Each lift comes down into a hollow, flush with the ground. The second one ends 120 below the edge.
    ground(1000, 1240, 480),
    ground(1240, 1360, 488),
    ground(1360, 1800, 240),
    ground(1800, 2520, 420),
    pitFloor(2520, 2920),
    ground(2920, 3340, 300),
    pitFloor(3340, 3580),
    ground(3580, 3680, 300),
    ground(3680, 3840, 420),
    ground(3840, 4000, 200),
  ],
  spikes: [pitSpikes(2520, 2920), pitSpikes(3340, 3580)],
  platforms: [
    raft(490, 540, 490, 360, 120, 2600, 1400),
    raft(1250, 480, 1250, 360, 100, 2200, 2600),
    raft(2530, 420, 2800, 420, 110, 3400, 2400),
  ],
  saws: [floorSaw(1860, 2010, 420, 2000), floorSaw(3390, 3530, 300, 2000)],
  gates: [door(2250, 420), bridge(3340, 3580, 300)],
  buttons: [button(0, 1930, 420), button(0, 2370, 420), button(1, 3070, 300), button(1, 3625, 300)],
  springs: [spring(3840, 420)],
  spawn: { x: 100, y: 540 },
  checkpoints: [{ x: 720, y: 360 }, { x: 1480, y: 240 }, { x: 2450, y: 420 }, { x: 2990, y: 300 }],
  flag: { x: 3930, y: 200 },
  signs: [
    { x: 400, y: 400, from: 0, to: 620, text: "Thang nâng: đứng lên và chờ nó đưa tới nơi" },
    { x: 1180, y: 300, from: 1000, to: 1360, text: "Thang không lên tới mép: buộc dây trước,\ntới đỉnh thì đứng lên đầu bạn để lên" },
    { x: 3760, y: 250, from: 3580, to: 3840, text: "Cú bật cuối cùng, cõng bạn lên đỉnh nào!" },
  ],
});

/** In the order they are played. All are open from the start. */
export const CLIMB_LEVELS: readonly ClimbLevel[] = [MEADOW, SPRINGS, GATES, RAFTS, SAWS, SUMMIT];
/** The first one. */
export const CLIMB_LEVEL = MEADOW;

export function getClimbLevel(id: unknown): ClimbLevel | undefined {
  return CLIMB_LEVELS.find((l) => l.id === id);
}

/** The level after this one; undefined = it was the last. */
export function nextClimbLevel(id: unknown): ClimbLevel | undefined {
  const i = CLIMB_LEVELS.findIndex((l) => l.id === id);
  return i < 0 ? undefined : CLIMB_LEVELS[i + 1];
}

// ---------------------------------------------------------------- By the clock

/** Where a mover is when the run's clock shows `clock` ms. */
export function climbMoverAt({ from, to, travel, wait, phase = 0 }: ClimbMover, clock: number): ClimbPoint {
  const half = travel + wait;
  if (travel <= 0) return from;
  const t = (((clock + phase) % (2 * half)) + 2 * half) % (2 * half);
  const back = t >= half;
  const share = Math.max(0, (back ? t - half : t) - wait) / travel;
  const eased = (1 - Math.cos(Math.PI * share)) / 2;
  const k = back ? 1 - eased : eased;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

// ---------------------------------------------------------------- Gates

export const isClimbGateOpen = (gates: number, i: number) => ((gates >> i) & 1) === 1;

const courses = new WeakMap<ClimbLevel, Map<number, ClimbLevel>>();

/** The level with its closed doors and open bridges among the solids. `gates`: bit i = gate i is open. */
export function climbCourse(level: ClimbLevel, gates: number): ClimbLevel {
  if (!level.gates.length) return level;
  let byGates = courses.get(level);
  if (!byGates) courses.set(level, (byGates = new Map()));
  let course = byGates.get(gates);
  if (!course) {
    const solid = level.gates.filter(({ kind }, i) => isClimbGateOpen(gates, i) === (kind === "bridge"));
    byGates.set(gates, (course = { ...level, solids: [...level.solids, ...solid] }));
  }
  return course;
}

/** Whether somebody with their soles at `p` holds button `i` down. */
export function isOnClimbButton(level: ClimbLevel, i: number, p: ClimbPoint): boolean {
  const b = level.buttons[i];
  return Math.abs(p.x - b.x) <= CLIMB_BUTTON_WIDTH / 2 + 4 && Math.abs(p.y - b.y) <= 2;
}
