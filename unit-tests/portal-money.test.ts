// The admin portal is one static page: it holds a copy of shared/src/money.ts, kept equal by this test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { formatMoney, formatMoneyFull } from "@boba/shared";

const page = readFileSync(new URL("../server/portal/index.html", import.meta.url), "utf8");
const [, block] = /(\/\* money:start[\s\S]*?\/\* money:end \*\/)/.exec(page)!;
const portal = new Function(`${block}; return { fmtMoney, fmtMoneyFull, parseMoney, maskMoney };`)() as {
  fmtMoney(n: number): string;
  fmtMoneyFull(n: number): string;
  parseMoney(text: string): number;
  maskMoney(text: string, caret: number, before?: string, inputType?: string): { text: string; caret: number };
};

test("the portal writes money exactly like the game", () => {
  const amounts = [0, -0, 0.5, -0.5, 1500.9, NaN, undefined as unknown as number, Infinity];
  for (const edge of [1e3, 1e4, 1e5, 1e6, 1.15e6, 1e7, 1e9, 2.4e9, 1e12]) for (const d of [-1, 0, 1, 50, 99, 100, 10_000]) amounts.push(edge + d);
  for (let n = 1; n < 1e13; n = Math.ceil(n * 1.037)) amounts.push(n);
  for (const n of amounts.flatMap((a) => [a, -a])) {
    assert.equal(portal.fmtMoney(n), formatMoney(n), String(n));
    assert.equal(portal.fmtMoneyFull(n), formatMoneyFull(n), String(n));
  }
});

test("the portal prints no money past those functions", () => {
  assert.deepEqual(page.replace(block, "").split("\n").filter((line) => /["'`]\$["'`]|\$\$\{/.test(line)), []);
});

test("money fields read whole numbers only", () => {
  const cases: [string, number][] = [
    ["1,250,000", 1_250_000], ["1.250.000", 1_250_000], ["$1 250 000", 1_250_000], ["-12,500", -12_500],
    ["\u221250", -50], ["+50", 50], ["0", 0], ["007", 7],
    ["", NaN], ["-", NaN], ["1.5", NaN], ["12a", NaN], ["1e5", NaN], ["5-3", NaN], ["99999999999999999999", NaN],
  ];
  for (const [text, n] of cases) assert.equal(portal.parseMoney(text), n, text);
});

test("money fields place commas and keep the caret; `|` is the caret", () => {
  const edit = (text: string, before = "", type = "insertText") => {
    const out = portal.maskMoney(text.replace("|", ""), text.indexOf("|"), before, type);
    return `${out.text.slice(0, out.caret)}|${out.text.slice(out.caret)}`;
  };
  assert.equal(edit("1250|"), "1,250|");
  assert.equal(edit("-1250|"), "-1,250|");
  assert.equal(edit("-|"), "-|");
  assert.equal(edit("1.250.000|"), "1,250,000|");
  assert.equal(edit("1.5|"), "1.5|");
  assert.equal(edit("|"), "|");
  // Only the comma went: take the digit on the side of the key.
  assert.equal(edit("1|250", "1,250", "deleteContentBackward"), "|250");
  assert.equal(edit("1|250", "1,250", "deleteContentForward"), "1|50");
  assert.equal(edit("-12|500", "-12,500", "deleteContentBackward"), "-1|,500");
  // A first digit about to be replaced leaves its zeros.
  assert.equal(edit("|,000,000", "1,000,000", "deleteContentBackward"), "|000,000");
});
