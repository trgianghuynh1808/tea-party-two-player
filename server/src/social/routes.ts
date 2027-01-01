import type { Application, Response } from "express";
import {
  LEADERBOARD_PATH,
  PLAYERS_PAGE,
  PLAYERS_PAGE_MAX,
  PLAYERS_PATH,
  USERNAME_MAX,
  normalizeUsername,
  usernameKey,
  type LeaderboardResponse,
  type PlayersResponse,
} from "@boba/shared";
import { isOnline } from "../rooms/PresenceRoom.js";
import { leaderboardResponse } from "./leaderboard.js";
import { playerIndex } from "./service.js";

/** A whole number from a query string, kept inside [min, max]. */
function whole(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === "string" && raw.trim() ? Math.floor(Number(raw)) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const keyOf = (raw: unknown): string | undefined => {
  const name = normalizeUsername(raw);
  return name && usernameKey(name);
};

/** Public and answered from memory (PlayerIndex). CORS: the client may be hosted elsewhere. */
export function registerSocialRoutes(app: Application): void {
  const answer = async (res: Response, body: () => LeaderboardResponse | PlayersResponse) => {
    res.set("Access-Control-Allow-Origin", "*").set("Cache-Control", "no-store");
    try {
      await playerIndex.ready();
      res.json(body());
    } catch {
      res.sendStatus(503); // logged by the index
    }
  };
  app.get(LEADERBOARD_PATH, (req, res) =>
    answer(res, () => leaderboardResponse(playerIndex.rankings(), (key) => playerIndex.card(key)!, keyOf(req.query.username))),
  );
  app.get(PLAYERS_PATH, (req, res) =>
    answer(res, () =>
      playerIndex.page({
        search: typeof req.query.q === "string" ? req.query.q.slice(0, USERNAME_MAX * 4) : "",
        offset: whole(req.query.offset, 0, 0, 1_000_000),
        limit: whole(req.query.limit, PLAYERS_PAGE, 1, PLAYERS_PAGE_MAX),
        without: keyOf(req.query.username),
        isOnline,
      }),
    ),
  );
}
