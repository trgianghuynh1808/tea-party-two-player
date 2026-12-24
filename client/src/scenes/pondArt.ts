/**
 * Sizes of the pond's fish and rod art, in image px. The files and these numbers both come from
 * client/assets-src/tools/build_fishing_art.py, which prints the tables below: rerun it after
 * changing the art and paste its output here.
 */

/** Frames in every assets/fish/<id>_swim.png strip (the two mermaids keep their own 4-frame sheets). */
export const FISH_SWIM_FRAMES = 6;

export interface FishArt {
  frameWidth: number;
  frameHeight: number;
  /** Display scale. */
  scale: 1 | 2;
}

/** The 15 species that are not VIP. The art's nose points right. */
export const FISH_ART: Record<string, FishArt> = {
  ca_ro: { frameWidth: 27, frameHeight: 19, scale: 2 },
  ca_chep: { frameWidth: 30, frameHeight: 20, scale: 2 },
  ca_thu: { frameWidth: 28, frameHeight: 18, scale: 2 },
  ca_tre: { frameWidth: 34, frameHeight: 21, scale: 2 },
  ca_bon: { frameWidth: 30, frameHeight: 28, scale: 2 },
  ca_he: { frameWidth: 27, frameHeight: 20, scale: 2 },
  luon: { frameWidth: 48, frameHeight: 19, scale: 2 },
  ca_tram: { frameWidth: 30, frameHeight: 20, scale: 2 },
  ca_loc: { frameWidth: 46, frameHeight: 20, scale: 2 },
  ca_nuc: { frameWidth: 30, frameHeight: 34, scale: 2 },
  ca_koi: { frameWidth: 30, frameHeight: 19, scale: 2 },
  ca_duoi: { frameWidth: 39, frameHeight: 41, scale: 2 },
  ca_mat_trang: { frameWidth: 35, frameHeight: 39, scale: 2 },
  ca_rong: { frameWidth: 46, frameHeight: 20, scale: 2 },
  ca_map: { frameWidth: 59, frameHeight: 28, scale: 2 },
};

/** VIP swim strips (cut_mermaid.py: 4 equal frames, head right), per species; `height` = display height in px. */
export const VIP_SPRITES: Record<string, { frame: { width: number; height: number }; height: number }> = {
  nang_tien_ca: { frame: { width: 240, height: 267 }, height: 64 },
  chang_tien_ca: { frame: { width: 235, height: 270 }, height: 64 },
};
export const VIP_SWIM_FRAMES = 4;

export interface RodPose {
  width: number;
  height: number;
  /** The point held in the angler's hands. */
  grip: { x: number; y: number };
  /** The end of the rod, where the line starts. */
  tip: { x: number; y: number };
}

/** assets/rod/rod-<level>.png and rod-<level>-bent.png (a fish is pulling). The art's tip points right. */
export const ROD_ART: Record<number, { straight: RodPose; bent: RodPose }> = {
  1: {
    straight: { width: 40, height: 24, grip: { x: 8, y: 17 }, tip: { x: 38, y: 2 } },
    bent: { width: 40, height: 16, grip: { x: 8, y: 9 }, tip: { x: 38, y: 2 } },
  },
  2: {
    straight: { width: 42, height: 25, grip: { x: 8, y: 18 }, tip: { x: 40, y: 2 } },
    bent: { width: 42, height: 18, grip: { x: 8, y: 10 }, tip: { x: 40, y: 2 } },
  },
  3: {
    straight: { width: 46, height: 27, grip: { x: 8, y: 20 }, tip: { x: 44, y: 2 } },
    bent: { width: 46, height: 19, grip: { x: 8, y: 12 }, tip: { x: 44, y: 2 } },
  },
  4: {
    straight: { width: 48, height: 30, grip: { x: 8, y: 21 }, tip: { x: 46, y: 2 } },
    bent: { width: 48, height: 22, grip: { x: 8, y: 13 }, tip: { x: 46, y: 2 } },
  },
  5: {
    straight: { width: 52, height: 32, grip: { x: 8, y: 23 }, tip: { x: 50, y: 2 } },
    bent: { width: 52, height: 24, grip: { x: 8, y: 15 }, tip: { x: 50, y: 2 } },
  },
};

/** Display scale of the rod art. */
export const ROD_SCALE = 1;
