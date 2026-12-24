import {
  EVENTS_POLL_MS,
  SERVER_PORT,
  isEventActive,
  sanitizeEvents,
  type EventConfig,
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
let noel: EventConfig | undefined;
let active = false;
let shownKey = "";
const listeners = new Set<() => void>();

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

/** The Noel settings, or undefined while unknown or when the server has no events. */
export function getNoel(): EventConfig | undefined {
  return noel;
}

/** Noel is running, by the server's clock. */
export function isNoelActive(): boolean {
  return active;
}

/** Called whenever getNoel() or isNoelActive() changes; returns the unsubscribe function. */
export function onNoelChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function apply(next: EventConfig | undefined, now: number): void {
  const nextActive = next !== undefined && isEventActive(next, now);
  const key = next ? JSON.stringify([next, nextActive]) : "";
  if (key === shownKey) return;
  shownKey = key;
  noel = next;
  active = nextActive;
  for (const cb of [...listeners]) cb();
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
        apply(sanitizeEvents(body.events).noel, body.now);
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
  if (noel) return EVENTS_POLL_MS;
  retryMs = Math.min(MAX_RETRY_MS, retryMs * 2);
  return retryMs;
}
