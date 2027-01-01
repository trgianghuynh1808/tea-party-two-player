import { type ClimbLevel, type ClimbRect, type ClimbTheme } from "@boba/shared";
import { isGround } from "./miniGameArt";

/** Only looks: [picture of the theme, middle x, surface y, art pixels to world px]. Nothing here looks like something to stand on. */
export type Decor = readonly [name: string, x: number, y: number, scale: number];

/** The first level is laid out by hand. */
const MEADOW: readonly Decor[] = [
  ["tree", 46, 520, 2], ["fence", 160, 520, 2], ["bush", 100, 520, 2], ["flower1", 226, 520, 2], ["flower2", 246, 520, 2],
  ["fir", 440, 520, 3], ["bush", 396, 520, 2], ["flower0", 500, 520, 2],
  ["blossom", 655, 400, 2], ["bush", 716, 400, 2], ["flower3", 760, 400, 2], ["flower1", 778, 400, 2], ["fence", 850, 400, 2], ["bush", 925, 400, 2], ["sign", 974, 400, 2],
  ["bush", 1130, 400, 2], ["tree", 1290, 400, 2], ["flower2", 1160, 400, 2], ["sign", 1326, 400, 2],
  ["bush", 1470, 440, 2],
  ["blossom", 1640, 480, 2], ["fence", 1800, 480, 2], ["fir", 1860, 480, 2], ["bush", 1822, 480, 2],
  ["fir", 1960, 360, 3], ["flower1", 2020, 360, 2], ["bush", 2050, 360, 2], ["flower3", 2100, 360, 2],
  ["tree", 2190, 400, 3], ["fence", 2255, 400, 2], ["bush", 2150, 400, 2], ["blossom", 2370, 400, 3], ["flower2", 2262, 400, 2],
];

/** No grey rocks in the canyon: a saw must not look like one of them. What grows where in the other levels: tall things, which take turns, and small ones in between. With their scales. */
const PLANTS: Record<Exclude<ClimbTheme, "meadow">, { tall: readonly (readonly [string, number])[]; small: readonly string[] }> = {
  blossom: { tall: [["blossom", 3], ["bed", 2], ["tree", 2], ["fence", 2], ["blossom", 2], ["tree", 3]], small: ["flower1", "bush", "flower0", "flower3", "bush", "flower2"] },
  autumn: { tall: [["trunk0", 3], ["tree", 2], ["fence", 2], ["trunk1", 3], ["fir", 2], ["tree", 3]], small: ["pile", "mushroom", "bush", "pile", "bush"] },
  beach: { tall: [["palm", 2], ["fence", 2], ["palm", 3], ["rock", 2]], small: ["bush", "flower1", "flower2", "bush", "flower0"] },
  canyon: { tall: [["cactus", 3], ["fence", 2], ["cactus", 2]], small: ["bush", "cactus", "bush"] },
  snow: { tall: [["tree", 2], ["fir", 3], ["fence", 2], ["snowman", 2], ["fir", 2], ["tree", 3]], small: ["drift", "bush", "drift", "bush"] },
};
/** Room for a tall thing and for a small one, and how close the foot of either gets to an edge. */
const TALL_STEP = 150;
const SMALL_STEP = 46;
const EDGE = { tall: 34, small: 16 };
/** What people have to see clearly keeps this much room on both sides. */
const CLEAR = 34;

/** Always the same numbers for the same place. */
const chance = (x: number, salt: number) => {
  const n = Math.sin(x * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
};

/** The plants of a level, back to front. */
export function decorOf(level: ClimbLevel): readonly Decor[] {
  if (level.theme === "meadow") return MEADOW;
  const { tall, small } = PLANTS[level.theme];
  const busy = [
    ...level.springs.map((s) => [s.x, s.x + s.width]),
    ...level.buttons.map((b) => [b.x, b.x]),
    ...level.gates.map((g) => [g.x, g.x + g.width]),
    ...level.saws.map((s) => [s.from.x, s.to.x]),
    ...level.spikes.map((s) => [s.x, s.x + s.width]),
    ...level.checkpoints.map((c) => [c.x, c.x + 40]),
    ...level.platforms.map((p) => [Math.min(p.from.x, p.to.x), Math.max(p.from.x, p.to.x) + p.width]),
    [level.spawn.x - 40, level.spawn.x + 20],
    [level.flag.x - 30, level.flag.x + 30],
  ];
  const free = (s: ClimbRect, x: number, edge: number) => x >= s.x + edge && x <= s.x + s.width - edge && !busy.some(([a, b]) => x > a - CLEAR && x < b + CLEAR);
  const back: Decor[] = [];
  const front: Decor[] = [];
  let turn = 0;
  for (const s of level.solids) {
    if (!isGround(s) || s.height < 20) continue; // the floor of a pit stays bare
    for (let x = s.x + 50; x < s.x + s.width; x += TALL_STEP) {
      const at = Math.round(x + chance(x, 1) * 60);
      if (!free(s, at, EDGE.tall)) continue;
      const [name, scale] = tall[turn++ % tall.length];
      back.push([name, at, s.y, scale]);
    }
    for (let x = s.x + 10; x < s.x + s.width; x += SMALL_STEP) {
      const at = Math.round(x + chance(x, 2) * 24);
      if (chance(x, 3) < 0.45 || !free(s, at, EDGE.small)) continue;
      front.push([small[Math.floor(chance(x, 4) * small.length)], at, s.y, 2]);
    }
  }
  return [...back, ...front];
}
