// Coordinates no client of ours sends (2 ** 53, NaN, Infinity, fractions...) must be refused at once: one thread serves
// every room, so a loop over them would freeze or crash all of them. Rules first, then real messages to a real server.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client, type Room } from "@colyseus/sdk";
import {
  LEGACY_CHARACTERS,
  HOUSES,
  Messages,
  ROOM_NAME,
  ServerEvents,
  YARD_COLS,
  YARD_ROWS,
  canBuildCell,
  cellsForTool,
  farmBuildRect,
  type HouseResultEvent,
} from "@boba/shared";

const BAD = [2 ** 53, 2 ** 53 - 1, -(2 ** 53), 1e300, -1e300, Number.MAX_VALUE, NaN, Infinity, -Infinity, 20.5];
const TOOLS = ["floor_wood", "wall_wood", "fence", "door", "rock", "erase"];

test("cellsForTool: bad corners give no cells, quickly", () => {
  for (const tool of TOOLS) {
    for (const bad of BAD) {
      const good = [30, 20, 31, 21];
      const corners = [[bad, bad, bad, bad], ...good.map((_, i) => good.map((v, j) => (i === j ? bad : v))), [bad, 20, bad, 21], [30, bad, 31, bad]];
      for (const [x0, y0, x1, y1] of corners) {
        const start = performance.now();
        const cells = cellsForTool(tool, x0, y0, x1, y1);
        const ms = performance.now() - start;
        assert.ok(ms < 50, `${tool} ${[x0, y0, x1, y1]} took ${ms} ms`);
        // Doors and props only look at the last corner.
        const single = tool === "door" || tool === "rock";
        if (!single || x1 === bad || y1 === bad) assert.deepEqual(cells, [], `${tool} ${[x0, y0, x1, y1]}`);
      }
    }
  }
});

