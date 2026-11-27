/**
 * ============================================================================
 * CỨU BỮA TỐI — DEMO SCHEDULE FIXTURE & RECURRENCE ADAPTER
 * Explicitly scoped demo fixture providing valid future service dates for local
 * demonstration without pretending to be partner-confirmed production inventory.
 * ============================================================================
 *
 * Requirements & Boundaries:
 * 1. Clearly distinguished from real published store schedules.
 * 2. Does NOT label simulated future schedules as partner-confirmed production info.
 * 3. Isolated and replaceable when Backend Track A delivers schedule contracts.
 * 4. Does NOT modify Backend Track A contracts.
 * 5. Does NOT invent future production inventory (stock is 0 / unannounced for future).
 * 6. Avoids hardcoding clock times directly into UI components.
 * 7. Avoids displaying yesterday's or today's stock as tomorrow's available stock.
 */

import {
  parsePickupWindow,
  getVietnamDateParts,
  type ScheduleItemInput,
  type ConfirmedNextOpeningSchedule,
} from "./pickup-window";

export interface DemoPartnerRecurrenceRule {
  readonly listingId: string;
  readonly store: string;
  readonly district: string;
  readonly timeWindow: string;
  readonly daysOfWeek: readonly number[]; // 0=Sun, 1=Mon, ..., 6=Sat
  readonly isDemoRecurrence: true;
  readonly note: string;
}

/**
 * Explicit demo partner recurrence rules.
 * Derived from the 4 catalog partner kitchens with daily dinner rescue operations.
 */
export const DEMO_PARTNER_RECURRENCE_RULES: readonly DemoPartnerRecurrenceRule[] = [
  {
    listingId: "731dea10-0412-4481-a000-000000000004",
    store: "Quầy Cà Phê Nâu",
    district: "Phú Nhuận",
    timeWindow: "16:30 – 18:30",
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6], // Daily
    isDemoRecurrence: true,
    note: "Khung giờ mở sớm nhất trong chu kỳ bữa tối",
  },
  {
    listingId: "731dea10-0412-4481-a000-000000000002",
    store: "Lò Bánh Bơ Vàng",
    district: "Quận 3",
    timeWindow: "17:30 – 19:30",
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6], // Daily
    isDemoRecurrence: true,
    note: "Khung giờ bánh nướng chiều tà",
  },
  {
    listingId: "731dea10-0412-4481-a000-000000000003",
    store: "Bếp Mầm Xanh",
    district: "Bình Thạnh",
    timeWindow: "18:00 – 19:30",
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6], // Daily
    isDemoRecurrence: true,
    note: "Khung giờ món chay thực dưỡng",
  },
  {
    listingId: "731dea10-0412-4481-a000-000000000001",
    store: "Bếp Mâm Nhỏ",
    district: "Quận 1",
    timeWindow: "18:00 – 20:00",
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6], // Daily
    isDemoRecurrence: true,
    note: "Khung giờ cơm nhà kết thúc ca",
  },
];

export interface DemoScheduleOptions {
  /**
   * Whether demo daily recurrence is enabled to resolve next day's opening.
   * Default is true for the standard customer-facing demo experience.
   * Set to false to test strict fallback mode (when no future schedule exists).
   */
  enableDemoRecurrence?: boolean;
}

/**
 * Calculates tomorrow's date string (YYYY-MM-DD) in Asia/Ho_Chi_Minh timezone.
 */
export function getVietnamTomorrowDateStr(baseDate: Date = new Date()): string {
  // Add 24 hours to base date
  const tomorrow = new Date(baseDate.getTime() + 24 * 60 * 60 * 1000);
  return getVietnamDateParts(tomorrow).dateStr;
}

/**
 * Finds the earliest opening partner in a recurrence rule collection.
 */
export function findEarliestOpeningRule(
  rules: readonly DemoPartnerRecurrenceRule[]
): { rule: DemoPartnerRecurrenceRule; startMinutes: number; startFormatted: string } | null {
  if (rules.length === 0) return null;

  let earliest: DemoPartnerRecurrenceRule | null = null;
  let minStartMinutes = Infinity;
  let earliestFormatted = "16:30";

  for (const r of rules) {
    const parsed = parsePickupWindow(r.timeWindow);
    if (parsed && parsed.startTotalMinutes < minStartMinutes) {
      minStartMinutes = parsed.startTotalMinutes;
      earliest = r;
      earliestFormatted = `${String(parsed.startHour).padStart(2, "0")}:${String(parsed.startMinute).padStart(2, "0")}`;
    }
  }

  if (!earliest) return null;

  return {
    rule: earliest,
    startMinutes: minStartMinutes,
    startFormatted: earliestFormatted,
  };
}

/**
 * Resolves the next confirmed opening schedule for The Next Dinner dynamic clock.
 *
 * Evaluation rules:
 * 1. If any schedule window today has openingTimestamp > nowMs, returns undefined
 *    (as evaluateNextDinnerSchedule already handles upcoming windows today in Mode 2A).
 * 2. If all schedule windows today have ended (nowMs >= maxClosingTimestamp):
 *    - If demo recurrence is enabled: resolves the earliest recurring opening for tomorrow.
 *    - If demo recurrence is disabled: returns undefined (triggering truthful fallback Mode 3).
 */
export function resolveConfirmedNextOpening(
  currentSchedules: readonly ScheduleItemInput[],
  nowDateOrMs: Date | number = new Date(),
  options: DemoScheduleOptions = { enableDemoRecurrence: true }
): ConfirmedNextOpeningSchedule | undefined {
  if (options.enableDemoRecurrence === false) {
    return undefined;
  }

  const nowMs = typeof nowDateOrMs === "number" ? nowDateOrMs : nowDateOrMs.getTime();
  const baseDate = typeof nowDateOrMs === "number" ? new Date(nowMs) : nowDateOrMs;

  // Determine if all today's items are ended
  const todayDateStr = getVietnamDateParts(baseDate).dateStr;

  let allTodayEnded = true;
  for (const item of currentSchedules) {
    const parsed = parsePickupWindow(item.timeWindow);
    if (!parsed) continue;
    const startFormatted = `${String(parsed.startHour).padStart(2, "0")}:${String(parsed.startMinute).padStart(2, "0")}`;
    const endFormatted = `${String(parsed.endHour).padStart(2, "0")}:${String(parsed.endMinute).padStart(2, "0")}`;
    const closingTimestamp =
      item.closingTimestamp ?? Date.parse(`${item.serviceDate || todayDateStr}T${endFormatted}:00+07:00`);

    if (nowMs < closingTimestamp) {
      // Still active or upcoming today
      allTodayEnded = false;
      break;
    }
  }

  // If not all today's windows ended, we do NOT return a tomorrow schedule yet
  if (!allTodayEnded) {
    return undefined;
  }

  // All today's windows ended: resolve tomorrow's earliest opening via demo recurrence rule
  const earliest = findEarliestOpeningRule(DEMO_PARTNER_RECURRENCE_RULES);
  if (!earliest) return undefined;

  const tomorrowDateStr = getVietnamTomorrowDateStr(baseDate);
  const targetOpeningTimestamp = Date.parse(
    `${tomorrowDateStr}T${earliest.startFormatted}:00+07:00`
  );

  return {
    timestamp: targetOpeningTimestamp,
    storeName: earliest.rule.store,
    formattedTime: earliest.startFormatted,
    formattedDate: "ngày mai",
  };
}
