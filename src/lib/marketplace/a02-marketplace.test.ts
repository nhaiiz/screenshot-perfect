import { beforeEach, describe, expect, it } from "vitest";
import { clearRecordedEvents, getRecordedEvents, maskPhone, trackEvent } from "./events";
import { MOCK_ADMIN_USER, MOCK_SELLER_USERS, mockMarketplace } from "./mock-service";
import { CBT_GOOGLE_SHEETS_SPEC, generateSheetCsvPreview } from "./sheets-export-spec";

describe("A02 Market Validation MVP — Domain & Business Rules", () => {
  beforeEach(() => {
    clearRecordedEvents();
  });

  describe("1. Role Isolation & Seller Authorization", () => {
    it("prevents seller from verifying pickup codes belonging to another store", () => {
      const seller1 = MOCK_SELLER_USERS[0]; // Tiệm Bánh Mới (str_banh_moi)
      const seller2 = MOCK_SELLER_USERS[1]; // Bếp Cơm Cô Ba (str_com_coba)

      expect(seller1).toBeDefined();
      expect(seller2).toBeDefined();

      if (!seller1 || !seller2) return;

      // Reserve bag from Seller 1
      const res = mockMarketplace.reserveBag("bag_01", "0901234567");

      // Seller 2 attempts to verify Seller 1's reservation -> MUST THROW
      expect(() => {
        mockMarketplace.verifyPickupCode(res.pickupCode, seller2.storeId!, seller2.id);
      }).toThrow(/Mã này thuộc về một quán khác/);

      // Seller 1 verifies their own reservation -> MUST SUCCEED
      const verified = mockMarketplace.verifyPickupCode(
        res.pickupCode,
        seller1.storeId!,
        seller1.id,
      );
      expect(verified.status).toBe("delivered");
      expect(verified.deliveredAt).toBeDefined();
    });

    it("prevents duplicate pickup code verification", () => {
      const seller1 = MOCK_SELLER_USERS[0];
      if (!seller1) return;

      const res = mockMarketplace.reserveBag("bag_01", "0901234567");
      mockMarketplace.verifyPickupCode(res.pickupCode, seller1.storeId!, seller1.id);

      // Second verification attempt on already delivered bag -> MUST THROW
      expect(() => {
        mockMarketplace.verifyPickupCode(res.pickupCode, seller1.storeId!, seller1.id);
      }).toThrow(/đã được giao trước đó/);
    });
  });

  describe("2. Reservation Workflow & Sold-Out Locking", () => {
    it("atomically decrements stock and locks bag when stock reaches 0", () => {
      const bag = mockMarketplace.getBagById("bag_04");
      expect(bag).toBeDefined();
      if (!bag) return;

      const initialStock = bag.stock;
      const res = mockMarketplace.reserveBag("bag_04", "0911223344");
      expect(res.pickupCode).toMatch(/^CBT-\d{4}$/);
      expect(bag.stock).toBe(initialStock - 1);

      // Drain remaining stock to 0
      while (bag.stock > 0) {
        mockMarketplace.reserveBag("bag_04", "0911223344");
      }

      expect(bag.status).toBe("sold_out");

      // Attempting to reserve sold out bag -> MUST THROW
      expect(() => {
        mockMarketplace.reserveBag("bag_04", "0911223344");
      }).toThrow(/đã hết số lượng hôm nay/);
    });
  });

  describe("3. Customer Registration & Onboarding Survey", () => {
    it("stores onboarding survey responses and generates personal referral code", () => {
      const customer = mockMarketplace.registerCustomer(
        "0987654321",
        {
          acquisitionSource: "poster_qr",
          knowsTeamMember: true,
          teamMemberName: "Lê Văn A",
        },
        {
          utmCampaign: "POSTER_Q1_01",
          trackedSource: "poster:POSTER_Q1_01",
        },
      );

      expect(customer.phone).toBe("0987654321");
      expect(customer.survey.acquisitionSource).toBe("poster_qr");
      expect(customer.survey.knowsTeamMember).toBe(true);
      expect(customer.survey.teamMemberName).toBe("Lê Văn A");
      expect(customer.personalReferralCode).toMatch(/^CBT/);
      expect(customer.attribution.trackedSource).toBe("poster:POSTER_Q1_01");
      expect(customer.attribution.selfReportedSource).toBe("poster_qr");
    });
  });

  describe("4. Verified Post-Pickup Ratings", () => {
    it("allows ratings only for delivered reservations", () => {
      const res = mockMarketplace.reserveBag("bag_01", "0933445566");

      // Cannot rate before pickup
      expect(() => {
        mockMarketplace.submitRating(res.id, 5, "Ngon!");
      }).toThrow(/Chỉ có thể đánh giá sau khi đã nhận túi/);

      // Deliver first
      res.status = "delivered";
      const rating = mockMarketplace.submitRating(res.id, 5, "Rất tươi và nóng!");
      expect(rating.rating).toBe(5);
      expect(rating.comment).toBe("Rất tươi và nóng!");
    });
  });

  describe("5. Zero-PII Analytics & Privacy Protection", () => {
    it("masks phone numbers and strips private codes from analytics payloads", () => {
      expect(maskPhone("0901234567")).toBe("090***4567");

      const evt = trackEvent("reserve_success", {
        customerPhone: "0901234567",
        pickup_code: "CBT-9999",
        grossAmount: 40000,
      });

      expect(evt).not.toBeNull();
      if (!evt) return;

      // Sensitive fields must be masked/protected
      expect(evt.properties["customerPhone"]).toBe("090***4567");
      expect(evt.properties["pickup_code"]).toBe("[PROTECTED]");
      expect(evt.properties["grossAmount"]).toBe(40000);
    });

    it("deduplicates identical events during re-renders or GSAP scrub updates", () => {
      const evt1 = trackEvent("story_progress", { progress: 50 }, { dedupeKey: "sess1_prog_50" });
      const evt2 = trackEvent("story_progress", { progress: 50 }, { dedupeKey: "sess1_prog_50" });

      expect(evt1).not.toBeNull();
      expect(evt2).toBeNull(); // Suppressed duplicate
    });

    it("tracks reminder_click intent with full taxonomy and zero-PII protection", () => {
      const evt = trackEvent(
        "reminder_click",
        {
          placement: "next_dinner_timetable",
          route: "/",
          clock_mode: "countdown",
          target_time: "16:30",
          target_store: "Quầy Cà Phê Nâu",
          target_timestamp: 1763901000000,
          next_opening_at: "2026-11-23T09:30:00.000Z",
          schedule_id: "sched_quay_ca_phe_nau",
          source: "direct",
          has_active_window: false,
          phone: "0901234567", // Attempt to inject phone
          token: "secret_token_123", // Attempt to inject token
        },
        { dedupeKey: "test_reminder_click_1" }
      );

      expect(evt).not.toBeNull();
      expect(evt?.eventName).toBe("reminder_click");
      expect(evt?.properties["placement"]).toBe("next_dinner_timetable");
      expect(evt?.properties["clock_mode"]).toBe("countdown");
      expect(evt?.properties["target_time"]).toBe("16:30");
      expect(evt?.properties["phone"]).toBe("090***4567"); // Masked
      expect(evt?.properties["token"]).toBe("[PROTECTED]"); // Shielded
    });
  });

  describe("6. Daily Google Sheets Export Specification", () => {
    it("defines exactly 10 scheduled sheets with dedupe keys and columns", () => {
      expect(CBT_GOOGLE_SHEETS_SPEC).toHaveLength(10);
      const names = CBT_GOOGLE_SHEETS_SPEC.map((s) => s.sheetName);

      expect(names).toContain("Daily_Summary");
      expect(names).toContain("Events");
      expect(names).toContain("Campaigns");
      expect(names).toContain("Onboarding");
      expect(names).toContain("Reservations");
      expect(names).toContain("Seller_Performance");
      expect(names).toContain("Reviews");
      expect(names).toContain("Referrals");
      expect(names).toContain("Retention");
      expect(names).toContain("Export_Log");

      for (const spec of CBT_GOOGLE_SHEETS_SPEC) {
        expect(spec.columns.length).toBeGreaterThan(0);
        expect(spec.dedupeKey).toBeDefined();
      }
    });

    it("generates valid CSV previews with UTF-8 BOM", () => {
      const csv = generateSheetCsvPreview("Daily_Summary", [
        {
          date_vn: "2026-11-21",
          total_bags_published: 10,
          total_bags_reserved: 8,
          total_pickups_completed: 7,
          pickup_completion_rate: "87.5%",
          gross_merchandise_value_gmv: 320000,
          merchant_payable_75pct: 240000,
          platform_net_revenue_25pct: 80000,
          unique_reserving_customers: 6,
          new_registered_customers: 4,
          active_sellers_count: 2,
        },
      ]);

      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain("date_vn");
      expect(csv).toContain("2026-11-21");
    });
  });
});
