import { existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  CARRY_SHEETS,
  CHARACTERS,
  CHEF_CHARACTER,
  CRADLE_SHEET,
  DANCE_SHEETS,
  HUG_SHEET,
  KISS_SHEET,
  SIT_SHEETS,
  SLEEP_SHEETS,
  STAFF_CHARACTER,
  TANTRUM_SHEETS,
} from "@boba/shared";

const publicDir = path.resolve(__dirname, "../client/public");

test("T1: action sprite sheet paths are relative and the files exist", () => {
  const sheets: string[] = [
    ...Object.values(CARRY_SHEETS).map((s) => s.sheet),
    ...Object.values(DANCE_SHEETS).map((s) => s.sheet),
    ...Object.values(SLEEP_SHEETS).map((s) => s.sheet),
    ...Object.values(TANTRUM_SHEETS).map((s) => s.sheet),
    ...Object.values(SIT_SHEETS).map((s) => s.sheet),
    CRADLE_SHEET.sheet,
    HUG_SHEET.sheet,
    KISS_SHEET.sheet,
    ...CHARACTERS.map((c) => c.sheet),
    STAFF_CHARACTER.sheet,
    CHEF_CHARACTER.sheet,
  ];

  expect(sheets.length).toBeGreaterThanOrEqual(15);

  const absolute = sheets.filter((p) => p.startsWith("/"));
  expect(absolute).toEqual([]);

  const missing = sheets.filter((p) => !existsSync(path.join(publicDir, p)));
  expect(missing).toEqual([]);
});
