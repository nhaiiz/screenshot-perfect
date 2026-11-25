import { describe, it, expect } from "vitest";
import {
  parsePickupWindow,
  isPickupWindowActive,
  evaluatePickupWindow,
  calculatePickupProgress,
  evaluateNextDinnerSchedule,
  resolveEffectiveAvailability,
  formatVietnamRelativeDayLabel,
  getEffectiveReservationClosesTimestamp,
  type ScheduleItemInput,
} from "./pickup-window";

describe("Pickup Window Logic & State Evaluation", () => {
  it("correctly parses standard Vietnamese en-dash and hyphen pickup windows", () => {
    const res1 = parsePickupWindow("18:00–20:00");
    expect(res1).not.toBeNull();
    expect(res1?.startTotalMinutes).toBe(18 * 60);
    expect(res1?.endTotalMinutes).toBe(20 * 60);

    const res2 = parsePickupWindow("17:30-19:30");
    expect(res2?.startTotalMinutes).toBe(17 * 60 + 30);
    expect(res2?.endTotalMinutes).toBe(19 * 60 + 30);
  });

  it("evaluates active status strictly as startTime <= current < endTime", () => {
    const windowStr = "17:30–19:30";
    const startMins = 17 * 60 + 30; // 1050
    const endMins = 19 * 60 + 30; // 1170

    // Exactly at 13:06 (time of user report) -> MUST BE FALSE
    const timeAt1306 = 13 * 60 + 6;
    expect(isPickupWindowActive(windowStr, timeAt1306)).toBe(false);

    // 1 minute before start -> false
    expect(isPickupWindowActive(windowStr, startMins - 1)).toBe(false);

    // Exactly at start -> true
    expect(isPickupWindowActive(windowStr, startMins)).toBe(true);

    // In the middle (18:30) -> true
    expect(isPickupWindowActive(windowStr, 18 * 60 + 30)).toBe(true);

    // 1 minute before end -> true
    expect(isPickupWindowActive(windowStr, endMins - 1)).toBe(true);

    // Exactly at end -> false (expired)
    expect(isPickupWindowActive(windowStr, endMins)).toBe(false);

    // After end (20:00) -> false
    expect(isPickupWindowActive(windowStr, 20 * 60)).toBe(false);
  });

  it("handles multiple overlapping windows independently", () => {
    const windowA = "16:30–18:30"; // 990 - 1110
    const windowB = "17:30–19:30"; // 1050 - 1170
    const windowC = "18:00–20:00"; // 1080 - 1200

    // At 13:06: All windows must be false (no active window)
    const time1306 = 13 * 60 + 6;
    expect(isPickupWindowActive(windowA, time1306)).toBe(false);
    expect(isPickupWindowActive(windowB, time1306)).toBe(false);
    expect(isPickupWindowActive(windowC, time1306)).toBe(false);

    // At 17:00: only windowA is active
    const time1700 = 17 * 60;
    expect(isPickupWindowActive(windowA, time1700)).toBe(true);
    expect(isPickupWindowActive(windowB, time1700)).toBe(false);
    expect(isPickupWindowActive(windowC, time1700)).toBe(false);

    // At 18:15: all three windows are active simultaneously
    const time1815 = 18 * 60 + 15;
    expect(isPickupWindowActive(windowA, time1815)).toBe(true);
    expect(isPickupWindowActive(windowB, time1815)).toBe(true);
    expect(isPickupWindowActive(windowC, time1815)).toBe(true);

    // At 18:45: windowA ended, windowB & windowC are active
    const time1845 = 18 * 60 + 45;
    expect(isPickupWindowActive(windowA, time1845)).toBe(false);
    expect(isPickupWindowActive(windowB, time1845)).toBe(true);
    expect(isPickupWindowActive(windowC, time1845)).toBe(true);

    // At 20:30: all windows have ended
    const time2030 = 20 * 60 + 30;
    expect(isPickupWindowActive(windowA, time2030)).toBe(false);
    expect(isPickupWindowActive(windowB, time2030)).toBe(false);
    expect(isPickupWindowActive(windowC, time2030)).toBe(false);
  });

  it("evaluates ticket pickup states: before, active, and ended with correct messaging", () => {
    const windowStr = "18:00–20:00";
    const today = "2026-11-22";

    // 1. Before collection (e.g. 15:30 -> 2h 30m before start)
    const time1530 = 15 * 60 + 30;
    const beforeResult = evaluatePickupWindow(windowStr, today, time1530);
    expect(beforeResult.state).toBe("before");
    expect(beforeResult.statusText).toContain("Chờ giờ mở nhận (18:00)");
    expect(beforeResult.timeRemainingText).toBe("Mở sau 2h 30p");
    expect(beforeResult.startFormatted).toBe("18:00");
    expect(beforeResult.endFormatted).toBe("20:00");

    // 2. Active collection (e.g. 18:45 -> 1h 15m remaining)
    const time1845 = 18 * 60 + 45;
    const activeResult = evaluatePickupWindow(windowStr, today, time1845);
    expect(activeResult.state).toBe("active");
    expect(activeResult.statusText).toBe("Đang trong khung giờ nhận túi");
    expect(activeResult.timeRemainingText).toBe("Còn 1h 15p");

    // 3. Ended collection (e.g. 20:15 -> ended at 20:00)
    const time2015 = 20 * 60 + 15;
    const endedResult = evaluatePickupWindow(windowStr, today, time2015);
    expect(endedResult.state).toBe("ended");
    expect(endedResult.statusText).toContain("kết thúc lúc 20:00");
    expect(endedResult.timeRemainingText).toBe("Đã qua giờ nhận túi hôm nay");

    // 4. Past date
    const pastResult = evaluatePickupWindow(windowStr, "2026-11-20", new Date("2026-11-22T10:00:00Z"));
    expect(pastResult.state).toBe("ended");
    expect(pastResult.isToday).toBe(false);

    // 5. Future date
    const futureResult = evaluatePickupWindow(windowStr, "2026-11-25", new Date("2026-11-22T10:00:00Z"));
    expect(futureResult.state).toBe("before");
    expect(futureResult.isToday).toBe(false);
  });

  it("calculates deterministic timeline progress: clamp((now - start) / (end - start), 0, 1)", () => {
    const windowStr = "17:30–19:30"; // 1050 to 1170, duration 120 minutes
    const startMins = 17 * 60 + 30; // 1050
    const endMins = 19 * 60 + 30; // 1170

    // 1. Before pickup start (15:00) -> 0% progress, state = "before"
    const beforeProg = calculatePickupProgress(windowStr, 15 * 60);
    expect(beforeProg.state).toBe("before");
    expect(beforeProg.progress).toBe(0);
    expect(beforeProg.progressPercent).toBe(0);
    expect(beforeProg.statusText).toBe("Chưa đến giờ");

    // 2. Exactly at pickup start (17:30) -> 0% progress, state = "active"
    const atStartProg = calculatePickupProgress(windowStr, startMins);
    expect(atStartProg.state).toBe("active");
    expect(atStartProg.progress).toBe(0);
    expect(atStartProg.progressPercent).toBe(0);
    expect(atStartProg.statusText).toBe("Đang mở nhận");

    // 3. Exactly midway through (18:30 -> 60/120 = 0.5)
    const midProg = calculatePickupProgress(windowStr, 18 * 60 + 30);
    expect(midProg.state).toBe("active");
    expect(midProg.progress).toBeCloseTo(0.5);
    expect(midProg.progressPercent).toBe(50);
    expect(midProg.statusText).toBe("Đang mở nhận");

    // 4. 75% through window (19:00 -> 90/120 = 0.75)
    const threeQuarterProg = calculatePickupProgress(windowStr, 19 * 60);
    expect(threeQuarterProg.state).toBe("active");
    expect(threeQuarterProg.progress).toBeCloseTo(0.75);
    expect(threeQuarterProg.progressPercent).toBe(75);

    // 5. Exactly at pickup end (19:30) -> 100% progress, state = "ended"
    const atEndProg = calculatePickupProgress(windowStr, endMins);
    expect(atEndProg.state).toBe("ended");
    expect(atEndProg.progress).toBe(1);
    expect(atEndProg.progressPercent).toBe(100);
    expect(atEndProg.statusText).toBe("Đã kết thúc");

    // 6. After pickup end (21:00) -> clamped at 1, state = "ended"
    const afterProg = calculatePickupProgress(windowStr, 21 * 60);
    expect(afterProg.state).toBe("ended");
    expect(afterProg.progress).toBe(1);
    expect(afterProg.progressPercent).toBe(100);
    expect(afterProg.statusText).toBe("Đã kết thúc");

    // 7. Invalid window / zero division safety
    const invalidProg = calculatePickupProgress("invalid", 18 * 60);
    expect(invalidProg.progress).toBe(0);
    expect(invalidProg.state).toBe("before");

    const zeroDurationProg = calculatePickupProgress("18:00-18:00", 18 * 60);
    expect(zeroDurationProg.progress).toBe(0);
    expect(zeroDurationProg.state).toBe("before");
  });

  describe("The Next Dinner — Dynamic Clock Modes & Time-to-Action Evaluation", () => {
    // Official test fixture schedules from Product Owner specification:
    // Windows: 16:30–18:30, 17:30–19:30, 18:00–19:30, 18:00–20:00
    const sampleSchedules: ScheduleItemInput[] = [
      {
        id: "bag_cafe",
        store: "Quầy Cà Phê Nâu",
        district: "Phú Nhuận",
        timeWindow: "16:30 – 18:30",
        stock: 2,
      },
      {
        id: "bag_bakery",
        store: "Lò Bánh Bơ Vàng",
        district: "Quận 3",
        timeWindow: "17:30 – 19:30",
        stock: 6,
      },
      {
        id: "bag_veg",
        store: "Bếp Mầm Xanh",
        district: "Bình Thạnh",
        timeWindow: "18:00 – 19:30",
        stock: 3,
      },
      {
        id: "bag_rice",
        store: "Bếp Mâm Nhỏ",
        district: "Quận 1",
        timeWindow: "18:00 – 20:00",
        stock: 4,
      },
    ];

    // ========================================================================
    // SECTION 8 SPEC TEST SCENARIOS
    // ========================================================================

    it("Section 8 Scenario 1: 15:00 → Countdown to 16:30", () => {
      // 15:00 (900 min) is before earliest window (16:30 = 990 min).
      // Remaining: 90 mins = 1h 30m
      const time1500 = 15 * 60;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1500);

      expect(res.displayMode).toBe("countdown");
      expect(res.operationalState).toBe("before_pickup");
      expect(res.countdown).toBeDefined();
      expect(res.countdown?.hours).toBe(1);
      expect(res.countdown?.minutes).toBe(30);
      expect(res.countdown?.totalMinutes).toBe(90);
      expect(res.countdown?.targetTimeFormatted).toBe("16:30");
      expect(res.countdown?.targetStore).toBe("Quầy Cà Phê Nâu");
      expect(res.countdown?.supportingText).toContain("1 giờ 30 phút");
      expect(res.activeCount).toBe(0);
      expect(res.upcomingCount).toBe(4);
    });

    it("Section 8 Scenario 2: 16:30 → Live clock (Exactly when first window opens)", () => {
      // 16:30 (990 min) starts Quầy Cà Phê Nâu (16:30–18:30).
      // Inside active operating window -> MUST use live_clock mode!
      const time1630 = 16 * 60 + 30;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1630);

      expect(res.displayMode).toBe("live_clock");
      expect(res.operationalState).toBe("during_pickup");
      expect(res.countdown).toBeUndefined(); // Do not confuse clock with duration!
      expect(res.activeCount).toBe(1);
      expect(res.currentTimeFormatted).toBe("16:30");
      expect(res.headline).toContain("Đang mở nhận túi cứu bữa tại Quầy Cà Phê Nâu");
      expect(res.primaryAction.isHold).toBe(true);
    });

    it("Section 8 Scenario 3: 18:15 → Live clock (During overlapping operating window)", () => {
      // 18:15 (1095 min): All 4 windows are currently active!
      const time1815 = 18 * 60 + 15;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1815);

      expect(res.displayMode).toBe("live_clock");
      expect(res.operationalState).toBe("during_pickup");
      expect(res.countdown).toBeUndefined();
      expect(res.activeCount).toBe(4);
      expect(res.currentTimeFormatted).toBe("18:15");
      expect(res.headline).toContain("Quầy Cà Phê Nâu còn 15 phút"); // Urgent headline for earliest closing
    });

    it("Section 8 Scenario 4: 19:45 → Live clock because one window remains active", () => {
      // 19:45 (1185 min): Windows A, B, C ended, but Bếp Mâm Nhỏ (18:00–20:00) is active until 20:00!
      // Must remain in live-clock mode!
      const time1945 = 19 * 60 + 45;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1945);

      expect(res.displayMode).toBe("live_clock");
      expect(res.operationalState).toBe("during_pickup");
      expect(res.countdown).toBeUndefined();
      expect(res.activeCount).toBe(1);
      expect(res.currentTimeFormatted).toBe("19:45");
      expect(res.items.find((i) => i.store === "Bếp Mâm Nhỏ")?.state).toBe("active");
    });

    it("Section 8 Scenario 5: 20:00 → Countdown to next verified opening if one exists", () => {
      // 20:00 (1200 min): Exactly when final window closes.
      // Outside operating window. If verified next schedule exists: countdown mode!
      const now2000 = new Date("2026-11-22T20:00:00+07:00");
      const tomorrowOpeningMs = new Date("2026-11-23T16:30:00+07:00").getTime();
      const res = evaluateNextDinnerSchedule(sampleSchedules, now2000, {
        confirmedNextOpening: {
          timestamp: tomorrowOpeningMs,
          storeName: "Quầy Cà Phê Nâu",
          formattedTime: "16:30",
          formattedDate: "ngày mai",
        },
      });

      expect(res.displayMode).toBe("countdown");
      expect(res.operationalState).toBe("after_pickup");
      expect(res.countdown).toBeDefined();
      expect(res.countdown?.hours).toBe(20);
      expect(res.countdown?.minutes).toBe(30);
      expect(res.countdown?.totalMinutes).toBe(1230);
      expect(res.headline).toBe("Mở nhận lại lúc 16:30 ngày mai.");
    });

    it("Section 8 Scenario 6: 22:06 → Countdown if confirmed opening exists; otherwise truthful fallback", () => {
      // 22:06 (1326 min)
      // Case A: With verified schedule -> Countdown
      const now2206 = new Date("2026-11-22T22:06:00+07:00");
      const tomorrowOpeningMs = new Date("2026-11-23T16:30:00+07:00").getTime();
      const resWithSchedule = evaluateNextDinnerSchedule(sampleSchedules, now2206, {
        confirmedNextOpening: {
          timestamp: tomorrowOpeningMs,
          storeName: "Quầy Cà Phê Nâu",
          formattedTime: "16:30",
          formattedDate: "ngày mai",
        },
      });

      expect(resWithSchedule.displayMode).toBe("countdown");
      expect(resWithSchedule.countdown?.hours).toBe(18);
      expect(resWithSchedule.countdown?.minutes).toBe(24);
      expect(resWithSchedule.countdown?.totalMinutes).toBe(1104);

      // Case B: No verified schedule -> Truthful live-clock fallback
      const time2206 = 22 * 60 + 6;
      const resNoSchedule = evaluateNextDinnerSchedule(sampleSchedules, time2206);

      expect(resNoSchedule.displayMode).toBe("live_clock");
      expect(resNoSchedule.operationalState).toBe("after_pickup");
      expect(resNoSchedule.countdown).toBeUndefined(); // STRICT: Never fabricate countdown!
      expect(resNoSchedule.headline).toBe("Hẹn bạn ở bữa tối tiếp theo.");
      expect(resNoSchedule.subhead).toContain("Lịch nhận hôm nay đã khép lại");
      expect(resNoSchedule.primaryAction.to).toBe("/explore");
    });

    // ========================================================================
    // SECTION 7 BOUNDARY TRANSITIONS
    // ========================================================================

    it("Boundary: 1 minute before first window opens (16:29) -> Countdown mode with 1 minute", () => {
      const time1629 = 16 * 60 + 29;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1629);

      expect(res.displayMode).toBe("countdown");
      expect(res.operationalState).toBe("before_pickup");
      expect(res.countdown?.totalMinutes).toBe(1);
    });

    it("Boundary: Between non-overlapping windows (Lunch 11:30–13:30, Dinner 17:30–19:30 at 14:00)", () => {
      const nonOverlappingSchedules: ScheduleItemInput[] = [
        {
          id: "lunch_bag",
          store: "Bếp Cơm Trưa",
          district: "Quận 1",
          timeWindow: "11:30 – 13:30",
          stock: 3,
        },
        {
          id: "dinner_bag",
          store: "Quầy Cà Phê Nâu",
          district: "Phú Nhuận",
          timeWindow: "17:30 – 19:30",
          stock: 4,
        },
      ];

      // At 14:00 (840 min): Lunch has ended, Dinner opens at 17:30 (1050 min).
      // Active: 0. Remaining to dinner: 210 mins = 3h 30m.
      const time1400 = 14 * 60;
      const res = evaluateNextDinnerSchedule(nonOverlappingSchedules, time1400);

      expect(res.displayMode).toBe("countdown");
      expect(res.operationalState).toBe("before_pickup");
      expect(res.countdown?.hours).toBe(3);
      expect(res.countdown?.minutes).toBe(30);
      expect(res.countdown?.totalMinutes).toBe(210);
      expect(res.countdown?.targetStore).toBe("Quầy Cà Phê Nâu");
    });

    it("Boundary: 1 minute before final window closes (19:59) -> Still live_clock mode", () => {
      const time1959 = 19 * 60 + 59;
      const res = evaluateNextDinnerSchedule(sampleSchedules, time1959);

      expect(res.displayMode).toBe("live_clock");
      expect(res.operationalState).toBe("during_pickup");
      expect(res.activeCount).toBe(1);
    });

    it("Boundary: Midnight rollover (00:30) counts down cleanly to 16:30 (16h 00m)", () => {
      const time0030 = 30; // 00:30
      const res = evaluateNextDinnerSchedule(sampleSchedules, time0030);

      expect(res.displayMode).toBe("countdown");
      expect(res.operationalState).toBe("before_pickup");
      expect(res.countdown?.hours).toBe(16);
      expect(res.countdown?.minutes).toBe(0);
      expect(res.countdown?.totalMinutes).toBe(960);
    });

    it("Section 4: Durations over 24 hours (e.g. 26 hours = 1560 min) do not wrap into misleading output", () => {
      const now = new Date("2026-11-22T21:00:00+07:00");
      const futureOpeningMs = new Date("2026-11-23T23:00:00+07:00").getTime(); // exactly 26 hours later
      const res = evaluateNextDinnerSchedule(sampleSchedules, now, {
        confirmedNextOpening: {
          timestamp: futureOpeningMs,
          storeName: "Quầy Cà Phê Nâu",
          formattedTime: "23:00",
          formattedDate: "23/11",
        },
      });

      expect(res.displayMode).toBe("countdown");
      expect(res.countdown?.isOver24Hours).toBe(true);
      expect(res.countdown?.days).toBe(1);
      expect(res.countdown?.hours).toBe(26); // Explicitly 26, does NOT wrap to 02!
      expect(res.countdown?.minutes).toBe(0);
      expect(res.countdown?.supportingText).toContain("1 ngày 2 giờ 0 phút");
    });

    it("Zero stock safety during active window: does not claim reservation eligibility", () => {
      const zeroStockSchedules: ScheduleItemInput[] = [
        {
          id: "bag_sold_out",
          store: "Bếp Mâm Nhỏ",
          district: "Quận 1",
          timeWindow: "18:00 – 20:00",
          stock: 0,
        },
      ];
      const time1830 = 18 * 60 + 30;
      const res = evaluateNextDinnerSchedule(zeroStockSchedules, time1830);

      expect(res.operationalState).toBe("during_pickup");
      expect(res.displayMode).toBe("live_clock");
      expect(res.primaryAction.isHold).toBeUndefined();
      expect(res.primaryAction.label).toBe("Xem chi tiết túi");
    });

    it("V3 Integration: Seamless transition between active ca, upcoming ca, and tomorrow recurrence", () => {
      const nowNight = new Date("2026-11-22T22:30:00+07:00");
      const tomorrowOpeningMs = Date.parse("2026-11-23T16:30:00+07:00");
      const resNight = evaluateNextDinnerSchedule(sampleSchedules, nowNight, {
        confirmedNextOpening: {
          timestamp: tomorrowOpeningMs,
          storeName: "Quầy Cà Phê Nâu",
          formattedTime: "16:30",
          formattedDate: "ngày mai",
        },
      });

      expect(resNight.displayMode).toBe("countdown");
      expect(resNight.operationalState).toBe("after_pickup");
      expect(resNight.countdown).toBeDefined();
      expect(resNight.countdown?.hours).toBe(18); // 22:30 to 16:30 next day = 18 hours
      expect(resNight.countdown?.minutes).toBe(0);
      expect(resNight.countdown?.targetTimeFormatted).toBe("16:30");
      expect(resNight.countdown?.targetStore).toBe("Quầy Cà Phê Nâu");
      // Timetable items are marked as ended (stock is not shown as tomorrow's available stock)
      expect(resNight.items.every((i) => i.state === "ended")).toBe(true);
    });

    it("Defect 1: Reservation cutoff at 17:45 preserves upcoming & active 18:00–20:00 pickup sessions", () => {
      const dinnerSchedule: ScheduleItemInput[] = [
        {
          id: "bag_dinner",
          store: "Bếp Mâm Nhỏ",
          district: "Quận 1",
          timeWindow: "18:00 – 20:00",
          stock: 4,
          availability: "closed",
          serviceDate: "2026-11-25",
          openingTimestamp: Date.parse("2026-11-25T18:00:00+07:00"),
          closingTimestamp: Date.parse("2026-11-25T20:00:00+07:00"),
          reservationOpensTimestamp: Date.parse("2026-11-25T09:00:00+07:00"),
          reservationClosesTimestamp: Date.parse("2026-11-25T17:45:00+07:00"),
        },
      ];

      // At 17:45 (cutoff reached): pickup session 18:00–20:00 is STILL upcoming, NOT ended!
      const at1745 = new Date("2026-11-25T17:45:00+07:00");
      const res1745 = evaluateNextDinnerSchedule(dinnerSchedule, at1745);
      expect(res1745.items[0]?.state).toBe("upcoming");
      expect(res1745.items[0]?.effectiveAvailability).toBe("closed");
      expect(res1745.items[0]?.canReserve).toBe(false);
      expect(res1745.allEnded).toBe(false);
      expect(res1745.upcomingCount).toBe(1);
      expect(res1745.displayMode).toBe("countdown");
      expect(res1745.operationalState).toBe("before_pickup");
      expect(res1745.countdown?.totalMinutes).toBe(15);
      expect(res1745.primaryAction.isHold).toBeUndefined();

      // At 18:15 (inside 18:00–20:00 pickup window, even when intake=closed or stock=0):
      // Active pickup session stays in live_clock!
      const at1815 = new Date("2026-11-25T18:15:00+07:00");
      const res1815 = evaluateNextDinnerSchedule(dinnerSchedule, at1815);
      expect(res1815.items[0]?.state).toBe("active");
      expect(res1815.items[0]?.effectiveAvailability).toBe("closed");
      expect(res1815.items[0]?.canReserve).toBe(false);
      expect(res1815.operationalState).toBe("during_pickup");
      expect(res1815.displayMode).toBe("live_clock");
      expect(res1815.activeCount).toBe(1);
      expect(res1815.allEnded).toBe(false);
      expect(res1815.primaryAction.isHold).toBeUndefined();

      // Exhausted stock during pickup window also preserves live_clock
      const resSoldOutActive = evaluateNextDinnerSchedule(
        [{ ...dinnerSchedule[0]!, stock: 0, availability: "sold_out" }],
        at1815
      );
      expect(resSoldOutActive.operationalState).toBe("during_pickup");
      expect(resSoldOutActive.displayMode).toBe("live_clock");
      expect(resSoldOutActive.items[0]?.state).toBe("active");
    });

    it("Defect 2: Stale availability=open snapshot enforces 15m pre-pickup cutoff at 17:45 and 18:15", () => {
      const openingTs = Date.parse("2026-11-25T18:00:00+07:00");
      const closingTs = Date.parse("2026-11-25T20:00:00+07:00");
      // Even if a stale payload has reservationClosesTimestamp after 17:45, pickupCutoff clamps to 17:45
      expect(getEffectiveReservationClosesTimestamp(openingTs, closingTs - 15 * 60_000)).toBe(
        Date.parse("2026-11-25T17:45:00+07:00")
      );

      const staleOpenSchedule: ScheduleItemInput[] = [
        {
          id: "bag_stale",
          store: "Bếp Mâm Nhỏ",
          district: "Quận 1",
          timeWindow: "18:00 – 20:00",
          stock: 4,
          availability: "open", // STALE SNAPSHOT!
          serviceDate: "2026-11-25",
          openingTimestamp: openingTs,
          closingTimestamp: closingTs,
          reservationOpensTimestamp: Date.parse("2026-11-25T09:00:00+07:00"),
          reservationClosesTimestamp: Date.parse("2026-11-25T19:45:00+07:00"),
        },
      ];

      // 17:44 -> still open
      const at1744 = Date.parse("2026-11-25T17:44:00+07:00");
      expect(
        resolveEffectiveAvailability({
          availability: "open",
          stock: 4,
          nowMs: at1744,
          openingTimestamp: openingTs,
          closingTimestamp: closingTs,
          reservationOpensTimestamp: Date.parse("2026-11-25T09:00:00+07:00"),
          reservationClosesTimestamp: Date.parse("2026-11-25T19:45:00+07:00"),
        })
      ).toBe("open");

      // 17:45 -> locked
      const res1745 = evaluateNextDinnerSchedule(staleOpenSchedule, new Date("2026-11-25T17:45:00+07:00"));
      expect(res1745.items[0]?.effectiveAvailability).toBe("closed");
      expect(res1745.items[0]?.canReserve).toBe(false);
      expect(res1745.items[0]?.state).toBe("upcoming");

      // 18:15 -> stale "open" MUST NOT allow reservation, yet pickup session stays active
      const res1815 = evaluateNextDinnerSchedule(staleOpenSchedule, new Date("2026-11-25T18:15:00+07:00"));
      expect(res1815.items[0]?.effectiveAvailability).toBe("closed");
      expect(res1815.items[0]?.canReserve).toBe(false);
      expect(res1815.items[0]?.state).toBe("active");
      expect(res1815.operationalState).toBe("during_pickup");
      expect(res1815.displayMode).toBe("live_clock");
      expect(res1815.primaryAction.isHold).toBeUndefined();
      expect(res1815.primaryAction.label).toBe("Xem chi tiết túi");
    });

    it("Respects ADMIN pause and permanent closure regardless of clock time", () => {
      const openingTs = Date.parse("2026-11-25T18:00:00+07:00");
      const closingTs = Date.parse("2026-11-25T20:00:00+07:00");
      const at1700 = Date.parse("2026-11-25T17:00:00+07:00");

      expect(
        resolveEffectiveAvailability({
          availability: "paused",
          stock: 4,
          nowMs: at1700,
          openingTimestamp: openingTs,
          closingTimestamp: closingTs,
        })
      ).toBe("paused");

      expect(
        resolveEffectiveAvailability({
          availability: "closed",
          stock: 4,
          nowMs: at1700,
          openingTimestamp: openingTs,
          closingTimestamp: closingTs,
        })
      ).toBe("closed");

      const adminClosedSchedules: ScheduleItemInput[] = [
        {
          id: "bag_admin_closed",
          store: "Bếp Mâm Nhỏ",
          district: "Quận 1",
          timeWindow: "18:00 – 20:00",
          stock: 4,
          availability: "closed",
          serviceDate: "2026-11-25",
          openingTimestamp: openingTs,
          closingTimestamp: closingTs,
          reservationOpensTimestamp: Date.parse("2026-11-25T09:00:00+07:00"),
          reservationClosesTimestamp: Date.parse("2026-11-25T17:45:00+07:00"),
        },
      ];

      // Before cutoff (17:00), ADMIN permanent closure does not promote a countdown or allow holding
      const resAdminClosed = evaluateNextDinnerSchedule(adminClosedSchedules, new Date(at1700));
      expect(resAdminClosed.items[0]?.canReserve).toBe(false);
      expect(resAdminClosed.countdown).toBeUndefined();
      expect(resAdminClosed.primaryAction.isHold).toBeUndefined();
    });

    it("Defect 3: Labels tomorrow countdown as 'ngày mai' and handles Asia/Ho_Chi_Minh date rollover cleanly", () => {
      const tomorrowSchedules: ScheduleItemInput[] = [
        {
          id: "bag_tomorrow",
          store: "Bếp Mâm Nhỏ",
          district: "Quận 1",
          timeWindow: "18:00 – 20:00",
          stock: 4,
          availability: "opens_later",
          serviceDate: "2026-11-26",
          openingTimestamp: Date.parse("2026-11-26T18:00:00+07:00"),
          closingTimestamp: Date.parse("2026-11-26T20:00:00+07:00"),
          reservationOpensTimestamp: Date.parse("2026-11-26T09:00:00+07:00"),
          reservationClosesTimestamp: Date.parse("2026-11-26T17:45:00+07:00"),
        },
      ];

      // At 22:00 ICT on 25/11 -> target on 26/11 MUST say "ngày mai", NEVER "hôm nay"
      const now2200 = new Date("2026-11-25T22:00:00+07:00");
      const resTomorrow = evaluateNextDinnerSchedule(tomorrowSchedules, now2200);
      expect(resTomorrow.displayMode).toBe("countdown");
      expect(resTomorrow.countdown?.targetDateFormatted).toBe("ngày mai");
      expect(resTomorrow.headline).toContain("18:00 ngày mai");
      expect(resTomorrow.headline).not.toContain("hôm nay");

      // ICT midnight rollover boundary across UTC date:
      // 23:55 ICT on 25/11 (16:55 UTC on 25/11) -> 26/11 is "ngày mai"
      const justBeforeIctMidnight = Date.parse("2026-11-25T23:55:00+07:00");
      expect(
        formatVietnamRelativeDayLabel(Date.parse("2026-11-26T18:00:00+07:00"), justBeforeIctMidnight)
      ).toBe("ngày mai");

      // 00:05 ICT on 26/11 (17:05 UTC on 25/11!) -> 26/11 becomes "hôm nay" even though UTC is still Nov 25
      const justAfterIctMidnight = new Date("2026-11-26T00:05:00+07:00");
      const resRolled = evaluateNextDinnerSchedule(tomorrowSchedules, justAfterIctMidnight);
      expect(resRolled.countdown?.targetDateFormatted).toBe("hôm nay");
      expect(resRolled.headline).toBe("Bữa tối tiếp theo mở nhận lúc 18:00 tại Bếp Mâm Nhỏ.");

      // Two days later -> formatted as DD/MM
      expect(
        formatVietnamRelativeDayLabel(Date.parse("2026-11-27T18:00:00+07:00"), now2200.getTime())
      ).toBe("27/11");
    });
  });
});
