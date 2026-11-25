/**
 * CỨU BỮA TỐI — PICKUP WINDOW TIME EVALUATION
 * Deterministic business logic for evaluating active pickup windows in Asia/Ho_Chi_Minh timezone.
 */

export interface ParsedTimeWindow {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  startTotalMinutes: number;
  endTotalMinutes: number;
}

/**
 * Parses a pickup window string (e.g. "18:00–20:00" or "17:30-19:30") into minute offsets from midnight.
 */
export function parsePickupWindow(windowStr: string): ParsedTimeWindow | null {
  if (!windowStr) return null;
  // Match HH:mm separated by hyphen, en-dash, or em-dash
  const parts = windowStr.split(/[–—-]/).map((s) => s.trim());
  if (parts.length !== 2) return null;

  const [startStr, endStr] = parts;
  const startMatch = startStr?.match(/^(\d{1,2}):(\d{2})$/);
  const endMatch = endStr?.match(/^(\d{1,2}):(\d{2})$/);

  if (!startMatch || !endMatch) return null;

  const startHour = parseInt(startMatch[1]!, 10);
  const startMinute = parseInt(startMatch[2]!, 10);
  const endHour = parseInt(endMatch[1]!, 10);
  const endMinute = parseInt(endMatch[2]!, 10);

  return {
    startHour,
    startMinute,
    endHour,
    endMinute,
    startTotalMinutes: startHour * 60 + startMinute,
    endTotalMinutes: endHour * 60 + endMinute,
  };
}

/**
 * Gets date parts in Asia/Ho_Chi_Minh timezone (UTC+7).
 */
export function getVietnamDateParts(date: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  dateStr: string; // YYYY-MM-DD
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateStr = formatter.format(date); // YYYY-MM-DD
  const [y, m, d] = dateStr.split("-").map((s) => parseInt(s, 10));
  return {
    year: y ?? 2026,
    month: m ?? 11,
    day: d ?? 22,
    dateStr,
  };
}

/**
 * Gets current minutes from midnight in Asia/Ho_Chi_Minh time.
 */
export function getVietnamCurrentMinutes(date: Date = new Date()): {
  totalMinutes: number;
  hour: number;
  minute: number;
  timeStr: string;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    if (part.type === "hour") {
      hour = parseInt(part.value, 10);
      // In 24h format, some engines return "24" for midnight
      if (hour === 24) hour = 0;
    } else if (part.type === "minute") {
      minute = parseInt(part.value, 10);
    }
  }

  const timeStr = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  return {
    totalMinutes: hour * 60 + minute,
    hour,
    minute,
    timeStr,
  };
}

/**
 * Evaluates whether a pickup window is strictly currently active.
 * Rule: startTime <= current < endTime
 * - Before start: false
 * - During window: true
 * - At or after end: false
 */
export function isPickupWindowActive(
  windowStr: string,
  dateOrMinutes: Date | number = new Date()
): boolean {
  const parsed = parsePickupWindow(windowStr);
  if (!parsed) return false;

  let currentMinutes: number;
  if (typeof dateOrMinutes === "number") {
    currentMinutes = dateOrMinutes;
  } else {
    currentMinutes = getVietnamCurrentMinutes(dateOrMinutes).totalMinutes;
  }

  return (
    currentMinutes >= parsed.startTotalMinutes &&
    currentMinutes < parsed.endTotalMinutes
  );
}

export type PickupWindowState = "before" | "active" | "ended";

export interface PickupWindowEvaluation {
  state: PickupWindowState;
  statusText: string;
  timeRemainingText: string;
  isToday: boolean;
  startFormatted: string;
  endFormatted: string;
}

/**
 * Deterministic presentation-layer time-state model for reservation pickup tickets.
 * Handles before, active, and ended states in Asia/Ho_Chi_Minh timezone.
 */
