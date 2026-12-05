# AGENTS.md

Guidelines for coding agents working in this repo.

## Project Overview

- 2-player online co-op boba tea shop game ("Tiệm Trà Be Ngọc Giang"). Players pick a username, join a room (max 2), and run timed shifts together: brewing drinks at stations, passing cups over shared counters, serving customers; shift earnings are split between both players. They can also fish at the pond and tend the host's vegetable garden next to it.
- npm workspaces monorepo, Node >= 20:
  - `client/` — Vite + TypeScript + Phaser 3.90 (fixed 960x600 world, DOM overlay UI).
  - `server/` — Node + TypeScript + Colyseus 0.18 + Express.
  - `shared/` (`@boba/shared`) — constants, menu, interaction rules, Colyseus schema used by both sides.

## Architecture

- Transport: Colyseus WebSocket rooms (client uses `@colyseus/sdk`): `BobaShopRoom` (the game, `ROOM_NAME`) and `PresenceRoom` (`PRESENCE_ROOM_NAME`, one shared never-disposed room every named client joins; tracks who is online and pushes invites and join requests). HTTP on the same server: `GET /rooms` (game rooms only, CORS), `GET /health`, `GET /custom-decor` and `/custom-decor/<kind>.png` (portal furniture, CORS `*`), admin API `/admin/users/...` and `/admin/custom-decor...` (only when `ADMIN_TOKEN` is set). Production serves `client/dist` from the same origin.
- Ports: server 2567 (`SERVER_PORT` in `shared/src/index.ts`, override with `PORT`); client dev 5173 (`VITE_SERVER_URL` points the client at another server).
- `BobaShopRoom` (`server/src/rooms/BobaShopRoom.ts`) holds the Colyseus schema state (players incl. a progression mirror, stations, decorations, orders, shift phase, fishing, mirrored `FarmState`) plus room-internal maps (move budgets, timers, fish simulation, 1 s farm tick, invite tokens, join requests with a 60 s expiry). Max 2 players, 2-minute reconnect grace. Rooms are private: `onAuth` needs a valid `inviteToken` unless the joiner is the host, still holds a seat, or `DEBUG_WARP=1`. Both players may buy (own wallet), move, turn and sell decorations; sell refunds go to the host.
- Invites: host `invite_player` → token (2-minute expiry) pushed through `PresenceRoom` (`ServerEvents.Invite` / `InviteResult`). A lobby `request_join` goes through `PresenceRoom` to the host (`ServerEvents.JoinRequest`); the host's `respond_join` pushes an auto-accepted invite (`InvitePayload.auto`) or `JoinRequestResult ok:false`.
- `PresenceRoom` (`server/src/rooms/PresenceRoom.ts`): no schema; module registry `online` (username key → newest client) with `sendInvite` / `sendToPlayer` / `onlineNames()`; broadcasts `OnlinePlayer[]` on join/leave and `list_online`. Cross-room lookups use callbacks (`registerJoinRequestHandler`, `registerSeatLookup`) to avoid import cycles.
- `SharedShop` (`server/src/shop/SharedShop.ts`): per-username shop (money, furniture, caught-species log, garden `farm`, progression EXP/turns/`earnedMoney`), one cached instance per username (`openShop` / `shopOf`), persisted by `ShopStore` (Upstash Redis when env vars are set, else JSON in `server/data/`). `runFarmAction` advances the garden to now and applies one validated action; `tickFarm` catches up on restore and on the room tick.
- Messages (`Messages` in `shared/src/index.ts`): `position` (every 50 ms), `interact`, `use_door`, `buy_decoration`, `move_decoration`, `sell_decoration`, `build_tiles`, `move_tile`, `sell_tile`, `start_shift`, `leave_bed`, `leave_seat`, fishing (`start_fishing`, `cast`, `reel`, `retract`, `upgrade_rod`), `farm_action`, invites (`invite_player` host-only, `list_online`, `request_join`, `respond_join`). `farm_action` (payload `FarmAction`, narrowed by `parseFarmAction`) is accepted only from a player in `areaOf(...) === "farm"`; tending is open to both, transactions are host-only; a successful till/sow/water/harvest also broadcasts `ServerEvents.FarmToolUsed`. `debug_warp`, `debug_reel_mode` and `debug_spawn_mermaid` exist only when `DEBUG_WARP=1`. The server validates with the same `planInteraction` rules the client previews with (`shared/src/interaction.ts`).
- Fishing is simulated server-side in `updateFishing` (60 Hz); reel difficulty is tuned in `shared/src/fishing.ts` (`reelDifficulty`) and simulated in `updateHookReel`. `start_fishing` from outside the pond warps to `POND_ENTRY_SPAWN` first. `FISH_SECONDS` overrides the 10-minute session; `FISH_TEST=1` makes every fish a Cá rô that always bites. The VIP mermaid (`nang_tien_ca`) and merman (`chang_tien_ca`, $3000) (tier `vip`, weight 0, not in the random pool; listed in `VIP_FISH`, with an optional `emoji`) are scheduled by the server (`scheduleMermaid`, 50–100 s, stays 40 s, never scheduled under FISH_TEST); `spawnMermaid(x?, y?, species?)` picks a random VIP and is skipped while a VIP is in the pond; `debug_spawn_mermaid` takes an optional `{ species }` (a `vip` id, default `nang_tien_ca`); the client keeps per-species swim strips in `PondView` (`VIP_SPRITES`); a hook that touches a VIP always bites and starts the beat duet (`startDuet`/`updateHookDuet`, state in `Player.duet*`) instead of the reel zone; `landFish` does not respawn a fish for a VIP.
- Garden rules are pure (`server/src/shop/Farm.ts`): `applyFarmAction` validates before mutating; `advanceFarm` replays absolute deadlines (phases → pests → workers → bird, capped per call) and records `processedAt` so offline time is neither lost nor double counted. Worker trip: `workAt = departAt + 4000`, `returnAt = workAt + 5800`, next check at `returnAt + 2000`; `FARM_WORKER_ACT_SECONDS` (6 s) applies to the first check after hiring and to retries; existing trips keep their saved milestones. Hiring (`hire_worker { appearance }`, host-only) adds one general worker with the chosen look, up to `FARM_WORKER_MAX = 6` for the whole garden, $150 each. A free worker runs `pickWorkerJob(save, worker)`: it walks `FARM_WORKER_JOB_ORDER` (harvest, water, sow, till) and takes the first task with a plot not already targeted by another worker's trip. `FarmWorkerSave.task` is only the task of the trip in progress (absent while free); `runWorker` sets it at departure and clears it on return.
- Birds (`runBird(save, bird, at)`): each bought bird is a `FarmBirdSave` (`level` = look 1–2, `nextActAt`, optional `trip`) in `FarmSave.birds`, at most `FARM_BIRD_MAX = 2`. `buy_bird { level }` is host-only and pays from the host's wallet; the new bird's first check is at `now + FARM_BIRD_CATCH_SECONDS`. An idle bird takes the first plot with a crop and a pest that the other bird's trip has not targeted, and flies one trip (2 s outbound / 0.8 s at the plot / 2.5 s return, `startFarmTrip` with `FARM_BIRD_OUTBOUND_SECONDS` / `FARM_BIRD_RETURN_SECONDS`; workers keep `FARM_WORKER_*`) with no retargeting; `catchPlotPest` runs only at its `workAt`. With no target it waits `catchSeconds`. `FARM_BIRDS` (`shared/src/farm.ts`) holds the two looks (1 = Chim lửa, 2 = Chim Băng), with one shared `FARM_BIRD_PRICE = 900` and `FARM_BIRD_CATCH_SECONDS = 5`; the looks differ only in sprite. `BobaShopRoom.mirrorFarm` mirrors `FarmSave.birds` into the `FarmState.birds` schema array (`FarmBird`: `level`, `nextActAt`, `plotId`, `departAt`/`workAt`/`returnAt`); a bird at the nest has `plotId` `-1` and milestones `0`.

