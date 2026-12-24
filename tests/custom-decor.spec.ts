import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { DECORATION_CATEGORIES } from "@boba/shared";
import { joinAsHost, openShopDecorate } from "./helpers";
import { TEST_SERVER_URL } from "./ports";

/**
 * Custom furniture e2e (task .agents/tasks/2026-11-25-task-05-hien-tai-moi-lan-them-noi-that-deu-phai.md):
 * - T1 drives the admin + public API directly (create / list / image / validation / delete).
 * - T2 drives the portal's upload -> analyze -> define -> save flow on /portal.
 * - T3 checks that a saved piece shows up in both Build and Decorate for a fresh player page.
 * - T4: every category of the portal form has its name and can be saved; there is no rotation field.
 * - T5: an oversized image is refused in Vietnamese, and a file that only starts like a PNG is refused.
 * playwright.config.ts starts the server with ADMIN_TOKEN=test-admin-token; a dev server without
 * the token would answer 404 instead of 401 on the admin routes.
 */
const SERVER = TEST_SERVER_URL;
const ADMIN_TOKEN = "test-admin-token";
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

/** Unique per test run; shops persist per username in server/data/. */
let userSeq = 0;
const uniqueUser = () => `p1-${Date.now().toString(36)}-${userSeq++}`;
/** Unique labels per test run: custom pieces persist in the shared store between tests. */
const uniqueLabel = (prefix: string) => `${prefix} ${Date.now().toString(36)}${userSeq++}`;

/** Decode an admin list response. */
async function customItems(request: APIRequestContext): Promise<{ kind: string; label: string; price: number; image?: string }[]> {
  const res = await request.get(`${SERVER}/admin/custom-decor`, { headers: AUTH });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { items: { kind: string; label: string; price: number; image?: string }[] }).items;
}

/** Delete a custom piece if it still exists (404 after an earlier delete is fine). */
async function deleteCustomPiece(request: APIRequestContext, kind: string | undefined): Promise<void> {
  if (!kind) return;
  await request.delete(`${SERVER}/admin/custom-decor/${encodeURIComponent(kind)}`, { headers: AUTH });
}

