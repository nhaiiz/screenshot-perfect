import { expect, test } from "@playwright/test";

test.describe("VNVH Customer Browser Regression (Isolated Fixtures)", () => {
  test("navigates Landing -> Explore and keeps sticky header on scroll + Vé của tôi hover preload", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    const header = page.locator("header.marketplace-header");
    await expect(header).toBeVisible();
    await expect(header.getByText("Vừa Ngon Vừa Hời")).toBeVisible();
    await expect(header.getByText("TP. Hồ Chí Minh")).toBeVisible();
    await expect(header.getByRole("link", { name: "Xem danh sách Vé của tôi" })).toBeVisible();
    await expect(
      header.getByRole("link", { name: "Khám phá tất cả túi phần ăn hôm nay" }),
    ).toBeVisible();

    // Scroll down on Landing and hover over "Vé của tôi" (triggers /my-reservations route + CSS preload)
    await page.evaluate(() => window.scrollTo(0, 1200));
    await page.waitForTimeout(150);

    const beforeHoverBox = await header.boundingBox();
    expect(beforeHoverBox).not.toBeNull();
    expect(Math.abs(beforeHoverBox!.y)).toBeLessThanOrEqual(2);

    const ticketsLink = header.getByRole("link", { name: "Xem danh sách Vé của tôi" });
    await ticketsLink.hover();
    await page.waitForTimeout(300);

    const duringHoverBox = await header.boundingBox();
    expect(duringHoverBox).not.toBeNull();
    expect(Math.abs(duringHoverBox!.y)).toBeLessThanOrEqual(2);

    // Move away and hover "Khám phá túi", then navigate to /explore
    const exploreLink = header.getByRole("link", { name: "Khám phá tất cả túi phần ăn hôm nay" });
    await exploreLink.hover();
    await page.waitForTimeout(100);
    const exploreHoverBox = await header.boundingBox();
    expect(Math.abs(exploreHoverBox!.y)).toBeLessThanOrEqual(2);

    await exploreLink.click();
    await expect(page).toHaveURL(/\/explore/);
    await expect(page.locator("article.table-dish-article").first()).toBeVisible();
  });

  test("preserves existing product detail transition behavior from Explore", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/explore");

    const firstCardLink = page.locator("a.table-dish-card-link").first();
    await expect(firstCardLink).toBeVisible();
    await firstCardLink.click();

    await expect(page).toHaveURL(/\/bags\/[0-9a-f-]+/i);
    const detailHeader = page.locator("header").first();
    await expect(detailHeader).toBeVisible();
    const box = await detailHeader.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box!.y)).toBeLessThanOrEqual(2);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("keeps sticky header stable with zero horizontal overflow on mobile 390x844", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    const header = page.locator("header.marketplace-header");
    await expect(header).toBeVisible();

    // Keep the sticky position check independent of the page's smooth scroll animation.
    await page.evaluate(() => window.scrollTo({ top: 800, behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect.poll(async () => Math.abs((await header.boundingBox())?.y ?? Infinity))
      .toBeLessThanOrEqual(2);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  });
});