## Codebase Map

- `shared/src/` — rules shared by both sides: `index.ts` (constants, `Messages`, `ServerEvents`), `schema.ts` (Colyseus schema incl. `FarmState` and the `Player` progression mirror), `interaction.ts`, `fishing.ts`, `farm.ts` (crop/bird/worker catalog, `FarmSave`/`FarmAction`, `FARM_POT_PRICE`, `FARM_POT_UPGRADE_COST` (pest recipe per target pot level, `farmPotUpgradeCost`; the same recipe is used by server and panel); each `FarmCropDef` has its own `seedPrice`, `sellPrice`, `exp` and `growthFactor`, which scales the seed/sprout/mature phases via `farmGrowthSeconds`; `farmCropExp` gives the harvest EXP), `progression.ts` (`levelFromExp`, `SHIFT_EXP`/`FISHING_EXP`/`HARVEST_EXP`), `menu.ts`, `venues.ts`, `restaurant.ts`, `decor.ts`, `customDecor.ts`, `seating.ts`, `placement.ts`, `characters.ts`, `world.ts` (`POND`, `FARM`, `FARM_WORKER_HOME`, `FARM_BIRD_NEST`), `lobby.ts` (join rules, `PLAYER_CHARACTER_PATH`, `OnlinePlayer`, `InvitePayload`). `CHARACTERS` drives the lobby picker and player sprites; `BobaShopRoom.createOrder()` draws customers only from `CUSTOMER_CHARACTERS`, so append player-only looks to the player list.
- `client/src/main.ts` — entry: username → `GET /player-character` → one-time character picker (`POST /player-character`, first confirm wins, stored as `UserRecord.characterId`; `onAuth` requires it) → lobby, join/create room, boots Phaser `ShopScene`, wires DOM panels, keeps the presence connection (invite panel, invite and join-request popups, "Xin vào" button).
- `client/src/` other: `customCatalog.ts` (portal furniture catalog, `decorImageUrl`), `updateChecker.ts` (polls `version.json`, reload popup, `window.__UPDATE__` under `?test=1`), `forceLandscape.ts`, `input/` (`KeyboardState`, `TouchControls`).
- `client/src/scenes/` — `ShopScene` (main loop, input, sends `Messages.*`, shows the matching farm tool on the doer's `PlayerView` for ~0.8 s after `FarmToolUsed`) plus `CustomerController`, `DecorController`, `BuildController`, `RestaurantView`, `YardView`, `PondView`, `FarmView`, `CupView` and art modules (`farmArt.ts`, `farmToolArt.ts`, `farmWorkerArt.ts`, `farmBirdArt.ts`).
- `FarmView.ts` draws the garden from `state.farm`: workers and birds interpolate along absolute `departAt`/`workAt`/`returnAt` milestones, so late arrivals see the same trip. `renderBirds()` keeps a `Map<number, BirdView>` keyed by the bird's index in `farm.birds` (one sprite per bird, destroyed when the bird is gone) and flies each from the nest `FARM_BIRD_NEST` (top-right corner of the garden, drawn by `drawBirdNest()`) to its own plot and back on its own schedule. `farmBirdTextureKey(level)` selects `farm-bird-ice` at level 2 (Chim Băng) and `farm-bird-fire` otherwise (Chim lửa). `preloadFarmBirdTexture` loads both textures; `hideBird()` hides every bird sprite outside a trip or when leaving the garden. `birdRenderInfo()` / `birdsRenderInfo()` back the test hooks `farmBird()` / `farmBirds()`. Plant art: `farmArtKey/farmArtUrl(species, phase, level)` → `assets/farm/<model>-<stage>-<colour>.png`, shared `aloe-pot-<colour>`; a plot has a pot iff `potLevel > 0` (`potSpecies` is legacy, not displayed); one pest sprite per plot via `farmPestArtKey`.
- `client/src/ui/` — DOM panels: `OrdersPanel`, `DecorPanel`, `BuildPanel`, `FishingPanel`, `FishGuide`, `FarmPanel` (garden sidebar: Vườn / Cửa hàng / Nhà kho tabs; the Vườn tab is view-only (plot cards, `#farm-worker-status`, `#farm-bird-status`); `#farm-buy-plot` / `#farm-buy-pot` / `#farm-upgrade` buy or upgrade the next plot automatically (`nextPlotToBuy`, `nextPlotForPot`, `nextPlotToUpgrade`), host-only trades, the hire button `#farm-hire-worker` with look picks `.farm-worker-pick[data-look]`, the per-worker status list `#farm-worker-status` (`.farm-worker-row`), warehouse with one `#farm-sell-all` button (sells every vegetable), `#farm-msg`), `ProfilePanel` (identity HUD and profile popup, re-rendered every 300 ms), `ShiftOverlay`, `RecipeGuide`, `InvitePanel`, `InvitePopup`, `JoinRequestPopup`, `rotateUi` (shared ⟳ Xoay button and badge for decorate and build panels).
- `client/assets-src/` — source art sheets and the cutting tools in `tools/` (`cut_food.py`, `cut_bathroom.py`, `cut_seating.py`, `cut_farm.py`, `cut_fish.py`, `cut_rod.py`, `cut_mermaid.py` (VIP mermaid from `sheets/mermaid-t112.jpg` into `client/public/assets/fish/nang_tien_ca.png` and `nang_tien_ca_swim.png`; `python3 cut_mermaid.py merman` cuts `sheets/merman-t114.jpg` into `chang_tien_ca.png` and `chang_tien_ca_swim.png`), and `render_farm_plants.py`, which renders the pot/plant sprites from a Blender 4.x CLI run; its GLB source is not committed). Read a tool's header before running it.
- `server/src/index.ts` — Colyseus + Express setup (room registry, `/rooms`, `/health`, admin API, static client); `server/src/customDecor.ts` loads and serves the portal furniture catalog, `server/src/admin.ts` has the portal routes.
- `server/src/rooms/BobaShopRoom.ts` — room logic: message handlers, shifts, customers, orders, earnings split, fishing simulation, invite tokens; credits progression (`splitEarnings`, `landFish`, `endFishing`, `handleFarmAction`).
- `server/src/shop/SharedShop.ts`, `server/src/shop/Farm.ts` and `server/src/persistence/ShopStore.ts` (`parseShopSave`/`parseFarmSave`; old saves default `progress` to zeros, old per-task workers load as general workers, at most `FARM_WORKER_MAX`; a missing look comes from `farmWorkerAppearanceFor(task)`). `parseFarmSave` reads `data.birds` (at most `FARM_BIRD_MAX`, each trip through `parseWorkerTrip`); old species codes map through `birdLookFromSaved`: in `birds` 4 → 2, 2 → 2 (kept, so re-reading a migrated save does not change it), 1 and 3 → 1; a save without `birds` but with `birdLevel > 0` migrates to one bird with `birdNextAt` and `birdTrip` (4 → 2, others → 1; the old second target is dropped). Valid saved trips catch up offline without re-awarding catches already processed.

Main flow: `client/src/main.ts` (join) → `ShopScene` loop → `room.send(Messages.*)` → `BobaShopRoom` handler → validated via `shared/src/interaction.ts` → schema update broadcast → client scene/panels re-render.

## Commands

```bash
npm install          # install all workspaces
npm run dev          # server (2567) + client (5173) via concurrently
npm run dev:server   # server only
npm run dev:client   # client only
npm run typecheck    # tsc --noEmit: server, then client (no separate script for shared; it is checked via those imports)
npm run build        # build client (tsc --noEmit + vite build)
npm start            # start the server only (serves client/dist if built)
npx playwright test  # e2e tests on dedicated ports (server 2568, client 5174); never reuses dev servers
```

`npm run serve` = build + start single-origin production server on 2567. Deployment: `render.yaml` (Render blueprint).

## Code Conventions

- TypeScript strict, ES2022, ESM (`"type": "module"`); double quotes, semicolons, 2-space indent; comments in English, player-facing UI text in Vietnamese.
- Game rules and constants live in `shared/` so server and client agree: the server applies them, the client previews them. Do not duplicate constants in client/server.
- Build mode and decorate mode must behave the same way: the same gestures to select, move, rotate (R and the ⟳ button, ⟳ badge), sell (🗑, Delete) and deselect (Esc, clicking an empty cell), and no tool is picked by default. Changing one side requires changing the other, or recording the reason in the task file. Exception: pieces that don't map to one yard cell (rugs, wall art) are decorate-only — `BUILD_TILES` only takes catalog pieces with `layer === "object"`.
- Decorating the host's shop splits like building: everyone in the room may buy and place new pieces (paid from their own wallet via `SharedShop.buy(..., payer)`) and move, turn or sell placed pieces (sell refunds go to the host's wallet). Guests still only build new pieces on empty cells.
- Only pieces with `rotation: "views"` and artwork for all 4 facings (`front`/`left`/`back`/`right`) can turn (⟳ badge, R, ⟳ Xoay) in both modes; every other piece (one image, rugs, outdoor props, portal custom furniture) is fixed at facing 0 — `rotationCount` / `buildRotationCount` in `shared/`.
- Never trust the client: validate moves/interactions server-side (`planInteraction`, move budgets in `BobaShopRoom`).
- Per-username persistent state goes through `SharedShop`; live room state stays in the Colyseus schema (`shared/src/schema.ts`).