export function evaluatePickupWindow(
  windowStr: string,
  activeDateStr?: string,
  dateOrMinutes: Date | number = new Date()
): PickupWindowEvaluation {
  const parsed = parsePickupWindow(windowStr);
  if (!parsed) {
    return {
      state: "before",
      statusText: "Khung giờ nhận chưa xác định",
      timeRemainingText: "",
      isToday: true,
      startFormatted: "",
      endFormatted: "",
    };
  }

  const startFormatted = `${String(parsed.startHour).padStart(2, "0")}:${String(parsed.startMinute).padStart(2, "0")}`;
  const endFormatted = `${String(parsed.endHour).padStart(2, "0")}:${String(parsed.endMinute).padStart(2, "0")}`;

  let currentMinutes: number;
  let currentDateStr: string;

  if (typeof dateOrMinutes === "number") {
    currentMinutes = dateOrMinutes;
    currentDateStr = activeDateStr || "";
  } else {
    const vnTime = getVietnamCurrentMinutes(dateOrMinutes);
    currentMinutes = vnTime.totalMinutes;
    currentDateStr = getVietnamDateParts(dateOrMinutes).dateStr;
  }

  const isToday = !activeDateStr || activeDateStr === currentDateStr;

  if (activeDateStr && currentDateStr) {
    if (activeDateStr < currentDateStr) {
      return {
        state: "ended",
        statusText: `Đã kết thúc ca ngày ${activeDateStr}`,
        timeRemainingText: "Đã qua ngày nhận túi",
        isToday: false,
        startFormatted,
        endFormatted,
      };
    }
    if (activeDateStr > currentDateStr) {
      return {
        state: "before",
        statusText: `Nhận vào ngày ${activeDateStr} (${startFormatted}–${endFormatted})`,
        timeRemainingText: `Chưa đến ngày nhận`,
        isToday: false,
        startFormatted,
        endFormatted,
      };
    }
  }

  // 1. Before pickup window: current < start
  if (currentMinutes < parsed.startTotalMinutes) {
    const diffMinutes = parsed.startTotalMinutes - currentMinutes;
    const diffHours = Math.floor(diffMinutes / 60);
    const remMins = diffMinutes % 60;
    const timeRemainingText =
      diffHours > 0
        ? `Mở sau ${diffHours}h ${remMins > 0 ? `${remMins}p` : ""}`.trim()
        : `Mở sau ${remMins} phút`;

    return {
      state: "before",
      statusText: `Chờ giờ mở nhận (${startFormatted})`,
      timeRemainingText,
      isToday,
      startFormatted,
      endFormatted,
    };
  }

  // 2. During pickup window: start <= current < end
  if (currentMinutes < parsed.endTotalMinutes) {
    const diffMinutes = parsed.endTotalMinutes - currentMinutes;
    const diffHours = Math.floor(diffMinutes / 60);
    const remMins = diffMinutes % 60;
    const timeRemainingText =
      diffHours > 0
        ? `Còn ${diffHours}h ${remMins > 0 ? `${remMins}p` : ""}`.trim()
        : `Còn ${remMins} phút`;

    return {
      state: "active",
      statusText: "Đang trong khung giờ nhận túi",
      timeRemainingText,
      isToday,
      startFormatted,
      endFormatted,
    };
  }

  // 3. At or after end: current >= end
  return {
    state: "ended",
    statusText: `Khung giờ đã kết thúc lúc ${endFormatted}`,
    timeRemainingText: "Đã qua giờ nhận túi hôm nay",
    isToday,
    startFormatted,
    endFormatted,
  };
}

export interface PickupProgressEvaluation {
  state: "before" | "active" | "ended";
  progress: number; // 0.0 to 1.0 clamped
  progressPercent: number; // 0 to 100 rounded
  statusText: string;
}

/**
 * Calculates deterministic elapsed time progress for the pickup window timeline.
 * Formula: clamp((now - pickupStart) / (pickupEnd - pickupStart), 0, 1)
 */
