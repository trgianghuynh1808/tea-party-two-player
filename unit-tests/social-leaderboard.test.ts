// Leaderboard rules (server/src/social/leaderboard.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEADERBOARD_IDS, LEADERBOARD_METRICS, LEADERBOARD_TOP, defaultLook, type LeaderboardMetric } from "../shared/src/index.ts";
import { leaderboardResponse, rankPlayers, type RankInput } from "../server/src/social/leaderboard.ts";

const player = (key: string, values: Partial<Record<LeaderboardMetric, number>>): RankInput => ({
  key,
  values: { ...(Object.fromEntries(LEADERBOARD_METRICS.map((m) => [m, 0])) as Record<LeaderboardMetric, number>), ...values },
});
const all = (n: number) => Object.fromEntries(LEADERBOARD_METRICS.map((m) => [m, n]));
const cardOf = (key: string) => ({ name: key.toUpperCase(), level: 1, look: defaultLook("mai") });

test("one metric: best first, equal values share a rank, zero is not ranked", () => {
  const { money } = rankPlayers([player("d", { money: 1 }), player("c", { money: 5 }), player("b", { money: 5 }), player("a", { money: 9 }), player("e", {})]);
  assert.deepEqual([...money], [
    ["a", { rank: 1, value: 9 }],
    ["b", { rank: 2, value: 5 }],
    ["c", { rank: 2, value: 5 }],
    ["d", { rank: 4, value: 1 }],
  ]);
});

test("overall: the average of 100 * (N - rank + 1) / N over all metrics", () => {
  const { overall } = rankPlayers([
    player("first", all(10)),
    player("second", all(5)),
    player("fisher", { fish: 20 }), // best at one thing only; pushes the others down one place there
    player("idle", {}), // neither ranked nor counted in N
  ]);
  const metrics = LEADERBOARD_METRICS.length;
  const score = (sum: number) => Math.round((1000 * sum) / (3 * metrics)) / 10;
  assert.deepEqual([...overall], [
    ["first", { rank: 1, value: score(3 * (metrics - 1) + 2) }],
    ["second", { rank: 2, value: score(2 * (metrics - 1) + 1) }],
    ["fisher", { rank: 3, value: score(3) }],
  ]);
});

test("overall: first in everything is 100, equal places in different metrics tie", () => {
  assert.equal(rankPlayers([player("only", all(1))]).overall.get("only")!.value, 100);
  const { overall } = rankPlayers([player("a", { money: 2, fish: 1 }), player("b", { money: 1, fish: 2 })]);
  assert.equal(overall.get("a")!.rank, 1);
  assert.deepEqual(overall.get("a"), overall.get("b"));
});

test("response: top 50, own place below it, each player described once", () => {
  const players = Array.from({ length: 60 }, (_, i) => player(`p${String(i).padStart(2, "0")}`, all(100 - i)));
  const response = leaderboardResponse(rankPlayers(players), cardOf, "p59");
  for (const id of LEADERBOARD_IDS) {
    const board = response.boards[id];
    assert.equal(board.top.length, LEADERBOARD_TOP);
    assert.equal(board.ranked, 60);
    assert.equal(board.me!.rank, 60);
    assert.equal(response.players[board.top[0].player].name, "P00");
  }
  assert.equal(response.players.length, LEADERBOARD_TOP);
});

test("response: nobody, nobody asked, unknown or idle asker", () => {
  const empty = leaderboardResponse(rankPlayers([]), cardOf, "x");
  assert.deepEqual(empty.boards.overall, { top: [], me: null, ranked: 0 });
  const rankings = rankPlayers([player("a", { money: 1 }), player("idle", {})]);
  for (const me of [undefined, "nobody", "idle"]) assert.equal(leaderboardResponse(rankings, cardOf, me).boards.overall.me, null);
  assert.equal(leaderboardResponse(rankings, cardOf, "a").boards.fish.me, null);
});
