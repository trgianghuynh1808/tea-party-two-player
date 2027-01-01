import {
  FARM,
  FARM_GATE,
  LIVESTOCK,
  LIVESTOCK_GATE,
  POND,
  POND_BUILDING,
  RESTAURANT,
  RESTAURANT_BUILDING,
  RESTAURANT_DOOR_X,
  SHOP_BUILDING,
  SHOP_DOOR_X,
  type Area,
} from "@boba/shared";
import type { TetArt } from "./tetArt";

/** Something standing on the ground (x, y = middle of its foot), sorted with the people around it. */
export interface StandingPiece {
  art: TetArt;
  x: number;
  y: number;
  flip?: boolean;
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
}

/** On the back wall, under everything players hang on it (DecorController draws wall art at -800). */
const WALL_DEPTH = -895;
/** On the fences at the back of the garden, the farm and the pond, under whoever and whatever stands there. */
const FENCE_DEPTH = -905;
const POND_FENCE_DEPTH = -994;
/** Over a building's front, under the lettering of its sign (bottom + 1). */
const onFront = (building: { bottom: number }) => building.bottom + 0.5;
/** Just under the awnings of the two shops, and under the gates' signs (px below the roof's top). */
const AWNING_Y = 120;
const GATE_SIGN_Y = 78;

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
    ],
    hung: [
      hungOn(SHOP_BUILDING, "hoanh_phi_nho", SHOP_DOOR_X, 122, "Cung Chúc Tân Xuân"),
      hungOn(SHOP_BUILDING, "day_long_den", SHOP_DOOR_X - 116, AWNING_Y),
      hungOn(SHOP_BUILDING, "day_long_den", SHOP_DOOR_X + 116, AWNING_Y),
      hungOn(RESTAURANT_BUILDING, "hoanh_phi", RESTAURANT_DOOR_X, 131, "Chúc Mừng Năm Mới"),
      hungOn(RESTAURANT_BUILDING, "cau_doi", RESTAURANT_DOOR_X - 61, 173, "An khang thịnh vượng"),
      hungOn(RESTAURANT_BUILDING, "cau_doi", RESTAURANT_DOOR_X + 61, 173, "Vạn sự như ý"),
      hungOn(RESTAURANT_BUILDING, "day_long_den", RESTAURANT_DOOR_X - 156, AWNING_Y),
      hungOn(RESTAURANT_BUILDING, "day_long_den", RESTAURANT_DOOR_X + 156, AWNING_Y),
      hungOn(FARM_GATE, "day_long_den", (FARM_GATE.left + FARM_GATE.right) / 2, GATE_SIGN_Y),
      hungOn(LIVESTOCK_GATE, "day_long_den", (LIVESTOCK_GATE.left + LIVESTOCK_GATE.right) / 2, GATE_SIGN_Y),
      hungOn(POND_BUILDING, "day_long_den", (POND_BUILDING.left + POND_BUILDING.right) / 2 - 72, GATE_SIGN_Y),
      hungOn(POND_BUILDING, "day_long_den", (POND_BUILDING.left + POND_BUILDING.right) / 2 + 72, GATE_SIGN_Y),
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
      { art: "day_long_den", x: 86, y: 36, depth: WALL_DEPTH },
      { art: "hoanh_phi", x: 480, y: 45, depth: WALL_DEPTH, text: "Chúc Mừng Năm Mới" },
      { art: "day_long_den", x: 874, y: 36, depth: WALL_DEPTH },
    ],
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
  },
  farm: {
    standing: [
      { art: "cay_quat", x: FARM.x + 866, y: 300 },
      { art: "hoa_mai", x: FARM.x + 866, y: 486 },
    ],
    hung: [{ art: "day_long_den", x: FARM.x + 800, y: 4, depth: FENCE_DEPTH }],
  },
  livestock: {
    standing: [{ art: "de_bong", x: LIVESTOCK.x + 166, y: 590 }],
    hung: [{ art: "day_long_den", x: LIVESTOCK.x + 800, y: 2, depth: FENCE_DEPTH }],
  },
  pond: {
    standing: [
      { art: "cay_quat", x: POND.x + 894, y: 140 },
      { art: "de_bong", x: POND.x + 832, y: 142 },
    ],
    hung: [{ art: "day_long_den", x: POND.x + 786, y: 30, depth: POND_FENCE_DEPTH }],
  },
  // The player's own rooms, and the climb: nothing of ours in them.
  house: { standing: [], hung: [] },
  minigame: { standing: [], hung: [] },
};
