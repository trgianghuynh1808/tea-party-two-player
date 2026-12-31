// Pure client helpers around the houses: how walls of two looks meet, and the words for buying or swapping a house.
import assert from "node:assert/strict";
import { test } from "node:test";
import { houseWallKey } from "../shared/src/index.ts";
import { wallJoint } from "../client/src/scenes/houseWallJoint.ts";
import { houseTradeText } from "../client/src/ui/houseTradeText.ts";

const LOOKS: Record<string, string> = { c: "house_wall_cream", w: "house_wall_wood", b: "house_wall_blue", D: "house_door" };
/** Joint of the cell at (x, y) of a drawing; "." = empty. */
const joint = (rows: string[], x: number, y: number) => {
  const walls = new Map<string, string>();
  rows.forEach((row, cy) => [...row].forEach((c, cx) => LOOKS[c] && walls.set(houseWallKey(0, cx, cy), LOOKS[c])));
  const { mask, left = "", right = "" } = wallJoint(walls, 0, x, y);
  return [mask, left, right];
};
const [N, E, S, W] = [1, 2, 4, 8];

test("walls of one look grow into each other, a door counts as its wall", () => {
  assert.deepEqual(joint([".c.", "ccc", ".c."], 1, 1), [N | E | S | W, "", ""]);
  assert.deepEqual(joint([".c.", "Dcc"], 1, 1), [N | E | W, "", ""]);
  assert.deepEqual(joint(["c", "c", "w"], 0, 1), [N | S, "", ""]);
});

test("two looks: one going down passes over the one across, one coming from above or below ends at it", () => {
  assert.deepEqual(joint([".w.", "bwb", ".w."], 1, 1), [N | S, LOOKS.b, LOOKS.b]);
  assert.deepEqual(joint([".w..", "bwDb", ".w.."], 1, 1), [N | E | S, LOOKS.b, ""], "a door right beside it has its look");
  assert.deepEqual(joint([".w.", "bwc"], 1, 1), [N, LOOKS.b, LOOKS.c]);
  assert.deepEqual(joint([".w.", "wwb"], 1, 1), [N | W, "", LOOKS.b]);
  assert.deepEqual(joint([".b.", "ccc", ".w."], 1, 1), [E | W, "", ""]);
  assert.deepEqual(joint(["bcb"], 1, 0), [E | W, "", ""], "side by side they meet at the edge of the cell");
});

test("the price of a house never reads as a negative amount", () => {
  assert.equal(houseTradeText(-2000), "trả $2,000");
  assert.equal(houseTradeText(-2000, "trả thêm"), "trả thêm $2,000");
  assert.equal(houseTradeText(1500), "nhận lại $1,500");
  assert.equal(houseTradeText(0), "không phải trả thêm");
  for (const amount of [-1, 0, 1, 12_345]) assert.doesNotMatch(houseTradeText(amount), /[-−]/);
});
