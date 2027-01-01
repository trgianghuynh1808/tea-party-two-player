import {
  EVENTS_POLL_MS,
  EVENT_IDS,
  SERVER_PORT,
  isEventActive,
  sanitizeEvents,
  type EventConfig,
  type EventId,
  type EventsConfig,
  type EventsPayload,
} from "@boba/shared";

/**
 * What the admin portal has switched on, polled from `GET /events` (plain HTTP: older servers simply have no
 * such route, which reads as "no event"). One poll loop for the whole page, whoever starts it.
 */

/** Same rule as main.ts: explicit server, the dev server on this host, or the origin that served the page. */
const endpoint: string =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${SERVER_PORT}` : location.origin);
/** Until a server has answered once, retries slow down to this: every failed request is a line in the console. */
const MAX_RETRY_MS = 5 * 60_000;

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let loading = false;
let retryMs = EVENTS_POLL_MS;
/** What is known of one event, and who wants to hear when that changes. */
interface Known {
  config?: EventConfig;
  active: boolean;
  key: string;
  listeners: Set<() => void>;
}
const known: Record<EventId, Known> = {
  noel: { active: false, key: "", listeners: new Set() },
  tet: { active: false, key: "", listeners: new Set() },
};

/** Start asking the server (safe to call many times). */
export function startEventStore(): void {
  if (started) return;
  started = true;
  // A hidden tab stops asking; it catches up as soon as it is looked at again.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void poll();
  });
  void poll();
}

/** An event's settings, or undefined while unknown or when the server has no events. */
export const getEvent = (id: EventId): EventConfig | undefined => known[id].config;

/** The event is running, by the server's clock. */
export const isEventOn = (id: EventId): boolean => known[id].active;

/** Called whenever getEvent(id) or isEventOn(id) changes; returns the unsubscribe function. */
export function onEventChange(id: EventId, cb: () => void): () => void {
  const { listeners } = known[id];
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export const getNoel = () => getEvent("noel");
export const isNoelActive = () => isEventOn("noel");
export const onNoelChange = (cb: () => void) => onEventChange("noel", cb);

/** `events` undefined = this server has none. */
function apply(events: EventsConfig | undefined, now: number): void {
  const changed = EVENT_IDS.filter((id) => {
    const it = known[id];
    const config = events?.[id];
    const active = config !== undefined && isEventActive(config, now);
    const key = config ? JSON.stringify([config, active]) : "";
    if (key === it.key) return false;
    Object.assign(it, { config, active, key });
    return true;
  });
  // Told once all are up to date: one event's pictures may depend on the other's.
  for (const id of changed) for (const cb of [...known[id].listeners]) cb();
}

async function poll(): Promise<void> {
  if (loading) return;
  loading = true;
  clearTimeout(timer);
  let delay = EVENTS_POLL_MS;
  try {
    const res = await fetch(new URL("/events", endpoint), { cache: "no-store" });
    const json = (res.headers.get("content-type") ?? "").includes("json");
    if (res.ok && json) {
      const body = (await res.json()) as Partial<EventsPayload> | null;
      if (body?.events && typeof body.now === "number") {
        retryMs = EVENTS_POLL_MS;
        apply(sanitizeEvents(body.events), body.now);
      }
    } else if (res.ok || res.status === 404) {
      // An older server: 404, or the page itself from its catch-all route.
      apply(undefined, 0);
      delay = MAX_RETRY_MS;
    } else {
      delay = backOff();
    }
  } catch {
    // Offline or the server is restarting: keep what is shown.
    delay = backOff();
  } finally {
    loading = false;
    if (!document.hidden) timer = setTimeout(() => void poll(), delay);
  }
}

function backOff(): number {
  if (known.noel.config) return EVENTS_POLL_MS;
  retryMs = Math.min(MAX_RETRY_MS, retryMs * 2);
  return retryMs;
}
