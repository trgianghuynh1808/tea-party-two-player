import express, { type Application, type NextFunction, type Request, type Response } from "express";
import {
  PIN_ERROR_STATUS,
  PIN_PATH,
  isPin,
  normalizeUsername,
  usernameKey,
  type PinErrorCode,
  type PinErrorResponse,
  type PinStatusResponse,
  type PinTokenResponse,
} from "@boba/shared";
import { clientAddress } from "./address.js";
import type { PinLoginResult, PinSetResult } from "./PinService.js";
import { pins } from "./service.js";

const PREFIX = "/player-pin";

function refuse(res: Response, error: PinErrorCode, more: Omit<PinErrorResponse, "error"> = {}): void {
  res.status(PIN_ERROR_STATUS[error]).json({ error, ...more } satisfies PinErrorResponse);
}

/**
 * The PIN API of the lobby (contract in shared/src/pin.ts). CORS: the client is hosted elsewhere.
 * `onSet`: a name just got its first PIN. Called before the answer, so a join with the new token comes after it.
 */
export function registerPinRoutes(app: Application, onSet: (key: string) => void): void {
  app.use(PREFIX, (_req, res, next) => {
    res.set({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store",
    });
    next();
  });
  app.options(Object.values(PIN_PATH), (_req, res) => void res.sendStatus(204));
  app.use(PREFIX, express.json({ limit: "4kb" }));

  app.post(PIN_PATH.status, async (req, res) => {
    const name = normalizeUsername(req.body?.username);
    if (!name) return refuse(res, "bad_name");
    try {
      res.json((await pins.status(usernameKey(name), req.body.pinToken)) satisfies PinStatusResponse);
    } catch (err) {
      console.error("[pin] can't read a player", err);
      refuse(res, "pin_unavailable");
    }
  });

  const tokenRoute = (path: string, run: (key: string, pin: string, address: string) => Promise<PinSetResult | PinLoginResult>) =>
    app.post(path, async (req, res) => {
      const name = normalizeUsername(req.body?.username);
      if (!name) return refuse(res, "bad_name");
      if (!isPin(req.body.pin)) return refuse(res, "bad_pin");
      try {
        const result = await run(usernameKey(name), req.body.pin, clientAddress(req));
        if (result.ok) return void res.json({ pinToken: result.token } satisfies PinTokenResponse);
        const { ok: _ok, error, ...more } = result;
        refuse(res, error, more);
      } catch (err) {
        console.error(`[pin] ${path} failed`, err);
        refuse(res, "pin_unavailable");
      }
    });
  tokenRoute(PIN_PATH.set, async (key, pin, address) => {
    const result = await pins.set(key, pin, address);
    if (result.ok) onSet(key);
    return result;
  });
  tokenRoute(PIN_PATH.login, (key, pin, address) => pins.login(key, pin, address));

  // A body that can't be read. Express would log it, and a JSON error quotes the text: that may be a PIN.
  app.use(PREFIX, (_err: unknown, _req: Request, res: Response, _next: NextFunction) => refuse(res, "bad_request"));
}

/**
 * Admin, for a player who forgot their PIN. Must be registered after registerAdminRoutes: its guard on /admin checks
 * ADMIN_TOKEN for these too (401, or 404 while it is not set). The name needs no user record.
 * - GET    /admin/users/:name/pin -> { name, hasPin, createdAt, lockedMs } (lockedMs > 0: locked after wrong tries)
 * - DELETE /admin/users/:name/pin -> { ok, name }: removes the PIN and the lock, ends every device token; whoever signs in
 *   next may set a new one. Who is playing goes on until then: setting a PIN ends the sessions from before it
 */
export function registerPinAdminRoutes(app: Application, onReset: (key: string) => void): void {
  const route = app.route("/admin/users/:name/pin");
  route.get(async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      res.json({ name, ...(await pins.describe(usernameKey(name))) });
    } catch (err) {
      console.error("[admin] read PIN state failed", err);
      res.status(500).json({ error: String(err) });
    }
  });
  route.delete(async (req, res) => {
    const name = normalizeUsername(req.params.name);
    if (!name) return void res.status(400).json({ error: "bad name" });
    try {
      await pins.reset(usernameKey(name));
      onReset(usernameKey(name));
      console.log(`[admin] reset the PIN of ${name}`);
      res.json({ ok: true, name });
    } catch (err) {
      console.error("[admin] reset PIN failed", err);
      res.status(500).json({ error: String(err) });
    }
  });
}
