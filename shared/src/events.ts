// Seasonal events switched on and off from the admin portal. Shared contract of server and client.

export const EVENT_IDS = ["noel", "tet"] as const;
export type EventId = (typeof EVENT_IDS)[number];

/** One-off money gift: each player gets it once per `round`. Only events in `MONEY_GIFT_EVENTS` give one. */
export interface EventGiftConfig {
  enabled: boolean;
  /** Exact money added to the player's wallet (not multiplied by PRICE_SCALE). */
  amount: number;
  message: string;
  /** Raising it ("send the gift again") lets everyone claim once more. */
  round: number;
}

export interface EventConfig {
  /** Master switch; every part below is off while this is false. */
  enabled: boolean;
  /** Decorations, on the street and inside the shops. */
  theme: boolean;
  /** Noel only: falling snow. */
  snow?: boolean;
  /** Tet only: fireworks and falling petals. */
  fireworks?: boolean;
  /** Customers order the event's drinks and dishes. */
  specialMenu: boolean;
  /** Tet only: the event's furniture is on sale. Noel's is on sale as long as the event runs. */
  furniture?: boolean;
  /** Presents to pick up in the yard: gift boxes (Noel), lucky money envelopes (Tet). */
  giftBoxes: boolean;
  gift: EventGiftConfig;
  /** Optional window in epoch milliseconds. No endAt = runs until switched off. */
  startAt?: number;
  endAt?: number;
}

/** The switches each event has, in the order the portal shows them. An event's config holds exactly these. */
export type EventPart = "theme" | "snow" | "fireworks" | "specialMenu" | "furniture" | "giftBoxes";
export const EVENT_PARTS: Record<EventId, readonly EventPart[]> = {
  noel: ["theme", "snow", "specialMenu", "giftBoxes"],
  tet: ["theme", "fireworks", "specialMenu", "furniture", "giftBoxes"],
};

/** Events that give the one-off money gift. Tet does not, even where a saved config has its `gift` switched on. */
const MONEY_GIFT_EVENTS: readonly EventId[] = ["noel"];
export const hasMoneyGift = (id: EventId): boolean => MONEY_GIFT_EVENTS.includes(id);

export type EventsConfig = Record<EventId, EventConfig>;

export const DEFAULT_GIFT_AMOUNT = 2000;
export const MAX_GIFT_AMOUNT = 100_000;
export const MAX_GIFT_MESSAGE_LENGTH = 200;

/** Used while nothing has been saved: Tet is on, Noel is off (never more than one is, see `onlyEvent`). */
export const DEFAULT_EVENTS: EventsConfig = {
  noel: {
    enabled: false,
    theme: true,
    snow: true,
    specialMenu: true,
    giftBoxes: true,
    gift: {
      enabled: true,
      amount: DEFAULT_GIFT_AMOUNT,
      message: "Giáng sinh an lành! Tiệm Trà gửi bạn một món quà nhỏ.",
      round: 1,
    },
  },
  tet: {
    enabled: true,
    theme: true,
    fireworks: true,
    specialMenu: true,
    furniture: true,
    giftBoxes: true,
    gift: {
      enabled: false,
      amount: DEFAULT_GIFT_AMOUNT,
      message: "Chúc Mừng Năm Mới! Tiệm Trà lì xì bạn lấy hên, chúc bạn an khang thịnh vượng.",
      round: 1,
    },
  },
};

/** The same settings with `id` as the one event switched on; null switches all off. */
export function onlyEvent(events: EventsConfig, id: EventId | null): EventsConfig {
  return Object.fromEntries(EVENT_IDS.map((other) => [other, { ...events[other], enabled: other === id }])) as EventsConfig;
}

/** Body of `GET /events`. `now` is the server clock, so clients do not depend on the device clock. */
export interface EventsPayload {
  events: EventsConfig;
  now: number;
}

/** How often an open client asks `GET /events` again. */
export const EVENTS_POLL_MS = 5000;

export function isEventActive(config: EventConfig, now: number): boolean {
  if (!config.enabled) return false;
  if (config.startAt !== undefined && now < config.startAt) return false;
  if (config.endAt !== undefined && now >= config.endAt) return false;
  return true;
}

const asRecord = (raw: unknown): Record<string, unknown> =>
  typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

const bool = (raw: unknown, fallback: boolean): boolean => (typeof raw === "boolean" ? raw : fallback);

const int = (raw: unknown, min: number, max: number, fallback: number): number => {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
};

const time = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : undefined;