## Testing Rules

- After each coding step, run `npm run typecheck` and only the specs the step names (`npx playwright test tests/<file>.spec.ts -g "T1"`). Never run the whole suite (`npx playwright test` with no spec files), not even in the Verify phase: run only the specs for the feature you changed. Playwright starts its own servers on dedicated ports (`tests/ports.ts`: server 2568, client 5174) with `reuseExistingServer: false`, so tests never touch a running dev server on 2567/5173.
- When tests fail, read `test-results/results.json` first (the JSON reporter writes it).
- In "Test status", report every test case from the task file (T1, T2...) as PASS / FAIL / not written yet, not just an overall result.
- When a plan step writes a spec, tick the matching test case in "Test cases" once the spec exists.
- Only use `playwright-cli` (interactive browser tool, separate from `@playwright/test`) when the failure is visual and `results.json` is not enough, or during the Verify phase.
- After any browser testing, clean up: close the browser, delete `.playwright-mcp/` if present, and stop any dev server you started.
- 2-player tests: use two separate browser contexts inside the same test; the config runs spec FILES in parallel (`workers` = 2, override with `E2E_WORKERS`) but tests inside one file in order, so keep each test self-contained: its own room, a unique username, no reliance on another file or on a fixed room/username. Use `E2E_WORKERS=1` to reproduce an order-dependent failure.
- Use unique usernames per test run (e.g. `p1-${Date.now()}`), because shops are persisted per username in `server/data/`.
- Tests must not depend on or modify production data. Locally there are no Upstash env vars, so persistence goes to JSON files in `server/data/`.
- Use `window.__GAME__` to set up state once it exists (TODO: not exposed yet — until then, don't script real gameplay to reach a screen).

## Verify Phase

- After all plan steps are done, a Verify agent checks the feature in a real browser with `playwright-cli` (open `http://localhost:5173/?test=1`, two sessions for 2-player features).
- It checks every item in "Mục tiêu" and "Test cases", records results in the task file's "## Verify" section with screenshot paths, and turns every checked scenario (PASS or FAIL) into a spec in `tests/`.
- The Verify agent must not change game code. Its last line in "## Verify" is exactly `VERIFY: PASS` or `VERIFY: FAIL`.

## Workflow Rules

- Every task has a file in `.agents/tasks/` (template: `_TEMPLATE.md`). Read it before starting work.
- Only modify files named in the task's plan. If another file must change, record the reason in the task file.
- Commit after each step with a clear message.
- Before finishing: tick the plan checkboxes and update "Trạng thái hiện tại" and "Test status" in the task file.

## Documentation Rules

After finishing anything new (feature, gameplay or behavior change, control, protocol/message, env var, script, folder or dependency change), double-check the docs and update whatever is now out of date, in the same task:
- `README.md`: Run, Gameplay, Controls, Mobile, Play online, Dev options, Decorating & saving. Compare it against the code, not against memory.
- `AGENTS.md`: Architecture, Codebase Map, Commands, Code Conventions.
- Remove statements that are no longer true instead of adding a note next to them.
- If nothing needs changing, say so in the task file's "Trạng thái hiện tại" (e.g. "Docs checked: no change needed").