export function calculatePickupProgress(
  windowStr: string,
  dateOrMinutes: Date | number = new Date()
): PickupProgressEvaluation {
  const parsed = parsePickupWindow(windowStr);
  if (!parsed || parsed.endTotalMinutes <= parsed.startTotalMinutes) {
    return {
      state: "before",
      progress: 0,
      progressPercent: 0,
      statusText: "Chưa đến giờ",
    };
  }

  let currentMinutes: number;
  if (typeof dateOrMinutes === "number") {
    currentMinutes = dateOrMinutes;
  } else {
    currentMinutes = getVietnamCurrentMinutes(dateOrMinutes).totalMinutes;
  }

  const { startTotalMinutes, endTotalMinutes } = parsed;
  const duration = endTotalMinutes - startTotalMinutes;

  if (currentMinutes < startTotalMinutes) {
    return {
      state: "before",
      progress: 0,
      progressPercent: 0,
      statusText: "Chưa đến giờ",
    };
  }

  if (currentMinutes >= endTotalMinutes) {
    return {
      state: "ended",
      progress: 1,
      progressPercent: 100,
      statusText: "Đã kết thúc",
    };
  }

  const elapsed = currentMinutes - startTotalMinutes;
  const progress = Math.min(Math.max(elapsed / duration, 0), 1);
  return {
    state: "active",
    progress,
    progressPercent: Math.round(progress * 100),
    statusText: "Đang mở nhận",
  };
}

// ============================================================================
// THE NEXT DINNER — DYNAMIC TIME-TO-ACTION EDITORIAL ENGINE
// ============================================================================

export type NextDinnerOperationalState = "before_pickup" | "during_pickup" | "after_pickup";
export type NextDinnerDisplayMode = "live_clock" | "countdown";

export interface ScheduleItemInput {
  id: string; // listingId
  store: string;
  district: string;
  timeWindow: string;
  stock: number;
  availability?: "opens_later" | "open" | "paused" | "closed" | "sold_out" | undefined;
  reservationOpensTimestamp?: number | undefined;
  serviceDate?: string | undefined; // YYYY-MM-DD in Asia/Ho_Chi_Minh
  openingTimestamp?: number | undefined; // absolute UTC epoch ms
  closingTimestamp?: number | undefined; // absolute UTC epoch ms
}

export interface EvaluatedKitchenRow {
  id: string;
  store: string;
  district: string;
  timeWindow: string;
  parsedWindow: ParsedTimeWindow;
  serviceDate: string;
  openingTimestamp: number;
  closingTimestamp: number;
  availability?: "opens_later" | "open" | "paused" | "closed" | "sold_out" | undefined;
  state: "upcoming" | "active" | "ended";
  statusText: string;
  remainingMinutes: number;
  stock: number;
  startFormatted: string;
  endFormatted: string;
}

export interface NextDinnerCountdownInfo {
  hours: number;
  minutes: number;
  totalMinutes: number;
  days: number;
  isOver24Hours: boolean;
  targetTimestamp: number;
  targetLabel: string;
  targetStore: string;
  targetTimeFormatted: string;
  targetDateFormatted?: string | undefined;
  supportingText: string;
}

export interface NextDinnerScheduleEvaluation {
  operationalState: NextDinnerOperationalState;
  displayMode: NextDinnerDisplayMode;
  stateBadge: string;
  headline: string;
  subhead: string;
  primaryAction: {
    label: string;
    to: "/explore" | "/bags/$id";
    bagId?: string | undefined;
    isHold?: boolean | undefined;
  };
  countdown?: NextDinnerCountdownInfo | undefined;
  items: EvaluatedKitchenRow[];
  allEnded: boolean;
  activeCount: number;
  upcomingCount: number;
  totalStock: number;
  currentTimeFormatted: string;
  operatingPeriod: {
    startMinutes: number;
    endMinutes: number;
    startFormatted: string;
    endFormatted: string;
    hasActiveWindow: boolean;
  };
}

function formatMinutesShort(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}p`;
  if (h > 0) return `${h} giờ`;
  return `${m} phút`;
}

function formatMinutesLong(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h} giờ ${m} phút`;
  if (h > 0) return `${h} giờ`;
  return `${m} phút`;
}

