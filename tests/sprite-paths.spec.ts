import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const dir = path.resolve(__dirname, "../client/public/assets/characters");

// Delete this file together with the folder (see the README in it).
test("T1: pictures that pages opened before the wardrobe release still ask for are served for one more release", () => {
  const acting = ["carry", "dance", "sit", "sleep", "tantrum"].flatMap((a) => [`bat_girl_${a}`, `potion_boy_${a}`]);
  const walking = ["maid", "young_master", "schoolgirl", "schoolboy", "pink_girl", "bat_girl", "potion_boy", "staff", "chef"];
  const missing = [...walking, ...acting, "cradle", "hug", "kiss"].filter((name) => !existsSync(path.join(dir, `${name}.png`)));
  expect(missing).toEqual([]);
});
