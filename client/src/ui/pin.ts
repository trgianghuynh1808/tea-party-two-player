// Lobby side of player PINs (contract in shared/src/pin.ts): the device tokens this browser keeps, and the PIN API.
import { PIN_PATH, ROOMS_PATH, usernameKey, type PinErrorCode, type PinErrorResponse, type PinStatusResponse, type PinTokenResponse } from "@boba/shared";

const TOKEN_KEY = "boba.pinToken.";
/** Tokens the browser refused to store (storage full or off): they last as long as the page. */
const unsaved = new Map<string, string>();

/** This device's token for a name. Read each time: another tab may have got a newer one. */
export function pinToken(username: string): string | undefined {
  const key = usernameKey(username);
  return unsaved.get(key) ?? localStorage.getItem(TOKEN_KEY + key) ?? undefined;
}

function savePinToken(username: string, token: string) {
  const key = usernameKey(username);
  unsaved.delete(key);
  try {
    localStorage.setItem(TOKEN_KEY + key, token);
  } catch {
    unsaved.set(key, token);
  }
}

/** Drop a token the server no longer takes, unless another tab has replaced it meanwhile. */
function forgetPinToken(username: string, refused: string) {
  const key = usernameKey(username);
  if (unsaved.get(key) === refused) unsaved.delete(key);
  if (localStorage.getItem(TOKEN_KEY + key) === refused) localStorage.removeItem(TOKEN_KEY + key);
}

const post = (endpoint: string, path: string, body: unknown) =>
  fetch(new URL(path, endpoint), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** What a name needs before this device may play under it: nothing, its first PIN, or its PIN. */
export type PinStep = "ok" | "set" | "login";

/** Throws when the server can't be reached or can't tell now. */
export async function pinStep(endpoint: string, username: string): Promise<PinStep> {
  const sent = pinToken(username);
  const ask = async () => {
    // A server from before PINs answers 404 without a CORS header: from another origin that is a network error.
    const res = await post(endpoint, PIN_PATH.status, { username, pinToken: sent }).catch(() => undefined);
    return res?.status === 404 ? undefined : res;
  };
  let res = await ask();
  if (!res) {
    const up = await fetch(new URL(ROOMS_PATH, endpoint), { cache: "no-store" });
    if (!up.ok) throw new Error(`rooms: ${up.status}`);
    // The server is up: ask once more before taking it for an older one.
    res = await ask();
    if (!res) return "ok";
  }
  if (!res.ok) throw new Error(`pin status: ${res.status}`);
  const { hasPin, authorized }: PinStatusResponse = await res.json();
  if (sent && !(hasPin && authorized)) forgetPinToken(username, sent);
  return authorized ? (hasPin ? "ok" : "set") : "login";
}

/** `offline`: no usable answer from the server. */
export type PinAnswer = { ok: true } | ({ ok: false; error: PinErrorCode | "offline" } & Omit<PinErrorResponse, "error">);

/** Set the first PIN of a name, or sign in with it. The token is kept, also when nobody waits for the answer any more. */
export async function sendPin(endpoint: string, step: "set" | "login", username: string, pin: string): Promise<PinAnswer> {
  try {
    const res = await post(endpoint, PIN_PATH[step], { username, pin });
    const body: Partial<PinTokenResponse & PinErrorResponse> = await res.json();
    if (res.ok && body.pinToken) {
      savePinToken(username, body.pinToken);
      return { ok: true };
    }
    return { ...body, ok: false, error: body.error ?? "offline" };
  } catch {
    return { ok: false, error: "offline" };
  }
}
