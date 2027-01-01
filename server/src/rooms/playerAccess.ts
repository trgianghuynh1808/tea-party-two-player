import { ServerError } from "colyseus";
import type { Response } from "express";
import { PIN_ERROR_STATUS, PinJoinError, type PinErrorResponse } from "@boba/shared";
import { pinAccess } from "../auth/service.js";
import type { PinAccess } from "../auth/PinService.js";

/**
 * The PIN check at every way in: rooms (requirePlayer, then stillAllowed once they are in) and HTTP writes (refusePlayer).
 * Everything after the join goes by the name of the session, never by a name a client sends.
 */

/** Username key -> how often its sessions were ended since the server started. */
const endings = new Map<string, number>();
const closers: ((key: string) => void)[] = [];

/**
 * Names with a PIN asked for without a token -> until when that is refused without reading storage. A page from before
 * PINs tries to join the presence room every 5 s for as long as it is open, and storage is paid per command.
 */
const refused = new Map<string, number>();
const REFUSED_MS = 60_000;
const MAX_REFUSED = 1000;

async function check(key: string, pinToken: unknown): Promise<PinAccess> {
  const hasToken = typeof pinToken === "string" && pinToken !== "";
  if (!hasToken && (refused.get(key) ?? 0) > Date.now()) return "pin_required";
  const access = await pinAccess(key, pinToken);
  if (access === "pin_required" && !hasToken) {
    if (refused.size >= MAX_REFUSED) refused.clear();
    refused.set(key, Date.now() + REFUSED_MS);
  }
  return access;
}

const pinRequired = (name: string) => new ServerError(PinJoinError.PIN_REQUIRED, `Tên “${name}” đã đặt mã PIN. Bạn tải lại trang rồi nhập mã PIN để vào nhé`);

/** Throws unless whoever sent `pinToken` may act as this player. Keep the answer for stillAllowed. */
export async function requirePlayer(name: string, key: string, pinToken: unknown): Promise<number> {
  const pass = endings.get(key) ?? 0;
  const access = await check(key, pinToken);
  if (access === "pin_required") throw pinRequired(name);
  if (access === "pin_unavailable") throw new ServerError(PinJoinError.PIN_UNAVAILABLE, "Không kiểm tra được mã PIN, thử lại sau nhé");
  return pass;
}

/** Throws when a PIN was set between requirePlayer and now. Call it where nothing awaits before the player is in. */
export function stillAllowed(name: string, key: string, pass: number): void {
  if (pass !== (endings.get(key) ?? 0)) throw pinRequired(name);
}

/** HTTP: answers 401 / 503 and returns true unless whoever sent `pinToken` may act as this player. */
export async function refusePlayer(res: Response, key: string, pinToken: unknown): Promise<boolean> {
  const access = await check(key, pinToken);
  if (access === "ok") return false;
  res.status(PIN_ERROR_STATUS[access]).json({ error: access } satisfies PinErrorResponse);
  return true;
}

/** A room that keeps players registers how to put out the sessions of a name. */
export function onSessionsEnd(close: (key: string) => void): void {
  closers.push(close);
}

/** The name just got a PIN: every session it has is from before, so it may be someone else's. */
export function endSessions(key: string): void {
  endings.set(key, (endings.get(key) ?? 0) + 1);
  for (const close of closers) close(key);
}

/** The name has no PIN any more. */
export function forgetRefusal(key: string): void {
  refused.delete(key);
}
