import { describe, it, expect } from "vitest";
import {
  DEMO_PARTNER_RECURRENCE_RULES,
  findEarliestOpeningRule,
  resolveConfirmedNextOpening,
  getVietnamTomorrowDateStr,
} from "./demo-schedule";
import type { ScheduleItemInput } from "./pickup-window";

describe("Demo Schedule Fixture & Recurrence Adapter", () => {
  const sampleSchedules: ScheduleItemInput[] = [
    {
      id: "1",
      store: "Bếp Mâm Nhỏ",
      district: "Quận 1",
      timeWindow: "18:00–20:00",
      stock: 4,
      serviceDate: "2026-11-22",
    },
    {
      id: "2",
      store: "Lò Bánh Bơ Vàng",
      district: "Quận 3",
      timeWindow: "17:30–19:30",
      stock: 6,
      serviceDate: "2026-11-22",
    },
    {
      id: "3",
      store: "Bếp Mầm Xanh",
      district: "Bình Thạnh",
      timeWindow: "18:00–19:30",
      stock: 3,
      serviceDate: "2026-11-22",
    },
    {
      id: "4",
      store: "Quầy Cà Phê Nâu",
      district: "Phú Nhuận",
      timeWindow: "16:30–18:30",
      stock: 2,
      serviceDate: "2026-11-22",
    },
  ];

  it("finds the earliest opening rule among partner kitchens (16:30 at Quầy Cà Phê Nâu)", () => {
    const result = findEarliestOpeningRule(DEMO_PARTNER_RECURRENCE_RULES);
    expect(result).not.toBeNull();
    expect(result?.rule.store).toBe("Quầy Cà Phê Nâu");
    expect(result?.startFormatted).toBe("16:30");
    expect(result?.startMinutes).toBe(16 * 60 + 30);
  });

  it("calculates tomorrow's date string correctly in Vietnam timezone", () => {
    const base = new Date("2026-11-22T10:00:00+07:00");
    const tomorrowStr = getVietnamTomorrowDateStr(base);
    expect(tomorrowStr).toBe("2026-11-23");
  });

  it("returns undefined during daytime when windows are upcoming or active", () => {
    // 15:00 on 2026-11-22 (before any window opens)
    const afternoonTime = new Date("2026-11-22T15:00:00+07:00");
    const res1 = resolveConfirmedNextOpening(sampleSchedules, afternoonTime);
    expect(res1).toBeUndefined();

    // 17:45 on 2026-11-22 (during active windows)
    const activeTime = new Date("2026-11-22T17:45:00+07:00");
    const res2 = resolveConfirmedNextOpening(sampleSchedules, activeTime);
    expect(res2).toBeUndefined();
  });

  it("resolves tomorrow's earliest confirmed opening when all today's windows have ended", () => {
    // 22:15 on 2026-11-22 (after 20:00 closing)
    const nightTime = new Date("2026-11-22T22:15:00+07:00");
    const res = resolveConfirmedNextOpening(sampleSchedules, nightTime);

    expect(res).toBeDefined();
    expect(res?.storeName).toBe("Quầy Cà Phê Nâu");
    expect(res?.formattedTime).toBe("16:30");
    expect(res?.formattedDate).toBe("ngày mai");

    const expectedTimestamp = Date.parse("2026-11-23T16:30:00+07:00");
    expect(res?.timestamp).toBe(expectedTimestamp);
  });

  it("returns undefined if enableDemoRecurrence is explicitly set to false", () => {
    const nightTime = new Date("2026-11-22T22:15:00+07:00");
    const res = resolveConfirmedNextOpening(sampleSchedules, nightTime, {
      enableDemoRecurrence: false,
    });
    expect(res).toBeUndefined();
  });
});