test("cellsForTool: normal drags are as before, also over an edge and in the garden", () => {
  assert.equal(cellsForTool("floor_wood", 30, 20, 33, 22).length, 12);
  assert.equal(cellsForTool("wall_wood", 33, 22, 30, 20).length, 10);
  // Dragged past the yard's edge: the cells inside, and no wall along the edge itself.
  assert.deepEqual(cellsForTool("floor_wood", -2, 30, 1, 30), [{ cx: 0, cy: 30 }, { cx: 1, cy: 30 }]);
  assert.deepEqual(cellsForTool("wall_wood", YARD_COLS - 1, YARD_ROWS - 1, YARD_COLS + 1, YARD_ROWS + 1), [{ cx: YARD_COLS - 1, cy: YARD_ROWS - 1 }]);
  const { col0, row0, cols, rows } = farmBuildRect();
  const garden = cellsForTool("floor_wood", col0, row0, col0 + cols - 1, row0 + rows - 1);
  let free = 0;
  for (let cy = row0; cy < row0 + rows; cy++) for (let cx = col0; cx < col0 + cols; cx++) if (canBuildCell(cx, cy)) free++;
  assert.equal(garden.length, free);
  assert.ok(free > 0);
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
const waitFor = async (what: string, check: () => unknown, ms = 20_000) => {
  for (const end = Date.now() + ms; !(await check()); await new Promise((r) => setTimeout(r, 50))) {
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};

test("a real server answers bad messages from one room while another keeps running", { timeout: 90_000 }, async () => {
  const port = await freePort();
  const data = await mkdtemp(join(tmpdir(), "boba-bad-coords-"));
  const { NODE_TEST_CONTEXT: _runner, UPSTASH_REDIS_REST_URL: _url, UPSTASH_REDIS_REST_TOKEN: _token, ...env } = process.env;
  const server = spawn(process.execPath, ["--import", "tsx", join("server", "src", "index.ts")], {
    env: { ...env, TSX_TSCONFIG_PATH: join("server", "tsconfig.json"), PORT: String(port), DATA_DIR: data, ADMIN_TOKEN: "t" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  const rooms: Room[] = [];
  try {
    await waitFor("server start", () => fetch(`${url}/health`).then((r) => r.ok, () => false), 40_000);
    const headers = { "Content-Type": "application/json", Authorization: "Bearer t" };
    const enter = async (username: string) => {
      const body = JSON.stringify({ username, characterId: LEGACY_CHARACTERS[0].id });
      assert.equal((await fetch(`${url}/player-character`, { method: "POST", headers, body })).status, 200);
      const room = await new Client(url).create(ROOM_NAME, { username, deviceId: username });
      room.onMessage("*", () => {});
      rooms.push(room);
      return room;
    };
    const [attacker, other] = [await enter("bad-coords-a"), await enter("bad-coords-b")];
    assert.equal((await fetch(`${url}/admin/users/bad-coords-a/shop`, { method: "PUT", headers, body: JSON.stringify({ money: 1_000_000 }) })).status, 200);
    const results: HouseResultEvent[] = [];
    let failed = 0;
    attacker.onMessage(ServerEvents.HouseResult, (e: HouseResultEvent) => results.push(e));
    attacker.onMessage(ServerEvents.InteractFailed, () => failed++);
    const act = async (payload: object) => {
      const before = results.length;
      attacker.send(Messages.HouseAction, payload);
      await waitFor(`answer to ${JSON.stringify(payload)}`, () => results.length > before, 5000);
      return results.at(-1)!;
    };
    const kind = HOUSES[0].id;
    for (const cx of [2 ** 53, 1e300, -1]) assert.equal((await act({ action: "buy", kind, cx, cy: 14 })).ok, false);
    assert.equal((await act({ action: "buy", kind, cx: 25, cy: 14 })).ok, true);

    // Everything below that carries a coordinate or a rotation, with every bad value; the other room must not notice.
    let slowest = 0;
    for (const v of BAD) {
      attacker.send(Messages.HouseAction, { action: "move", cx: v, cy: v });
      attacker.send(Messages.HouseAction, { action: "swap", from: kind, kind: HOUSES[1].id, cx: v, cy: 14 });
      for (const tool of TOOLS) attacker.send(Messages.BuildTiles, { tool, x0: v, y0: v, x1: v, y1: v, rotation: v });
      attacker.send(Messages.MoveTile, { cx: v, cy: v, toCx: v, toCy: v, rotation: v });
      attacker.send(Messages.SellTile, { cx: v, cy: v });
      attacker.send(Messages.BuyDecoration, { kind: "chair", x: v, y: v, rotation: v });
      attacker.send(Messages.MoveDecoration, { id: "deco_1", x: v, y: v, rotation: v });
      attacker.send(Messages.Position, { x: v, y: v, direction: "down", teleportSeq: 0 });
      attacker.send(Messages.FarmAction, { action: "till", plot: v });
      attacker.send(Messages.FarmAction, { action: "buy_land", land: v });
      const start = performance.now();
      assert.equal((await fetch(`${url}/health`)).ok, true);
      slowest = Math.max(slowest, performance.now() - start);
    }
    // A later answer proves every message before it was handled.
    assert.equal((await act({ action: "move", cx: 26, cy: 14 })).ok, true);
    assert.ok(failed > 0);
    assert.ok(slowest < 2000, `the server was busy for ${slowest} ms`);
    let answered = false;
    other.onMessage(ServerEvents.HouseResult, () => (answered = true));
    other.send(Messages.HouseAction, { action: "sell", from: kind });
    await waitFor("the other room's answer", () => answered, 5000);
    const state = attacker.state as { house: { kind: string; cx: number; cy: number; paid: number }; tiles: { size: number } };
    await waitFor("the house in the state", () => state.house.cx === 26, 5000);
    assert.deepEqual([state.house.kind, state.house.cy, state.house.paid, state.tiles.size], [kind, 14, HOUSES[0].price, 0]);
    assert.equal(server.exitCode, null);
  } catch (err) {
    console.error(log.slice(-3000));
    throw err;
  } finally {
    await Promise.all(rooms.map((room) => Promise.race([room.leave(), new Promise((r) => setTimeout(r, 1000))]))).catch(() => {});
    server.kill("SIGKILL");
    if (server.exitCode === null && server.signalCode === null) await new Promise((r) => server.once("exit", r));
    await rm(data, { recursive: true, force: true });
  }
});
