# AGENTS.md

Guidelines for coding agents working in this repo.

## Project Overview

- Online co-op boba tea shop game ("Tiệm Trà Be Ngọc Giang"). Players pick a username, join a room (max 5), and run timed shifts together: brewing drinks at stations, passing cups over shared counters, serving customers; shift earnings are split between the players in the room. They can also fish at the pond, live in the host's houses, tend the host's vegetable garden next to it and visit the host's livestock farm, which lives on the garden's crops.
- npm workspaces monorepo, Node >= 22 (`.nvmrc` pins 24, the version production runs):
  - `client/` — Vite + TypeScript + Phaser 3.90 (fixed 960x600 world, DOM overlay UI).
  - `server/` — Node + TypeScript + Colyseus 0.18 + Express.
  - `shared/` (`@boba/shared`) — constants, menu, interaction rules, Colyseus schema used by both sides.

## Architecture

- Transport: Colyseus WebSocket rooms (client uses `@colyseus/sdk`): `BobaShopRoom` (the game, `ROOM_NAME`) and `PresenceRoom` (`PRESENCE_ROOM_NAME`, one shared never-disposed room every named client joins; tracks who is online and pushes invites and join requests). HTTP on the same server: `GET /rooms` (game rooms only, CORS), `GET /health`, `GET /custom-decor` and `/custom-decor/<kind>.png` (portal furniture, CORS `*`), `GET /events` (seasonal event config, CORS `*`), `GET`/`POST /player-fashion` (has this name a character, create it; CORS `*`), `GET /leaderboard` and `GET /players` (CORS `*`), admin API `/admin/users/...`, `/admin/custom-decor...` and `/admin/events...` (only when `ADMIN_TOKEN` is set). Production serves `client/dist` from the same origin.
- Ports: server 2567 (`SERVER_PORT` in `shared/src/index.ts`, override with `PORT`); client dev 5173 (`VITE_SERVER_URL` points the client at another server).
- `BobaShopRoom` (`server/src/rooms/BobaShopRoom.ts`) holds the Colyseus schema state (players incl. a progression mirror, stations, decorations, orders, shift phase, fishing, mirrored `FarmState` and `LivestockState`, the host's up to 4 houses in `HousesState`, the running mini game `MiniGameState`) plus room-internal maps (move budgets, timers, fish simulation, 1 s farm tick, invite tokens, join requests with a 60 s expiry). Max `MAX_PLAYERS` (5) players, but `SMALL_ROOM_PLAYERS` (2) while somebody's client didn't announce `JoinOptions.bigRoom` (`roomLimit`, shown as `state.maxPlayers`); each has the lowest free `colorIndex` (ring color, spawn points). 2-minute reconnect grace. Rooms are private: `onAuth` needs a valid `inviteToken` unless the joiner is the host, still holds a seat, or `DEBUG_WARP=1`. Everyone may buy (own wallet), move, turn and sell decorations; sell refunds go to the host.
- Invites: host `invite_player` → token (2-minute expiry) pushed through `PresenceRoom` (`ServerEvents.Invite` / `InviteResult`). A lobby `request_join` goes through `PresenceRoom` to the host (`ServerEvents.JoinRequest`); the host's `respond_join` pushes an auto-accepted invite (`InvitePayload.auto`) or `JoinRequestResult ok:false`. When an asker gets in another way, `ServerEvents.JoinRequestGone` removes their request from the host's popup.
- `PresenceRoom` (`server/src/rooms/PresenceRoom.ts`): no schema; module registry `online` (username key → newest client) with `sendInvite` / `sendToPlayer` / `onlineNames()`; broadcasts `OnlinePlayer[]` on join/leave and `list_online`. Cross-room lookups use callbacks (`registerJoinRequestHandler`, `registerSeatLookup`) to avoid import cycles.
- Leaderboard and friends: contract in `shared/src/social.ts`, server in `server/src/social/` (`PlayerIndex` in memory, `GET /leaderboard`, `GET /players`, `FriendStore`), client in `client/src/ui/` (`LeaderboardPanel`, `FriendsPanel`, `friendsLink.ts`). Friends run over `PresenceRoom`; the client sends `friend_request` only after `social_ready` on that same connection.
- Seasonal events (`noel`, `tet`): contract in `shared/src/events.ts`, config in `server/src/events/EventStore.ts` (one event on at a time, or none: Tet by default, chosen in the portal; `onlyEvent`), visuals in `client/src/noel/` and `client/src/tet/`. Clients poll `GET /events` for the visuals; the menu, furniture sale and gift boxes follow `state.noelParts` / `state.tetParts` (`server/src/noelExtras/`). The money gift (Noel only, `hasMoneyGift`) is pushed by the room (`event_gift` / `event_gift_seen`) only to clients that joined with `JoinOptions.eventGifts`.
- Chat: contract in `shared/src/chat.ts`, server in `server/src/chat/` (`ChatService` rules, `ChatStore` private messages), client in `client/src/ui/` (`chatLink.ts`, `ChatPanel`, `ChatBubbles`, `chat.css`). It runs over `PresenceRoom`; the client sends `chat_request` only after `chat_ready` on that same connection. Texts are shown with `textContent` only.
- Map: places and landing spots in `shared/src/mapPlaces.ts`, client in `client/src/ui/map/`. A client asks with `map_travel` `{ id }` (a place, never a position), only while `state.mapTravel`; the room checks it and answers every one with `map_travel_result`.
- Mini games: clients simulate their own player and send `minigame_report` some 30 times a second; the room checks it, passes it on to the friend at once as `minigame_friend` and referees (`server/src/minigame/MiniGames.ts`). A change that breaks playing with the version before raises `MINIGAME_PROTOCOL` (`shared/src/minigame.ts`). The 6 levels are data in `shared/src/minigameLevels.ts`; level ids are saved with the host's best times (`climbBest`): never rename or remove one.
- Per-feature details (characters and fashion, carry/cradle/hug/kiss, weather, lights, pets, umbrella, loading, staff/chef NPCs, `SharedShop`, messages, fishing, garden, birds, livestock farm, mini games) and the full Codebase Map live in `docs/ARCHITECTURE.md`. Read the part for the area you are changing before editing it.


## Commands

```bash
npm install          # install all workspaces
npm run dev          # server (2567) + client (5173) via concurrently
npm run dev:server   # server only
npm run dev:client   # client only
npm run typecheck    # tsc --noEmit: server, then client (no separate script for shared; it is checked via those imports)
npm run build        # build client (tsc --noEmit + vite build)
npm start            # start the server only (serves client/dist if built)
EVENTS_DEFAULT=off npm run dev   # events off while no config is saved; EVENTS_RECORD=<name> keeps the config in its own record
npm run test:unit    # pure unit tests (node --test + tsx) in unit-tests/: no browser, no server
npx playwright test  # e2e tests on dedicated ports (server 2568, client 5174); never reuses dev servers
```

`npm run serve` = build + start single-origin production server on 2567. Deployment: `render.yaml` (Render blueprint, game server) and `vercel.json` (Vercel, static client; set `VITE_SERVER_URL` to the Render URL).

## Code Conventions

- TypeScript strict, ES2022, ESM (`"type": "module"`); double quotes, semicolons, 2-space indent; comments in English, player-facing UI text in Vietnamese.
- Asset URLs must be relative to the app base, never start with `/`: the client is hosted on Vercel at the domain root, but `BASE_PATH` may serve it under a sub-path, where `"/assets/x.png"` would resolve to the domain root and 404 (keep paths relative so both work). Write `"assets/x.png"` (Phaser `load.*` resolves it against the page) and prefix `import.meta.env.BASE_URL` in DOM code (`img.src`, CSS `url()`), as `OrdersPanel` and `RecipeGuide` do. Same for `fetch` of static files like `version.json`. Server routes (`/rooms`, `/health`) go to `VITE_SERVER_URL`, not the base. Local e2e cannot catch this, so grep new paths for a leading `/`.
- Notches and the home bar: use `var(--safe-left)` etc. (`style.css`), never `env(safe-area-inset-*)` in the game's CSS: the variables are swapped while the page is turned (`body.force-landscape`).
- The service worker (`client/public/sw.js`) must never answer a request or cache: the version check relies on every load coming from the network.
- Game rules and constants live in `shared/` so server and client agree: the server applies them, the client previews them. Do not duplicate constants in client/server.
- There is one build button (`#build-btn`, "Xây"/"Xong"). In the yard and the garden it runs Build (`BuildController`, `BuildPanel`, state in `state.tiles`), in the tea shop, the restaurant and the houses it runs Decorate (`DecorController`, `DecorPanel`, state in `state.decorations`); it is off at the pond, in the livestock farm and in mini games. The garden shares the yard's `state.tiles` with the 40px grid extended over the FARM box by negative rows (`cx` 105..128, `cy` -25..-11, see `isFarmCell`); `canBuildCell` refuses cells touching the lands, worker house, bird nest, exit mat and entry point (`FARM_NO_BUILD_RECTS`). Both must behave the same way: the same gestures to select, move, rotate (R and the ⟳ button, ⟳ badge), sell (🗑, Delete) and deselect (Esc, clicking an empty cell; with a tool picked Esc gives up the drag, or else drops the tool), and no tool is picked by default. One-cell furniture (`decor_<kind>`) is dragged from the Build panel like from the Decorate catalog (window event `build-palette-drag`); floors, walls, fences, doors and the eraser stay pick-a-tool. Changing one side requires changing the other, or recording the reason in `HANDOFF.md`. Exception: pieces that don't map to one yard cell (rugs, wall art) are decorate-only — `BUILD_TILES` only takes catalog pieces with `layer === "object"`.
- Partition walls inside the houses are neither tiles nor decorations: `state.houses.walls` (`houseWallKey` -> kind), every rule in `shared/src/houseWalls.ts` (`planHouseWalls` is both the server's check and the client's preview), drawn by `HouseWallView`, built with `HouseWallBuilder` and the "Tường ngăn" group of `DecorPanel` with the yard's gestures (pick a tool, drag). They exist only while `state.houses.wallsOn` (every client announced `JoinOptions.houseWalls`). Kinds are saved: never rename or remove one. Their art is CC BY-SA 3.0: changed versions keep that licence and stay listed in `CREDITS.md`.
- The host's houses are read through `housesOf(state)` (never `state.house` alone: it is only the first one, for older clients) and rooms through `houseRoomAt` / `houseRoom` / `decorRoomAt(p, houses)`: a room's size depends on the house, and `state.houses.rooms` can change while people are inside. Compare places with `samePlace`, not only `areaOf`. A position with `y` below the yard's top edge can be in a house room: ask `areaOf` / `isInYard`.
- Decorating the host's shop splits like building: everyone in the room may buy and place new pieces (paid from their own wallet via `SharedShop.buy(..., payer)`) and move, turn or sell placed pieces (sell refunds go to the host's wallet). Guests still only build new pieces on empty cells.
- Only pieces with `rotation: "views"` and artwork for all 4 facings (`front`/`left`/`back`/`right`) can turn (⟳ badge, R, ⟳ Xoay) in both modes; every other piece (one image, rugs, outdoor props, portal custom furniture) is fixed at facing 0 — `rotationCount` / `buildRotationCount` in `shared/`.
- Spending prices (furniture, build tiles, rods, garden land, workers, birds, barns, feed mill, young animals) are multiplied by `PRICE_SCALE` through `scaled()` in `shared/src/pricing.ts` (default 10, server env `PRICE_SCALE`, client `VITE_PRICE_SCALE`); earnings (drinks, tips, fish, crop sales, animals and their products) are never scaled. Playwright runs at scale 1 (set in `playwright.config.ts`).
- Every amount of money a player or admin reads goes through `shared/src/money.ts`, also in texts the server sends: `formatMoney` (`$9,999`, from 10,000 on `$12.5K` / `$1.25M` / `$2.4B`, rounded down) for balances and totals; `formatPrice` for every listed price (catalogs, shops, cards, titles, buy buttons): short like `formatMoney`, but whole when shortening would drop digits (`$50K`, `$12,550`); `formatMoneyFull` (every digit) only for questions to confirm, money just received (`Đã bán hết kho: +$12,345`, tips, gifts, a shift's share), "Còn thiếu" / "Không đủ tiền", and what comes back or differs (refunds, sale offers, the cost label while dragging, house swaps). In the DOM a balance uses `setMoney` (`client/src/ui/money.ts`: hover or tap shows every digit) and a price `setPrice` / `priceTitle` (hover). Never write `$${n}`. Display only: saves, messages and rules keep plain integers. The portal page has no build step and holds a copy between `money:start` and `money:end`; `unit-tests/money.test.ts` scans the code and `unit-tests/portal-money.test.ts` keeps the copy equal, so change both together.
- Event visuals stay in `client/src/noel/` and `client/src/tet/`; scenes and panels only call into it. They must not collide, block building or outlive the switch: everything goes away when the event is turned off. Adding or changing an event: cover every row of `docs/EVENT_CHECKLIST.md`.
- `BobaShopState` ends with `house`, `livestock`, `minigame`, `houses`, `tetParts`, `mapTravel`, `maxPlayers`, in this order (`unit-tests/livestock-state.test.ts` checks it): clients and servers of different versions match fields by position. A new field goes after the last one, and into the test.
- Client and server deploy separately (Vercel, Render) and can differ for a few minutes: never send a message type the other side may not know (Colyseus drops a client that sends an unknown one). Announce new client abilities in `JoinOptions`, which older servers ignore.
- Never trust the client: validate moves/interactions server-side (`planInteraction`, move budgets in `BobaShopRoom`). In a mini game each client moves its own player and reports it; `MiniGames.report` drops or undoes what is impossible, and the server alone decides rope, spikes, saws, gates, checkpoints, finish and clock.
- Per-username persistent state goes through `SharedShop`; live room state stays in the Colyseus schema (`shared/src/schema.ts`).
- People are drawn only through `client/src/fashion/` from a `Look`; every item must exist for both builds and every pose. New clothes go into `client/assets-src/fashion/` (`CONTRACT.md`, `tools/build.py` with Pillow 12, then `--check`) and `shared/src/fashionCatalog.ts`, never as a hand-made sheet. Ids in the catalog and in `LEGACY_CHARACTERS` are stored in saves: never remove or rename one.
- Asset URLs in `shared/` (sprite `sheet`, images) are relative (`assets/...`, no leading `/`): the client may be served under a sub-path (`BASE_PATH`). Build absolute URLs on the client with `import.meta.env.BASE_URL`.

## Testing Rules

- After each coding step, run `npm run typecheck` and only the specs the step names (`npx playwright test tests/<file>.spec.ts -g "T1"`). Never run the whole suite (`npx playwright test` with no spec files): run only the specs for the feature you changed. Playwright starts its own servers on dedicated ports (`tests/ports.ts`: server 2568, client 5174) with `reuseExistingServer: false`, so tests never touch a running dev server on 2567/5173.
- Pure rules (server/shared logic with no browser or running server) get unit tests in `unit-tests/` (e.g. `unit-tests/farm-cells.test.ts`), run with `npm run test:unit`. Playwright is only for flows that need a browser or two sessions.
- When tests fail, read `test-results/results.json` first (the JSON reporter writes it).
- Report every planned test case (T1, T2...) as PASS / FAIL / not written yet, not just an overall result.
- Only use `playwright-cli` (interactive browser tool, separate from `@playwright/test`) when the failure is visual and `results.json` is not enough, or when the reviewer verifies the UI.
- After any browser testing, clean up: close the browser, delete `.playwright-mcp/` if present, and stop any dev server you started.
- Tests with several players: use a separate browser context for each inside the same test (5 at once: `tests/five-players.spec.ts`); the config runs spec FILES in parallel (`workers` = 2, override with `E2E_WORKERS`) but tests inside one file in order, so keep each test self-contained: its own room, a unique username, no reliance on another file or on a fixed room/username. Use `E2E_WORKERS=1` to reproduce an order-dependent failure.
- Use unique usernames per test run (e.g. `p1-${Date.now()}`), because shops are persisted per username in `server/data/`.
- Tests must not depend on or modify production data. Locally there are no Upstash env vars, so persistence goes to JSON files in `server/data/`.
- The e2e server runs with events off (`EVENTS_DEFAULT=off`, record `e2e`). Tests that switch an event on, or restart the server, run their own server and client (`tests/ownServer.ts`): gift money and snow would reach spec files running at the same time.
- Use `window.__GAME__` (exposed by `client/src/testHook.ts` under `?test=1`: `state`, `send`, render hooks) to read state and drive messages. Use test-only messages (`debug_order`, `debug_warp`, ...) to skip random waits, not real gameplay.

## Workflow Rules

- Work follows `PLAN.md` (plan), `HANDOFF.md` (implementation report) and `REVIEW.md` (review), all in the repo root and git-ignored. See `.claude/PROJECT_NOTES.md`.
- Only modify files named in the task's `files:`. If another file must change, record the reason in `HANDOFF.md` ("Lệch kế hoạch").
- Do not commit, push or merge until the user says "duyệt"; the ship step does it.
- The reviewer verifies the feature in a real browser with `playwright-cli` (open `http://localhost:5173/?test=1`, two sessions for 2-player features) and must not change game code.

## Documentation Rules

After finishing anything new (feature, gameplay or behavior change, control, protocol/message, env var, script, folder or dependency change), double-check the docs and update whatever is now out of date, in the same task:
- `README.md`: Run, Gameplay, Controls, Mobile, Play online, Dev options, Decorating & saving. Compare it against the code, not against memory.
- `AGENTS.md`: Architecture, Commands, Code Conventions. `docs/ARCHITECTURE.md`: feature notes and Codebase Map.
- Remove statements that are no longer true instead of adding a note next to them.
- If nothing needs changing, say so in `HANDOFF.md` (e.g. "Docs checked: no change needed").
