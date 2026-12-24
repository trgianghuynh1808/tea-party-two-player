// The pond's pictures on disk against the tables the client draws them with. Pure: reads PNG headers, no browser.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { FISH, RODS } from "../shared/src/fishing.ts";
import { FISH_ART, FISH_SWIM_FRAMES, ROD_ART, ROD_SCALE } from "../client/src/scenes/pondArt.ts";
import { POND_BACKGROUND, POND_FLOAT, POND_HOOK, POND_SCENERY } from "../client/src/scenes/pondScenery.ts";

const PUBLIC = fileURLToPath(new URL("../client/public/", import.meta.url));
const PNG_SIGNATURE = "89504e470d0a1a0a";
/** Both mermaids keep their own 4-frame strip. */
const VIP_SWIM_FRAMES = 4;

/** Width and height from a PNG's IHDR chunk; fails when the file is missing or not a PNG. */
function pngSize(file: string): { width: number; height: number } {
  assert.ok(!file.startsWith("/"), `${file} must be relative (the client may live under a sub-path)`);
  assert.ok(existsSync(PUBLIC + file), `missing ${file}`);
  const head = readFileSync(PUBLIC + file).subarray(0, 24);
  assert.equal(head.subarray(0, 8).toString("hex"), PNG_SIGNATURE, `${file} is not a PNG`);
  return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

test("the fish table covers exactly the non-VIP species", () => {
  const species = FISH.filter((f) => !f.vip).map((f) => f.id);
  assert.deepEqual(Object.keys(FISH_ART).sort(), species.sort());
});

test("every fish has a swim strip of the table's frame size and a still that fits one frame", () => {
  assert.equal(FISH_SWIM_FRAMES, 6);
  for (const [id, art] of Object.entries(FISH_ART)) {
    assert.ok(art.scale === 1 || art.scale === 2, `${id} scale`);
    assert.deepEqual(
      pngSize(`assets/fish/${id}_swim.png`),
      { width: art.frameWidth * FISH_SWIM_FRAMES, height: art.frameHeight },
      `${id} swim strip`,
    );
    const still = pngSize(`assets/fish/${id}.png`);
    assert.ok(still.width > 0 && still.width <= art.frameWidth, `${id} still width ${still.width}`);
    assert.ok(still.height > 0 && still.height <= art.frameHeight, `${id} still height ${still.height}`);
  }
});

test("both mermaids keep their still and their 4-frame strip", () => {
  for (const { id } of FISH.filter((f) => f.vip)) {
    pngSize(`assets/fish/${id}.png`);
    assert.equal(pngSize(`assets/fish/${id}_swim.png`).width % VIP_SWIM_FRAMES, 0, `${id} strip width`);
  }
});

test("every rod level has both poses, with the grip left of the tip and both inside the picture", () => {
  assert.ok(ROD_SCALE > 0);
  assert.deepEqual(Object.keys(ROD_ART).map(Number).sort(), RODS.map((r) => r.level).sort());
  for (const { level } of RODS) {
    for (const [pose, file] of [["straight", `rod-${level}`], ["bent", `rod-${level}-bent`]] as const) {
      const art = ROD_ART[level][pose];
      assert.deepEqual(pngSize(`assets/rod/${file}.png`), { width: art.width, height: art.height }, file);
      for (const [name, p] of Object.entries({ grip: art.grip, tip: art.tip })) {
        assert.ok(p.x >= 0 && p.x <= art.width && p.y >= 0 && p.y <= art.height, `${file} ${name} outside`);
      }
      assert.ok(art.tip.x > art.grip.x, `${file} must point right`);
    }
  }
});

test("the pond's scenery files match their table", () => {
  assert.deepEqual(pngSize(POND_BACKGROUND.file), { width: 960, height: 600 });
  pngSize(POND_HOOK.file);
  const sheets = [
    { file: POND_FLOAT.file, sheet: POND_FLOAT },
    ...POND_SCENERY.flatMap(({ file, sheet }) => (sheet ? [{ file, sheet }] : [])),
  ];
  for (const { file, sheet } of sheets) {
    assert.deepEqual(pngSize(file), { width: sheet.frameWidth * sheet.frames, height: sheet.frameHeight }, file);
  }
  for (const item of POND_SCENERY) {
    pngSize(item.file);
    assert.ok(item.motion !== "frames" || item.sheet, `${item.key} animates without a sheet`);
    assert.ok(item.period > 0, `${item.key} period`);
  }
});
