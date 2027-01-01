import {
  FARM,
  FARM_GATE,
  LIVESTOCK,
  LIVESTOCK_GATE,
  MINIGAME_GATE,
  MINIGAME_GATE_DOOR_X,
  POND,
  POND_BUILDING,
  RESTAURANT,
  RESTAURANT_BUILDING,
  RESTAURANT_DOOR_X,
  SHOP_BUILDING,
  SHOP_DOOR_X,
  type Area,
} from "@boba/shared";
import { artBox, type TetArt } from "./tetPictures";

/** Something standing on the ground (x, y = middle of its foot), sorted with the people around it. */
export interface StandingPiece {
  art: TetArt;
  x: number;
  y: number;
  flip?: boolean;
}

/** A row of lantern strings framing a screen or a roof: `count` strings side by side from `x` (left edge), `y` = top. */
export interface StringRow {
  x: number;
  y: number;
  count: number;
  depth: number;
}

/** Something hung up: `x` = middle, `y` = top. `text` is written on it (one line per word on couplets). */
export interface HungPiece {
  art: TetArt;
  x: number;
  y: number;
  depth: number;
  text?: string;
}

export interface TetLayout {
  standing: StandingPiece[];
  hung: HungPiece[];
  strings: StringRow[];
  /** Boxes on the ground strewn with fallen blossoms. */
  petals: { left: number; top: number; width: number; height: number; count: number }[];
}

/** On the back wall, under everything players hang on it (DecorController draws wall art at -800). */
const WALL_DEPTH = -895;
/** On the fences at the back of the garden, the farm and the pond, under whoever and whatever stands there. */
const FENCE_DEPTH = -905;
const POND_FENCE_DEPTH = -994;
/** Over a building's front, under the lettering of its sign (bottom + 1). */
const onFront = (building: { bottom: number }) => building.bottom + 0.5;
/** Drawn width of one small string (atlas "day_nho"). */
export const STRING_WIDTH = artBox("day_nho")[2];
/** The lanterns and light bulbs in the pictures of the market's stalls, from the middle of the foot: they shine at night. */
export const LIGHTS_ON: Partial<Record<TetArt, readonly (readonly [dx: number, dy: number])[]>> = {
  quay_hoa: [[-26, -76], [34, -82], [6, -32]],
  quay_banh_chung: [[-59, -78], [59, -78], [31, -67]],
  quay_mut: [[-28, -84], [26, -86]],
};
/** Along the eaves of the two shops, and under the gates' signs (px below the roof's top). */
const EAVES_Y = 104;
const GATE_SIGN_Y = 96;

/** As many strings as fit over a building, centred on it. */
const eaves = (building: { left: number; right: number; top: number; bottom: number }, y: number): StringRow => {
  const count = Math.floor((building.right - building.left) / STRING_WIDTH);
  const x = Math.round((building.left + building.right - count * STRING_WIDTH) / 2);
  return { x, y: building.top + y, count, depth: onFront(building) };
};
const row = (x: number, y: number, count: number, depth: number): StringRow => ({ x, y, count, depth });

const hungOn = (building: { top: number; bottom: number }, art: TetArt, x: number, y: number, text?: string): HungPiece => ({
  art,
  x,
  y: building.top + y,
  depth: onFront(building),
  text,
});

/**
 * Where everything stands: few pieces, at the entrances, clear of the HUD in the top corners. Only looks: nothing collides, nothing stands on a doormat or
 * over its hint and the signposts. Standing pieces make way as soon as something is placed over them (see TetView).
 */
