/** Soft night glow of lamp-like decorations (visual only). */

export interface DecorLight {
  /** Glow colour (0xRRGGBB). */
  color: number;
  /** Glow radius in px. */
  radius: number;
  /** Peak alpha of the glow at night (0..1). */
  strength: number;
  /** Lamp head height as a share of the image height measured from the piece's feet (0 = feet, 1 = top). */
  headY: number;
}

/** Upper bound for any `DecorLight.radius`. */
export const LIGHT_MAX_RADIUS = 64;

export const DECOR_LIGHTS: Record<string, DecorLight> = {
  lamp: { color: 0xff8a3d, radius: 44, strength: 0.9, headY: 0.55 },
  lantern_lit: { color: 0xffc857, radius: 38, strength: 0.9, headY: 0.5 },
  floor_lamp_blue: { color: 0x9ad4ff, radius: 56, strength: 0.75, headY: 0.85 },
  lamp_arc_brass: { color: 0xffd9a0, radius: 60, strength: 0.8, headY: 0.9 },
  nightstand_lamp: { color: 0xffd08a, radius: 40, strength: 0.8, headY: 0.75 },
  nightstand_teal_lamp: { color: 0xa6f0e0, radius: 40, strength: 0.8, headY: 0.75 },
  bath_wall_lamp: { color: 0xffe08a, radius: 40, strength: 0.8, headY: 0.5 },
};

export function decorLight(kind: string): DecorLight | undefined {
  return Object.prototype.hasOwnProperty.call(DECOR_LIGHTS, kind) ? DECOR_LIGHTS[kind] : undefined;
}
