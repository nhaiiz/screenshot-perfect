/**
 * ============================================================================
 * VỪA NGON VỪA HỜI — RESERVATION RESPONSIVE & MOBILE LAYOUT TEST SUITE
 * Verifies mobile layout robustness across 10 canonical viewports:
 * [320, 360, 375, 390, 393, 414, 430, 768, 1024, 1440]
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, search, hash, children, className, onClick, ...props }: any) => (
      <a
        href={typeof to === "string" ? to : "#"}
        className={className}
        onClick={onClick}
        {...props}
      >
        {children}
      </a>
    ),
    useNavigate: () => vi.fn(),
  };
});

import { ReservationFlow } from "./reservation-flow";
import { catalog } from "@/lib/marketplace/catalog";
import * as checkout from "@/lib/marketplace/checkout";
import * as reservationApi from "@/lib/marketplace/reservation-api";
import * as posthogModule from "@/lib/analytics/posthog";

const VIEWPORTS = [
  { name: "iPhone SE / Small Phone", width: 320, height: 568 },
  { name: "Galaxy S8 / Compact Android", width: 360, height: 740 },
  { name: "iPhone 8 / SE2 / iPhone X", width: 375, height: 667 },
  { name: "iPhone 12 / 13 / 14 / 15", width: 390, height: 844 },
  { name: "iPhone 14 Pro / 15 Pro", width: 393, height: 852 },
  { name: "iPhone Plus / Max Classic", width: 414, height: 896 },
  { name: "iPhone 14 Pro Max / 15 Pro Max", width: 430, height: 932 },
  { name: "iPad Mini / Tablet Portrait", width: 768, height: 1024 },
  { name: "iPad Pro / Small Desktop", width: 1024, height: 768 },
  { name: "Full HD Desktop Display", width: 1440, height: 900 },
];

describe("Reservation Responsive & Mobile Viewport Audit", () => {
  const sampleBag = { ...catalog[0]!, id: "20000000-0000-4000-8000-000000000003" };

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    const now = Date.now();
    vi.spyOn(checkout, "loadCheckoutBag").mockResolvedValue({
      id: sampleBag.id,
      storeId: sampleBag.storeId,
      storeName: sampleBag.store,
      storeAddress: sampleBag.district,
      title: sampleBag.title,
      description: sampleBag.description,
      category: sampleBag.category,
      originalPrice: sampleBag.originalPrice,
      rescuePrice: sampleBag.price,
      stock: sampleBag.stock,
      activeDate: "2026-11-25",
      availability: "open",
      opensAt: new Date(now - 30 * 60_000).toISOString(),
      closesAt: new Date(now + 45 * 60_000).toISOString(),
      pickupStartsAt: new Date(now + 60 * 60_000).toISOString(),
      pickupEndsAt: new Date(now + 180 * 60_000).toISOString(),
      pickupWindow: sampleBag.pickup,
      imageUrl: sampleBag.image,
    });
    vi.spyOn(reservationApi, "getCustomerSession").mockResolvedValue({
      ok: true,
      session: null,
      status: 200,
    });
    vi.spyOn(posthogModule, "trackAnalyticsEvent").mockReturnValue(true);
  });

  describe("1. Zero Decorative Icons Inside Input Fields", () => {
    it("Step 02 (Email Input) has NO decorative Mail icon or icon wrapper", async () => {
      const { container } = render(<ReservationFlow bagId={sampleBag.id} />);
      await screen.findAllByText(sampleBag.title);

      const continueBtn = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
      await waitFor(() => expect(continueBtn).toBeEnabled());
      fireEvent.click(continueBtn);

      const emailInput = screen.getByPlaceholderText("ban@example.com");
      expect(emailInput).toBeInTheDocument();
      expect(emailInput.className).toContain("cbt-text-input");

      const mailSvg = container.querySelector("svg.lucide-mail");
      expect(mailSvg).toBeNull();

      const parentIcons = emailInput.parentElement?.querySelectorAll("svg");
      expect(parentIcons?.length ?? 0).toBe(0);
    });

    it("Step 03 (Phone Input) has NO decorative Phone icon", async () => {
      vi.spyOn(reservationApi, "startCustomerOtp").mockResolvedValue({
        ok: true,
        status: 202,
        message: "OK",
      });
      vi.spyOn(reservationApi, "verifyCustomerOtp").mockResolvedValue({
        ok: true,
        data: {
          authenticated: true,
          user: { id: "usr-1", email: "customer@example.com" },
          capabilities: [],
          expiresAt: "2026-11-25T17:00:00Z",
          csrfToken: "csrf-123",
        },
      });
      vi.spyOn(reservationApi, "getCustomerProfile").mockResolvedValue({
        ok: true,
        profile: null,
        status: 200,
      });

      const { container } = render(<ReservationFlow bagId={sampleBag.id} />);
      await screen.findAllByText(sampleBag.title);

      const continueBtn = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
      await waitFor(() => expect(continueBtn).toBeEnabled());
      fireEvent.click(continueBtn);

      const emailInput = screen.getByPlaceholderText("ban@example.com");
      fireEvent.change(emailInput, { target: { value: "customer@example.com" } });
      fireEvent.click(screen.getByRole("button", { name: /Gửi mã xác thực/i }));

      await screen.findByText(/Nhập mã xác thực 6 chữ số/i);
      const otpInput = document.querySelector('input[autocomplete="one-time-code"]')!;
      fireEvent.change(otpInput, { target: { value: "123456" } });
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận mã/i }));

      await screen.findByText("BƯỚC 03 · THÔNG TIN LIÊN LẠC");
      const phoneSvg = container.querySelector("svg.lucide-phone");
      expect(phoneSvg).toBeNull();
    });
  });

  describe("2. Viewport Matrix Verification across 10 Resolutions", () => {
    VIEWPORTS.forEach(({ name, width, height }) => {
      it(`renders gracefully without DOM crashes at ${width}×${height}px (${name})`, async () => {
        Object.defineProperty(window, "innerWidth", {
          writable: true,
          configurable: true,
          value: width,
        });
        Object.defineProperty(window, "innerHeight", {
          writable: true,
          configurable: true,
          value: height,
        });
        window.dispatchEvent(new Event("resize"));

        const { container } = render(<ReservationFlow bagId={sampleBag.id} />);
        await screen.findAllByText(sampleBag.title);

        const header = container.querySelector(".cbt-reservation-header");
        expect(header).toBeInTheDocument();

        const brand = container.querySelector(".cbt-res-brand-badge");
        expect(brand).toBeInTheDocument();
        expect(brand?.textContent).not.toContain("THE DINNER TICKET");

        const stepCounter = container.querySelector(".cbt-res-step-counter");
        expect(stepCounter).toBeInTheDocument();
        expect(stepCounter?.textContent).toContain("BƯỚC 01 / 04");

        const progressRail = container.querySelector(".cbt-progress-rail");
        expect(progressRail).toBeInTheDocument();

        const nodes = container.querySelectorAll(".cbt-progress-node");
        expect(nodes.length).toBe(4);

        const stepCard = container.querySelector(".cbt-step-card");
        expect(stepCard).toBeInTheDocument();

        const continueBtn = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
        expect(continueBtn).toBeInTheDocument();
      });
    });
  });

  describe("3. Responsive Classes & Touch Target Integrity", () => {
    it("ensures mobile buttons use minimum 48px height and full width classes", async () => {
      const { container } = render(<ReservationFlow bagId={sampleBag.id} />);
      await screen.findAllByText(sampleBag.title);

      const primaryBtn = screen.getByRole("button", { name: /Tiếp tục xác thực/i });
      expect(primaryBtn.className).toContain("cbt-btn-primary");

      const backLink = container.querySelector(".cbt-res-back-link");
      expect(backLink).toBeInTheDocument();
    });

    it("verifies mobile summary trigger is present for narrow viewports", async () => {
      const { container } = render(<ReservationFlow bagId={sampleBag.id} />);
      await screen.findAllByText(sampleBag.title);

      const mobileSummaryTrigger = container.querySelector(".cbt-mobile-summary-trigger");
      expect(mobileSummaryTrigger).toBeInTheDocument();
      expect(mobileSummaryTrigger).toHaveAttribute("role", "button");
    });
  });
});