export const TET_LAYOUT: Record<Area, TetLayout> = {
  yard: {
    standing: [
      // The tea shop's front yard.
      { art: "hoa_dao", x: 446, y: 1428 },
      { art: "de_bong", x: 50, y: 1436 },
      { art: "thung_phao", x: 110, y: 1436 },
      // The restaurant's square.
      { art: "hoa_mai", x: -868, y: 1350 },
      { art: "hoa_mai", x: -372, y: 1350, flip: true },
      { art: "trong_hoi", x: -388, y: 1454 },
      { art: "dau_lan", x: -458, y: 1458 },
      // The pond's gate.
      { art: "cay_quat", x: -1668, y: 1328 },
      { art: "cay_quat", x: -1332, y: 1328 },
      // The Tet market across the street from the restaurant: flowers, sticky rice cakes, candied fruit.
      { art: "quay_hoa", x: -790, y: 1700 },
      { art: "quay_banh_chung", x: -620, y: 1700 },
      { art: "quay_mut", x: -458, y: 1700 },
      { art: "mai_nho", x: -872, y: 1712 },
      { art: "dao_nho", x: -378, y: 1712 },
    ],
    hung: [
      // The tea shop: plaque, couplets beside the door, lucky money on the windows, firecrackers at the corners.
      hungOn(SHOP_BUILDING, "hoanh_phi_nho", SHOP_DOOR_X, 122, "Cung Chúc Tân Xuân"),
      hungOn(SHOP_BUILDING, "cau_doi_nho", SHOP_DOOR_X - 34, 152, "Lộc Phát"),
      hungOn(SHOP_BUILDING, "cau_doi_nho", SHOP_DOOR_X + 34, 152, "Phúc Đến"),
      hungOn(SHOP_BUILDING, "li_xi_treo", SHOP_DOOR_X - 116, 120),
      hungOn(SHOP_BUILDING, "li_xi_treo", SHOP_DOOR_X + 116, 120),
      hungOn(SHOP_BUILDING, "phao_treo", SHOP_BUILDING.left + 8, 108),
      hungOn(SHOP_BUILDING, "phao_treo", SHOP_BUILDING.right - 8, 108),
      hungOn(RESTAURANT_BUILDING, "hoanh_phi", RESTAURANT_DOOR_X, 120, "Chúc Mừng Năm Mới"),
      hungOn(RESTAURANT_BUILDING, "cau_doi", RESTAURANT_DOOR_X - 61, 173, "An khang thịnh vượng"),
      hungOn(RESTAURANT_BUILDING, "cau_doi", RESTAURANT_DOOR_X + 61, 173, "Vạn sự như ý"),
      hungOn(RESTAURANT_BUILDING, "li_xi_treo", RESTAURANT_DOOR_X - 156, 160),
      hungOn(RESTAURANT_BUILDING, "li_xi_treo", RESTAURANT_DOOR_X + 156, 160),
      hungOn(RESTAURANT_BUILDING, "phao_treo", RESTAURANT_BUILDING.left + 10, 110),
      hungOn(RESTAURANT_BUILDING, "phao_treo", RESTAURANT_BUILDING.right - 10, 110),
      // The gates: firecrackers down both posts.
      ...[FARM_GATE, LIVESTOCK_GATE].flatMap((gate) => [
        hungOn(gate, "phao_treo", gate.left + 26, 108),
        hungOn(gate, "phao_treo", gate.right - 26, 108),
      ]),
      hungOn(POND_BUILDING, "phao_treo", POND_BUILDING.left + 96, 108),
      hungOn(POND_BUILDING, "phao_treo", POND_BUILDING.right - 96, 108),
    ],
    strings: [
      eaves(SHOP_BUILDING, EAVES_Y),
      eaves(RESTAURANT_BUILDING, EAVES_Y),
      eaves(POND_BUILDING, GATE_SIGN_Y),
      eaves(FARM_GATE, GATE_SIGN_Y),
      eaves(LIVESTOCK_GATE, GATE_SIGN_Y),
    ],
    petals: [
      { left: 0, top: 1300, width: 520, height: 140, count: 46 },
      { left: -920, top: 1320, width: 600, height: 140, count: 52 },
      { left: -320, top: 1352, width: 320, height: 50, count: 14 },
      { left: -840, top: 1650, width: 520, height: 110, count: 36 },
    ],
  },
  shop: {
    standing: [
      { art: "dau_lan", x: 46, y: 594 },
      { art: "hoa_mai", x: 128, y: 594 },
      { art: "de_bong", x: 922, y: 594 },
      { art: "thung_phao", x: 866, y: 594 },
    ],
    hung: [
      { art: "phao_treo", x: 40, y: 18, depth: WALL_DEPTH },
      { art: "long_den", x: 215, y: 30, depth: WALL_DEPTH },
      { art: "hoanh_phi", x: 480, y: 42, depth: WALL_DEPTH, text: "Chúc Mừng Năm Mới" },
      { art: "long_den", x: 745, y: 30, depth: WALL_DEPTH },
      { art: "phao_treo", x: 920, y: 18, depth: WALL_DEPTH },
    ],
    // The frame of the screen, clear of the money and the clock in the corners.
    strings: [row(132, -6, 8, WALL_DEPTH)],
    petals: [],
  },
  restaurant: {
    standing: [
      // The two far corners of the wooden floor.
      { art: "hoa_mai", x: RESTAURANT.x + 328, y: 340 },
      { art: "hoa_dao", x: RESTAURANT.x + 782, y: 340 },
    ],
    // The view shows x 20..980 and moves 20 px up and down under the HUD. Lanterns: below the money and the clock, inside
    // the view. Plaques: their text between the round phone buttons and the two-line crate labels of a 360 px phone.
    hung: [
      { art: "day_long_den", x: RESTAURANT.x + 98, y: 59, depth: WALL_DEPTH },
      { art: "hoanh_phi", x: RESTAURANT.x + 252, y: 75, depth: WALL_DEPTH, text: "Chúc Mừng Năm Mới" },
      { art: "hoanh_phi", x: RESTAURANT.x + 748, y: 75, depth: WALL_DEPTH, text: "An Khang Thịnh Vượng" },
      { art: "day_long_den", x: RESTAURANT.x + 902, y: 59, depth: WALL_DEPTH },
    ],
    // Either side of the room's sign.
    strings: [row(RESTAURANT.x + 136, 2, 3, WALL_DEPTH), row(RESTAURANT.x + 600, 2, 3, WALL_DEPTH)],
    petals: [],
  },
  farm: {
    standing: [
      { art: "cay_quat", x: FARM.x + 866, y: 300 },
      { art: "hoa_mai", x: FARM.x + 866, y: 486 },
    ],
    hung: [],
    // All along the back fence.
    strings: [row(FARM.x + 156, 2, 8, FENCE_DEPTH)],
    petals: [],
  },
  livestock: {
    standing: [
      { art: "de_bong", x: LIVESTOCK.x + 166, y: 590 },
      { art: "mai_nho", x: LIVESTOCK.x + 160, y: 420 },
      { art: "quat_nho", x: LIVESTOCK.x + 132, y: 438 },
    ],
    hung: [],
    strings: [row(LIVESTOCK.x + 214, 0, 8, FENCE_DEPTH)],
    petals: [],
  },
  pond: {
    // On the two ends of the dock, as short as the HUD's corners need.
    standing: [
      { art: "quat_nho", x: POND.x + 228, y: 142 },
      { art: "de_bong", x: POND.x + 286, y: 142 },
      { art: "mai_nho", x: POND.x + 372, y: 140 },
      { art: "dao_nho", x: POND.x + 700, y: 140 },
      { art: "cay_quat", x: POND.x + 894, y: 140 },
      { art: "de_bong", x: POND.x + 832, y: 142 },
    ],
    hung: [],
    // Along the fence, open in the middle for the hint.
    strings: [row(POND.x, 30, 4, POND_FENCE_DEPTH), row(POND.x + 612, 30, 4, POND_FENCE_DEPTH)],
    petals: [],
  },
  // The player's own rooms are dressed to their size (houseRoomDecor); nothing of ours in the climb.
  house: { standing: [], hung: [], strings: [], petals: [] },
  minigame: { standing: [], hung: [], strings: [], petals: [] },
};

