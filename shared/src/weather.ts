// Global weather clock (T139): every 10 minutes the weather flips between day and night, one season = 1 day + 1 night.
// The slot comes from the server's wall clock, so every room and every restart agree. Purely visual, no gameplay effect.

/** Length of one weather slot in seconds (10 minutes). */
export const WEATHER_SLOT_SECONDS = 600;

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];
export type DayPhase = "day" | "night";

export type WeatherParticle = "petal" | "rain" | "sun" | "firefly" | "leaf" | "snow" | "none";

export interface WeatherLook {
  /** Vietnamese label of the season and phase, e.g. "Xuân · Ban ngày". */
  label: string;
  /** Emoji shown in the HUD. */
  icon: string;
  /** Colour of the screen overlay. */
  tint: number;
  /** Overlay opacity (0-1). */
  tintAlpha: number;
  particle: WeatherParticle;
  /** Number of particles drawn outdoors (0 = none, at most WEATHER_MAX_PARTICLES). */
  density: number;
}

/** Upper bound of drawn particles, so the client can keep a fixed pool. */
export const WEATHER_MAX_PARTICLES = 120;

export const SEASON_LABELS: Record<Season, string> = {
  spring: "Xuân",
  summer: "Hạ",
  autumn: "Thu",
  winter: "Đông",
};

export const PHASE_LABELS: Record<DayPhase, string> = {
  day: "Ban ngày",
  night: "Ban đêm",
};

/** Season and phase of a slot: 2 slots per season, even = day, odd = night, 8 slots per cycle (negative slots wrap). */
export function weatherOfSlot(slot: number): { season: Season; phase: DayPhase } {
  // An unset or broken slot (undefined, NaN, Infinity) counts as slot 0.
  const s = Number.isFinite(slot) ? Math.floor(slot) : 0;
  const idx = ((s % 8) + 8) % 8;
  return { season: SEASONS[Math.floor(idx / 2)], phase: idx % 2 === 0 ? "day" : "night" };
}

/** Slot number of a wall-clock time. */
export function weatherSlotAt(nowMs: number, slotSeconds: number = WEATHER_SLOT_SECONDS): number {
  return Math.floor(nowMs / (slotSeconds * 1000));
}

export function weatherKey(slot: number): `${Season}_${DayPhase}` {
  const { season, phase } = weatherOfSlot(slot);
  return `${season}_${phase}`;
}

/** Whether it rains in this slot (the look's particle is rain): outdoor characters then hold an umbrella (T142). */
export function isRaining(slot: number): boolean {
  return WEATHER_LOOKS[weatherKey(slot)].particle === "rain";
}

export function weatherLabel(slot: number): string {
  return WEATHER_LOOKS[weatherKey(slot)].label;
}

export const WEATHER_LOOKS: Record<`${Season}_${DayPhase}`, WeatherLook> = {
  spring_day: {
    label: `${SEASON_LABELS.spring} · ${PHASE_LABELS.day}`,
    icon: "🌸",
    tint: 0xffc8dc,
    tintAlpha: 0.1,
    particle: "petal",
    density: 40,
  },
  spring_night: {
    label: `${SEASON_LABELS.spring} · ${PHASE_LABELS.night}`,
    icon: "🌧️",
    tint: 0x1c3a4e,
    tintAlpha: 0.38,
    particle: "rain",
    density: 90,
  },
  summer_day: {
    label: `${SEASON_LABELS.summer} · ${PHASE_LABELS.day}`,
    icon: "☀️",
    tint: 0xffe27a,
    tintAlpha: 0.12,
    particle: "sun",
    density: 8,
  },
  summer_night: {
    label: `${SEASON_LABELS.summer} · ${PHASE_LABELS.night}`,
    icon: "🌙",
    tint: 0x0d1b4a,
    tintAlpha: 0.45,
    particle: "firefly",
    density: 30,
  },
  autumn_day: {
    label: `${SEASON_LABELS.autumn} · ${PHASE_LABELS.day}`,
    icon: "🍂",
    tint: 0xff9a3c,
    tintAlpha: 0.14,
    particle: "leaf",
    density: 36,
  },
  autumn_night: {
    label: `${SEASON_LABELS.autumn} · ${PHASE_LABELS.night}`,
    icon: "🌑",
    tint: 0x3a1f3d,
    tintAlpha: 0.42,
    particle: "leaf",
    density: 16,
  },
  winter_day: {
    label: `${SEASON_LABELS.winter} · ${PHASE_LABELS.day}`,
    icon: "❄️",
    tint: 0xbfdcff,
    tintAlpha: 0.16,
    particle: "snow",
    density: 50,
  },
  winter_night: {
    label: `${SEASON_LABELS.winter} · ${PHASE_LABELS.night}`,
    icon: "🌨️",
    tint: 0x0a1630,
    tintAlpha: 0.5,
    particle: "snow",
    density: 110,
  },
};
