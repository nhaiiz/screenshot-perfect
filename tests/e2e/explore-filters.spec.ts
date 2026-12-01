import { expect, test } from "@playwright/test";

const VIEWPORTS = [320, 375, 390, 430, 768, 1280, 1440] as const;

test.describe("VNVH M01.1 — Explore Filter Editorial Minimalism", () => {
  test("supports Bottom Sheet store & sort selection, keyboard Escape, and focus restoration on 390px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/explore");

    const storeChip = page.getByRole("button", { name: /Cửa hàng/i });
    await expect(storeChip).toBeVisible();
    await storeChip.click();

    const storeDialog = page.getByRole("dialog", { name: "Cửa hàng" });
    await expect(storeDialog).toBeVisible();

    // Escape closes sheet and restores focus to triggering chip
    await page.keyboard.press("Escape");
    await expect(storeDialog).toBeHidden();
    await expect(storeChip).toBeFocused();

    // Open again and select a partner store
    await storeChip.click();
    await page.getByRole("radio", { name: "Bếp Mâm Nhỏ" }).click();
    await expect(storeDialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText("1 túi đồ ăn");

    // Open Sort Bottom Sheet and sort by price ascending
    const sortChip = page.getByRole("button", { name: /Sắp xếp/i });
    await sortChip.click();
    const sortDialog = page.getByRole("dialog", { name: "Sắp xếp" });
    await expect(sortDialog).toBeVisible();
    await page.getByRole("radio", { name: "Giá thấp trước" }).click();
    await expect(sortDialog).toBeHidden();

    // Switch to Mục lục view, then reset filters and verify Mục lục view is preserved
    await page.getByRole("radio", { name: "Chế độ Mục lục" }).click();
    await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
    await expect(page.getByRole("status")).toContainText("4 túi đồ ăn");
    await expect(page.getByRole("radio", { name: "Chế độ Mục lục" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
  });

  test("maintains zero horizontal overflow across all mobile, tablet, and desktop viewports", async ({
    page,
  }) => {
    await page.goto("/explore");
    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }
  });
});