// ---------------------------------------------------------------- What depends on the room: the players' houses, the mini game gate

/** Top of the sign over a house's door, px above its front wall. */
const HOUSE_SIGN_TOP = 92;
/** Bottom of the "step on the mat" hint of a house whose sign hangs there (HouseView): right over the sign. */
export const TET_HOUSE_HINT_RISE = -(HOUSE_SIGN_TOP + 2);
const COUPLET_X = 30;

/** The front of one of the players' houses, around its door (`x` = the door's middle, `bottom` = the front wall). */
export function houseFrontDecor({ left, right, bottom }: { left: number; right: number; bottom: number }, x: number): TetLayout {
  const depth = bottom + 0.3;
  const hung = (art: TetArt, dx: number, above: number, text?: string): HungPiece => ({ art, x: x + dx, y: bottom - above, depth, text });
  return {
    hung: [
      hung("bien_nho", 0, HOUSE_SIGN_TOP, "Vạn Phúc"),
      hung("long_den", -50, 84),
      hung("long_den", 50, 84),
      hung("cau_doi_nho", -COUPLET_X, 62, "Phúc Lộc"),
      hung("cau_doi_nho", COUPLET_X, 62, "Bình An"),
    ],
    // A tree at each corner, unless the door is so near that the tree would hide the couplet.
    standing: [
      { art: "mai_nho" as const, x: left + 8, y: bottom + 2 },
      { art: "dao_nho" as const, x: right - 8, y: bottom + 2, flip: true },
    ].filter((tree) => Math.abs(tree.x - x) >= COUPLET_X + (artBox(tree.art)[2] + artBox("cau_doi_nho")[2]) / 2),
    strings: [],
    petals: [{ left: x - 60, top: bottom + 4, width: 120, height: 34, count: 8 }],
  };
}

/** Lantern strings all along the back wall of a house's room, whatever its size. */
export const houseRoomDecor = ({ x, y, width }: { x: number; y: number; width: number }): TetLayout => {
  const count = Math.floor(width / STRING_WIDTH);
  return { standing: [], hung: [], strings: [row(x + (width - count * STRING_WIDTH) / 2, y - 4, count, WALL_DEPTH)], petals: [] };
};

/** The mini game gate: lanterns, a banner and blossoms at its posts. */
export function miniGameGateDecor(): TetLayout {
  const { bottom } = MINIGAME_GATE;
  const x = MINIGAME_GATE_DOOR_X;
  const depth = bottom + 0.3;
  return {
    hung: [
      { art: "bang_ron", x, y: bottom - 206, depth, text: "Vui Xuân" },
      { art: "long_den", x: x - 70, y: bottom - 108, depth },
      { art: "long_den", x: x + 70, y: bottom - 108, depth },
    ],
    standing: [
      { art: "mai_nho", x: x - 92, y: bottom },
      { art: "dao_nho", x: x + 92, y: bottom },
    ],
    strings: [],
    petals: [],
  };
}
