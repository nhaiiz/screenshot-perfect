import { expect, test } from "@playwright/test";

const VIEWPORTS = [320, 375, 390, 430, 768, 1440] as const;

async function signInCustomer(page: import("@playwright/test").Page) {
  await page.goto("/my-reservations");
  await expect(page.getByLabel("Email")).toBeVisible();
  await page.getByLabel("Email").fill("khach@example.com");
  await page.getByRole("button", { name: /Gửi mã xác thực/i }).click();
  await expect(page.getByLabel("Mã 6 chữ số")).toBeVisible();
  await page.getByLabel("Mã 6 chữ số").fill("123456");
  await page.getByRole("button", { name: "Xác thực" }).click();
  await expect(page.getByRole("heading", { name: "Vé của tôi" })).toBeVisible();
  await expect(page.getByTestId("vnvh-stamp-card")).toBeVisible();
}

test.describe("VNVH L01.1 — StampCard on My Reservations", () => {
  test("displays all four preview states alongside active reservations on mobile 390px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInCustomer(page);

    const card = page.getByTestId("vnvh-stamp-card");
    await expect(card).toContainText("THE RESCUE CLUB");
    await expect(card).toContainText("CỨU 3 TÚI.");
    await expect(card).toContainText("Bắt đầu hành trình cứu bữa ngon.");

    // Tap the next empty slot directly to preview earning animation
    await page.getByRole("button", { name: /Túi 1: chạm để xem trước đóng dấu/i }).click();
    await expect(card).toContainText("Còn 2 túi nữa!");

    await page.getByRole("button", { name: "2/3" }).click();
    await expect(card).toContainText("Còn 1 túi nữa!");

    await page.getByRole("button", { name: "3/3" }).click();
    await expect(card).toContainText("Một bữa ngon dành riêng cho bạn!");
    await expect(card).toHaveAttribute("data-stamp-count", "3");

    // Existing reservation list remains visible and accessible
    await expect(page.getByText(/Sắp đến giờ nhận/i)).toBeVisible();
    // Standalone Refresh button and StampCard CTA must not exist
    await expect(page.getByRole("button", { name: /Làm mới/i })).toHaveCount(0);
    await expect(card.getByRole("link")).toHaveCount(0);
  });

  test("maintains zero horizontal overflow across mobile, tablet, and desktop viewports", async ({
    page,
  }) => {
    await signInCustomer(page);
    await page.getByRole("button", { name: "2/3" }).click();

    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }
  });

  test("respects prefers-reduced-motion when switching stamp preview states", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await signInCustomer(page);

    await page.getByRole("button", { name: "3/3" }).click();
    const card = page.getByTestId("vnvh-stamp-card");
    await expect(card).toHaveAttribute("data-stamp-count", "3");
    await expect(card).toContainText("Một bữa ngon dành riêng cho bạn!");
  });
});
