import assert from "node:assert/strict";
import test from "node:test";
import { HOUSES, houseDoor, houseRect } from "@boba/shared";
import { houseFrontDecor } from "../client/src/tet/tetLayout";
import { artBox } from "../client/src/tet/tetPictures";

test("no tree in front of a house hides a couplet, and every house keeps at least one tree", () => {
  for (const { id } of HOUSES) {
    const house = { kind: id, cx: 20, cy: 14 };
    const door = houseDoor(house)!;
    const { standing, hung } = houseFrontDecor(houseRect(house)!, (door.enter.left + door.enter.right) / 2);
    assert.ok(standing.length >= 1, id);
    const couplets = hung.filter((p) => p.art === "cau_doi_nho");
    assert.equal(couplets.length, 2);
    for (const tree of standing)
      for (const couplet of couplets) assert.ok(Math.abs(tree.x - couplet.x) >= (artBox(tree.art)[2] + artBox(couplet.art)[2]) / 2, `${id} ${tree.art}`);
  }
});