export interface ConfirmedNextOpeningSchedule {
  timestamp: number; // absolute unix epoch ms
  storeName?: string | undefined;
  formattedTime?: string | undefined; // e.g. "16:30"
  formattedDate?: string | undefined; // e.g. "ngày mai" or "23/11"
}

export interface NextDinnerScheduleOptions {
  confirmedNextOpening?: ConfirmedNextOpeningSchedule | undefined;
}

/**
 * Deterministic dynamic evaluation for "The Next Dinner" section.
 *
 * Requirements:
 * 1. Inside today's pickup operating window (any active window):
 *    - displayMode = "live_clock" (Show actual Saigon time on mechanical Flip Clock).
 *    - Supporting copy indicates active pickup without confusing time with duration.
 * 2. Outside pickup operating window (before earliest or after windows closed):
 *    - displayMode = "countdown" (Show countdown to nearest next verified pickup opening).
 *    - Clear supporting copy: "Còn X giờ Y phút đến khung giờ nhận tiếp theo".
 * 3. No future schedule:
 *    - displayMode = "live_clock" (subdued fallback).
 *    - countdown = undefined (Truthful no-schedule state, no fabricated countdown).
 */
export function evaluateNextDinnerSchedule(
  scheduleInputs: readonly ScheduleItemInput[],
  dateOrMinutes: Date | number = new Date(),
  options?: NextDinnerScheduleOptions
): NextDinnerScheduleEvaluation {
  // Determine current Vietnam time and date
  let currentMinutes: number;
  let currentHour = 0;
  let currentMinute = 0;
  let defaultServiceDate: string;
  let nowMs: number;

  if (typeof dateOrMinutes === "number") {
    currentMinutes = dateOrMinutes;
    currentHour = Math.floor(currentMinutes / 60);
    currentMinute = currentMinutes % 60;
    defaultServiceDate = getVietnamDateParts(new Date()).dateStr;
    const nowHStr = String(currentHour).padStart(2, "0");
    const nowMStr = String(currentMinute).padStart(2, "0");
    nowMs = Date.parse(`${defaultServiceDate}T${nowHStr}:${nowMStr}:00+07:00`);
  } else {
    const vnTime = getVietnamCurrentMinutes(dateOrMinutes);
    currentMinutes = vnTime.totalMinutes;
    currentHour = vnTime.hour;
    currentMinute = vnTime.minute;
    defaultServiceDate = getVietnamDateParts(dateOrMinutes).dateStr;
    nowMs = dateOrMinutes.getTime();
  }

  const currentTimeFormatted = `${String(currentHour).padStart(2, "0")}:${String(currentMinute).padStart(2, "0")}`;

  // Evaluate each kitchen row dynamically from its schedule window and timestamps
  const items: EvaluatedKitchenRow[] = scheduleInputs.map((item) => {
    const parsed = parsePickupWindow(item.timeWindow) || {
      startHour: 18,
      startMinute: 0,
      endHour: 20,
      endMinute: 0,
      startTotalMinutes: 18 * 60,
      endTotalMinutes: 20 * 60,
    };

    const serviceDate = item.serviceDate || defaultServiceDate;
    const startFormatted = `${String(parsed.startHour).padStart(2, "0")}:${String(parsed.startMinute).padStart(2, "0")}`;
    const endFormatted = `${String(parsed.endHour).padStart(2, "0")}:${String(parsed.endMinute).padStart(2, "0")}`;

    const openingTimestamp =
      item.openingTimestamp ??
      Date.parse(`${serviceDate}T${startFormatted}:00+07:00`);
    const closingTimestamp =
      item.closingTimestamp ??
      Date.parse(`${serviceDate}T${endFormatted}:00+07:00`);

    // Strict window evaluation: start <= now < end
    const isWindowActive = nowMs >= openingTimestamp && nowMs < closingTimestamp;
    const isWindowUpcoming = nowMs < openingTimestamp;

    // Operational availability overrides when explicitly provided from backend
    if (item.availability === "closed") {
      return {
        ...item,
        parsedWindow: parsed,
        serviceDate,
        openingTimestamp,
        closingTimestamp,
        state: "ended",
        statusText: "Đã kết thúc",
        remainingMinutes: 0,
        startFormatted,
        endFormatted,
      };
    }

    if (item.availability === "sold_out" || (item.availability !== undefined && item.stock <= 0)) {
      return {
        ...item,
        parsedWindow: parsed,
        serviceDate,
        openingTimestamp,
        closingTimestamp,
        state: isWindowActive ? "active" : isWindowUpcoming ? "upcoming" : "ended",
        statusText: "Đã hết túi",
        remainingMinutes: 0,
        startFormatted,
        endFormatted,
      };
    }

    if (item.availability === "paused") {
      return {
        ...item,
        parsedWindow: parsed,
        serviceDate,
        openingTimestamp,
        closingTimestamp,
        state: isWindowActive ? "active" : isWindowUpcoming ? "upcoming" : "ended",
        statusText: "Tạm ngưng",
        remainingMinutes: 0,
        startFormatted,
        endFormatted,
      };
    }

    if (isWindowUpcoming) {
      const remainingMs = Math.max(0, openingTimestamp - nowMs);
      const remainingMinutes = Math.floor(remainingMs / 60000);
      return {
        ...item,
        parsedWindow: parsed,
        serviceDate,
        openingTimestamp,
        closingTimestamp,
        state: "upcoming",
        statusText: `Mở sau ${formatMinutesShort(remainingMinutes)}`,
        remainingMinutes,
        startFormatted,
        endFormatted,
      };
    }

    if (isWindowActive) {
      const remainingMs = Math.max(0, closingTimestamp - nowMs);
      const remainingMinutes = Math.floor(remainingMs / 60000);
      return {
        ...item,
        parsedWindow: parsed,
        serviceDate,
        openingTimestamp,
        closingTimestamp,
        state: "active",
        statusText: `Đang mở · Còn ${formatMinutesShort(remainingMinutes)}`,
        remainingMinutes,
        startFormatted,
        endFormatted,
      };
    }

    return {
      ...item,
      parsedWindow: parsed,
      serviceDate,
      openingTimestamp,
      closingTimestamp,
      state: "ended",
      statusText: "Đã qua giờ",
      remainingMinutes: 0,
      startFormatted,
      endFormatted,
    };
  });

  const isEligibleRow = (i: EvaluatedKitchenRow) =>
    i.stock > 0 &&
    i.availability !== "sold_out" &&
    i.availability !== "paused" &&
    i.availability !== "closed";

  const activeItems = items.filter((i) => i.state === "active");
  const eligibleActiveItems = activeItems.filter(isEligibleRow);
  const upcomingItems = items.filter((i) => i.state === "upcoming");
  const eligibleUpcomingItems = upcomingItems.filter(isEligibleRow);
  const endedItems = items.filter((i) => i.state === "ended");
  const allEnded = items.length > 0 && endedItems.length === items.length;
  const totalStock = items.filter(isEligibleRow).reduce((sum, i) => sum + i.stock, 0);

  // Derive operating period union dynamically from actual schedules (never hardcoded)
  const windowStartMinutes = items.map((i) => i.parsedWindow.startTotalMinutes);
  const windowEndMinutes = items.map((i) => i.parsedWindow.endTotalMinutes);
  const minStartMinutes = windowStartMinutes.length > 0 ? Math.min(...windowStartMinutes) : 0;
  const maxEndMinutes = windowEndMinutes.length > 0 ? Math.max(...windowEndMinutes) : 0;
  const operatingPeriod = {
    startMinutes: minStartMinutes,
    endMinutes: maxEndMinutes,
    startFormatted: `${String(Math.floor(minStartMinutes / 60)).padStart(2, "0")}:${String(minStartMinutes % 60).padStart(2, "0")}`,
    endFormatted: `${String(Math.floor(maxEndMinutes / 60)).padStart(2, "0")}:${String(maxEndMinutes % 60).padStart(2, "0")}`,
    hasActiveWindow: activeItems.length > 0,
  };

  // ==========================================================================
  // MODE 1: LIVE-CLOCK MODE (Inside today's pickup operating window)
  // When at least one pickup window is currently active (start <= now < end)
  // Overlapping windows keep live-clock active until all active windows end
  // ==========================================================================
  if (activeItems.length > 0) {
    const candidateActive = eligibleActiveItems.length > 0 ? eligibleActiveItems : activeItems;
    const sortedActive = [...candidateActive].sort(
      (a, b) => a.parsedWindow.endTotalMinutes - b.parsedWindow.endTotalMinutes
    );
    const primary = sortedActive[0]!;
    const remainingToClose = primary.remainingMinutes;
    const canHoldPrimary = isEligibleRow(primary) && primary.availability !== "opens_later";

    const headline = !canHoldPrimary
      ? `Đang trong khung giờ nhận túi tại các gian bếp đối tác.`
      : remainingToClose <= 30 && remainingToClose > 0
        ? `Khung giờ nhận sắp kết thúc: ${primary.store} còn ${remainingToClose} phút.`
        : `Đang mở nhận túi cứu bữa tại ${primary.store} và đối tác.`;

    const subhead =
      activeItems.length === 1
        ? `${primary.store} phục vụ khung nhận đến ${primary.endFormatted}. Vui lòng ghé quầy đúng hẹn.`
        : `${activeItems.length} gian bếp đang trong ca nhận túi · Khung giờ sớm nhất đóng lúc ${primary.endFormatted}.`;

    const primaryAction: NextDinnerScheduleEvaluation["primaryAction"] =
      canHoldPrimary
        ? {
            label: `Giữ túi tại ${primary.store}`,
            to: "/bags/$id",
            isHold: true,
            bagId: primary.id,
          }
        : {
            label: "Xem chi tiết túi",
            to: "/bags/$id",
            bagId: primary.id,
          };

    return {
      operationalState: "during_pickup",
      displayMode: "live_clock",
      stateBadge: "Đang trong giờ nhận túi",
      headline,
      subhead,
      primaryAction,
      countdown: undefined, // Flip Clock strictly displays actual Saigon time during active pickup
      items,
      allEnded: false,
      activeCount: activeItems.length,
      upcomingCount: upcomingItems.length,
      totalStock,
      currentTimeFormatted,
      operatingPeriod,
    };
  }

  // ==========================================================================
  // MODE 2: COUNTDOWN MODE (Outside pickup operating window, future schedule exists)
  // 2A: An upcoming window exists in today's schedule collection
  // ==========================================================================
  if (eligibleUpcomingItems.length > 0) {
    const sortedUpcoming = [...eligibleUpcomingItems].sort(
      (a, b) => a.openingTimestamp - b.openingTimestamp
    );
    const nextOpening = sortedUpcoming[0]!;
    const diffMs = Math.max(0, nextOpening.openingTimestamp - nowMs);
    const totalMinutes = Math.floor(diffMs / 60000);
    const cdHours = Math.floor(totalMinutes / 60);
    const cdMinutes = totalMinutes % 60;
    const days = Math.floor(totalMinutes / 1440);
    const isOver24Hours = totalMinutes >= 1440;

    const durationText = isOver24Hours
      ? `${days} ngày ${Math.floor((totalMinutes % 1440) / 60)} giờ ${cdMinutes} phút`
      : formatMinutesLong(totalMinutes);

    return {
      operationalState: "before_pickup",
      displayMode: "countdown",
      stateBadge: "Chờ ca mở nhận",
      headline: `Bữa tối tiếp theo mở nhận lúc ${nextOpening.startFormatted} tại ${nextOpening.store}.`,
      subhead: `Còn ${durationText} đến khung giờ nhận tiếp theo · ${totalStock} phần ăn cứu bữa sẵn sàng cho ca này.`,
      primaryAction: {
        label: `Xem thực đơn ${nextOpening.store}`,
        to: "/bags/$id",
        bagId: nextOpening.id,
      },
      countdown: {
        hours: cdHours,
        minutes: cdMinutes,
        totalMinutes,
        days,
        isOver24Hours,
        targetTimestamp: nextOpening.openingTimestamp,
        targetLabel: `Đếm ngược giờ mở nhận tại ${nextOpening.store}`,
        targetStore: nextOpening.store,
        targetTimeFormatted: nextOpening.startFormatted,
        targetDateFormatted: "hôm nay",
        supportingText: `Còn ${durationText} đến khung giờ nhận tiếp theo`,
      },
      items,
      allEnded: false,
      activeCount: 0,
      upcomingCount: upcomingItems.length,
      totalStock,
      currentTimeFormatted,
      operatingPeriod,
    };
  }

  // ==========================================================================
  // MODE 2B: COUNTDOWN MODE (After all today's windows, verified next schedule exists)
  // ==========================================================================
  if (options?.confirmedNextOpening && options.confirmedNextOpening.timestamp > nowMs) {
    const diffMs = options.confirmedNextOpening.timestamp - nowMs;
    const totalMinutes = Math.floor(diffMs / 60000);
    const cdHours = Math.floor(totalMinutes / 60);
    const cdMinutes = totalMinutes % 60;
    const days = Math.floor(totalMinutes / 1440);
    const isOver24Hours = totalMinutes >= 1440;
    const storeName = options.confirmedNextOpening.storeName || "quán đối tác";
    const timeStr = options.confirmedNextOpening.formattedTime || "16:30";
    const dateStr = options.confirmedNextOpening.formattedDate || "ngày mai";

    const durationText = isOver24Hours
      ? `${days} ngày ${Math.floor((totalMinutes % 1440) / 60)} giờ ${cdMinutes} phút`
      : formatMinutesLong(totalMinutes);

    return {
      operationalState: "after_pickup",
      displayMode: "countdown",
      stateBadge: "Lịch nhận tiếp theo",
      headline: `Mở nhận lại lúc ${timeStr} ${dateStr}.`,
      subhead: `Mở nhận lại sau ${durationText} · Các gian bếp sẽ cập nhật phần ăn mới.`,
      primaryAction: {
        label: "Khám phá các túi trên sàn",
        to: "/explore",
      },
      countdown: {
        hours: cdHours,
        minutes: cdMinutes,
        totalMinutes,
        days,
        isOver24Hours,
        targetTimestamp: options.confirmedNextOpening.timestamp,
        targetLabel: "Thời gian mở nhận tiếp theo",
        targetStore: storeName,
        targetTimeFormatted: timeStr,
        targetDateFormatted: dateStr,
        supportingText: `Còn ${durationText} đến khung giờ nhận tiếp theo`,
      },
      items,
      allEnded: true,
      activeCount: 0,
      upcomingCount: 0,
      totalStock,
      currentTimeFormatted,
      operatingPeriod,
    };
  }

  // ==========================================================================
  // MODE 3: TRUTHFUL NO-SCHEDULE STATE (After pickup, no verified future schedule)
  // Fallback to subdued live Saigon clock. NEVER fabricate a countdown!
  // ==========================================================================
  return {
    operationalState: "after_pickup",
    displayMode: "live_clock",
    stateBadge: "Lịch nhận hôm nay",
    headline: "Hẹn bạn ở bữa tối tiếp theo.",
    subhead:
      "Lịch nhận hôm nay đã khép lại. Các gian bếp sẽ cập nhật lịch tiếp theo khi sẵn sàng phần ăn mới.",
    primaryAction: {
      label: "Khám phá các túi trên sàn",
      to: "/explore",
    },
    countdown: undefined, // Strictly undefined: never display a fictional countdown
    items,
    allEnded: true,
    activeCount: 0,
    upcomingCount: 0,
    totalStock,
    currentTimeFormatted,
    operatingPeriod,
  };
}
