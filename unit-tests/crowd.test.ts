// What a shift and the pond bring for more than two players (shared/src/venues.ts, shared/src/fishing.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { crowdFactor, FISH_COUNT, fishCountFor, getVenue, MAX_PLAYERS, venueFor, venueSpawnInterval, venueStars, VENUES } from "../shared/src/index.ts";

const venues = ["shop", "restaurant"] as const;

test("one or two players: the numbers from before bigger rooms", () => {
  for (const players of [0, 1, 2]) {
    for (const id of venues) assert.deepEqual(venueFor(id, players), VENUES[id]);
    assert.equal(fishCountFor(players), FISH_COUNT);
  }
  assert.deepEqual([venueSpawnInterval("shop", 0, 2), venueSpawnInterval("shop", 0.5, 2), venueSpawnInterval("shop", 1, 2)], [11, 9, 7]);
  assert.deepEqual([venueFor("shop", 2).maxOrders, venueFor("shop", 2).stars], [4, [120, 260, 420]]);
  assert.deepEqual([venueFor("restaurant", 2).maxOrders, venueFor("restaurant", 2).stars], [4, [150, 350, 550]]);
});

test("each further player: more customers, more at once, dearer stars, more fish; nobody has to do more than in a pair", () => {
  for (const id of venues) {
    for (let players = 3; players <= MAX_PLAYERS; players++) {
      const [less, more] = [venueFor(id, players - 1), venueFor(id, players)];
      assert.ok(venueSpawnInterval(id, 0.5, players) < venueSpawnInterval(id, 0.5, players - 1));
      assert.ok(more.maxOrders > less.maxOrders && Number.isInteger(more.maxOrders));
      more.stars.forEach((t, i) => assert.ok(t > less.stars[i] && t % 10 === 0));
      assert.ok(fishCountFor(players) > fishCountFor(players - 1));
      // Customers per player, compared with a pair: a little fewer, never more, and not a walk in the park.
      const each = (crowdFactor(players) * 2) / players;
      assert.ok(each <= 1 && each >= 0.85, `${players}: ${each}`);
      assert.deepEqual([more.durationStart, more.durationEnd, more.shiftSeconds], [getVenue(id).durationStart, getVenue(id).durationEnd, getVenue(id).shiftSeconds]);
    }
  }
  assert.deepEqual([venueFor("shop", 5).maxOrders, venueFor("shop", 5).stars], [9, [260, 570, 920]]);
});

test("the same earnings are worth fewer stars in a bigger team", () => {
  assert.deepEqual([2, 3, 5].map((players) => venueStars("shop", 420, players)), [3, 2, 1]);
});
