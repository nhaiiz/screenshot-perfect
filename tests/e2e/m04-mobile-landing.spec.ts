import { expect, test } from "@playwright/test";

test.describe("VNVH M04.3.1 — Mobile Landing Geometry & Isolation", () => {
  test("sticky CTA is viewport-fixed, clears footer, and cleans up on desktop resize", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);

    const sticky = page.getByTestId("m04-sticky-cta");
    await expect(sticky).toHaveCount(0);

    // Scroll past hero primary CTA
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(400);
    await expect(sticky).toBeVisible();

    const geometry = await sticky.evaluate((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        position: style.position,
        bottom: Math.round(rect.bottom),
        viewportHeight: window.innerHeight,
      };
    });
    expect(geometry.position).toBe("fixed");
    expect(geometry.bottom).toBe(geometry.viewportHeight);

    // Scroll to the very bottom: final footer link must remain unobstructed above sticky bar
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(400);
    const footerClearance = await page.evaluate(() => {
      const stickyEl = document.querySelector('[data-testid="m04-sticky-cta"]');
      const footerLink = document.querySelector(".marketplace-footer-top-link");
      if (!stickyEl || !footerLink) return null;
      return {
        footerBottom: Math.round(footerLink.getBoundingClientRect().bottom),
        stickyTop: Math.round(stickyEl.getBoundingClientRect().top),
      };
    });
    expect(footerClearance).not.toBeNull();
    expect(footerClearance!.footerBottom).toBeLessThanOrEqual(footerClearance!.stickyTop);

    // Resize to desktop 1440px -> sticky CTA disappears and clearance CSS var is removed
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);
    await expect(sticky).toHaveCount(0);
    const desktopVar = await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--vnvh-m04-sticky-clearance")
    );
    expect(desktopVar).toBe("");

    // Resize back to mobile 390px -> sticky CTA returns cleanly while scrolled past hero
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(400);
    await expect(sticky).toBeVisible();
  });

  test("preview slider stays isolated from live clock & network, and honors reduced-motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });

    const todayVn = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // Ensure today's Vietnam service-date schedule is present regardless of test run hour
    await page.route("**/api/v2/catalog/bags*", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      if (Array.isArray(json?.items)) {
        json.items = json.items.map((bag: Record<string, unknown>) => ({
          ...bag,
          active_date: todayVn,
          opens_at: `${todayVn}T18:00:00+07:00`,
          closes_at: `${todayVn}T21:00:00+07:00`,
          pickupStartsAt: `${todayVn}T18:00:00+07:00`,
          pickupEndsAt: `${todayVn}T21:00:00+07:00`,
          reservationOpensAt: `${todayVn}T15:00:00+07:00`,
          reservationClosesAt: `${todayVn}T17:45:00+07:00`,
        }));
      }
      await route.fulfill({ response, json });
    });

    let apiCallsAfterLoad = 0;
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    page.on("request", (req) => {
      if (req.url().includes("/api/")) {
        apiCallsAfterLoad += 1;
      }
    });

    const clockHeadlineBefore = await page
      .locator(".cbt-next-dinner-headline")
      .first()
      .textContent();

    const slider = page.locator("#vnvh-m04-timeline-slider");
    await slider.scrollIntoViewIfNeeded();
    const minVal = await slider.getAttribute("min");
    const maxVal = await slider.getAttribute("max");
    expect(minVal).toBeTruthy();
    expect(maxVal).toBeTruthy();

    const midVal = String(
      Math.round((Number(minVal) + Number(maxVal)) / (2 * 900000)) * 900000
    );
    await slider.fill(midVal);
    await slider.dispatchEvent("change");
    await page.waitForTimeout(200);

    await expect(page.getByTestId("timeline-preview-badge")).toBeVisible();
    await expect(page.getByTestId("timeline-reset-btn")).toBeVisible();
    expect(apiCallsAfterLoad).toBe(0);

    const clockHeadlineAfter = await page
      .locator(".cbt-next-dinner-headline")
      .first()
      .textContent();
    expect(clockHeadlineAfter).toBe(clockHeadlineBefore);

    // ThreeStepsJourney visible under reduced-motion
    const steps = page.getByTestId("m04-three-steps");
    await steps.scrollIntoViewIfNeeded();
    await expect(steps).toBeVisible();
    await expect(steps).toContainText("Chọn bếp bạn thích");
  });
});
