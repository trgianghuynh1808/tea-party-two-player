import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Encoder } from "@colyseus/schema";
import { defineRoom, defineServer, matchMaker } from "colyseus";
import {
  MAX_PLAYERS,
  PLAYER_CHARACTER_PATH,
  getLegacyCharacter,
  normalizeUsername,
  usernameKey,
  type PlayerCharacterResponse,
  EVENT_IDS,
  PRESENCE_ROOM_NAME,
  ROOMS_PATH,
  ROOM_NAME,
  SERVER_PORT,
  type RoomMetadata,
  type RoomsResponse,
} from "@boba/shared";
import { BobaShopRoom } from "./rooms/BobaShopRoom.js";
import { PresenceRoom } from "./rooms/PresenceRoom.js";
import { endSessions, forgetRefusal, refusePlayer } from "./rooms/playerAccess.js";
import { registerAdminRoutes } from "./admin.js";
import { registerPinAdminRoutes, registerPinRoutes } from "./auth/routes.js";
import { setFashionEventSource } from "./fashion/events.js";
import { registerFashionRoutes } from "./fashion/players.js";
import { chat } from "./chat/service.js";
import { registerSocialRoutes } from "./social/routes.js";
import { flushEventsWithin, isEventRunning, loadEvents, registerEventRoutes } from "./events/EventStore.js";
import { flushAllShops } from "./shop/SharedShop.js";
import { loadCustomCatalog, registerCustomDecorRoutes } from "./customDecor.js";
import { confirmUserCharacter, loadUser, storageName } from "./persistence/ShopStore.js";

// Room state outgrew the 8 KB default encode buffer (caused "buffer overflow" lag),
// and a fully furnished room outgrew 64 KB.
Encoder.BUFFER_SIZE = 256 * 1024;

/** Stopping: how long to wait for unsaved shops, on top of the closing rooms (Render kills the process after 30 s). */
const SHUTDOWN_FLUSH_MS = 15_000;

const port = Number(process.env.PORT) || SERVER_PORT;

// Production / sharing: serve the built client (npm run build) from this same server,
// so the game and the WebSocket share one origin/port (needed for tunnels and free hosts).
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
const serveClient = existsSync(path.join(clientDist, "index.html"));
/** Static images served from client/dist (see the express.static setHeaders below). */
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