/** A valid PNG of the given size, drawn in a blank page (canvas -> dataURL -> base64 without prefix). */
async function makePng(page: Page, width: number, height: number): Promise<string> {
  await page.goto("about:blank");
  const dataUrl = await page.evaluate(
    ({ width, height }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#7a5230";
      ctx.fillRect(0, 0, width, height);
      return canvas.toDataURL("image/png");
    },
    { width, height },
  );
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

test("T1: custom decor API — create (auto kind), public list/image, bad image and bad price are 400, delete, no token is 401", async ({
  page,
  request,
}) => {
  const label = uniqueLabel("Ghe");
  const imageBase64 = await makePng(page, 8, 8);
  let kind: string | undefined;

  try {
    // No token: the admin middleware answers 401 before the route runs.
    const noAuth = await request.post(`${SERVER}/admin/custom-decor`, {
      data: { def: { label, price: 55 }, imageBase64 },
    });
    expect(noAuth.status()).toBe(401);

    // 1. Create with auth: no kind sent, the server derives one from the label.
    const created = await request.post(`${SERVER}/admin/custom-decor`, {
      headers: AUTH,
      data: {
        def: {
          label,
          price: 55,
          category: "seating",
          layer: "object",
          width: 30,
          height: 20,
          imageHeight: 50,
          rotation: "flip",
          role: "seat",
        },
        imageBase64,
      },
    });
    expect(created.status()).toBe(200);
    const createdBody = (await created.json()) as { ok: boolean; def: { kind: string; price: number } };
    expect(createdBody.ok).toBe(true);
    expect(createdBody.def.kind).toMatch(/^custom_/);
    kind = createdBody.def.kind;

    // 2. The public list (no token) has it with the right price and image URL.
    const publicList = await request.get(`${SERVER}/custom-decor`);
    expect(publicList.status()).toBe(200);
    const items = ((await publicList.json()) as { items: { kind: string; price: number; image: string }[] }).items;
    const item = items.find((i) => i.kind === kind);
    expect(item).toMatchObject({ price: 55 });
    expect(item!.image.endsWith(`/${kind}.png`)).toBe(true);

    // 3. The cut-out PNG is served with image/png.
    const image = await request.get(`${SERVER}/custom-decor/${kind}.png`);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toContain("image/png");

    // 4. imageBase64 that is not a PNG is rejected.
    const badImage = await request.post(`${SERVER}/admin/custom-decor`, {
      headers: AUTH,
      data: { def: { label: uniqueLabel("Loi"), price: 10, layer: "object", width: 30, height: 20 }, imageBase64: "not-a-png" },
    });
    expect(badImage.status()).toBe(400);

    // 5. A negative price is rejected.
    const badPrice = await request.post(`${SERVER}/admin/custom-decor`, {
      headers: AUTH,
      data: { def: { label: uniqueLabel("Loi"), price: -5, layer: "object", width: 30, height: 20 }, imageBase64 },
    });
    expect(badPrice.status()).toBe(400);

    // 6. Deleting the piece succeeds.
    const del = await request.delete(`${SERVER}/admin/custom-decor/${encodeURIComponent(kind)}`, { headers: AUTH });
    expect(del.status()).toBe(200);

    // 7. The public list no longer has it.
    const afterDelete = await request.get(`${SERVER}/custom-decor`);
    expect(afterDelete.status()).toBe(200);
    const remaining = ((await afterDelete.json()) as { items: { kind: string }[] }).items;
    expect(remaining.some((i) => i.kind === kind)).toBe(false);
    kind = undefined;
  } finally {
    await deleteCustomPiece(request, kind);
  }
});

test("T2: portal analyze — an image with two items on white gives two cards, defining + saving one stores it and lists it", async ({
  page,
  request,
}) => {
  const label = uniqueLabel("Ghe");
  let kind: string | undefined;

  try {
    // Set the portal up first, then draw the 300x120 test image in that page.
    await page.goto(`${SERVER}/portal`);
    await page.fill("#tokenInput", ADMIN_TOKEN);
    await page.click("#loginBtn");
    await expect(page.locator("#openCustomBtn")).toBeVisible();

    const dataUrl = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = 120;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#d32f2f";
      ctx.fillRect(30, 30, 40, 60);
      ctx.fillStyle = "#1976d2";
      ctx.fillRect(180, 35, 50, 50);
      return canvas.toDataURL("image/png");
    });
    const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");

    // 1. Open the custom furniture section.
    await page.click("#openCustomBtn");
    await expect(page.locator("#customView")).toBeVisible();

    // 2. Pick the image, 3. analyze: two separate pieces are found.
    await page.locator("#customFile").setInputFiles({ name: "furniture.png", mimeType: "image/png", buffer });
    await page.click("#analyzeBtn");
    await expect(page.locator(".cd-candidate")).toHaveCount(2);

    // 4. Define the first piece and save it.
    const card = page.locator(".cd-candidate").first();
    await card.locator(".cd-form input").nth(0).fill(label);
    await card.locator(".cd-form input").nth(1).fill("70");
    await card.locator("select").nth(0).selectOption("seating");
    await card.locator("select").nth(1).selectOption("object");
    await card.getByRole("button", { name: "Lưu" }).click();
    await expect(card).toContainText("Đã lưu");

    // 5. The "added pieces" list has a row with the new name.
    await expect(page.locator("#customItemsBody tr", { hasText: label })).toHaveCount(1);

    // Cleanup through the API: find the kind by label.
    const item = (await customItems(request)).find((i) => i.label === label);
    expect(item).toBeDefined();
    kind = item!.kind;
    const del = await request.delete(`${SERVER}/admin/custom-decor/${encodeURIComponent(kind)}`, { headers: AUTH });
    expect(del.status()).toBe(200);
    kind = undefined;
  } finally {
    await deleteCustomPiece(request, kind);
  }
});

test("T3: a saved custom piece shows up in Build and (when enabled) in Decorate with its server image", async ({ page, request }) => {
  const label = uniqueLabel("Ghe");
  const imageBase64 = await makePng(page, 8, 8);
  let kind: string | undefined;

  try {
    // Create the piece BEFORE the player page opens: the client loads the catalog on page load.
    const created = await request.post(`${SERVER}/admin/custom-decor`, {
      headers: AUTH,
      data: {
        def: { label, price: 60, category: "seating", layer: "object", width: 30, height: 20, imageHeight: 50 },
        imageBase64,
      },
    });
    expect(created.status()).toBe(200);
    kind = ((await created.json()) as { def: { kind: string } }).def.kind;
    expect(kind).toMatch(/^custom_/);

    // 1. A fresh player joins (players start in the yard).
    await joinAsHost(page, uniqueUser());

    // 2. Build mode lists the custom piece.
    await expect(page.locator("#build-btn")).toBeEnabled();
    await page.click("#build-btn");
    await expect(page.locator("#build-panel .build-item").first()).toBeVisible();
    await expect(page.locator("#build-panel .build-item", { hasText: label })).toHaveCount(1);

    // 3. Close Build, then check Decorate if it is enabled from the yard.
    await page.click("#build-btn");
    {
      await openShopDecorate(page);
      await page.evaluate(() =>
        document.querySelectorAll<HTMLDetailsElement>("#decor-panel details.decor-section").forEach((s) => (s.open = true)),
      );
      const card = page.locator("#decor-panel .decor-item", { hasText: label });
      await expect(card).toHaveCount(1);
      const img = card.locator("img.swatch-img");
      await expect(img).toHaveAttribute("src", new RegExp(`^https?://.+/${kind}\\.png$`));
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }

    // 4. Cleanup (the player never bought the piece, so the delete is allowed).
    const del = await request.delete(`${SERVER}/admin/custom-decor/${encodeURIComponent(kind)}`, { headers: AUTH });
    expect(del.status()).toBe(200);
    kind = undefined;
  } finally {
    await deleteCustomPiece(request, kind);
  }
});

