import type { WeatherParticle } from "@boba/shared";
import { getNoel, isNoelActive } from "./eventStore";

/** Decorations are on show (event running and its "trang trí" part on). */
export const isNoelThemeOn = (): boolean => isNoelActive() && !!getNoel()?.theme;

/** The event's snow is falling. */
export const isNoelSnowOn = (): boolean => isNoelActive() && !!getNoel()?.snow;

/**
 * The season's own particles to leave out: petals, leaves, rain, sun beams and fireflies make no sense over snowy
 * ground, and the event's snow replaces winter's. The season itself (clock, light, umbrellas) carries on.
 */
export function noelHidesParticles(kind: WeatherParticle): boolean {
  return isNoelSnowOn() || (isNoelThemeOn() && kind !== "snow");
}
