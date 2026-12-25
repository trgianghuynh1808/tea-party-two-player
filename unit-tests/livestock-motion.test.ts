// Where the herd and the workers walk: inside the pens, around houses, troughs and the pond, the same on every client.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVESTOCK_ANIMALS, LIVESTOCK_BARNS, getLivestockAnimal, type LivestockAnimal, type LivestockSpecies } from "../shared/src/livestock.ts";
import {
  PEN_PLANS, ROAM_SLOT_MS, SCALE, SWIM_SPOTS, WEIGH_PICKUP, along, animalGoal, crosses, inPond, lengthOf, penRoute, seatsOf, weighMoment, workerRoute, type Point,
} from "../client/src/scenes/livestockMotion.ts";

const T = 1_800_000_000_000;
const animal = (id: number, species: LivestockSpecies, more: Partial<LivestockAnimal> = {}): LivestockAnimal => ({
  id, species, level: 8, meals: 1, kg: 0, eatUntil: T + getLivestockAnimal(species)!.mealSeconds * 500, trough: 3, progress: 0, ready: 0, readyValue: 0, petUntil: 0, unweighed: 0, paid: 100, ...more,
});
const HERD = [
  ...Array.from({ length: 6 }, (_, i) => animal(i + 1, "chicken")), ...Array.from({ length: 4 }, (_, i) => animal(i + 7, "duck")),
  ...Array.from({ length: 3 }, (_, i) => animal(i + 11, "goat")), ...Array.from({ length: 3 }, (_, i) => animal(i + 14, "sheep")),
  ...Array.from({ length: 4 }, (_, i) => animal(i + 17, "pig")), ...Array.from({ length: 4 }, (_, i) => animal(i + 21, "cow")),
];
const within = ({ x, y }: Point, r: { left: number; top: number; right: number; bottom: number }) => x > r.left && x < r.right && y > r.top && y < r.bottom;

test("every pen has a free place for each animal it holds, clear of what stands in it", () => {
  for (const { id, capacity } of LIVESTOCK_BARNS) {
    const plan = PEN_PLANS[id];
    for (const list of [plan.spots, plan.beds, plan.service]) {
      assert.ok(list.length >= capacity, `${id} places`);
      assert.equal(new Set(list.map((p) => `${p.x},${p.y}`)).size, list.length);
      for (const p of [...list, plan.gate, plan.sweep]) {
        assert.ok(within(p, plan.box), `${id} ${p.x},${p.y} inside`);
        assert.ok(!plan.solid.some((r) => within(p, r)), `${id} ${p.x},${p.y} free`);
      }
    }
  }
  assert.ok(SWIM_SPOTS.every(inPond));
});

test("no route crosses a house, a trough or the pond", () => {
  for (const { id } of LIVESTOCK_BARNS) {
    const { spots, beds, service, gate, solid } = PEN_PLANS[id];
    const places = [...spots, ...beds, ...service, gate];
    for (const a of places) {
      for (const b of places) {
        let from = a;
        for (const p of penRoute(id, a, b)) {
          for (const r of solid) assert.ok(!crosses(from, p, r), `${id} ${a.x},${a.y} -> ${b.x},${b.y}`);
          from = p;
        }
        assert.deepEqual(from, b);
      }
    }
  }
});

test("seats are unique, fit the barn, and nobody else moves when one is sold", () => {
  const seats = seatsOf(HERD);
  for (const { id, capacity } of LIVESTOCK_BARNS) {
    const own = HERD.filter((a) => getLivestockAnimal(a.species)!.barn === id).map((a) => seats.get(a.id)!);
    assert.equal(new Set(own).size, own.length);
    assert.ok(own.every((s) => s >= 0 && s < capacity));
  }
  const after = seatsOf(HERD.filter((a) => a.id !== 3 && a.id !== 22));
  for (const [id, seat] of after) assert.equal(seat, seats.get(id));
});

test("the herd: two clients agree, no two stand on one place for long, asleep at night, at the trough when fed", () => {
  const seats = seatsOf(HERD);
  const goals = (now: number, night: boolean, herd = HERD) =>
    herd.map((a) => animalGoal(a, { now, night, seat: seats.get(a.id)!, ...(a.species === "duck" ? { duck: { index: a.id - 7, count: 4 } } : {}) }));
  let shared = 0;
  let total = 0;
  const seen = new Set<string>();
  for (let t = T; t < T + 60 * ROAM_SLOT_MS; t += 3_000) {
    const herd = HERD.map((a) => ({ ...a, eatUntil: t + 100_000 }));
    const a = goals(t, false, herd);
    assert.deepEqual(a, goals(t, false, herd));
    a.forEach((g) => seen.add(g.act));
    total += a.length;
    shared += a.length - new Set(a.map((g) => `${g.x},${g.y}`)).size;
  }
  for (const act of ["stand", "front", "graze", "sleep", "swim"]) assert.ok(seen.has(act), act);
  assert.ok(shared / total < 0.12, `${shared} of ${total} on a shared place`);
  const asleep = goals(T, true);
  assert.ok(asleep.every((g) => g.act === "sleep"));
  assert.equal(new Set(asleep.map((g) => `${g.x},${g.y}`)).size, HERD.length);
  for (const def of LIVESTOCK_ANIMALS) {
    const fed = animal(1, def.id, { eatUntil: T + def.mealSeconds * 1000 - 5000 });
    assert.equal(animalGoal(fed, { now: T, night: false, seat: 1 }).act, "eat", def.id);
    assert.equal(animalGoal({ ...fed, eatUntil: 0 }, { now: T, night: false, seat: 0 }).act, "hungry", def.id);
  }
  assert.equal(animalGoal(animal(2, "chicken", { ready: 1 }), { now: T, night: false, seat: 2 }).act, "nest");
});

test("workers walk through the gates, and a weighed pig goes from its pen onto the scale and back without a jump", () => {
  for (const { id } of LIVESTOCK_BARNS) {
    const route = workerRoute(id, PEN_PLANS[id].sweep);
    assert.ok(route.some((p) => p === PEN_PLANS[id].gate) && route.some((p) => p === PEN_PLANS[id].outside));
    const end = along(route, lengthOf(route));
    assert.deepEqual([end.x, end.y], [PEN_PLANS[id].sweep.x, PEN_PLANS[id].sweep.y]);
  }
  for (const phase of ["going", "returning"] as const) {
    let before = weighMoment(phase, 0);
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const now = weighMoment(phase, p);
      assert.ok(Math.hypot(now.worker.x - before.worker.x, now.worker.y - before.worker.y) < 30, `${phase} ${p}`);
      if (now.pig && before.pig) assert.ok(Math.hypot(now.pig.x - before.pig.x, now.pig.y - before.pig.y) < 12);
      before = now;
    }
  }
  assert.equal(weighMoment("going", WEIGH_PICKUP - 0.01).pig, undefined);
  const { pig, worker } = weighMoment("going", 1);
  assert.deepEqual([pig!.x, pig!.y, worker.x], [SCALE.x - 8, SCALE.y - 10, SCALE.x - 64]);
});
