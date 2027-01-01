import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { BUILD_TILES, FARM_LAND_PRICES, FASHION_ITEMS, HOUSE_WALLS, LIVESTOCK_ANIMALS, LIVESTOCK_BARNS, RODS, decorationsForSale, formatMoney, formatMoneyFull, formatPrice, housesForSale, scaled } from "@boba/shared";

test("short money: commas under 10,000, then K / M / B rounded down without spare zeros", () => {
  const cases: [number, string][] = [
    [0, "$0"],
    [950, "$950"],
    [999, "$999"],
    [1000, "$1,000"],
    [1500, "$1,500"],
    [9999, "$9,999"],
    [10_000, "$10K"],
    [10_099, "$10K"],
    [10_100, "$10.1K"],
    [12_500, "$12.5K"],
    [12_599, "$12.5K"],
    [100_000, "$100K"],
    [999_949, "$999.9K"],
    [999_999, "$999.9K"],
    [1_000_000, "$1M"],
    [1_009_999, "$1M"],
    [1_050_000, "$1.05M"],
    [1_100_000, "$1.1M"],
    [1_150_000, "$1.15M"],
    [1_250_000, "$1.25M"],
    [99_999_999, "$99.99M"],
    [999_999_999, "$999.99M"],
    [1_000_000_000, "$1B"],
    [2_400_000_000, "$2.4B"],
    [1_234_567_890_123, "$1,234.56B"],
  ];
  for (const [n, text] of cases) {
    assert.equal(formatMoney(n), text, String(n));
    if (n) assert.equal(formatMoney(-n), `-${text}`, String(-n));
  }
});

test("short money never says more than there is, at every step", () => {
  const value = (text: string) => {
    const [, n, unit] = /^\$([\d,.]+)([KMB]?)$/.exec(text)!;
    return Math.round(Number(n.replaceAll(",", "")) * { "": 1, K: 1e3, M: 1e6, B: 1e9 }[unit]!);
  };
  for (let n = 1; n < 3e9; n = Math.ceil(n * 1.0137)) {
    for (const at of [n, Math.ceil(n / 1e4) * 1e4, Math.ceil(n / 100) * 100]) {
      const said = value(formatMoney(at));
      assert.ok(said <= at && at - said < Math.max(1, at / 100), `${at} -> ${formatMoney(at)}`);
    }
  }
  assert.equal(value(formatMoney(4_350_000)), 4_350_000);
});

test("full money keeps every digit; odd input never prints NaN or -$0", () => {
  assert.equal(formatMoneyFull(1_234_567), "$1,234,567");
  assert.equal(formatMoneyFull(500), "$500");
  assert.equal(formatMoneyFull(-12_500), "-$12,500");
  for (const format of [formatMoney, formatMoneyFull]) {
    assert.equal(format(1500.9), "$1,500");
    assert.equal(format(-0.5), "$0");
    assert.equal(format(-0), "$0");
    assert.equal(format(NaN), "$0");
    assert.equal(format(undefined as unknown as number), "$0");
  }
});

test("a listed price is short only when that is the exact price", () => {
  const cases: [number, string][] = [
    [0, "$0"],
    [9999, "$9,999"],
    [10_000, "$10K"],
    [12_500, "$12.5K"],
    [12_550, "$12,550"],
    [500_000, "$500K"],
    [1_250_000, "$1.25M"],
    [1_250_001, "$1,250,001"],
  ];
  for (const [n, text] of cases) assert.equal(formatPrice(n), text, String(n));
});

test("no price of the game loses digits when it is written short", () => {
  const prices = [
    ...[decorationsForSale(), Object.values(BUILD_TILES), HOUSE_WALLS, RODS, housesForSale(), LIVESTOCK_BARNS, LIVESTOCK_ANIMALS].flatMap((list) => list.map((d) => d.price)),
    ...FARM_LAND_PRICES,
    ...Object.values(FASHION_ITEMS).map((item) => scaled(item.price)),
  ];
  assert.ok(prices.length > 300 && prices.every(Number.isFinite));
  assert.deepEqual(prices.filter((p) => formatPrice(p) !== formatMoney(p)), []);
});

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The one place that may put "$" before a number. */
const FORMATTER = "shared/src/money.ts";
/** Lines that are not read by players, and why. */
const EXCEPTIONS: { file: string; has: string; why: string }[] = [
  { file: "server/src/admin.ts", has: "console.log(", why: "server log: exact numbers" },
  { file: "server/src/rooms/BobaShopRoom.ts", has: "console.log(", why: "server log: exact numbers" },
  { file: "server/src/shop/SharedShop.ts", has: "console.log(", why: "server log: exact numbers" },
  { file: "server/src/shop/SharedShop.ts", has: "storage holds $", why: "internal error of the save check: exact numbers" },
];
/** Money just received must show every digit. */
const SHORT_RECEIPT = /(Đã bán|Đã trả giống)[^`]*: \+\$\{formatMoney\(/;
/** `$${...}`, "$" + n, a string ending in "$", and amounts after "Đã bán ...: +" written without the formatter. */
const RAW = [/\$\$\{/, /(?<![\\\w)\]}?*])\$["'`]/, /: \+\$\{(?!formatMoney)[^}]*\}(?! EXP)/];

const sources = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => relative(ROOT, join(ROOT, dir, f)).split(sep).join("/"));

test("no money is printed past the shared formatter", () => {
  const used = new Set<object>();
  const raw: string[] = [];
  const short: string[] = [];
  for (const file of ["client/src", "server/src", "shared/src"].flatMap(sources)) {
    if (file === FORMATTER) continue;
    readFileSync(join(ROOT, file), "utf8").split("\n").forEach((line, i) => {
      if (SHORT_RECEIPT.test(line)) short.push(`${file}:${i + 1} ${line.trim()}`);
      if (!RAW.some((re) => re.test(line))) return;
      const allowed = EXCEPTIONS.find((e) => e.file === file && line.includes(e.has));
      if (allowed) used.add(allowed);
      else raw.push(`${file}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(short, [], "use formatMoneyFull for money just received");
  assert.deepEqual(raw, [], "use formatMoney / formatPrice / formatMoneyFull (shared/src/money.ts)");
  assert.deepEqual(EXCEPTIONS.filter((e) => !used.has(e)), [], "exceptions nobody needs any more");
});

test("the scan does find raw money", () => {
  assert.match("`Đã bán hết kho: +${formatMoney(total)}`", SHORT_RECEIPT);
  assert.doesNotMatch("`Đã bán hết kho: +${formatMoneyFull(total)}`", SHORT_RECEIPT);
  for (const line of ["`+$${amount}`", 'el.textContent = "$" + n;', "`⭐ $${v.stars.join(\" · $\")}`", '["$", n].join("")', "`Đã bán hết kho: +${total}`"]) {
    assert.ok(RAW.some((re) => re.test(line)), line);
  }
  for (const line of ["`+${formatMoney(amount)}`", "/^\\d+$/.test(raw)", "`Đã bán: +${formatMoney(total)}`", 'const $ = Callbacks.get(room);']) {
    assert.ok(!RAW.some((re) => re.test(line)), line);
  }
});