/** Log in to the portal and open the custom furniture section. */
async function openCustomFurniture(page: Page): Promise<void> {
  await page.goto(`${SERVER}/portal`);
  await page.fill("#tokenInput", ADMIN_TOKEN);
  await page.click("#loginBtn");
  await page.click("#openCustomBtn");
  await expect(page.locator("#customView")).toBeVisible();
}

test("T4: every category in the portal has a name and can be saved", async ({ page, request }) => {
  const labels = new Map(DECORATION_CATEGORIES.map((c) => [c.id, uniqueLabel(`Mon ${c.id}`)]));
  try {
    await openCustomFurniture(page);
    // One picture with one block per category: a card for each.
    const dataUrl = await page.evaluate((count) => {
      const canvas = document.createElement("canvas");
      canvas.width = count * 80;
      canvas.height = 100;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#1976d2";
      for (let i = 0; i < count; i++) ctx.fillRect(i * 80 + 20, 30, 40, 40);
      return canvas.toDataURL("image/png");
    }, DECORATION_CATEGORIES.length);
    const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    await page.locator("#customFile").setInputFiles({ name: "furniture.png", mimeType: "image/png", buffer });
    await page.click("#analyzeBtn");
    const cards = page.locator(".cd-candidate");
    await expect(cards).toHaveCount(DECORATION_CATEGORIES.length);

    const select = cards.first().getByLabel("Nhóm");
    const options = await select.locator("option").evaluateAll((els) =>
      els.map((el) => ({ id: (el as HTMLOptionElement).value, title: el.textContent })),
    );
    expect(options).toEqual(DECORATION_CATEGORIES.map(({ id, title }) => ({ id, title })));
    await expect(cards.first().locator(".cd-form")).not.toContainText("Xoay");

    for (const [i, { id, title }] of DECORATION_CATEGORIES.entries()) {
      const card = cards.nth(i);
      const label = labels.get(id)!;
      await card.getByLabel("Tên món").fill(label);
      await card.getByLabel("Nhóm").selectOption(id);
      await card.getByRole("button", { name: "Lưu" }).click();
      await expect(card).toContainText("Đã lưu");
      await expect(page.locator("#customItemsBody tr", { hasText: label })).toContainText(title);
    }
    const saved = (await customItems(request)) as { label: string; category?: string }[];
    for (const [id, label] of labels) expect(saved.find((item) => item.label === label)?.category).toBe(id);
  } finally {
    const mine = new Set(labels.values());
    for (const item of await customItems(request)) if (mine.has(item.label)) await deleteCustomPiece(request, item.kind);
  }
});

test("T5: oversized and fake PNG images are refused with a readable reason", async ({ page, request }) => {
  const def = { label: uniqueLabel("Loi"), price: 10, layer: "object", width: 30, height: 20, imageHeight: 50 };
  const post = (imageBase64: string) => request.post(`${SERVER}/admin/custom-decor`, { headers: AUTH, data: { def, imageBase64 } });

  // Right first 4 bytes, wrong rest of the signature.
  const fake = await post(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 1, 2, 3, 4]).toString("base64"));
  expect(fake.status()).toBe(400);
  expect(((await fake.json()) as { error: string }).error).toContain("PNG");

  // Over the picture limit but within the request limit.
  const png = Buffer.from(await makePng(page, 8, 8), "base64");
  const big = await post(Buffer.concat([png, Buffer.alloc(300_000)]).toString("base64"));
  expect(big.status()).toBe(400);
  expect(((await big.json()) as { error: string }).error).toContain("Ảnh quá lớn");

  // Over the request limit, through the portal: a noisy picture that hardly compresses.
  await openCustomFurniture(page);
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 700;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(700, 700);
    for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : Math.random() * 200;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 700, 700);
    ctx.putImageData(image, 0, 0, 20, 20, 660, 660);
    return canvas.toDataURL("image/png");
  });
  const buffer = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  expect(buffer.length).toBeGreaterThan(1_000_000);
  await page.locator("#customFile").setInputFiles({ name: "big.png", mimeType: "image/png", buffer });
  await page.click("#analyzeBtn");
  const card = page.locator(".cd-candidate").first();
  await card.getByLabel("Tên món").fill(def.label);
  const refused = page.waitForResponse((r) => r.url().endsWith("/admin/custom-decor") && r.request().method() === "POST");
  await card.getByRole("button", { name: "Lưu" }).click();
  expect((await refused).status()).toBe(413);
  await expect(page.locator("body")).toContainText("Ảnh quá lớn");
  await expect(page.locator("body")).not.toContainText("HTTP 413");
  expect((await customItems(request)).some((item) => item.label === def.label)).toBe(false);
});
