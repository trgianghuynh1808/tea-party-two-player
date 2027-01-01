import type { WeatherParticle } from "@boba/shared";
import { getEvent, isEventOn } from "../noel/eventStore";

/** Decorations are on show (event running and its "trang trí" part on). */
export const isTetThemeOn = (): boolean => isEventOn("tet") && !!getEvent("tet")?.theme;

/** Fireworks go off and blossoms fall. */
export const isTetFireworksOn = (): boolean => isEventOn("tet") && !!getEvent("tet")?.fireworks;

/** The season's own falling things to leave out: blossoms fall instead. Rain, sun beams and fireflies carry on. */
export const tetHidesParticles = (kind: WeatherParticle): boolean =>
  isTetFireworksOn() && (kind === "snow" || kind === "petal" || kind === "leaf");
