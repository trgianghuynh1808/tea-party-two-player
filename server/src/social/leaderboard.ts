import {
  LEADERBOARD_IDS,
  LEADERBOARD_METRICS,
  LEADERBOARD_TOP,
  type LeaderboardBoard,
  type LeaderboardId,
  type LeaderboardMetric,
  type LeaderboardPlace,
  type LeaderboardResponse,
  type PlayerCard,
} from "@boba/shared";

export interface RankInput {
  key: string;
  values: Readonly<Record<LeaderboardMetric, number>>;
}

/** Username key -> place, best first. Players with 0 are not in it. */
export type Ranking = Map<string, LeaderboardPlace>;
export type Rankings = Record<LeaderboardId, Ranking>;

/** Best first; equal values share a rank (1, 1, 3) and are listed by key, so the order never jumps. */
function rank(scores: [string, number][]): Ranking {
  const sorted = scores.filter(([, value]) => value > 0).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  const ranking: Ranking = new Map();
  let place = 0;
  let previous: number | undefined;
  sorted.forEach(([key, value], i) => {
    if (value !== previous) place = i + 1;
    previous = value;
    ranking.set(key, { rank: place, value });
  });
  return ranking;
}

/**
 * Every board. Overall: with N = players that have anything at all, a rank r in one metric is worth
 * 100 * (N - r + 1) / N points and a 0 is worth nothing; the score is the average over all metrics.
 */
export function rankPlayers(players: readonly RankInput[]): Rankings {
  const rankings = {} as Rankings;
  for (const metric of LEADERBOARD_METRICS) rankings[metric] = rank(players.map(({ key, values }) => [key, values[metric]]));
  const active = players.filter(({ values }) => LEADERBOARD_METRICS.some((metric) => values[metric] > 0));
  const total = active.length;
  // Whole numbers until the very end: equal places always give equal scores.
  const sums = active.map(({ key }): [string, number] => [
    key,
    LEADERBOARD_METRICS.reduce((sum, metric) => {
      const place = rankings[metric].get(key);
      return place ? sum + total - place.rank + 1 : sum;
    }, 0),
  ]);
  rankings.overall = rank(sums);
  for (const place of rankings.overall.values()) {
    place.value = Math.round((1000 * place.value) / (total * LEADERBOARD_METRICS.length)) / 10;
  }
  return rankings;
}

/** The answer of GET /leaderboard. `cardOf` = how a ranked player looks; `me` = whose own places to add. */
export function leaderboardResponse(rankings: Rankings, cardOf: (key: string) => PlayerCard, me?: string): LeaderboardResponse {
  const players: PlayerCard[] = [];
  const indexes = new Map<string, number>();
  const indexOf = (key: string): number => {
    let index = indexes.get(key);
    if (index === undefined) {
      index = players.push(cardOf(key)) - 1;
      indexes.set(key, index);
    }
    return index;
  };
  const boards = {} as Record<LeaderboardId, LeaderboardBoard>;
  for (const id of LEADERBOARD_IDS) {
    const ranking = rankings[id];
    boards[id] = {
      top: [...ranking].slice(0, LEADERBOARD_TOP).map(([key, place]) => ({ ...place, player: indexOf(key) })),
      me: (me !== undefined && ranking.get(me)) || null,
      ranked: ranking.size,
    };
  }
  return { boards, players };
}