// Admin API + portal, enabled only when ADMIN_TOKEN is set (see src/admin.ts).
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(BobaShopRoom),
    // Who is online right now (invites); excluded from the /rooms lobby list, which queries ROOM_NAME only.
    [PRESENCE_ROOM_NAME]: defineRoom(PresenceRoom),
  },
  express: (app) => {
    // Liveness probe for Render (healthCheckPath in render.yaml); deployed via the GitHub Action deploy hook.
    app.get("/health", (_req, res) => {
      // RENDER_GIT_COMMIT is set by Render: shows which commit is actually running.
      res.json({ ok: true, commit: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? null });
    });
    // Lobby: rooms currently open and who's inside. Public + CORS: the client may be hosted elsewhere (GitHub Pages).
    app.get(ROOMS_PATH, async (_req, res) => {
      const rooms = await matchMaker.query({ name: ROOM_NAME });
      const now = Date.now();
      const body: RoomsResponse = {
        rooms: rooms
          .map((room) => {
            const meta = room.metadata as Partial<RoomMetadata> | undefined;
            const createdAt = room.createdAt ? new Date(room.createdAt).getTime() : now;
            return {
              id: room.roomId,
              name: meta?.name ?? "Phòng",
              hostName: meta?.hostName ?? "",
              players: meta?.players ?? [],
              maxPlayers: meta?.maxPlayers ?? MAX_PLAYERS,
              createdAt: Number.isFinite(createdAt) ? createdAt : now,
            };
          })
          .sort((a, b) => b.createdAt - a.createdAt), // newest first
        now,
      };
      res.set("Access-Control-Allow-Origin", "*").set("Cache-Control", "no-store").json(body);
    });
    app.use(PLAYER_CHARACTER_PATH, (_req, res, next) => {
      res.set({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store" });
      next();
    });
    app.options(PLAYER_CHARACTER_PATH, (_req, res) => res.sendStatus(204));
    app.get(PLAYER_CHARACTER_PATH, async (req, res) => {
      const name = normalizeUsername(req.query.username);
      if (!name) return res.sendStatus(400);
      try {
        const user = await loadUser(usernameKey(name));
        res.json({ characterId: user?.characterId ?? null } satisfies PlayerCharacterResponse);
      } catch {
        res.sendStatus(503);
      }
    });
    app.post(PLAYER_CHARACTER_PATH, express.json(), async (req, res) => {
      const name = normalizeUsername(req.body?.username);
      const character = getLegacyCharacter(req.body?.characterId);
      if (!name || !character) return res.sendStatus(400);
      try {
        if (await refusePlayer(res, usernameKey(name), req.body.pinToken)) return;
        const characterId = await confirmUserCharacter(name, usernameKey(name), character.id);
        res.json({ characterId } satisfies PlayerCharacterResponse);
      } catch {
        res.sendStatus(503);
      }
    });
    registerFashionRoutes(app);
    registerSocialRoutes(app);
    registerPinRoutes(app, endSessions);
    registerAdminRoutes(app);
    registerPinAdminRoutes(app, forgetRefusal); // after registerAdminRoutes: behind its ADMIN_TOKEN check
    registerEventRoutes(app);
    // Public custom-furniture catalog + artwork PNGs (fetched by the client on page load).
    registerCustomDecorRoutes(app);
    // The admin portal page (HTML, no build step): free to load, the token is entered inside.
    app.get("/portal", (_req, res) => {
      res.sendFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../portal/index.html"));
    });
    // Same boba-cup icon as the game (client/public/favicon.svg), copied into server/portal so the
    // portal does not depend on the client build.
    app.get("/portal/favicon.svg", (_req, res) => {
      res.sendFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../portal/favicon.svg"));
    });
    // Game artwork keeps its file name (no content hash), so only a short cache: a revisit skips ~500 image downloads.
    if (serveClient)
      app.use(
        express.static(clientDist, {
          setHeaders: (res, filePath) => {
            if (IMAGE_EXT.test(filePath)) res.setHeader("Cache-Control", "public, max-age=3600");
          },
        }),
      );
  },
});

// Portal-added custom furniture must be in the catalog before any shop opens: shop saves drop
// pieces whose kind is missing from the catalog, so this finishes before the server listens.
const customDecors = await loadCustomCatalog();
await loadEvents();
// Christmas clothes are on sale only while the event runs.
setFashionEventSource((id) => isEventRunning(id));

// Runs once every room is closed: shops and private messages still waiting for storage (or changed by the admin API) get a last chance.
server.onShutdown(async () => {
  await Promise.all([flushAllShops(SHUTDOWN_FLUSH_MS), flushEventsWithin(SHUTDOWN_FLUSH_MS), chat.store.flushWithin(SHUTDOWN_FLUSH_MS)]);
});

server.listen(port);
console.log(`[BobaShop] Colyseus server listening on ws://localhost:${port}`);
console.log(`[BobaShop] Saving users + shops to ${storageName}`);
console.log(`[BobaShop] Admin API ${ADMIN_TOKEN ? "enabled" : "disabled (set ADMIN_TOKEN to enable)"}`);
console.log(`[BobaShop] Custom furniture from the portal: ${customDecors} piece(s)`);
console.log(`[BobaShop] Events running: ${EVENT_IDS.filter((id) => isEventRunning(id)).join(", ") || "none"}`);
if (serveClient) console.log(`[BobaShop] Serving client from ${clientDist} → http://localhost:${port}`);