/**
 * Turns anything into a valid config. Missing or wrongly typed fields come from `fallback`; numbers are
 * clamped. `startAt` / `endAt` are never taken from `fallback`: absent, null or invalid means "not set". Only the
 * switches `fallback` has are kept.
 */
export function sanitizeEventConfig(raw: unknown, fallback: EventConfig = DEFAULT_EVENTS.noel): EventConfig {
  const r = asRecord(raw);
  const g = asRecord(r.gift);
  const config: EventConfig = {
    enabled: bool(r.enabled, fallback.enabled),
    theme: bool(r.theme, fallback.theme),
    ...(fallback.snow === undefined ? {} : { snow: bool(r.snow, fallback.snow) }),
    ...(fallback.fireworks === undefined ? {} : { fireworks: bool(r.fireworks, fallback.fireworks) }),
    specialMenu: bool(r.specialMenu, fallback.specialMenu),
    ...(fallback.furniture === undefined ? {} : { furniture: bool(r.furniture, fallback.furniture) }),
    giftBoxes: bool(r.giftBoxes, fallback.giftBoxes),
    gift: {
      enabled: bool(g.enabled, fallback.gift.enabled),
      amount: int(g.amount, 0, MAX_GIFT_AMOUNT, fallback.gift.amount),
      message:
        typeof g.message === "string" ? g.message.trim().slice(0, MAX_GIFT_MESSAGE_LENGTH) : fallback.gift.message,
      round: int(g.round, 1, Number.MAX_SAFE_INTEGER, fallback.gift.round),
    },
  };
  const startAt = time(r.startAt);
  const endAt = time(r.endAt);
  if (startAt !== undefined) config.startAt = startAt;
  if (endAt !== undefined) config.endAt = endAt;
  return config;
}

/**
 * Sanitizes a whole saved or received map; unknown event ids are dropped. An event it does not mention is off: the
 * server that sent it does not have that event.
 */
export function sanitizeEvents(raw: unknown): EventsConfig {
  const r = asRecord(raw);
  return Object.fromEntries(
    EVENT_IDS.map((id) => {
      const known = typeof r[id] === "object" && r[id] !== null;
      const config = sanitizeEventConfig(r[id], DEFAULT_EVENTS[id]);
      return [id, known ? config : { ...config, enabled: false }];
    }),
  ) as EventsConfig;
}

/**
 * The server's saved config. One from before Tet existed starts Tet the first time and ends a running Noel; once Tet is
 * in the record (any change saves it), the admin's choice stays. `tetByDefault` = false keeps Tet off.
 * A record with both on, from when that was possible, keeps Tet.
 */
export function upgradeSavedEvents(raw: unknown, tetByDefault = true): EventsConfig {
  const events = sanitizeEvents(raw);
  const { tet } = asRecord(raw);
  if (!tetByDefault || (typeof tet === "object" && tet !== null)) return events.tet.enabled ? onlyEvent(events, "tet") : events;
  return { noel: { ...events.noel, enabled: false }, tet: structuredClone(DEFAULT_EVENTS.tet) };
}

// ---------------------------------------------------------------- Gift claims

/** The last gift a player took from one event, saved in their shop together with the money. */
export interface EventGiftClaim {
  round: number;
  amount: number;
  /** The player closed the gift card. Until then it is shown again (without paying again). */
  seen: boolean;
}

export type EventGiftClaims = Partial<Record<EventId, EventGiftClaim>>;

/** Unknown events and unreadable claims are dropped. */
export function sanitizeGiftClaims(raw: unknown): EventGiftClaims {
  const r = asRecord(raw);
  const claims: EventGiftClaims = {};
  for (const id of EVENT_IDS) {
    const c = asRecord(r[id]);
    const round = int(c.round, 0, Number.MAX_SAFE_INTEGER, 0);
    if (round >= 1) claims[id] = { round, amount: int(c.amount, 0, MAX_GIFT_AMOUNT, 0), seen: c.seen === true };
  }
  return claims;
}

/**
 * Server -> client: you got a gift, the money is already in your wallet. Only sent to clients that joined
 * with `JoinOptions.eventGifts`, and repeated until they answer EVENT_GIFT_SEEN.
 */
export const EVENT_GIFT = "event_gift";
export interface EventGiftEvent {
  event: EventId;
  round: number;
  amount: number;
  message: string;
}

/** Client -> server: the player closed the gift card. Only ever sent after an EVENT_GIFT, so never to an older server. */
export const EVENT_GIFT_SEEN = "event_gift_seen";
export interface EventGiftSeenMessage {
  event: EventId;
  round: number;
}
