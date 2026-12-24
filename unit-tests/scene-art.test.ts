// The packed shop / street art (client/assets-src/shop-art/): everything the scene asks for is there and fits a phone.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import atlas from "../client/src/scenes/sceneAtlas.json" with { type: "json" };
import { isSceneArt } from "../client/src/scenes/sceneArt.ts";
import { STATION_ART_RISE, counterArt, tableArt } from "../client/src/scenes/stationArt.ts";
import { ALL_STATIONS, BUILD_TILES, INGREDIENTS, PROCESSES, StationType } from "../shared/src/index.ts";

type Rect = [number, number, number, number];
const sheets = Object.entries(atlas.sheets) as unknown as [string, Record<string, Rect>][];
const rectOf = new Map(sheets.flatMap(([, pictures]) => Object.entries(pictures)));
const pngSize = (file: string) => {
  const head = readFileSync(file).subarray(16, 24);
  return { width: head.readUInt32BE(0), height: head.readUInt32BE(4) };
};

test("each sheet is at most 2048 px and holds its pictures without overlaps", () => {
  for (const [sheet, pictures] of sheets) {
    const { width, height } = pngSize(`client/public/assets/scene/${sheet}.png`);
    assert.ok(width <= 2048 && height <= 2048, `${sheet} ${width}x${height}`);
    const rects = Object.entries(pictures);
    rects.forEach(([name, [x, y, w, h]], i) => {
      assert.ok(x >= 1 && y >= 1 && x + w < width && y + h < height, `${name} inside ${sheet}`);
      for (const [other, [ox, oy, ow, oh]] of rects.slice(i + 1)) assert.ok(x + w < ox || ox + ow < x || y + h < oy || oy + oh < y, `${name} / ${other}`);
    });
  }
});

test("every station has a picture as big as its box (counters rise above theirs)", () => {
  for (const def of ALL_STATIONS) {
    const counter = counterArt(def);
    const art = counter ?? (def.type === StationType.Trash ? "trash" : tableArt(def)?.art);
    assert.ok(art && isSceneArt(art), def.id);
    const [, , w, h] = rectOf.get(art)!;
    if (def.type === StationType.Crate || def.type === StationType.Trash) continue; // free-standing, about as big
    assert.deepEqual([w, h], [def.width, def.height + (counter ? STATION_ART_RISE : 0)], def.id);
  }
});

test("floors to build, cooking marks and ingredient icons are all there", () => {
  for (const def of BUILD_TILES) {
    if (def.shape !== "floor") continue;
    assert.ok(isSceneArt(`bf-${def.kind}`), def.kind);
    assert.ok(existsSync(`client/public/assets/build/${def.kind}.png`), `${def.kind} thumbnail`);
  }
  for (const id of Object.keys(PROCESSES)) assert.ok(isSceneArt(`mark-${id}`), id);
  for (const id of Object.keys(INGREDIENTS)) if (id !== "green_tea") assert.ok(isSceneArt(`ingredient-${id}`), id);
  for (const id of ["plate", "bowl", "glass", "burnt"]) assert.ok(isSceneArt(`dish-${id}`), id);
});

test("cups on the delivery counter stand on its top, not on the cloth hanging in front", () => {
  for (const def of ALL_STATIONS.filter((s) => s.type === StationType.DeliveryCounter)) {
    const { topCentre } = tableArt(def)!;
    const foot = def.height * topCentre + 8;
    // shop-art/art.py stall(): the cloth's top runs from 20 % of the height, 58 % of the way down to 62 %.
    const top = Math.trunc(def.height * 0.2);
    const edge = top + Math.trunc((Math.trunc(def.height * 0.62) - top) * 0.58);
    assert.ok(foot > top + 4 && foot <= edge, `${def.id}: ${foot} in ${top}..${edge}`);
  }
});
