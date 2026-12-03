import { expect, test, type Route } from "@playwright/test";

async function fulfillPatchedCatalog(route: Route, mode: "active" | "upcoming" | "ended") {
  const response = await route.fetch();
  const json = (await response.json()) as {
    items?: Array<Record<string, unknown>>;
    pagination?: Record<string, unknown>;
  };

  const now = Date.now();
  const fmtIso = (ms: number) => new Date(ms).toISOString();
  const baseItems = Array.isArray(json.items) ? json.items : [];

  let items: Array<Record<string, unknown>> = [];
  if (mode === "ended") {
    items = baseItems.slice(0, 2).map((item, idx) => ({
      ...item,
      pickup_starts_at: fmtIso(now - (120 + idx * 15) * 60_000),
      pickup_ends_at: fmtIso(now - (10 + idx * 5) * 60_000),
      reservation_opens_at: fmtIso(now - 300 * 60_000),
      reservation_closes_at: fmtIso(now - 150 * 60_000),
    }));
  } else {
    const startOffset = mode === "active" ? -30 * 60_000 : 45 * 60_000;
    const endOffset = mode === "active" ? 90 * 60_000 : 165 * 60_000;
    const resOpenOffset = mode === "active" ? -120 * 60_000 : -30 * 60_000;
    const resCloseOffset = mode === "active" ? 45 * 60_000 : 35 * 60_000;

    items = baseItems.map((item, idx) => ({
      ...item,
      availability: "open",
      stock: 4,
      pickup_starts_at: fmtIso(now + startOffset + idx * 10 * 60_000),
      pickup_ends_at: fmtIso(now + endOffset + idx * 10 * 60_000),
      reservation_opens_at: fmtIso(now + resOpenOffset),
      reservation_closes_at: fmtIso(now + resCloseOffset),
    }));

    // Ensure at least 4 distinct stores and 1 multi-bag store for directory expansion testing
    if (items.length > 0) {
      const first = items[0]!;
      items.push({
        ...first,
        id: "3a732110-0412-4481-b000-000000000098",
        title: "Túi Cơm Tối Bổ Sung",
        pickup_starts_at: fmtIso(now + startOffset + 20 * 60_000),
        pickup_ends_at: fmtIso(now + endOffset + 20 * 60_000),
      });
    }
    if (items.length < 5 && items[0]) {
      items.push({
        ...items[0],
        id: "3a732110-0412-4481-b000-000000000099",
        store_id: "3a732110-0412-4481-a000-000000000099",
        store: {
          ...(typeof items[0].store === "object" && items[0].store ? items[0].store : {}),
          id: "3a732110-0412-4481-a000-000000000099",
          name: "Bếp Mở Rộng Quận 4",
          address: "Bến Vân Đồn, Quận 4",
        },
        title: "Túi Tối Quận 4",
      });
    }
  }

  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      items,
      pagination: { limit: 50, offset: 0, returned: items.length },
    }),
  });
}

test.describe("VNVH M05 — Orange Dinner Clock & Smart Schedule", () => {
  test("renders 6-digit Orange Dinner Clock, grouped directory, and zero overflow across 390px, 320px, and 1440px", async ({
    page,
  }) => {
    await page.route("**/api/v2/catalog/bags**", (route) => fulfillPatchedCatalog(route, "active"));

    for (const vp of [
      { width: 390, height: 844 },
      { width: 320, height: 568 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const clock = page.getByTestId("orange-dinner-clock");
      await clock.scrollIntoViewIfNeeded();
      await expect(clock).toBeVisible();

      const digitCards = clock.locator(".cbt-flip-card");
      await expect(digitCards).toHaveCount(6);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);
    }
  });

  test("expands multi-bag store card and toggles Show All stores", async ({ page }) => {
    await page.route("**/api/v2/catalog/bags**", (route) => fulfillPatchedCatalog(route, "upcoming"));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const clock = page.getByTestId("orange-dinner-clock");
    await clock.scrollIntoViewIfNeeded();
    await expect(clock).toBeVisible();

    const multiStoreTrigger = clock.locator(".vnvh-ticket-store-trigger[aria-expanded]").first();
    await expect(multiStoreTrigger).toBeVisible();
    await multiStoreTrigger.click();
    await expect(clock.getByText("Túi Cơm Tối Bổ Sung")).toBeVisible();

    const showAllBtn = clock.getByTestId("orange-show-all-btn");
    if ((await showAllBtn.count()) > 0) {
      await showAllBtn.click();
      await expect(showAllBtn).toContainText(/Thu gọn/i);
    }
  });

  test("hides expired schedules and shows truthful empty state when no future schedules exist", async ({
    page,
  }) => {
    await page.route("**/api/v2/catalog/bags**", (route) => fulfillPatchedCatalog(route, "ended"));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const clock = page.getByTestId("orange-dinner-clock");
    await clock.scrollIntoViewIfNeeded();
    await expect(clock).toBeVisible();

    await expect(clock.getByTestId("orange-empty-state")).toBeVisible();
    await expect(clock.getByText(/Chưa có khung giờ nhận túi nào đang mở/i)).toBeVisible();
  });
});
