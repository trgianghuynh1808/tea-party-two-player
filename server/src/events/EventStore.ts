import type { Application } from "express";
import {
  DEFAULT_EVENTS,
  EVENT_IDS,
  hasMoneyGift,
  isEventActive,
  onlyEvent,
  sanitizeEventConfig,
  upgradeSavedEvents,
  type EventConfig,
  type EventId,
  type EventsConfig,
  type EventsPayload,
} from "@boba/shared";
import { loadEventsRecord, saveEventsRecord } from "../persistence/ShopStore.js";

/**
 * Seasonal events: the current config lives in memory (loaded before the server listens, changed only by
 * the admin portal) and is what server rules must read, through `eventConfig()` / `isEventRunning()`.
 * Clients poll `GET /events`. A change applies at once; its write to storage is retried until it succeeds.
 */

/** After a failed write: wait this long before the first retry, doubling per failure up to the maximum. */
const RETRY_MS = 1000;
const RETRY_MAX_MS = 30_000;
/** Reads at startup: a storage hiccup must not bring back an event the admin switched off. */
const LOAD_ATTEMPTS = 4;
/** Latest time a JavaScript Date can show. */
const MAX_TIME = 8.64e15;

let events: EventsConfig = defaultEvents();
/** Counts changes; storage is up to date when `savedRevision` equals it. */
let revision = 0;
let savedRevision = 0;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let writes: Promise<void> = Promise.resolve();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const retryDelay = () => Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** Math.max(0, failures - 1));

function startsOff(): boolean {
  return process.env.EVENTS_DEFAULT === "off";
}

/** Config while nothing is saved. EVENTS_DEFAULT=off starts with every event off (used by the e2e server). */
function defaultEvents(): EventsConfig {
  const config = structuredClone(DEFAULT_EVENTS);
  if (startsOff()) for (const id of EVENT_IDS) config[id].enabled = false;
  return config;
}

/** Load the saved config; call before the server listens. Throws if the storage stays unreadable. */
export async function loadEvents(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      const raw = await loadEventsRecord();
      events = raw === undefined ? defaultEvents() : upgradeSavedEvents(raw, !startsOff());
      return;
    } catch (err) {
      if (attempt >= LOAD_ATTEMPTS) throw err;
      console.error(`[events] failed to load the config (attempt ${attempt}), will retry`, err);
      await sleep(RETRY_MS * attempt);
    }
  }
}

export function eventConfig(id: EventId): EventConfig {
  return events[id];
}

export function isEventRunning(id: EventId, now = Date.now()): boolean {
  return isEventActive(events[id], now);
}

export function hasUnsavedEvents(): boolean {
  return savedRevision !== revision;
}

/** Write the newest config if storage is behind. Never throws: a failed write schedules a retry. */
export function flushEvents(): Promise<void> {
  clearTimeout(retryTimer);
  // One write at a time, so an older config can never land after a newer one.
  writes = writes.then(async () => {
    if (!hasUnsavedEvents()) return;
    const writing = revision;
    try {
      await saveEventsRecord(events);
      savedRevision = writing;
      failures = 0;
    } catch (err) {
      failures++;
      console.error(`[events] failed to save the config (${failures} in a row), will retry`, err);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void flushEvents(), retryDelay());
      retryTimer.unref();
    }
  });
  return writes;
}

/** Server stopping: keep trying to save for at most `timeoutMs`. */
export async function flushEventsWithin(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (hasUnsavedEvents() && Date.now() < deadline) {
    await Promise.race([flushEvents(), sleep(deadline - Date.now())]);
    if (hasUnsavedEvents()) await sleep(Math.max(0, Math.min(retryDelay(), deadline - Date.now())));
  }
}

async function commit(next: EventsConfig): Promise<void> {
  events = next;
  revision++;
  await flushEvents();
}

/** Make `id` the one event switched on, or switch all off (null). Every other setting and the gift rounds stay. */
export async function selectEvent(id: EventId | null): Promise<void> {
  await commit(onlyEvent(events, id));
}

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw);

/** A date from an admin change: null clears it, a usable timestamp sets it, anything else keeps the current one. */
function changedTime(raw: unknown, current: number | undefined): number | undefined {
  if (raw === null) return undefined;
  return typeof raw === "number" && raw >= 1 && raw <= MAX_TIME ? raw : current;
}

/**
 * Apply a partial change from the admin portal: missing or invalid fields keep their current value, and
 * `gift.round` is ignored (only `replayGift` raises it, so a stale page cannot lower it), as is the whole `gift` of an
 * event without a money gift.
 * Returns undefined, changing nothing, when the event would end before it starts.
 *
 * Only one event is on at a time: switching one on switches the others off.
 */
export async function updateEvent(id: EventId, change: Record<string, unknown>): Promise<EventConfig | undefined> {
  const current = events[id];
  const gift = hasMoneyGift(id) && isRecord(change.gift) ? change.gift : {};
  const next = sanitizeEventConfig(
    {
      ...change,
      gift: { ...gift, round: current.gift.round },
      startAt: changedTime(change.startAt, current.startAt),
      endAt: changedTime(change.endAt, current.endAt),
    },
    current,
  );
  if (next.startAt !== undefined && next.endAt !== undefined && next.endAt <= next.startAt) return undefined;
  const changed = { ...events, [id]: next };
  await commit(next.enabled ? onlyEvent(changed, id) : changed);
  return next;
}

/**
 * Start a new gift round, so everyone can claim once more. `fromRound` is the round the admin saw:
 * undefined is returned if it is no longer the current one (a double click must not send two gifts).
 */
export async function replayGift(id: EventId, fromRound: number): Promise<EventConfig | undefined> {
  const current = events[id];
  if (fromRound !== current.gift.round) return undefined;
  const next = { ...current, gift: { ...current.gift, round: current.gift.round + 1 } };
  await commit({ ...events, [id]: next });
  return next;
}

/** Public: open clients (lobby and rooms, maybe hosted elsewhere, hence CORS) poll this. */
export function registerEventRoutes(app: Application): void {
  app.get("/events", (_req, res) => {
    const body: EventsPayload = { events, now: Date.now() };
    res.set("Access-Control-Allow-Origin", "*").set("Cache-Control", "no-store").json(body);
  });
}
